import {
  GENERIC_IMPLANT_CATALOG,
  IMPLANT_SHAPES,
  REQUIRED_DIMENSIONS,
} from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import {
  convexHull,
  convexPolygonsOverlap,
  GeometryError,
  implantOutline,
  implantOutlinesOverlap,
  implantToImage,
  outlineBounds,
  placeImplantOutline,
} from "./index.js";

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("implantToImage", () => {
  const base = { position: { x: 100, y: 200 }, rotationDeg: 0, flipped: false, mmPerPx: 0.5 };

  it("met à l'échelle avec la calibration (mm → px)", () => {
    const p = implantToImage({ x: 0, y: 10 }, base);
    close(p.x, 100);
    close(p.y, 220);
  });

  it("une rotation de 90° (horaire) envoie +y vers −x", () => {
    const p = implantToImage({ x: 0, y: 10 }, { ...base, rotationDeg: 90 });
    close(p.x, 80);
    close(p.y, 200);
  });

  it("le miroir inverse x avant la rotation", () => {
    const p = implantToImage({ x: 4, y: 0 }, { ...base, flipped: true });
    close(p.x, 92);
    close(p.y, 200);
  });

  it("exige une calibration", () => {
    expect(() => implantToImage({ x: 0, y: 0 }, { ...base, mmPerPx: 0 })).toThrow(GeometryError);
  });
});

describe("implantOutline", () => {
  it("plaque : longueur et largeur exactes, trous répartis", () => {
    const o = implantOutline("plate", {
      lengthMm: 60,
      widthMm: 8,
      holes: 6,
      holeDiameterMm: 3.5,
      holeSpacingMm: 9,
    });
    const b = outlineBounds({ ...o, holes: [] });
    close(b.maxY - b.minY, 60, 1e-6);
    close(b.maxX - b.minX, 8, 1e-6);
    expect(o.holes).toHaveLength(6);
    close(o.holes[1]!.center.y - o.holes[0]!.center.y, 9);
    close(o.holes[0]!.radius, 1.75);
    // Trous symétriques autour du centre.
    close(o.holes[0]!.center.y + o.holes[5]!.center.y, 0);
  });

  it("vis : la tige filetée mesure la longueur annoncée sous la tête", () => {
    const o = implantOutline("screw", { lengthMm: 20, diameterMm: 3.5, headDiameterMm: 6 });
    const shaft = outlineBounds({ polygons: [o.polygons[1]!], polylines: [], holes: [] });
    close(shaft.maxY - shaft.minY, 20, 1e-6);
    const all = outlineBounds(o);
    close(all.maxX - all.minX, 6, 1e-6);
  });

  it("cupule et tête : diamètre respecté", () => {
    const cup = outlineBounds(implantOutline("cup", { diameterMm: 24 }));
    close(cup.maxX - cup.minX, 24, 1e-6);
    close(cup.maxY, 0, 1e-6);
    const head = outlineBounds(implantOutline("head", { diameterMm: 14 }));
    close(head.maxX - head.minX, 14, 1e-2);
  });

  it("refuse une forme sans ses dimensions requises", () => {
    expect(() => implantOutline("plate", { lengthMm: 60 })).toThrow(GeometryError);
  });

  it("chaque taille du catalogue générique donne un contour fini et non vide", () => {
    for (const imp of GENERIC_IMPLANT_CATALOG.implants)
      for (const s of imp.sizes) {
        const o = implantOutline(imp.shape, s.dimensionsMm);
        expect(o.polygons.length).toBeGreaterThan(0);
        for (const pt of [...o.polygons.flat(), ...o.polylines.flat()]) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
        }
        const b = outlineBounds(o);
        expect(b.maxX - b.minX).toBeGreaterThan(0);
        expect(b.maxY - b.minY).toBeGreaterThan(0);
      }
  });

  it("placeImplantOutline convertit aussi le rayon des trous", () => {
    const o = implantOutline("plate", { lengthMm: 40, widthMm: 8, holes: 2, holeDiameterMm: 4 });
    const placed = placeImplantOutline(o, {
      position: { x: 0, y: 0 },
      rotationDeg: 30,
      flipped: false,
      mmPerPx: 0.1,
    });
    close(placed.holes[0]!.radius, 20);
  });
});

describe("collisions simples", () => {
  const plate = implantOutline("plate", { lengthMm: 40, widthMm: 8, holes: 4, holeDiameterMm: 3 });
  const at = (x: number, y: number, rotationDeg = 0) =>
    placeImplantOutline(plate, { position: { x, y }, rotationDeg, flipped: false, mmPerPx: 1 });

  it("enveloppe convexe d'un carré avec un point intérieur", () => {
    const h = convexHull([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ]);
    expect(h).toHaveLength(4);
  });

  it("deux plaques superposées se chevauchent", () => {
    expect(implantOutlinesOverlap(at(0, 0), at(3, 5))).toBe(true);
  });

  it("deux plaques côte à côte, séparées, ne se chevauchent pas", () => {
    expect(implantOutlinesOverlap(at(0, 0), at(20, 0))).toBe(false);
  });

  it("une plaque en croix sur l'autre est détectée", () => {
    expect(implantOutlinesOverlap(at(0, 0), at(0, 0, 90))).toBe(true);
  });

  it("un simple contact bord à bord n'est pas un chevauchement", () => {
    const a = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const b = a.map((p) => ({ x: p.x + 1, y: p.y }));
    expect(convexPolygonsOverlap(a, b)).toBe(false);
  });
});

describe("valeurs par défaut et cas limites", () => {
  it("chaque forme se dessine avec ses seules dimensions requises", () => {
    for (const shape of IMPLANT_SHAPES) {
      const d = Object.fromEntries(REQUIRED_DIMENSIONS[shape].map((k) => [k, 20]));
      const o = implantOutline(shape, d);
      const b = outlineBounds(o);
      expect(b.maxX - b.minX, shape).toBeGreaterThan(0);
      expect(
        o.holes.every((h) => Number.isFinite(h.center.y)),
        shape,
      ).toBe(true);
    }
  });

  it("trous par défaut (sans diamètre ni pas) et tête à un seul trou", () => {
    const plate = implantOutline("plate", { lengthMm: 50, widthMm: 10, holes: 5 });
    close(plate.holes[0]!.radius, 2);
    close(plate.holes[1]!.center.y - plate.holes[0]!.center.y, 8);
    const t = implantOutline("tploPlate", {
      lengthMm: 60,
      widthMm: 8,
      headWidthMm: 20,
      headLengthMm: 15,
      headHoles: 1,
      holes: 3,
    });
    expect(t.holes).toHaveLength(4);
    close(t.holes[0]!.center.x, 0);
    const n = implantOutline("nail", { lengthMm: 120, diameterMm: 8, holes: 3 });
    expect(n.holes).toHaveLength(3);
  });

  it("contour vide, enveloppe dégénérée, polygones vides", () => {
    expect(outlineBounds({ polygons: [], polylines: [], holes: [] })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
    });
    expect(convexHull([{ x: 1, y: 1 }])).toHaveLength(1);
    expect(convexPolygonsOverlap([], [{ x: 0, y: 0 }])).toBe(false);
    // Arête de longueur nulle (sommets répétés) : ignorée sans fausse séparation.
    const sq = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
    ];
    expect(convexPolygonsOverlap(sq, sq.slice(1))).toBe(true);
  });
});
