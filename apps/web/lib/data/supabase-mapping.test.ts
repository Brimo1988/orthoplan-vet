import { describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import { caseFromRow, caseToRow, radiographFromRow, safeFileName } from "./supabase-mapping";

describe("correspondance Supabase", () => {
  it("aller-retour d'un cas (poids numeric en chaîne)", () => {
    const f = CaseInput.parse({ title: "TPLO", species: "dog", weightKg: 32.456, ageMonths: 60 });
    const row = {
      ...caseToRow(f),
      id: "x",
      weight_kg: "32.46",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
    };
    const c = caseFromRow(row, { radiographCount: 2, coverThumbnail: null });
    expect(c.weightKg).toBe(32.46);
    expect(c.ageMonths).toBe(60);
    expect(c.radiographCount).toBe(2);
  });

  it("nomme la radio d'après son chemin", () => {
    const r = radiographFromRow({
      id: "r",
      case_id: "c",
      storage_path: "c/r/original.png",
      thumbnail_path: null,
      display_path: null,
      mime_type: "image/png",
      width_px: 1,
      height_px: 1,
      view: "ML",
      laterality: "left",
      taken_on: null,
      sort_order: 0,
      created_at: "",
    });
    expect(r.fileName).toBe("original.png");
  });

  it("assainit les noms de fichiers", () => {
    expect(safeFileName("../../etc/passwd")).toBe(".._.._etc_passwd");
    expect(safeFileName("  bilan   sanguin.pdf ")).toBe("bilan sanguin.pdf");
    expect(safeFileName("a\tb")).toBe("a_b");
    expect(safeFileName("")).toBe("fichier");
  });
});
