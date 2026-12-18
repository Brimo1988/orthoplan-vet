import { describe, expect, it } from "vitest";
import type { Plan, PlanObject } from "@orthoplan/plan-schema";
import { existingAngleAt, findAngleAt, isTpa, tpaDeg, tpaGeometry } from "./angle-at";
import { measureText, measuresOf } from "./measurements";

const NOW = "2026-12-18T00:00:00.000Z";
const style = { color: "#2EC4D6", strokeWidth: 2, labelVisible: true };
const line = (id: string, a: [number, number], b: [number, number]): PlanObject => ({
  id,
  layerId: "L",
  locked: false,
  visible: true,
  style,
  createdAt: NOW,
  type: "distance",
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
});

function planWith(objects: PlanObject[]): Plan {
  return {
    schemaVersion: "1.0.0",
    image: { widthPx: 1000, heightPx: 1000, rotationDeg: 0, flipH: false },
    layers: [{ id: "L", name: "Mesures", visible: true, locked: false, order: 0 }],
    objects,
  } as unknown as Plan;
}

const id = (p: { x: number; y: number }) => p;

// Axe vertical (long) et plateau incliné de 20° par rapport à l'horizontale, croisés en (500, 200).
const t20 = Math.tan((20 * Math.PI) / 180);
const axis = line("axis", [500, 180], [500, 900]);
const plateau = line("plateau", [380, 200 + 120 * t20], [620, 200 - 120 * t20]);

describe("angle au toucher (D65)", () => {
  it("TPA = 90° − angle entre plateau et axe", () => {
    const p = plateau as Extract<PlanObject, { type: "distance" }>;
    expect(
      tpaDeg(
        [p.a, p.b],
        [
          { x: 500, y: 0 },
          { x: 500, y: 1 },
        ],
      ),
    ).toBeCloseTo(20, 6);
  });

  it("trouve le croisement sous le doigt, plateau = ligne la plus courte", () => {
    const plan = planWith([axis, plateau]);
    const hit = findAngleAt(plan, { x: 505, y: 195 }, id);
    expect(hit).not.toBeNull();
    expect(hit!.tpa).toBe(true);
    expect(hit!.point.x).toBeCloseTo(500, 6);
    expect(hit!.point.y).toBeCloseTo(200, 6);
    expect(hit!.axis[0]).toEqual(axis.type === "distance" && axis.a);
  });

  it("ignore un toucher loin du croisement", () => {
    const plan = planWith([axis, plateau]);
    expect(findAngleAt(plan, { x: 560, y: 400 }, id)).toBeNull();
  });

  it("ignore un croisement hors des segments", () => {
    const short = line("s", [100, 500], [200, 520]);
    const plan = planWith([axis, short]);
    // Les droites se croisent vers x = 500, loin du segment court.
    expect(findAngleAt(plan, { x: 500, y: 580 }, id)).toBeNull();
  });

  it("lignes presque parallèles : angle simple, pas de TPA", () => {
    const other = line("o", [480, 150], [560, 700]);
    const plan = planWith([axis, other]);
    const hit = findAngleAt(plan, { x: 500, y: 287 }, id, 40);
    expect(hit).not.toBeNull();
    expect(hit!.tpa).toBe(false);
  });

  it("étiquette « TPA 20,0° » et mesure dédiée", () => {
    const o: PlanObject = {
      id: "t",
      layerId: "L",
      label: "TPA",
      locked: false,
      visible: true,
      style,
      createdAt: NOW,
      type: "angle2Lines",
      line1: [
        (plateau as { a: { x: number; y: number } }).a,
        (plateau as { b: { x: number; y: number } }).b,
      ],
      line2: [
        (axis as { a: { x: number; y: number } }).a,
        (axis as { b: { x: number; y: number } }).b,
      ],
    };
    expect(isTpa(o)).toBe(true);
    const [m] = measuresOf(o, null);
    expect(m?.key).toBe("tpa");
    expect(m?.value).toBeCloseTo(20, 6);
    expect(measureText(o, null, "fr")).toBe("TPA 20,0°");
    // Le même croisement est retrouvé au lieu d'être recréé.
    const plan = planWith([axis, plateau, o]);
    const hit = findAngleAt(plan, { x: 500, y: 200 }, id)!;
    expect(existingAngleAt(plan, hit)?.id).toBe("t");
  });

  it("géométrie : l'arc va de la perpendiculaire à l'axe vers le plateau (angle aigu)", () => {
    const g = tpaGeometry(
      [
        { x: 380, y: 200 + 120 * t20 },
        { x: 620, y: 200 - 120 * t20 },
      ],
      [
        { x: 500, y: 180 },
        { x: 500, y: 900 },
      ],
    )!;
    const cos = g.perp.x * g.plat.x + g.perp.y * g.plat.y;
    expect((Math.acos(cos) * 180) / Math.PI).toBeCloseTo(20, 6);
  });
});
