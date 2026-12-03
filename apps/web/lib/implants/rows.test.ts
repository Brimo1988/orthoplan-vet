import { GENERIC_IMPLANT_CATALOG } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { implantFromRow, implantToRow, sizesToRows } from "./rows";

describe("implants ↔ lignes Supabase", () => {
  it("aller-retour sans perte", () => {
    for (const d of GENERIC_IMPLANT_CATALOG.implants.slice(0, 5)) {
      const row = implantToRow(d, "u1");
      const back = implantFromRow({
        id: "uuid",
        ...row,
        implant_sizes: sizesToRows(d, "uuid").map(({ implant_id: _, ...s }) => s),
      });
      expect(back).toEqual(d);
    }
  });
  it("ignore une ligne illisible", () => {
    expect(
      implantFromRow({
        id: "x",
        key: "x",
        manufacturer: "M",
        name: "N",
        type: "plate",
        characteristics: {},
        implant_sizes: [],
      }),
    ).toBeNull();
  });
});
