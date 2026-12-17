import { fragmentPolygon, lineSide } from "@orthoplan/core";
import { describe, expect, it } from "vitest";
import { bladeHandles, setHandle, translateObject } from "./geometry-handles";
import {
  arcMidDeg,
  bladeCut,
  bladeRingPoint,
  bladeTravelPx,
  buildOsteotomy,
  defaultBladeLimit,
  limitFollowsBlade,
  JOINT_LINE_MARGIN,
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
      "blade.limitA",
      "blade.limitB",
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

describe("interligne : fragment limité au tibia (D61)", () => {
  const plateau = [
    { x: 140, y: 170 },
    { x: 260, y: 182 },
  ] as const;
  const axis = [
    { x: 200, y: 190 },
    { x: 205, y: 500 },
  ] as const;
  const tplo = () => buildOsteotomy(tploBladeCut(C, 60, plateau, null), opts);
  const frag = (o: Osteotomy) => fragmentPolygon(o.cut, 600, 600);

  it("rien au-delà de l'interligne (fémur), même quand le cercle le dépasse", () => {
    const o = tplo();
    const l = arc(o).limit!;
    const poly = frag(o);
    const femur = lineSide(l.a, l.b, { x: 200, y: 100 });
    for (const p of poly) expect(lineSide(l.a, l.b, p) === femur).toBe(false);
  });

  it("l'interligne est le plateau remonté d'une marge : le bombement du plateau est coupé (D63)", () => {
    const o = tplo();
    const l = arc(o).limit!;
    const m = JOINT_LINE_MARGIN * 60;
    // Décalé perpendiculairement au plateau, côté fémur, de m.
    expect(Math.hypot(l.a.x - plateau[0].x, l.a.y - plateau[0].y)).toBeCloseTo(m, 6);
    expect(Math.hypot(l.b.x - plateau[1].x, l.b.y - plateau[1].y)).toBeCloseTo(m, 6);
    expect(l.a.y).toBeLessThan(plateau[0].y);
    // Un point du plateau bombé (au-dessus de la droite plateau, sous l'interligne) est dans le fragment.
    const bulge = { x: 230, y: 175 };
    expect(lineSide(plateau[0], plateau[1], bulge)).not.toBe(lineSide(plateau[0], plateau[1], C));
    expect(lineSide(l.a, l.b, bulge)).toBe(lineSide(l.a, l.b, C));
  });

  it("tout le tibia proximal entre l'arc et l'interligne est coupé (plateau inclus)", () => {
    const poly = frag(tplo());
    const ys = poly.map((p) => p.y);
    // Le fragment remonte jusqu'à l'interligne (plateau y ≈ 170–182 moins la marge), au-dessus du centre.
    expect(Math.min(...ys)).toBeLessThan(180);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(170 - JOINT_LINE_MARGIN * 60 - 0.5);
    // Il descend jusqu'au bas de l'arc.
    expect(Math.max(...ys)).toBeCloseTo(260, 0);
    // Crânial ET caudal : le fragment s'étend des deux côtés du centre jusqu'au bord du cercle.
    const xs = poly.map((p) => p.x);
    expect(Math.min(...xs)).toBeLessThan(145);
    expect(Math.max(...xs)).toBeGreaterThan(255);
  });

  it("sans plateau : interligne par défaut reculé de 0,6 r, il suit la lame", () => {
    const o = buildOsteotomy(tploBladeCut(C, 50, null, axis), opts);
    const l = arc(o).limit!;
    expect(l).toEqual(defaultBladeLimit(arc(o)));
    expect((l.a.y + l.b.y) / 2).toBeCloseTo(200 - 30, 0);
    expect(limitFollowsBlade(arc(o))).toBe(true);
    const moved = moveBlade(o, { x: 230, y: 210 });
    expect(arc(moved).limit).toEqual(defaultBladeLimit(arc(moved)));
    const turned = setHandle(o, "blade.orient", { x: 300, y: 200 }) as Osteotomy;
    expect(arc(turned).limit).toEqual(defaultBladeLimit(arc(turned)));
    const bigger = setHandle(o, "cut.radius", { x: 200, y: 280 }) as Osteotomy;
    expect(arc(bigger).radiusPx).toBeCloseTo(80, 6);
    expect(arc(bigger).limit).toEqual(defaultBladeLimit(arc(bigger)));
  });

  it("un interligne posé sur l'articulation ne bouge plus avec la lame", () => {
    const o = blade();
    const placed = setHandle(o, "blade.limitA", { x: 120, y: 160 }) as Osteotomy;
    const placed2 = setHandle(placed, "blade.limitB", { x: 280, y: 165 }) as Osteotomy;
    const l = arc(placed2).limit!;
    expect(l).toEqual({ a: { x: 120, y: 160 }, b: { x: 280, y: 165 } });
    expect(limitFollowsBlade(arc(placed2))).toBe(false);
    expect(arc(moveBlade(placed2, { x: 210, y: 215 })).limit).toEqual(l);
    expect(orientBlade(arc(placed2), { x: 200, y: 100 }).limit).toEqual(l);
  });
});
