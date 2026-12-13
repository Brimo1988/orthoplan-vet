/**
 * Phase 7 — cas partagés avec l'app iOS (packages/core/wizard-cases/ios-parity.json).
 *
 * Ce test recalcule chaque cas avec le code web (assistant TPLO, coupe en arc, placement et
 * collisions d'implants) et vérifie qu'il correspond au fichier JSON. Le portage Swift
 * (apps/ios/Packages/OrthoPlanCore, WizardParityTests) rejoue le même fichier : si les deux
 * passent, le web et l'iPhone donnent les mêmes chiffres.
 *
 * Régénérer après un changement volontaire : UPDATE_IOS_FIXTURES=1 pnpm vitest run ios-parity
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fragmentPolygon } from "@orthoplan/core";
import {
  convexHull,
  DEMO_CATALOG,
  findCollisions,
  implantShape,
  placeShape,
} from "@orthoplan/implants";
import type { Plan } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { isOsteotomy } from "./osteotomy";
import { createPlan, findObject, setCalibration } from "./plan-ops";
import {
  computeWizard,
  placeTploCenter,
  readWizard,
  writeWizard,
  type ApplyContext,
} from "./wizards";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = resolve(here, "../../../../packages/core/wizard-cases/ios-parity.json");

type P = { x: number; y: number };
interface TploCase {
  name: string;
  imageW: number;
  imageH: number;
  mmPerPx: number | null;
  plateau: [P, P];
  axis: [P, P];
  center: P;
  targetTpa: number;
  bladeRadius: number;
}

const TPLO_CASES: TploCase[] = [
  {
    name: "calibré, lame automatique, TPA ≈ 25°",
    imageW: 1000,
    imageH: 1000,
    mmPerPx: 0.25,
    plateau: [
      { x: 420, y: 260 },
      { x: 520, y: 307 },
    ],
    axis: [
      { x: 470, y: 280 },
      { x: 430, y: 880 },
    ],
    center: { x: 470, y: 290 },
    targetTpa: 5,
    bladeRadius: 0,
  },
  {
    name: "calibré, lame saisie 24 mm, cible 6°",
    imageW: 1200,
    imageH: 900,
    mmPerPx: 0.29,
    plateau: [
      { x: 600, y: 200 },
      { x: 690, y: 236 },
    ],
    axis: [
      { x: 640, y: 212 },
      { x: 610, y: 800 },
    ],
    center: { x: 645, y: 225 },
    targetTpa: 6,
    bladeRadius: 24,
  },
  {
    name: "sans calibration",
    imageW: 800,
    imageH: 800,
    mmPerPx: null,
    plateau: [
      { x: 300, y: 200 },
      { x: 400, y: 240 },
    ],
    axis: [
      { x: 350, y: 215 },
      { x: 320, y: 700 },
    ],
    center: { x: 350, y: 230 },
    targetTpa: 5,
    bladeRadius: 0,
  },
  {
    name: "centre excentré (alerte)",
    imageW: 1000,
    imageH: 1000,
    mmPerPx: 0.3,
    plateau: [
      { x: 420, y: 260 },
      { x: 520, y: 310 },
    ],
    axis: [
      { x: 470, y: 280 },
      { x: 430, y: 880 },
    ],
    center: { x: 470, y: 420 },
    targetTpa: 5,
    bladeRadius: 0,
  },
  {
    name: "TPA déjà sous la cible",
    imageW: 1000,
    imageH: 1000,
    mmPerPx: 0.2,
    plateau: [
      { x: 420, y: 280 },
      { x: 520, y: 284 },
    ],
    axis: [
      { x: 470, y: 282 },
      { x: 470, y: 880 },
    ],
    center: { x: 470, y: 290 },
    targetTpa: 5,
    bladeRadius: 0,
  },
  {
    name: "très petit chien : lame hors gamme",
    imageW: 1000,
    imageH: 1000,
    mmPerPx: 0.5,
    plateau: [
      { x: 400, y: 260 },
      { x: 520, y: 310 },
    ],
    axis: [
      { x: 470, y: 280 },
      { x: 430, y: 880 },
    ],
    center: { x: 470, y: 290 },
    targetTpa: 5,
    bladeRadius: 0,
  },
];

let n = 0;
const ctx = (plan: Plan): ApplyContext => ({
  newId: () => `id-${++n}`,
  now: "2026-01-01T00:00:00.000Z",
  osteotomyLayerId: plan.layers[1]!.id,
  implantLayerId: plan.layers[2]!.id,
});

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const rp = (p: P) => ({ x: r6(p.x), y: r6(p.y) });

function runTplo(c: TploCase) {
  let plan = createPlan(
    { id: "r", caseId: "c", widthPx: c.imageW, heightPx: c.imageH, view: "ML", laterality: "left" },
    { appVersion: "test", layerNames: ["M", "O", "I"], now: "2026-01-01T00:00:00.000Z" },
  );
  if (c.mmPerPx) {
    plan = setCalibration(plan, {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 100 * c.mmPerPx,
      mmPerPx: c.mmPerPx,
      method: "line",
    });
  }
  plan = writeWizard(plan, "tplo", {
    points: { plateau: c.plateau, axis: c.axis },
    params: { targetTpa: c.targetTpa, bladeRadius: c.bladeRadius },
  });
  plan = placeTploCenter(plan, c.center, ctx(plan));
  const r = computeWizard("tplo", plan)!;
  const applied = r.apply!(plan, ctx(plan)).plan;
  const o = findObject(applied, readWizard(applied, "tplo").objectId!);
  if (!isOsteotomy(o) || o.cut.kind !== "arc") throw new Error("coupe en arc attendue");
  const outline = fragmentPolygon(o.cut, c.imageW, c.imageH);
  return {
    rows: Object.fromEntries(
      r.rows.map((row) => [
        row.key,
        row.value === null || row.value === undefined ? null : r6(row.value),
      ]),
    ),
    warnings: [...r.warnings].sort(),
    cut: {
      center: rp(o.cut.center),
      radiusPx: r6(o.cut.radiusPx),
      startDeg: r6(o.cut.startDeg),
      endDeg: r6(o.cut.endDeg),
    },
    transform: {
      pivot: rp(o.transform.pivot),
      rotationDeg: r6(o.transform.rotationDeg),
      translation: rp(o.transform.translation),
    },
    outlineCount: outline.length,
    outlineSample: [
      outline[0]!,
      outline[Math.floor(outline.length / 2)]!,
      outline[outline.length - 1]!,
    ].map(rp),
  };
}

/* ------------------------------------------------------------- implants */

interface ImplantCase {
  name: string;
  mmPerPx: number;
  items: {
    id: string;
    implantId: string;
    sizeId: string;
    position: P;
    rotationDeg: number;
    flipped: boolean;
  }[];
}

const IMPLANT_CASES: ImplantCase[] = [
  {
    name: "plaque TPLO + vis qui la chevauche + broche isolée",
    mmPerPx: 0.25,
    items: [
      {
        id: "a",
        implantId: "gen-tplo-27",
        sizeId: "gen-tplo-27-1",
        position: { x: 500, y: 400 },
        rotationDeg: 80,
        flipped: false,
      },
      {
        id: "b",
        implantId: "gen-cort-35",
        sizeId: "gen-cort-35-2",
        position: { x: 505, y: 420 },
        rotationDeg: -10,
        flipped: true,
      },
      {
        id: "c",
        implantId: "gen-pin-16",
        sizeId: "gen-pin-16-1",
        position: { x: 900, y: 100 },
        rotationDeg: 45,
        flipped: false,
      },
    ],
  },
  {
    name: "cupule et tige de prothèse de hanche",
    mmPerPx: 0.3,
    items: [
      {
        id: "cup",
        implantId: "gen-cup-cem",
        sizeId: "gen-cup-cem-2",
        position: { x: 300, y: 300 },
        rotationDeg: 135,
        flipped: false,
      },
      {
        id: "stem",
        implantId: "gen-stem-cem",
        sizeId: "gen-stem-cem-1",
        position: { x: 330, y: 520 },
        rotationDeg: 95,
        flipped: false,
      },
    ],
  },
];

function runImplants(c: ImplantCase) {
  const placed = c.items.map((it) => {
    const implant = DEMO_CATALOG.find((i) => i.id === it.implantId)!;
    const size = implant.sizes.find((s) => s.id === it.sizeId)!;
    const shape = placeShape(implantShape(implant.type, size.dimensions), it, c.mmPerPx);
    return { id: it.id, shape, hull: convexHull(shape.outline) };
  });
  return {
    placed: placed.map((p) => ({
      id: p.id,
      outlineCount: p.shape.outline.length,
      outlineSample: [p.shape.outline[0]!, p.shape.outline[p.shape.outline.length - 1]!].map(rp),
      holeCount: p.shape.holes.length,
      hullCount: p.hull.length,
    })),
    collisions: findCollisions(placed.map((p) => ({ id: p.id, hull: p.hull }))),
  };
}

function build() {
  return {
    note: "Généré par apps/web/lib/workshop/ios-parity.test.ts — rejoué par OrthoPlanCore (Swift).",
    tplo: TPLO_CASES.map((c) => ({ ...c, expected: runTplo(c) })),
    implants: IMPLANT_CASES.map((c) => ({ ...c, expected: runImplants(c) })),
  };
}

describe("parité web ↔ iOS", () => {
  it("le fichier partagé correspond au calcul web", () => {
    const fresh = build();
    if (process.env.UPDATE_IOS_FIXTURES === "1") {
      writeFileSync(FIXTURE, JSON.stringify(fresh, null, 2) + "\n");
    }
    const stored = JSON.parse(readFileSync(FIXTURE, "utf8"));
    expect(stored).toEqual(JSON.parse(JSON.stringify(fresh)));
  });
});
