import { describe, expect, it } from "vitest";
import { GENERIC_IMPLANT_CATALOG } from "./generic-catalog.js";
import {
  GENERIC_MANUFACTURER,
  ImplantCatalog,
  ImplantDefinition,
  missingDimensions,
} from "./implants.js";

describe("catalogue générique", () => {
  const implants = GENERIC_IMPLANT_CATALOG.implants;

  it("contient une trentaine de familles, toutes génériques", () => {
    expect(implants.length).toBeGreaterThanOrEqual(28);
    expect(implants.length).toBeLessThanOrEqual(40);
    for (const i of implants) {
      expect(i.manufacturer).toBe(GENERIC_MANUFACTURER);
      expect(i.id.startsWith("gen-")).toBe(true);
    }
  });

  it("chaque taille est dessinable (dimensions requises présentes et positives)", () => {
    for (const i of implants)
      for (const s of i.sizes) expect(missingDimensions(i.shape, s.dimensionsMm)).toEqual([]);
  });

  it("couvre toutes les catégories utiles à la planification", () => {
    const types = new Set(implants.map((i) => i.type));
    for (const t of [
      "plate",
      "tplo_plate",
      "screw",
      "cage",
      "pin",
      "wire",
      "thr_cup",
      "thr_stem",
      "thr_head",
    ])
      expect(types).toContain(t);
  });

  it("reprend les tailles génériques de cage TTA et de cupule de la phase 4", () => {
    const cage = implants.find((i) => i.id === "gen-tta-cage")!;
    expect(cage.sizes.map((s) => s.dimensionsMm.widthMm)).toEqual([
      3, 4.5, 6, 7.5, 9, 10.5, 12, 13.5, 15,
    ]);
    const cup = implants.find((i) => i.id === "gen-thr-cup")!;
    expect(cup.sizes[0]!.dimensionsMm.diameterMm).toBe(14);
    expect(cup.sizes.at(-1)!.dimensionsMm.diameterMm).toBe(32);
  });
});

describe("validation d'un implant", () => {
  const base = {
    id: "mine-1",
    name: { fr: "Ma plaque", en: "My plate" },
    type: "plate",
    shape: "plate",
    sizes: [{ id: "a", label: "6", dimensionsMm: { lengthMm: 60, widthMm: 8, holes: 6 } }],
  };

  it("applique « Générique » par défaut", () => {
    expect(ImplantDefinition.parse(base).manufacturer).toBe(GENERIC_MANUFACTURER);
  });

  it("refuse une taille sans les dimensions de sa forme", () => {
    const r = ImplantDefinition.safeParse({
      ...base,
      sizes: [{ id: "a", label: "6", dimensionsMm: { lengthMm: 60 } }],
    });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("widthMm");
  });

  it("refuse les tailles en double et les identifiants exotiques", () => {
    expect(
      ImplantDefinition.safeParse({ ...base, sizes: [base.sizes[0], base.sizes[0]] }).success,
    ).toBe(false);
    expect(ImplantDefinition.safeParse({ ...base, id: "a b" }).success).toBe(false);
  });

  it("refuse les dimensions négatives ou démesurées", () => {
    const bad = (d: object) =>
      ImplantDefinition.safeParse({ ...base, sizes: [{ id: "a", label: "x", dimensionsMm: d }] })
        .success;
    expect(bad({ lengthMm: -1, widthMm: 8 })).toBe(false);
    expect(bad({ lengthMm: 60, widthMm: 8000 })).toBe(false);
  });

  it("refuse deux implants de même identifiant dans un catalogue", () => {
    expect(ImplantCatalog.safeParse({ catalogVersion: 1, implants: [base, base] }).success).toBe(
      false,
    );
  });
});
