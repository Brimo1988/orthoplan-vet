import { describe, expect, it } from "vitest";
import {
  applyFragmentTransform,
  bearingDeg,
  GeometryError,
  arcSweepDeg,
  clipPolygonByLine,
  fragmentPolygon,
  limitedBladeArc,
  lineSide,
  pickSize,
  planAngularCorrection,
  planCcwo,
  planThr,
  planTta,
  pointInPolygon,
  polygonAreaPx2,
  rigidAlign,
  signedAngleDeg,
} from "./index.js";

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("ostéotomie : contours", () => {
  it("lineSide : à gauche à l'écran d'une droite vers la droite = au-dessus", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 10, y: 0 };
    expect(lineSide(a, b, { x: 5, y: -1 })).toBe("left");
    expect(lineSide(a, b, { x: 5, y: 1 })).toBe("right");
    expect(lineSide(a, b, { x: 5, y: 0 })).toBe("on");
  });

  it("pointInPolygon sur un carré", () => {
    const sq = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(pointInPolygon({ x: 5, y: 5 }, sq)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 5 }, sq)).toBe(false);
  });

  it("coupe linéaire : moitié de l'image du côté conservé", () => {
    const poly = fragmentPolygon(
      { kind: "line", a: { x: 0, y: 50 }, b: { x: 100, y: 50 }, keepSide: "left" },
      100,
      100,
    );
    close(polygonAreaPx2(poly), 5000);
    expect(poly.every((p) => p.y <= 50 + 1e-9)).toBe(true);
    const right = clipPolygonByLine(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      { x: 0, y: 50 },
      { x: 100, y: 50 },
      "right",
    );
    expect(right.every((p) => p.y >= 50 - 1e-9)).toBe(true);
  });

  it("coupe en arc : segment circulaire, demi-disque pour 180°", () => {
    expect(arcSweepDeg(170, -170)).toBe(20);
    expect(arcSweepDeg(0, 0)).toBe(360);
    const poly = fragmentPolygon(
      { kind: "arc", center: { x: 0, y: 0 }, radiusPx: 10, startDeg: 0, endDeg: 180 },
      100,
      100,
      720,
    );
    close(polygonAreaPx2(poly), (Math.PI * 100) / 2, 0.05);
  });

  it("polygone : au moins 3 points", () => {
    expect(() =>
      fragmentPolygon(
        {
          kind: "polygon",
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
        },
        10,
        10,
      ),
    ).toThrow();
  });

  it("rigidAlign amène les deux repères sur la cible", () => {
    const src = [
      { x: 10, y: 10 },
      { x: 20, y: 10 },
    ] as const;
    const dst = [
      { x: 50, y: 60 },
      { x: 50, y: 80 },
    ] as const;
    const t = rigidAlign(src, dst);
    close(t.rotationDeg, 90);
    const p0 = applyFragmentTransform(t, src[0]);
    const p1 = applyFragmentTransform(t, src[1]);
    close(p0.x, 50);
    close(p0.y, 60);
    close(p1.x, 50);
    close(p1.y, 70); // longueur conservée, direction de la cible
  });

  it("pickSize", () => {
    expect(pickSize([3, 6, 9, 12], 7)).toBe(6);
    expect(pickSize([3, 6, 9, 12], 7, "up")).toBe(9);
    expect(pickSize([3, 6, 9, 12], 13, "up")).toBeNull();
    expect(pickSize([], 4)).toBeNull();
  });
});

describe("CCWO", () => {
  it("coin = TPA − cible, base = 2·h·tan(θ/2)", () => {
    // Axe vertical, plateau incliné de 25° (caudal plus distal).
    const t = (25 * Math.PI) / 180;
    const plan = planCcwo({
      tibialPlateau: [
        { x: 0, y: 0 },
        { x: -Math.cos(t) * 100, y: Math.sin(t) * 100 },
      ],
      mechanicalAxis: [
        { x: 0, y: 0 },
        { x: 0, y: 300 },
      ],
      targetTpaDeg: 5,
      cutLengthMm: 30,
    });
    close(plan.tpaDeg, 25);
    close(plan.wedgeAngleDeg, 20);
    close(plan.wedgeBaseMm!, 2 * 30 * Math.tan((10 * Math.PI) / 180));
  });
});

describe("TTA", () => {
  it("avancement qui rend le ligament perpendiculaire au plateau", () => {
    // Plateau horizontal, axe tibial vertical, tubérosité à droite (crâniale) de l'axe.
    const plan = planTta({
      tibialPlateau: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      tibialAxis: [
        { x: 50, y: 0 },
        { x: 50, y: 400 },
      ],
      patella: { x: 120, y: -80 },
      tuberosity: { x: 100, y: 60 },
      mmPerPx: 0.1,
      cageSizesMm: [3, 6, 9, 12],
    });
    // Le ligament doit devenir vertical : il faut avancer de 20 px vers la droite.
    close(plan.advancementPx, 20);
    close(plan.advancementMm, 2);
    expect(plan.cageSizeMm).toBe(3);
    const moved = applyFragmentTransform(plan.transform, { x: 100, y: 60 });
    close(moved.x, 120);
    close(moved.y, 60);
    expect(plan.tendonPlateauAngleDeg).toBeLessThan(90);
  });

  it("aucun avancement si le ligament est déjà perpendiculaire", () => {
    const plan = planTta({
      tibialPlateau: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      tibialAxis: [
        { x: 50, y: 0 },
        { x: 50, y: 400 },
      ],
      patella: { x: 100, y: -80 },
      tuberosity: { x: 100, y: 60 },
      mmPerPx: 0.1,
    });
    close(plan.advancementMm, 0);
    expect(plan.cageSizeMm).toBeNull();
    close(plan.tendonPlateauAngleDeg, 90);
  });
});

describe("PTH", () => {
  it("diamètre, cupule la plus proche, ouverture et décalage", () => {
    const plan = planThr({
      acetabulum: { center: { x: 100, y: 100 }, radiusPx: 120 },
      mmPerPx: 0.1,
      cupSizesMm: [20, 22, 24, 26],
      cupFace: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
      pelvicReference: [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ],
      nativeHeadCenter: { x: 130, y: 140 },
    });
    close(plan.acetabulumDiameterMm, 24);
    expect(plan.cupSizeMm).toBe(24);
    close(plan.lateralOpeningDeg!, 45);
    close(plan.centerOffsetMm!, 5);
  });
});

describe("déformation angulaire", () => {
  it("rotation autour du CORA qui réaligne l'axe distal", () => {
    const proximal = [
      { x: 0, y: 0 },
      { x: 0, y: 100 },
    ] as const;
    const distal = [
      { x: 0, y: 100 },
      { x: 50, y: 200 },
    ] as const;
    const plan = planAngularCorrection({ proximalAxis: proximal, distalAxis: distal })!;
    close(plan.cora.point.x, 0);
    close(plan.cora.point.y, 100);
    close(plan.secondaryTranslationPx, 0);
    const end = applyFragmentTransform(plan.transform, distal[1]);
    close(signedAngleDeg({ x: 0, y: 1 }, { x: end.x - 0, y: end.y - 100 }), 0, 1e-9);
  });

  it("translation secondaire si la charnière est hors du CORA", () => {
    const plan = planAngularCorrection({
      proximalAxis: [
        { x: 0, y: 0 },
        { x: 0, y: 100 },
      ],
      distalAxis: [
        { x: 0, y: 100 },
        { x: 100, y: 200 },
      ],
      hinge: { x: 0, y: 50 },
    })!;
    expect(plan.secondaryTranslationPx).toBeGreaterThan(0);
  });

  it("axes parallèles : pas de correction angulaire", () => {
    expect(
      planAngularCorrection({
        proximalAxis: [
          { x: 0, y: 0 },
          { x: 0, y: 100 },
        ],
        distalAxis: [
          { x: 10, y: 100 },
          { x: 10, y: 200 },
        ],
      }),
    ).toBeNull();
  });
});

describe("validation des entrées", () => {
  const p0 = { x: 0, y: 0 };
  it("rejette les géométries dégénérées", () => {
    expect(() => fragmentPolygon({ kind: "line", a: p0, b: p0, keepSide: "left" }, 10, 10)).toThrow(
      GeometryError,
    );
    expect(() =>
      fragmentPolygon(
        {
          kind: "polygon",
          points: [p0, { x: 1, y: 0 }],
        },
        10,
        10,
      ),
    ).toThrow(GeometryError);
    expect(() =>
      fragmentPolygon({ kind: "arc", center: p0, radiusPx: 0, startDeg: 0, endDeg: 90 }, 10, 10),
    ).toThrow(GeometryError);
    expect(() => rigidAlign([p0, p0], [p0, { x: 1, y: 0 }])).toThrow(GeometryError);
    expect(() =>
      planCcwo({
        tibialPlateau: [p0, { x: -10, y: 3 }],
        mechanicalAxis: [p0, { x: 0, y: 100 }],
        cutLengthMm: 0,
      }),
    ).toThrow(GeometryError);
    expect(() =>
      planTta({
        tibialPlateau: [p0, { x: 100, y: 0 }],
        tibialAxis: [
          { x: 50, y: 0 },
          { x: 50, y: 400 },
        ],
        patella: { x: 100, y: 60 },
        tuberosity: { x: 100, y: 60 },
        mmPerPx: 0.1,
      }),
    ).toThrow(GeometryError);
  });
  it("bearingDeg : convention horaire", () => {
    expect(bearingDeg(p0, { x: 0, y: 10 })).toBeCloseTo(90, 9);
  });
});

describe("ostéotomie : arc limité par l'interligne (D61)", () => {
  const center = { x: 100, y: 100 };
  // Demi-cercle sous le centre (arc distal), rayon 40.
  const base = { kind: "arc" as const, center, radiusPx: 40, startDeg: 0, endDeg: 180 };

  it("prend le tibia jusqu'à l'interligne, rien au-delà", () => {
    const limit = { a: { x: 40, y: 80 }, b: { x: 160, y: 90 } };
    const poly = fragmentPolygon({ ...base, limit }, 300, 300);
    for (const p of poly) expect(lineSide(limit.a, limit.b, p)).not.toBe("left");
    const ys = poly.map((p) => p.y);
    expect(Math.min(...ys)).toBeLessThan(95);
    expect(Math.max(...ys)).toBeCloseTo(140, 1);
  });

  it("coupe l'arc quand l'interligne le traverse (cercle qui déborde sur le fémur)", () => {
    const limit = { a: { x: 40, y: 120 }, b: { x: 160, y: 120 } };
    const poly = fragmentPolygon({ ...base, limit }, 300, 300);
    for (const p of poly) expect(p.y).toBeGreaterThanOrEqual(120 - 1e-9);
  });

  it("prend la tête du tibia des deux côtés du centre (crânial et caudal)", () => {
    // Interligne passant par le centre, incliné : demi-disque complet côté arc.
    const limit = { a: { x: 40, y: 85 }, b: { x: 160, y: 115 } };
    const span = limitedBladeArc({ ...base, limit })!;
    expect(span.sweepDeg).toBeCloseTo(180, 6);
    const poly = fragmentPolygon({ ...base, limit }, 300, 300);
    const xs = poly.map((p) => p.x);
    expect(Math.min(...xs)).toBeLessThan(62);
    expect(Math.max(...xs)).toBeGreaterThan(138);
  });

  it("cas limites : interligne nul, hors du cercle, ou sur le milieu de l'arc", () => {
    expect(limitedBladeArc({ ...base, limit: { a: center, b: center } })).toBeNull();
    expect(limitedBladeArc(base)).toBeNull();
    const far = limitedBladeArc({ ...base, limit: { a: { x: 0, y: 10 }, b: { x: 300, y: 10 } } });
    expect(far).toEqual({ startDeg: 0, sweepDeg: 360 });
    const onMid = { a: { x: 0, y: 140 }, b: { x: 300, y: 140 } };
    expect(limitedBladeArc({ ...base, limit: onMid })).toBeNull();
    expect(limitedBladeArc({ ...base, radiusPx: 0, limit: onMid })).toBeNull();
  });
});
