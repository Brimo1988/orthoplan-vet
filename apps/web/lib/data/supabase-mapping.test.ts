import { CSV_TEMPLATE, parseCatalogCsv } from "@orthoplan/implants";
import { describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import {
  caseFromRow,
  caseToRow,
  implantFromRows,
  implantSizesToRows,
  implantToRow,
  radiographFromRow,
  safeFileName,
} from "./supabase-mapping";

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

  it("aller-retour d'un implant personnel (lignes implants + implant_sizes)", () => {
    const [implant] = parseCatalogCsv(CSV_TEMPLATE).implants;
    const row = implantToRow(implant!, "u1");
    expect(row).toMatchObject({ owner_id: "u1", catalog_key: implant!.id, is_demo: false });
    const sizes = implantSizesToRows(implant!, "row-1").reverse(); // ordre quelconque en base
    expect(implantFromRows({ ...row, id: "row-1" }, sizes)).toEqual(implant);
    // Ligne devenue invalide (dimension requise manquante) : ignorée plutôt que de planter.
    expect(
      implantFromRows({ ...row, id: "row-1" }, [{ ...sizes[0]!, dimensions_mm: {} }]),
    ).toBeNull();
  });
});
