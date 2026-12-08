import { describe, expect, it } from "vitest";
import { samplePlan } from "./fixtures";
import { buildPlanSummary } from "./summary";

describe("synthèse du plan", () => {
  const plan = samplePlan();
  const s = buildPlanSummary(plan);

  it("reprend l'échelle de la calibration", () => {
    expect(s.calibrated).toBe(true);
    expect(s.mmPerPx).toBe(0.5);
    expect(s.calibrationKnownMm).toBe(100);
  });
  it("convertit les mesures en mm : 400 px × 0,5 = 200 mm", () => {
    const m = s.measurements.find((x) => x.label === "Longueur tibiale")!;
    expect(m.measures).toEqual([{ key: "length", value: 200, unit: "mm" }]);
  });
  it("reprend le calcul de l'assistant TPLO (TPA 24°, rotation 19°)", () => {
    const tplo = s.wizards.find((w) => w.kind === "tplo")!;
    expect(tplo.rows.find((r) => r.key === "tpa")!.value).toBeCloseTo(24, 9);
    expect(tplo.rows.find((r) => r.key === "rotation")!.value).toBeCloseTo(19, 9);
    expect(tplo.rows.find((r) => r.key === "chord")!.value).toBeGreaterThan(0);
  });
  it("décrit l'ostéotomie et sa translation en mm", () => {
    expect(s.osteotomies).toHaveLength(1);
    expect(Math.abs(s.osteotomies[0]!.rotationDeg)).toBeCloseTo(19, 9);
    expect(s.osteotomies[0]!.translationMm).toBe(0);
  });
  it("liste les implants avec leur instantané et compte une collision (une paire, pas deux)", () => {
    expect(s.implants).toHaveLength(2);
    expect(s.implants[0]).toMatchObject({
      manufacturer: "Générique",
      collidesWith: [expect.any(String)],
    });
    expect(s.collisionPairs).toBe(1);
  });
  it("sans chevauchement, aucune collision", () => {
    expect(buildPlanSummary(samplePlan({ overlap: false })).collisionPairs).toBe(0);
  });
  it("sans calibration : mesures en px, translation inconnue, aucune collision signalée", () => {
    const u = buildPlanSummary(samplePlan({ calibrated: false }));
    expect(u.calibrated).toBe(false);
    expect(u.measurements.find((x) => x.label === "Longueur tibiale")!.measures[0]).toEqual({
      key: "length",
      value: 400,
      unit: "px",
    });
    expect(u.osteotomies[0]!.translationMm).toBeNull();
    expect(u.collisionPairs).toBe(0);
  });
  it("ignore les objets masqués et ceux d'un calque masqué", () => {
    const hiddenObj = {
      ...plan,
      objects: plan.objects.map((o) => (o.type === "distance" ? { ...o, visible: false } : o)),
    };
    expect(buildPlanSummary(hiddenObj).measurements).toHaveLength(0);
    const hiddenLayer = {
      ...plan,
      layers: plan.layers.map((l, i) => (i === 2 ? { ...l, visible: false } : l)),
    };
    expect(buildPlanSummary(hiddenLayer).implants).toHaveLength(0);
  });
});
