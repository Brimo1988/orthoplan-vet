import { applyFragmentTransform, fragmentPolygon, tibialPlateauAngleDeg } from "@orthoplan/core";
import { Plan } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { setHandle } from "./geometry-handles";
import { bladeCut, buildOsteotomy, isOsteotomy } from "./osteotomy";
import { replaceObject } from "./plan-ops";
import { addObject, createPlan, findObject, prepareForSave, setCalibration } from "./plan-ops";
import {
  bladeTpaAfter,
  bladeTpaPlan,
  computeWizard,
  isComplete,
  maxBladeRadiusPx,
  placeTploCenter,
  readWizard,
  setBladeRadius,
  syncBladeFromCut,
  WIZARDS,
  writeWizard,
  type ApplyContext,
} from "./wizards";

let n = 0;
const ctx = (plan: Plan): ApplyContext => ({
  newId: () => `id-${++n}`,
  now: "2026-01-01T00:00:00.000Z",
  osteotomyLayerId: plan.layers[1]!.id,
  implantLayerId: plan.layers[2]!.id,
});

const base = () =>
  createPlan(
    {
      id: "r",
      caseId: "c",
      widthPx: 1000,
      heightPx: 1000,
      view: "ML",
      laterality: "left",
    },
    { appVersion: "test", layerNames: ["M", "O", "I"], now: "2026-01-01T00:00:00.000Z" },
  );

const deg = (d: number) => (d * Math.PI) / 180;

describe("assistant TPLO", () => {
  it("saisie, calcul et application : le plateau tourné atteint la cible", () => {
    let plan = base();
    const t = deg(24);
    const cranial = { x: 500, y: 300 };
    const caudal = { x: 500 - Math.cos(t) * 100, y: 300 + Math.sin(t) * 100 };
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [cranial, caudal],
        axis: [
          { x: 480, y: 310 },
          { x: 480, y: 900 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 24 },
    });
    expect(computeWizard("tplo", plan)).toBeNull(); // centre manquant
    plan = placeTploCenter(plan, { x: 470, y: 340 }, ctx(plan));
    const input = readWizard(plan, "tplo");
    expect(input.points.center).toEqual([{ x: 470, y: 340 }]);
    expect(isComplete(WIZARDS.tplo, input)).toBe(true);

    const r = computeWizard("tplo", plan)!;
    expect(r.rows.find((x) => x.key === "tpa")!.value).toBeCloseTo(24, 9);
    expect(r.warnings).toContain("noCalibrationChord");

    const applied = r.apply!(plan, ctx(plan)).plan;
    const o = findObject(applied, readWizard(applied, "tplo").objectId!);
    expect(isOsteotomy(o)).toBe(true);
    if (!isOsteotomy(o)) return;
    const moved = [cranial, caudal].map((p) => applyFragmentTransform(o.transform, p)) as [
      typeof cranial,
      typeof caudal,
    ];
    // TPA mesuré comme sur la radio postopératoire : l'éminence a tourné avec le fragment.
    const eminence = applyFragmentTransform(o.transform, { x: 480, y: 310 });
    expect(tibialPlateauAngleDeg(moved, [eminence, { x: 480, y: 900 }])).toBeCloseTo(5, 6);
    expect(r.rows.find((x) => x.key === "predictedTpa")!.value).toBeCloseTo(5, 6);
    expect(r.warnings).not.toContain("tploOffCenter");
    // Le plan reste valide pour l'enregistrement.
    expect(() => Plan.parse(prepareForSave(applied))).not.toThrow();
    // Une seconde application réutilise la même ostéotomie.
    const again = computeWizard("tplo", applied)!.apply!(applied, ctx(applied)).plan;
    expect(again.objects.filter((x) => x.type === "osteotomy")).toHaveLength(1);
  });

  it("l'ordre des touchers ne change rien : le plateau s'aplatit toujours", () => {
    const t = deg(24);
    const cranial = { x: 500, y: 300 };
    const caudal = { x: 500 - Math.cos(t) * 100, y: 300 + Math.sin(t) * 100 };
    const eminence = { x: 480, y: 310 };
    const talus = { x: 480, y: 900 };
    const results = [
      [
        [cranial, caudal],
        [eminence, talus],
      ],
      [
        [caudal, cranial],
        [eminence, talus],
      ],
      [
        [cranial, caudal],
        [talus, eminence],
      ],
      [
        [caudal, cranial],
        [talus, eminence],
      ],
    ].map(([plateau, axis]) => {
      let plan = writeWizard(base(), "tplo", {
        points: { plateau: plateau!, axis: axis! },
        params: { targetTpa: 5, bladeRadius: 24 },
      });
      plan = placeTploCenter(plan, { x: 470, y: 340 }, ctx(plan));
      const r = computeWizard("tplo", plan)!;
      const o = findObject(r.apply!(plan, ctx(plan)).plan, readWizard(plan, "tplo").objectId!);
      if (!isOsteotomy(o)) throw new Error("ostéotomie attendue");
      return { r, o };
    });
    for (const { r, o } of results) {
      expect(r.rows.find((x) => x.key === "tpa")!.value).toBeCloseTo(24, 9);
      expect(r.rows.find((x) => x.key === "predictedTpa")!.value).toBeCloseTo(5, 6);
      expect(r.warnings).not.toContain("tploOffCenter");
      expect(o.transform.rotationDeg).toBeCloseTo(results[0]!.o.transform.rotationDeg, 9);
      // Le point caudal remonte par rapport au point crânial (le fragment tourne vers le bas en
      // avant, jamais vers le haut) : la pente diminue.
      const [c, k] = [cranial, caudal].map((p) => applyFragmentTransform(o.transform, p));
      expect(k!.y - c!.y).toBeLessThan(caudal.y - cranial.y);
      expect(k!.y - c!.y).toBeGreaterThan(0);
    }
  });
});

describe("lame TPLO automatique", () => {
  it("sans rayon saisi, prend la plus petite lame générique qui englobe le plateau", () => {
    let plan = base();
    // 0,25 mm/px : plateau à 40 et 60 px du centre → 15 mm → lame de 15 mm (et non 24 mm).
    plan = setCalibration(plan, {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 25,
      mmPerPx: 0.25,
      method: "line",
    });
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [
          { x: 460, y: 300 },
          { x: 560, y: 300 },
        ],
        axis: [
          { x: 500, y: 300 },
          { x: 500, y: 900 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 0 },
    });
    expect(readWizard(plan, "tplo").params.bladeRadius).toBe(0);
    plan = placeTploCenter(plan, { x: 500, y: 300 }, ctx(plan));
    const r = computeWizard("tplo", plan)!;
    expect(r.rows.find((x) => x.key === "suggestedBlade")!.value).toBe(27);
    const o = findObject(plan, readWizard(plan, "tplo").objectId!);
    expect(isOsteotomy(o) && o.cut.kind === "arc" && o.cut.radiusPx).toBeCloseTo(108, 6);
    // Un rayon saisi plus court que le plateau est agrandi à sa longueur. saisi reste prioritaire.
    plan = writeWizard(plan, "tplo", {
      ...readWizard(plan, "tplo"),
      params: { targetTpa: 5, bladeRadius: 24 },
    });
    const applied = computeWizard("tplo", plan)!.apply!(plan, ctx(plan)).plan;
    const o2 = findObject(applied, readWizard(applied, "tplo").objectId!);
    expect(isOsteotomy(o2) && o2.cut.kind === "arc" && o2.cut.radiusPx).toBeCloseTo(100, 6);
    expect(() => Plan.parse(prepareForSave(applied))).not.toThrow();
  });
});

describe("rayon de lame réglable", () => {
  const calibrated = () => {
    let plan = setCalibration(base(), {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 25,
      mmPerPx: 0.25,
      method: "line",
    });
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [
          { x: 460, y: 300 },
          { x: 560, y: 300 },
        ],
        axis: [
          { x: 500, y: 300 },
          { x: 500, y: 900 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 0 },
    });
    return placeTploCenter(plan, { x: 500, y: 300 }, ctx(plan));
  };
  const radius = (plan: Plan) => {
    const o = findObject(plan, readWizard(plan, "tplo").objectId!);
    return isOsteotomy(o) && o.cut.kind === "arc" ? o.cut.radiusPx : NaN;
  };

  it("le curseur redimensionne aussitôt la coupe, sans « Appliquer »", () => {
    let plan = calibrated();
    expect(radius(plan)).toBeCloseTo(108, 6); // lame auto 27 mm (≥ longueur du plateau)
    plan = setBladeRadius(plan, "tplo", 21);
    expect(readWizard(plan, "tplo").params.bladeRadius).toBe(21);
    expect(radius(plan)).toBeCloseTo(84, 6);
    // Bornes et arrondi au demi-millimètre.
    expect(readWizard(setBladeRadius(plan, "tplo", 99), "tplo").params.bladeRadius).toBe(40);
    expect(readWizard(setBladeRadius(plan, "tplo", 17.3), "tplo").params.bladeRadius).toBe(17.5);
    // Retour à la lame automatique.
    plan = setBladeRadius(plan, "tplo", 0);
    expect(readWizard(plan, "tplo").params.bladeRadius).toBe(0);
    expect(radius(plan)).toBeCloseTo(108, 6);
  });

  it("la poignée orange de l'arc règle le rayon et l'assistant le garde", () => {
    let plan = calibrated();
    const id = readWizard(plan, "tplo").objectId!;
    const o = findObject(plan, id)!;
    // Poignée tirée à 100 px du centre → 25 mm.
    plan = replaceObject(plan, setHandle(o, "cut.radius", { x: 500, y: 200 }));
    plan = syncBladeFromCut(plan, id);
    expect(readWizard(plan, "tplo").params.bladeRadius).toBe(25);
    expect(radius(plan)).toBeCloseTo(100, 6);
    const applied = computeWizard("tplo", plan)!.apply!(plan, ctx(plan)).plan;
    expect(radius(applied)).toBeCloseTo(100, 6);
  });
});

describe("lame trop courte", () => {
  it("est agrandie pour couper tout le plateau, avec un avertissement", () => {
    let plan = setCalibration(base(), {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 25,
      mmPerPx: 0.25,
      method: "line",
    });
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [
          { x: 400, y: 300 },
          { x: 600, y: 300 },
        ],
        axis: [
          { x: 500, y: 300 },
          { x: 500, y: 900 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 12 },
    });
    plan = placeTploCenter(plan, { x: 500, y: 300 }, ctx(plan));
    const r = computeWizard("tplo", plan)!;
    expect(r.warnings).toContain("bladeEnlarged");
    const applied = r.apply!(plan, ctx(plan)).plan;
    const o = findObject(applied, readWizard(applied, "tplo").objectId!);
    // Au moins la longueur du plateau (200 px) : toute la tête tibiale est dans le fragment.
    expect(isOsteotomy(o) && o.cut.kind === "arc" && o.cut.radiusPx).toBeCloseTo(200, 6);
  });
});

describe("assistants génériques", () => {
  it("TTA exige une calibration", () => {
    let plan = base();
    plan = writeWizard(plan, "tta", {
      points: {
        plateau: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        tibialAxis: [
          { x: 50, y: 0 },
          { x: 50, y: 400 },
        ],
        patella: [{ x: 120, y: -80 }],
        tuberosity: [{ x: 100, y: 60 }],
        fragment: [
          { x: 90, y: 50 },
          { x: 110, y: 50 },
          { x: 110, y: 200 },
        ],
      },
      params: {},
    });
    expect(computeWizard("tta", plan)!.warnings).toEqual(["calibration"]);
    plan = setCalibration(plan, {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 10,
      mmPerPx: 0.1,
      method: "line",
    });
    const r = computeWizard("tta", plan)!;
    expect(r.rows.find((x) => x.key === "advancement")!.value).toBeCloseTo(2, 9);
    expect(r.rows.find((x) => x.key === "cage")!.value).toBe(3);
    const applied = r.apply!(plan, ctx(plan)).plan;
    const o = applied.objects.find((x) => x.type === "osteotomy");
    expect(isOsteotomy(o) && o.transform.translation.x).toBeCloseTo(30, 9); // 3 mm = 30 px
    expect(() => Plan.parse(prepareForSave(applied))).not.toThrow();
  });

  it("fracture : chaque application ajoute un fragment", () => {
    let plan = base();
    plan = writeWizard(plan, "fracture", {
      points: {
        fragment: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 50 },
        ],
        source: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        target: [
          { x: 20, y: 20 },
          { x: 20, y: 30 },
        ],
      },
      params: {},
    });
    const r = computeWizard("fracture", plan)!;
    expect(r.rows[0]!.value).toBeCloseTo(90, 9);
    let p = r.apply!(plan, ctx(plan)).plan;
    p = computeWizard("fracture", p)!.apply!(p, ctx(p)).plan;
    expect(p.objects.filter((x) => x.type === "osteotomy")).toHaveLength(2);
  });

  it("déformation angulaire : ostéotomie linéaire au CORA", () => {
    let plan = base();
    plan = writeWizard(plan, "angular-deformity", {
      points: {
        proximalAxis: [
          { x: 500, y: 0 },
          { x: 500, y: 500 },
        ],
        distalAxis: [
          { x: 500, y: 500 },
          { x: 700, y: 900 },
        ],
      },
      params: {},
    });
    const r = computeWizard("angular-deformity", plan)!;
    expect(r.rows[0]!.value).toBeGreaterThan(20);
    const p = r.apply!(plan, ctx(plan)).plan;
    const o = p.objects.find((x) => x.type === "osteotomy");
    expect(isOsteotomy(o) && o.cut.kind).toBe("line");
    expect(() => Plan.parse(prepareForSave(p))).not.toThrow();
  });

  it("PTH : gabarit de cupule générique", () => {
    let plan = setCalibration(base(), {
      a: { x: 0, y: 0 },
      b: { x: 100, y: 0 },
      knownLengthMm: 10,
      mmPerPx: 0.1,
      method: "line",
    });
    plan = writeWizard(plan, "thr", {
      points: {
        acetabulum: [
          { x: 220, y: 100 },
          { x: 100, y: 220 },
          { x: -20, y: 100 },
        ],
        nativeHead: [{ x: 100, y: 130 }],
        pelvicReference: [
          { x: 0, y: 0 },
          { x: 0, y: 100 },
        ],
        cupFace: [
          { x: 0, y: 0 },
          { x: 100, y: 100 },
        ],
        canal: [
          { x: 0, y: 500 },
          { x: 80, y: 500 },
        ],
      },
      params: { cupSize: 0 },
    });
    const r = computeWizard("thr", plan)!;
    expect(r.rows.find((x) => x.key === "cup")!.value).toBe(24);
    expect(r.rows.find((x) => x.key === "canalWidth")!.value).toBeCloseTo(8, 9);
    const p = r.apply!(plan, ctx(plan)).plan;
    expect(p.objects.at(-1)!.type).toBe("circle");
  });
});

describe("lame limitée à la tête tibiale (D69)", () => {
  it("une calibration fausse ne fait plus tourner toute la radio", () => {
    let plan = setCalibration(base(), {
      mmPerPx: 0.015,
      method: "manual",
    } as unknown as NonNullable<Plan["calibration"]>);
    const cranial = { x: 450, y: 300 };
    const caudal = { x: 540, y: 340 };
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [cranial, caudal],
        axis: [
          { x: 500, y: 310 },
          { x: 490, y: 950 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 0 },
    });
    plan = placeTploCenter(plan, { x: 500, y: 330 }, ctx(plan));
    const r = computeWizard("tplo", plan)!;
    expect(r.warnings).toContain("bladeCapped");
    const applied = r.apply!(plan, ctx(plan)).plan;
    const o = findObject(applied, readWizard(applied, "tplo").objectId!);
    if (!isOsteotomy(o) || o.cut.kind !== "arc") throw new Error("arc attendu");
    // Portée = longueur du plateau (≈ 98 px) ; rayon ≤ 1,5 × portée, loin des 800 px d'avant.
    expect(o.cut.radiusPx).toBeLessThan(160);
    const ys = fragmentPolygon(o.cut, 1000, 1000).map((p) => p.y);
    expect(Math.max(...ys)).toBeLessThan(500);
  });
});

describe("lame manuelle bornée à la tête tibiale (D70)", () => {
  const withWizard = () => {
    let plan = setCalibration(base(), {
      mmPerPx: 0.3,
      method: "manual",
    } as unknown as NonNullable<Plan["calibration"]>);
    plan = writeWizard(plan, "tplo", {
      points: {
        plateau: [
          { x: 450, y: 300 },
          { x: 540, y: 340 },
        ],
        axis: [
          { x: 500, y: 310 },
          { x: 490, y: 950 },
        ],
      },
      params: { targetTpa: 5, bladeRadius: 0 },
    });
    return plan;
  };
  const blade = (plan: Plan, radiusPx: number) => {
    const o = buildOsteotomy(bladeCut({ x: 500, y: 330 }, radiusPx, 90, 180), {
      id: "lame",
      now: "2026-01-01T00:00:00.000Z",
      layerId: plan.layers[1]!.id,
      imageW: plan.image.widthPx,
      imageH: plan.image.heightPx,
      label: "Lame",
    });
    return addObject(plan, o);
  };
  const radius = (plan: Plan) => {
    const o = findObject(plan, "lame");
    if (!isOsteotomy(o) || o.cut.kind !== "arc") throw new Error("arc attendu");
    return o.cut.radiusPx;
  };

  it("la poignée de rayon ne peut plus englober tout le tibia", () => {
    let plan = blade(withWizard(), 40);
    const o = findObject(plan, "lame")!;
    // Glisser le point rouge très loin (comme sur l'iPhone) : 800 px au lieu de 40.
    plan = syncBladeFromCut(
      replaceObject(plan, setHandle(o, "cut.radius", { x: 500, y: 1130 })),
      "lame",
    );
    const max = maxBladeRadiusPx(plan, { x: 500, y: 330 });
    expect(max).toBeLessThan(160);
    expect(radius(plan)).toBeCloseTo(max, 6);
  });

  it("sans plateau, l'axe borne la lame à 20 % du tibia", () => {
    let plan = withWizard();
    plan = writeWizard(plan, "tplo", {
      ...readWizard(plan, "tplo"),
      points: {
        axis: [
          { x: 500, y: 300 },
          { x: 500, y: 900 },
        ],
      },
    });
    expect(maxBladeRadiusPx(plan, { x: 500, y: 330 })).toBeCloseTo(120, 6);
  });

  it("sans repère, la lame reste sous 40 mm", () => {
    const plan = setCalibration(base(), {
      mmPerPx: 0.3,
      method: "manual",
    } as unknown as NonNullable<Plan["calibration"]>);
    expect(maxBladeRadiusPx(plan, { x: 500, y: 330 })).toBeLessThanOrEqual(40 / 0.3 + 1e-9);
  });
});

describe("lame manuelle : rotation calculée pour le TPA cible (D71)", () => {
  const line = (plan: Plan, id: string, a: { x: number; y: number }, b: { x: number; y: number }) =>
    addObject(plan, {
      id,
      layerId: plan.layers[0]!.id,
      type: "distance",
      a,
      b,
      locked: false,
      visible: true,
      style: { color: "#A78BFA", strokeWidth: 2, labelVisible: true },
      createdAt: "2026-01-01T00:00:00.000Z",
    } as never);
  const withBlade = (plan: Plan) => {
    const o = buildOsteotomy(bladeCut({ x: 500, y: 340 }, 60, 90, 180), {
      id: "lame",
      now: "2026-01-01T00:00:00.000Z",
      layerId: plan.layers[1]!.id,
      imageW: plan.image.widthPx,
      imageH: plan.image.heightPx,
      label: "Lame",
    });
    return addObject(plan, o);
  };
  // Plateau incliné (~24°) et axe presque vertical, tracés à la main comme sur l'iPhone.
  const drawn = () =>
    withBlade(
      line(
        line(base(), "plateau", { x: 440, y: 300 }, { x: 560, y: 354 }),
        "axe",
        { x: 505, y: 280 },
        { x: 495, y: 950 },
      ),
    );

  it("sans tracé, pas de calcul", () => {
    expect(
      bladeTpaPlan(withBlade(base()), findObject(withBlade(base()), "lame") as never),
    ).toBeNull();
  });

  it("la rotation amène le plateau tracé à 5° (éminence comprise)", () => {
    const plan = drawn();
    const o = findObject(plan, "lame");
    if (!isOsteotomy(o)) throw new Error("ostéotomie attendue");
    const aim = bladeTpaPlan(plan, o)!;
    expect(aim.tpaDeg).toBeGreaterThan(20);
    expect(aim.targetTpaDeg).toBe(5);
    expect(bladeTpaAfter(plan, o, aim.rotationDeg)!).toBeCloseTo(5, 4);
    expect(bladeTpaAfter(plan, o, 0)!).toBeCloseTo(aim.tpaDeg, 6);
  });

  it("suit le TPA cible de l'assistant", () => {
    let plan = drawn();
    plan = writeWizard(plan, "tplo", { points: {}, params: { targetTpa: 7, bladeRadius: 0 } });
    const o = findObject(plan, "lame");
    if (!isOsteotomy(o)) throw new Error("ostéotomie attendue");
    const aim = bladeTpaPlan(plan, o)!;
    expect(bladeTpaAfter(plan, o, aim.rotationDeg)!).toBeCloseTo(7, 4);
  });
});
