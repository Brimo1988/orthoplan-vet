import { describe, expect, it } from "vitest";
import { bladeHandles, setHandle, translateObject } from "./geometry-handles";
import {
  arcMidDeg,
  bladeCut,
  bladeRingPoint,
  bladeTravelPx,
  buildOsteotomy,
  moveBlade,
  orientBlade,
  rotationFromHandle,
  setBladeSweep,
  tploBladeCut,
  type Osteotomy,
} from "./osteotomy";

const C = { x: 200, y: 200 };
const opts = { id: "b", layerId: "L", now: "2026-01-01T00:00:00.000Z", imageW: 600, imageH: 600 };
const blade = (mid = 90): Osteotomy => buildOsteotomy(bladeCut(C, 50, mid), opts);
const arc = (o: Osteotomy) => {
  if (o.cut.kind !== "arc") throw new Error("arc attendu");
  return o.cut;
};

describe("lame TPLO (D60)", () => {
  it("demi-cercle par défaut, arc vers le bas de l'image, anneau à l'opposé", () => {
    const c = arc(blade(90));
    expect(c.startDeg).toBeCloseTo(0, 9);
    expect(c.endDeg).toBeCloseTo(180, 9);
    expect(arcMidDeg(c)).toBeCloseTo(90, 9);
    const ring = bladeRingPoint(c);
    expect(ring.x).toBeCloseTo(200, 6);
    expect(ring.y).toBeLessThan(200);
  });

  it("tploBladeCut : corde parallèle au plateau, arc du côté distal de l'axe", () => {
    const plateau = [
      { x: 150, y: 180 },
      { x: 250, y: 180 },
    ] as const;
    const axis = [
      { x: 200, y: 150 },
      { x: 200, y: 500 },
    ] as const;
    const c = tploBladeCut(C, 50, plateau, axis);
    expect(arcMidDeg(c)).toBeCloseTo(90, 6);
    // Plateau incliné : l'arc reste perpendiculaire au plateau.
    const tilted = tploBladeCut(
      C,
      50,
      [
        { x: 150, y: 170 },
        { x: 250, y: 190 },
      ],
      axis,
    );
    const a = (Math.atan2(20, 100) * 180) / Math.PI;
    expect(arcMidDeg(tilted)).toBeCloseTo(a + 90, 6);
    // Sans repères : vers le bas de l'image.
    expect(arcMidDeg(tploBladeCut(C, 50, null, null))).toBeCloseTo(90, 6);
  });

  it("orienter la lame : l'anneau suit le doigt, l'arc passe à l'opposé, ouverture gardée", () => {
    const c = orientBlade(setBladeSweep(arc(blade()), 200), { x: 300, y: 200 });
    expect(arcMidDeg(c)).toBeCloseTo(180, 6);
    const sweep = (((c.endDeg - c.startDeg) % 360) + 360) % 360;
    expect(sweep).toBeCloseTo(200, 6);
  });

  it("déplacer la lame déplace centre et pivot sans déplacer le fragment", () => {
    const o = moveBlade(blade(), { x: 260, y: 240 });
    expect(arc(o).center).toEqual({ x: 260, y: 240 });
    expect(o.transform.pivot).toEqual({ x: 260, y: 240 });
    expect(o.transform.translation).toEqual({ x: 0, y: 0 });
    const t = translateObject(blade(), { x: 10, y: -5 }) as Osteotomy;
    expect(arc(t).center).toEqual({ x: 210, y: 195 });
  });

  it("poignées : lame avant la coupe, rotation après", () => {
    const o = blade();
    expect(bladeHandles(o, "blade").map((h) => h.key)).toEqual([
      "blade.move",
      "blade.orient",
      "cut.radius",
    ]);
    expect(bladeHandles(o, "cut").map((h) => h.key)).toEqual(["rotate"]);
    const moved = setHandle(o, "blade.move", { x: 220, y: 220 }) as Osteotomy;
    expect(arc(moved).center).toEqual({ x: 220, y: 220 });
  });

  it("déplacement sur la lame : arc r·θ et corde 2r·sin(θ/2)", () => {
    const o = blade();
    const rotated: Osteotomy = { ...o, transform: { ...o.transform, rotationDeg: 24 } };
    const d = bladeTravelPx(rotated)!;
    expect(d.arc).toBeCloseTo((50 * 24 * Math.PI) / 180, 9);
    expect(d.chord).toBeCloseTo(2 * 50 * Math.sin((12 * Math.PI) / 180), 9);
  });

  it("une fois coupée, la rotation suit l'anneau", () => {
    const o = blade();
    const t = rotationFromHandle(o, { x: 260, y: 200 });
    expect(Math.abs(t.rotationDeg)).toBeGreaterThan(0);
  });
});
