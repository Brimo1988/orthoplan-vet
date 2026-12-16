import { DEMO_CATALOG, buildImplantObject, type Implant } from "@orthoplan/implants";
import { Plan } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { setHandle } from "./geometry-handles";
import { RECENT_MAX, isImplant, parseRecent, placeImplants, pushRecent } from "./implant-library";
import { addObject, createPlan, patchLayer, prepareForSave, setCalibration } from "./plan-ops";
import { buildCalibration } from "./tools";

const NOW = "2026-12-13T12:00:00.000Z";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

function calibratedPlan() {
  n = 0;
  const p = createPlan(
    { id: "r1", caseId: "c1", widthPx: 2000, heightPx: 1500, view: "ML", laterality: "left" },
    { appVersion: "test", layerNames: ["Mesures", "Ostéotomie", "Implants"], now: NOW, newId },
  );
  // 100 px = 10 mm → 0,1 mm/px.
  return setCalibration(p, buildCalibration({ x: 0, y: 0 }, { x: 100, y: 0 }, 10));
}

const byId = (id: string) => DEMO_CATALOG.find((i) => i.id === id);
const plate = DEMO_CATALOG.find((i) => i.type === "plate")!;

function place(plan: Plan, implant: Implant, at: { x: number; y: number }, rotationDeg = 0) {
  const o = buildImplantObject(implant, implant.sizes[0]!, {
    id: newId(),
    layerId: plan.layers[2]!.id,
    now: NOW,
    position: at,
    rotationDeg,
  });
  return { plan: addObject(plan, o), o };
}

describe("implants dans l'atelier", () => {
  it("dessine l'implant à l'échelle de la calibration", () => {
    const { plan } = place(calibratedPlan(), plate, { x: 1000, y: 750 });
    const [item] = placeImplants(plan, byId);
    expect(item?.placed).not.toBeNull();
    const xs = item!.placed!.outline.map((p) => p.x);
    const lengthMm = plate.sizes[0]!.dimensions.lengthMm!;
    // 0,1 mm/px : la longueur en pixels vaut 10 × la longueur en mm.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(lengthMm * 10, 0);
    expect(item!.rotateHandle!.x).toBeGreaterThan(Math.max(...xs));
  });

  it("sans calibration ou sans catalogue, ne donne qu'un repère", () => {
    const base = calibratedPlan();
    const { plan } = place(setCalibration(base, null), plate, { x: 10, y: 10 });
    expect(placeImplants(plan, byId)[0]?.placed).toBeNull();
    const { plan: p2 } = place(base, plate, { x: 10, y: 10 });
    expect(placeImplants(p2, () => undefined)[0]?.placed).toBeNull();
  });

  it("signale les implants qui se chevauchent, pas les autres", () => {
    let { plan } = place(calibratedPlan(), plate, { x: 1000, y: 750 });
    const a = place(plan, plate, { x: 1010, y: 755 }, 90);
    plan = a.plan;
    const far = place(plan, plate, { x: 100, y: 100 });
    plan = far.plan;
    const items = placeImplants(plan, byId);
    expect(items.filter((i) => i.colliding)).toHaveLength(2);
    expect(items.find((i) => i.object.id === far.o.id)?.colliding).toBe(false);
  });

  it("ignore les implants masqués (calque caché)", () => {
    const { plan } = place(calibratedPlan(), plate, { x: 1000, y: 750 });
    const hidden = patchLayer(plan, plan.layers[2]!.id, { visible: false });
    expect(placeImplants(hidden, byId)).toHaveLength(0);
  });

  it("la poignée de rotation oriente le grand axe (sens horaire)", () => {
    const { o } = place(calibratedPlan(), plate, { x: 100, y: 100 });
    const down = setHandle(o, "rotate", { x: 100, y: 200 });
    expect(isImplant(down) && down.rotationDeg).toBe(90);
    const left = setHandle(o, "rotate", { x: 0, y: 100 });
    expect(isImplant(left) && left.rotationDeg).toBe(180);
    expect(setHandle(o, "rotate", { x: 100, y: 100 })).toBe(o);
    expect(setHandle(o, "inconnue", { x: 1, y: 1 })).toBe(o);
  });

  it("un plan avec implant reste valide pour l'enregistrement", () => {
    const { plan } = place(calibratedPlan(), plate, { x: 1000, y: 750 });
    expect(prepareForSave(plan, NOW).objects[0]?.type).toBe("implant");
  });
});

describe("boîte à outils des implants récents", () => {
  it("place le dernier en tête, sans doublon, et tronque", () => {
    let list = pushRecent([], { implantId: "a", sizeId: "a-1" });
    list = pushRecent(list, { implantId: "b", sizeId: "b-1" });
    list = pushRecent(list, { implantId: "a", sizeId: "a-2" });
    expect(list).toEqual([
      { implantId: "a", sizeId: "a-2" },
      { implantId: "b", sizeId: "b-1" },
    ]);
    for (let i = 0; i < 20; i++) list = pushRecent(list, { implantId: `x${i}`, sizeId: "s" });
    expect(list).toHaveLength(RECENT_MAX);
  });

  it("lit une valeur stockée de façon tolérante", () => {
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent("{pas du json")).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent('[{"implantId":"a","sizeId":"b"},{"implantId":3},null]')).toEqual([
      { implantId: "a", sizeId: "b" },
    ]);
  });
});

describe("teintes de métal", () => {
  it("rend une couleur inconnue (anciens plans) en acier", async () => {
    const { finishOf, metalStops, IMPLANT_FINISHES } = await import("./implant-library");
    expect(finishOf("#7BD389").key).toBe("steel");
    expect(finishOf("#d8b55b").key).toBe("gold");
    for (const f of IMPLANT_FINISHES) {
      const stops = metalStops(f.color);
      expect(stops).toHaveLength(6);
      for (const [, c] of stops) expect(c).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
