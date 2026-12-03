import { applyToPoint, fragmentMatrix } from "@orthoplan/core";
import { describe, expect, it } from "vitest";
import { handlesOf, setHandle, translateObject } from "./geometry-handles";
import {
  arcCutFrom3Points,
  buildOsteotomy,
  displayedPivot,
  isMoved,
  movePivot,
  rotateHandlePoint,
  type Osteotomy,
} from "./osteotomy";

const make = (): Osteotomy =>
  buildOsteotomy(
    {
      kind: "polygon",
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
    },
    { id: "o", layerId: "L", now: "2026-01-01T00:00:00.000Z", imageW: 500, imageH: 500 },
  );

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
};

describe("ostéotomie (interface)", () => {
  it("pivot par défaut au centre du polygone, fragment non déplacé", () => {
    const o = make();
    expect(o.transform.pivot).toEqual({ x: 50, y: 50 });
    expect(isMoved(o.transform)).toBe(false);
  });

  it("déplacer l'objet déplace le fragment, pas la coupe", () => {
    const o = translateObject(make(), { x: 10, y: 5 }) as Osteotomy;
    expect(o.cut).toEqual(make().cut);
    expect(o.transform.translation).toEqual({ x: 10, y: 5 });
    expect(isMoved(o.transform)).toBe(true);
  });

  it("poignée de rotation : 90° quand elle est à droite du pivot", () => {
    const o = make();
    const r = setHandle(o, "rotate", { x: 80, y: 50 }) as Osteotomy;
    expect(r.transform.rotationDeg).toBeCloseTo(90, 9);
    // La poignée revient exactement sur la direction demandée.
    const h = rotateHandlePoint(r);
    expect(h.x).toBeGreaterThan(50);
    expect(h.y).toBeCloseTo(50, 9);
  });

  it("déplacer le pivot ne bouge pas le fragment", () => {
    let o = make();
    o = { ...o, transform: { ...o.transform, rotationDeg: 30, translation: { x: 12, y: -7 } } };
    const before = fragmentMatrix(o.transform);
    const t2 = movePivot(o.transform, { x: 200, y: 140 });
    near(displayedPivot(t2), { x: 200, y: 140 });
    const after = fragmentMatrix(t2);
    for (const p of [
      { x: 0, y: 0 },
      { x: 100, y: 37 },
    ])
      near(applyToPoint(after, p), applyToPoint(before, p));
  });

  it("poignées : coupe, pivot, rotation", () => {
    expect(handlesOf(make()).map((h) => h.key)).toEqual([
      "cut.points.0",
      "cut.points.1",
      "cut.points.2",
      "cut.points.3",
      "pivot",
      "rotate",
    ]);
  });

  it("arc par trois points : parcours horaire passant par le point milieu", () => {
    // Points sur le cercle de centre (0,0), rayon 10 : 0°, 90°, 180° (sens horaire à l'écran).
    const cut = arcCutFrom3Points({ x: 10, y: 0 }, { x: 0, y: 10 }, { x: -10, y: 0 });
    expect(cut.radiusPx).toBeCloseTo(10, 9);
    expect(cut.startDeg).toBeCloseTo(0, 9);
    expect(cut.endDeg).toBeCloseTo(180, 9);
    const rev = arcCutFrom3Points({ x: -10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 0 });
    expect(rev.startDeg).toBeCloseTo(0, 9);
    expect(rev.endDeg).toBeCloseTo(180, 9);
  });
});
