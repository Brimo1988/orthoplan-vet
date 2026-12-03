import { GENERIC_IMPLANT_CATALOG, Plan } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { setHandle } from "@/lib/workshop/geometry-handles";
import { addObject, createPlan } from "@/lib/workshop/plan-ops";
import {
  buildLibrary,
  createImplantObject,
  describeSize,
  filterLibrary,
  findCollisions,
  manufacturersOf,
  implantLayerId,
  normalizeRotation,
  rotationToward,
  withSize,
} from "./library";

const lib = buildLibrary([]);
const plate = GENERIC_IMPLANT_CATALOG.implants.find((i) => i.id === "gen-plate-3.5")!;

describe("bibliothèque", () => {
  it("ajoute les implants importés après le générique, sans écraser un identifiant générique", () => {
    const mine = { ...plate, id: "mine", manufacturer: "Labo" };
    const clash = { ...plate, manufacturer: "Autre" };
    const all = buildLibrary([mine, clash]);
    expect(all.at(-1)).toEqual({ def: mine, source: "custom" });
    expect(all.filter((e) => e.def.id === plate.id)).toHaveLength(1);
  });

  it("recherche sans accents, en FR comme en EN, et filtre par catégorie", () => {
    expect(filterLibrary(lib, "cupule", "all").map((e) => e.def.id)).toContain("gen-thr-cup");
    expect(filterLibrary(lib, "CUP", "thr_cup").length).toBe(1);
    expect(filterLibrary(lib, "", "screw").every((e) => e.def.type === "screw")).toBe(true);
    expect(filterLibrary(lib, "verrouillee", "all").length).toBeGreaterThan(0);
  });

  it("filtre par fabricant et par favoris", () => {
    const all = buildLibrary([{ ...plate, id: "mine", manufacturer: "Labo" }]);
    expect(manufacturersOf(all)).toEqual(["Générique", "Labo"]);
    expect(filterLibrary(all, "", "all", { manufacturer: "Labo" }).map((e) => e.def.id)).toEqual([
      "mine",
    ]);
    const only = new Set([plate.id, "mine"]);
    expect(filterLibrary(all, "", "all", { only }).map((e) => e.def.id)).toEqual([
      plate.id,
      "mine",
    ]);
    expect(filterLibrary(all, "", "all", { only: new Set() })).toEqual([]);
  });
});

describe("placement", () => {
  const radio = {
    id: "r",
    caseId: "c",
    widthPx: 1000,
    heightPx: 800,
    view: "ML" as const,
    laterality: "left" as const,
  };
  let n = 0;
  const plan = createPlan(radio, {
    appVersion: "t",
    layerNames: ["m", "o", "i"],
    newId: () => `id${++n}`,
    now: "2026-12-03T00:00:00.000Z",
  });

  it("crée un objet valide, avec un instantané autonome, sur le calque implants", () => {
    const size = plate.sizes[2]!;
    const o = createImplantObject({
      def: plate,
      size,
      name: plate.name.fr,
      at: { x: 10, y: 20 },
      layerId: implantLayerId(plan, "x"),
      id: "imp",
      now: "2026-12-03T00:00:00.000Z",
    });
    const p = Plan.parse(addObject(plan, o));
    const saved = p.objects[0]!;
    expect(saved.layerId).toBe(plan.layers[2]!.id);
    expect(saved.type === "implant" && saved.catalogSnapshot).toMatchObject({
      manufacturer: "Générique",
      shape: "plate",
      dimensionsMm: size.dimensionsMm,
    });
    const bigger = withSize(o, plate, plate.sizes[3]!, plate.name.fr);
    expect(bigger.position).toEqual(o.position);
    expect(bigger.sizeId).toBe(plate.sizes[3]!.id);
  });

  it("la poignée de rotation oriente l'extrémité haute vers le pointeur", () => {
    const o = createImplantObject({
      def: plate,
      size: plate.sizes[0]!,
      name: "p",
      at: { x: 0, y: 0 },
      layerId: "l",
      id: "i",
      now: "2026-12-03T00:00:00.000Z",
    });
    expect(rotationToward(o, { x: 0, y: -10 })).toBe(0);
    expect(rotationToward(o, { x: 10, y: 0 })).toBe(90);
    expect(rotationToward(o, { x: 0, y: 10 })).toBe(180);
    expect(rotationToward(o, { x: -10, y: 0 })).toBe(-90);
    const turned = setHandle(o, "rotate", { x: 10, y: 0 });
    expect(turned.type === "implant" && turned.rotationDeg).toBe(90);
    expect(normalizeRotation(540)).toBe(180);
    expect(normalizeRotation(-190)).toBe(170);
  });

  it("signale les implants qui se chevauchent, seulement si l'image est calibrée", () => {
    const mk = (id: string, x: number, rotationDeg = 0) =>
      createImplantObject({
        def: plate,
        size: plate.sizes[0]!,
        name: "p",
        at: { x, y: 300 },
        layerId: plan.layers[2]!.id,
        id,
        now: "2026-12-03T00:00:00.000Z",
        rotationDeg,
      });
    let p = addObject(addObject(addObject(plan, mk("a", 300)), mk("b", 305, 90)), mk("c", 800));
    expect(findCollisions(p).size).toBe(0); // pas de calibration
    p = {
      ...p,
      calibration: {
        a: { x: 0, y: 0 },
        b: { x: 100, y: 0 },
        knownLengthMm: 10,
        mmPerPx: 0.1,
        method: "line",
      },
    };
    const hits = findCollisions(p);
    expect(hits.get("a")).toEqual(["b"]);
    expect(hits.get("b")).toEqual(["a"]);
    expect(hits.has("c")).toBe(false);
    expect(findCollisions(p, (o) => o.id !== "b").size).toBe(0);
  });

  it("décrit une taille selon sa forme", () => {
    expect(describeSize("screw", { lengthMm: 20, diameterMm: 3.5 })).toEqual({
      diameterMm: 3.5,
      lengthMm: 20,
    });
    expect(describeSize("cup", { diameterMm: 24 })).toEqual({ diameterMm: 24 });
  });
});
