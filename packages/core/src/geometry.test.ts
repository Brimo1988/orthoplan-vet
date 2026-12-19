import { describe, expect, it } from "vitest";
import {
  orientTploLandmarks,
  GeometryError,
  IDENTITY,
  add,
  angleBetweenVectorsDeg,
  applyFragmentTransform,
  applyToPoint,
  calibrateLine,
  calibrateSphere,
  circleFrom3Points,
  compose,
  composeAll,
  cora,
  direction,
  distanceMm,
  fitCircle,
  fragmentMatrix,
  invert,
  midpoint,
  mmToPx,
  normalizeDeg180,
  planTploRotation,
  polygonAreaMm2,
  polygonPerimeterPx,
  pxToMm,
  rotationAbout,
  rotationArcMm,
  rotationChordMm,
  rotationDegOf,
  scale,
  segmentIntersection,
  signedAngleDeg,
  signedPolygonAreaPx2,
  tibialPlateauAngleDeg,
  translation,
  unit,
  type Affine,
  type Point,
} from "./index.js";

const P = (x: number, y: number): Point => ({ x, y });
const close = (a: number, b: number, tol = 1e-9) =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
const closeP = (p: Point, q: Point, tol = 1e-9) => {
  close(p.x, q.x, tol);
  close(p.y, q.y, tol);
};
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    expect(e).toBeInstanceOf(GeometryError);
    return (e as GeometryError).code;
  }
  throw new Error("aucune erreur levée");
};

/** Générateur pseudo-aléatoire déterministe (mulberry32) pour les tests de propriétés. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("vecteurs", () => {
  it("normalise les angles dans ]-180, 180]", () => {
    expect(normalizeDeg180(180)).toBe(180);
    expect(normalizeDeg180(-180)).toBe(180);
    expect(normalizeDeg180(190)).toBe(-170);
    expect(normalizeDeg180(-190)).toBe(170);
    expect(normalizeDeg180(720 + 45)).toBe(45);
  });
  it("refuse les vecteurs et droites nuls", () => {
    expect(code(() => unit(P(0, 0)))).toBe("DEGENERATE");
    expect(code(() => direction([P(1, 1), P(1, 1)]))).toBe("DEGENERATE");
    expect(code(() => signedAngleDeg(P(0, 0), P(1, 0)))).toBe("DEGENERATE");
  });
  it("opérations de base", () => {
    closeP(midpoint(P(0, 0), P(10, 4)), P(5, 2));
    closeP(add(P(1, 2), scale(P(1, 1), 3)), P(4, 5));
    close(angleBetweenVectorsDeg(P(1, 0), P(0, -3)), 90);
  });
});

describe("calibration et conversions", () => {
  it("convertit dans les deux sens", () => {
    const cal = calibrateLine(P(0, 0), P(0, 250), 25);
    expect(cal.method).toBe("line");
    close(pxToMm(123, cal.mmPerPx), 12.3);
    close(mmToPx(12.3, cal.mmPerPx), 123);
  });
  it("refuse un facteur invalide", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(code(() => pxToMm(1, bad))).toBe("INVALID_INPUT");
      expect(code(() => mmToPx(1, bad))).toBe("INVALID_INPUT");
    }
    expect(code(() => polygonAreaMm2([P(0, 0), P(1, 0), P(0, 1)], 0))).toBe("INVALID_INPUT");
    expect(code(() => distanceMm(P(0, 0), P(1, 0), -2))).toBe("INVALID_INPUT");
  });
  it("bille : diamètre et résidu", () => {
    const cal = calibrateSphere([P(110, 100), P(100, 110), P(90, 100), P(100, 90)], 2);
    expect(cal.method).toBe("sphere");
    close(cal.mmPerPx, 0.1);
    close(cal.rmsResidualPx, 0);
    close(distanceMm(cal.a, cal.b, cal.mmPerPx), 2);
    expect(code(() => calibrateSphere([P(1, 0), P(0, 1), P(-1, 0)], 0))).toBe("INVALID_INPUT");
  });
  it("précision contractuelle : erreur < 0,1 mm sur 200 mm pour une calibration exacte", () => {
    const r = rng(7);
    for (let k = 0; k < 200; k++) {
      const a = P(r() * 3000, r() * 3000);
      const ang = r() * 2 * Math.PI;
      const mmPerPx = 0.05 + r() * 0.2;
      const cal = calibrateLine(
        a,
        add(a, P((25 / mmPerPx) * Math.cos(ang), (25 / mmPerPx) * Math.sin(ang))),
        25,
      );
      const b = add(a, P((200 / mmPerPx) * Math.cos(ang + 1), (200 / mmPerPx) * Math.sin(ang + 1)));
      expect(Math.abs(distanceMm(a, b, cal.mmPerPx) - 200)).toBeLessThan(1e-6);
    }
  });
});

describe("aires et périmètres", () => {
  it("aire signée selon le sens de parcours", () => {
    const sq = [P(0, 0), P(10, 0), P(10, 10), P(0, 10)];
    close(signedPolygonAreaPx2(sq), 100); // horaire à l'écran (y vers le bas)
    close(signedPolygonAreaPx2([...sq].reverse()), -100);
    close(polygonPerimeterPx(sq), 40);
    expect(code(() => polygonPerimeterPx([P(0, 0), P(1, 1)]))).toBe("INVALID_INPUT");
  });
});

describe("cercles", () => {
  it("3 points confondus", () => {
    expect(code(() => circleFrom3Points(P(1, 1), P(1, 1), P(2, 2)))).toBe("DEGENERATE");
  });
  it("tous les points confondus", () => {
    expect(code(() => fitCircle([P(3, 3), P(3, 3), P(3, 3)]))).toBe("DEGENERATE");
  });
  it("supporte un point situé au centre", () => {
    const fit = fitCircle([P(10, 0), P(0, 10), P(-10, 0), P(0, -10), P(0, 0)]);
    close(fit.center.x, 0, 1e-6);
    close(fit.center.y, 0, 1e-6);
    expect(fit.rmsResidualPx).toBeGreaterThan(0);
  });
  it("retrouve le cercle à ±0,1 px malgré un bruit de ±1 px sur un arc de 90°", () => {
    const r = rng(42);
    const pts = Array.from({ length: 40 }, (_, k) => {
      const a = (Math.PI / 2) * (k / 39);
      const rad = 150 + (r() - 0.5) * 2;
      return P(800 + rad * Math.cos(a), 600 + rad * Math.sin(a));
    });
    const fit = fitCircle(pts);
    expect(Math.abs(fit.radiusPx - 150)).toBeLessThan(1);
    expect(fit.rmsResidualPx).toBeLessThan(1);
  });
});

describe("intersections", () => {
  it("segments sécants, non sécants et parallèles", () => {
    closeP(segmentIntersection([P(0, 0), P(10, 10)], [P(0, 10), P(10, 0)])!, P(5, 5));
    expect(segmentIntersection([P(0, 0), P(1, 0)], [P(5, 5), P(5, 6)])).toBeNull();
    expect(segmentIntersection([P(0, 0), P(1, 0)], [P(0, 1), P(1, 1)])).toBeNull();
    closeP(segmentIntersection([P(0, 0), P(10, 0)], [P(10, 0), P(10, 5)])!, P(10, 0)); // extrémité
  });
});

describe("transformations affines", () => {
  const sample = (r: () => number): Affine =>
    composeAll(
      rotationAbout(P(r() * 2000, r() * 2000), (r() - 0.5) * 720),
      translation(P((r() - 0.5) * 500, (r() - 0.5) * 500)),
    );

  it("rotations exactes aux multiples de 90°", () => {
    expect(rotationAbout(P(0, 0), 90)).toEqual({ a: 0, b: 1, c: -1, d: 0, e: 0, f: 0 });
    expect(applyToPoint(rotationAbout(P(0, 0), -90), P(1, 0))).toEqual(P(0, -1));
    expect(applyToPoint(rotationAbout(P(0, 0), 360), P(3, 4))).toEqual(P(3, 4));
  });
  it("inverse ∘ transformation = identité (500 tirages)", () => {
    const r = rng(1);
    for (let k = 0; k < 500; k++) {
      const m = sample(r);
      const p = P(r() * 3000, r() * 3000);
      closeP(applyToPoint(invert(m), applyToPoint(m, p)), p, 1e-7);
      const id = compose(m, invert(m));
      for (const key of ["a", "b", "c", "d", "e", "f"] as const)
        close(id[key], IDENTITY[key], 1e-9);
    }
  });
  it("composition associative et ordre respecté", () => {
    const r = rng(2);
    const [m1, m2, m3] = [sample(r), sample(r), sample(r)];
    const p = P(123, 456);
    closeP(
      applyToPoint(composeAll(m1, m2, m3), p),
      applyToPoint(m3, applyToPoint(m2, applyToPoint(m1, p))),
      1e-7,
    );
    // rotation puis translation ≠ translation puis rotation
    const rt = compose(rotationAbout(P(0, 0), 90), translation(P(10, 0)));
    const tr = compose(translation(P(10, 0)), rotationAbout(P(0, 0), 90));
    closeP(applyToPoint(rt, P(1, 0)), P(10, 1));
    closeP(applyToPoint(tr, P(1, 0)), P(0, 11));
  });
  it("conserve les distances et extrait l'angle de rotation", () => {
    const t = { pivot: P(500, 400), rotationDeg: 33.3, translation: P(-20, 7) };
    const m = fragmentMatrix(t);
    close(rotationDegOf(m), 33.3);
    close(rotationDegOf(rotationAbout(P(0, 0), 180)), 180);
    close(rotationDegOf(rotationAbout(P(0, 0), -180)), 180);
    const a = applyFragmentTransform(t, P(0, 0));
    const b = applyFragmentTransform(t, P(300, 400));
    close(Math.hypot(b.x - a.x, b.y - a.y), 500);
  });
  it("refuse une matrice non inversible", () => {
    expect(code(() => invert({ a: 1, b: 2, c: 2, d: 4, e: 0, f: 0 }))).toBe("DEGENERATE");
  });
});

describe("CORA", () => {
  it("bissectrice transverse perpendiculaire à la bissectrice longitudinale", () => {
    const r = cora([P(100, 0), P(100, 100)], [P(100, 150), P(150, 200)])!;
    const u = P(0, 1);
    const v = unit(P(1, 1));
    const longi = unit(add(u, v));
    close(r.transverseBisector.x * longi.x + r.transverseBisector.y * longi.y, 0);
    close(Math.hypot(r.transverseBisector.x, r.transverseBisector.y), 1);
  });
  it("angulation orientée : signe opposé pour la déformation miroir", () => {
    const a = cora([P(0, 0), P(0, 100)], [P(0, 100), P(30, 200)])!;
    const b = cora([P(0, 0), P(0, 100)], [P(0, 100), P(-30, 200)])!;
    close(a.signedAngulationDeg, -b.signedAngulationDeg);
    close(a.angulationDeg, b.angulationDeg);
  });
});

describe("TPA et TPLO", () => {
  const axis = [P(0, 0), P(0, 1000)] as const;
  const plateauFor = (tpa: number) =>
    [P(-50, 0), P(50, 100 * Math.tan((tpa * Math.PI) / 180))] as const;

  it("cible par défaut de 5° et pas de corde sans rayon de lame", () => {
    const plan = planTploRotation({
      tibialPlateau: plateauFor(24),
      mechanicalAxis: axis,
      osteotomyCenter: P(0, 20),
    });
    expect(plan.targetTpaDeg).toBe(5);
    close(plan.correctionDeg, 19);
    expect(plan.chordMm).toBeNull();
    expect(plan.arcMm).toBeNull();
    expect(plan.transform.translation).toEqual(P(0, 0));
    expect(plan.transform.rotationDeg).toBe(plan.rotationDeg);
  });
  it("aucune rotation si le TPA est déjà à la cible", () => {
    const plan = planTploRotation({
      tibialPlateau: plateauFor(5),
      mechanicalAxis: axis,
      osteotomyCenter: P(0, 20),
      targetTpaDeg: 5,
    });
    close(plan.correctionDeg, 0, 1e-9);
    close(plan.rotationDeg, 0, 1e-9);
  });
  it("ostéotomie centrée sur l'éminence : TPA prédit = cible", () => {
    const plan = planTploRotation({
      tibialPlateau: plateauFor(30),
      mechanicalAxis: axis,
      osteotomyCenter: axis[0],
      bladeRadiusMm: 24,
    });
    close(plan.predictedTpaDeg, 5, 1e-9);
  });
  it("atteint la cible à ±0,1° sur 300 configurations aléatoires", () => {
    const r = rng(9);
    for (let k = 0; k < 300; k++) {
      const tpa = 15 + r() * 25;
      const target = r() * 8;
      const turn = r() * 360;
      const mirror = r() < 0.5 ? -1 : 1;
      const o = P(1000, 800);
      const place = (p: Point) =>
        applyToPoint(rotationAbout(o, turn), add(o, P(mirror * p.x, p.y)));
      const pl = plateauFor(tpa);
      const plan = planTploRotation({
        tibialPlateau: [place(pl[0]), place(pl[1])],
        mechanicalAxis: [place(axis[0]), place(axis[1])],
        osteotomyCenter: place(P(r() * 20 - 10, 20 + r() * 20)),
        targetTpaDeg: target,
        bladeRadiusMm: 18 + r() * 12,
      });
      expect(Math.abs(plan.tpaDeg - tpa)).toBeLessThan(0.1);
      expect(Math.abs(plan.resultingTpaDeg - target)).toBeLessThan(0.1);
      expect(Math.abs(Math.abs(plan.rotationDeg) - (tpa - target))).toBeLessThan(1e-9);
    }
  });
  it("compense l'éminence : TPA postopératoire = cible même centre décentré", () => {
    const r = rng(21);
    for (let k = 0; k < 200; k++) {
      const tpa = 15 + r() * 25;
      const target = r() * 8;
      const pl = plateauFor(tpa);
      const center = P(r() * 60 - 30, r() * 80 - 20);
      const plan = planTploRotation({
        tibialPlateau: pl,
        mechanicalAxis: axis,
        osteotomyCenter: center,
        targetTpaDeg: target,
        compensateEminence: true,
      });
      expect(plan.eminenceCompensated).toBe(true);
      expect(Math.abs(plan.predictedTpaDeg - target)).toBeLessThan(1e-6);
      expect(plan.transform.rotationDeg).toBe(plan.rotationDeg);
    }
  });
  it("sans compensation : rotation classique et TPA prévu décalé si décentré", () => {
    const plan = planTploRotation({
      tibialPlateau: plateauFor(25),
      mechanicalAxis: axis,
      osteotomyCenter: P(0, 150),
      targetTpaDeg: 5,
    });
    expect(plan.eminenceCompensated).toBe(false);
    close(Math.abs(plan.rotationDeg), 20, 1e-9);
    expect(plan.classicRotationDeg).toBe(plan.rotationDeg);
    expect(Math.abs(plan.predictedTpaDeg - 5)).toBeGreaterThan(1);
    const comp = planTploRotation({
      tibialPlateau: plateauFor(25),
      mechanicalAxis: axis,
      osteotomyCenter: P(0, 150),
      targetTpaDeg: 5,
      compensateEminence: true,
    });
    close(comp.predictedTpaDeg, 5, 1e-6);
    close(comp.classicRotationDeg, plan.rotationDeg, 1e-9);
  });
  it("valide ses entrées", () => {
    const base = { tibialPlateau: plateauFor(25), mechanicalAxis: axis, osteotomyCenter: P(0, 20) };
    expect(code(() => planTploRotation({ ...base, targetTpaDeg: 95 }))).toBe("INVALID_INPUT");
    expect(code(() => planTploRotation({ ...base, targetTpaDeg: Number.NaN }))).toBe(
      "INVALID_INPUT",
    );
    expect(code(() => rotationChordMm(10, 0))).toBe("INVALID_INPUT");
    expect(code(() => rotationArcMm(10, -3))).toBe("INVALID_INPUT");
    expect(code(() => tibialPlateauAngleDeg([P(0, 0), P(0, 0)], axis))).toBe("DEGENERATE");
    close(rotationArcMm(-180, 10), 10 * Math.PI);
  });
});

describe("orientTploLandmarks", () => {
  it("remet plateau [crânial, caudal] et axe [proximal, distal] quel que soit l'ordre", () => {
    const P = (x: number, y: number) => ({ x, y });
    const cranial = P(0, 0);
    const caudal = P(-10, 5); // plus distal (y vers le bas)
    const eminence = P(-4, 1);
    const talus = P(-4, 100);
    for (const plateau of [
      [cranial, caudal],
      [caudal, cranial],
    ] as const) {
      for (const axis of [
        [eminence, talus],
        [talus, eminence],
      ] as const) {
        const o = orientTploLandmarks(plateau, axis);
        expect(o.tibialPlateau).toEqual([cranial, caudal]);
        expect(o.mechanicalAxis).toEqual([eminence, talus]);
      }
    }
  });
});
