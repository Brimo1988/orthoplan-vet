import { describe, expect, it } from "vitest";
import { applyCaseQuery, matchesText, normalize, toPrefixTsQuery } from "./search";
import type { CaseRecord } from "./case";

const mk = (over: Partial<CaseRecord>): CaseRecord => ({
  id: crypto.randomUUID(),
  title: "Cas",
  species: "dog",
  breed: null,
  ageMonths: null,
  sex: "unknown",
  weightKg: null,
  affectedSide: "not_applicable",
  status: "draft",
  clinicalNotes: null,
  history: null,
  workup: null,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  radiographCount: 0,
  coverThumbnail: null,
  ...over,
});

describe("recherche et filtres", () => {
  it("normalise accents et ponctuation", () => {
    expect(normalize("  Fémur, ÉPAULE!  ")).toBe("femur epaule");
  });

  it("cherche par préfixe sur titre, race, notes et historique", () => {
    const c = mk({ title: "Luxation rotule", breed: "Caniche", history: "Boiterie intermittente" });
    expect(matchesText(c, "rot cani")).toBe(true);
    expect(matchesText(c, "boit")).toBe(true);
    expect(matchesText(c, "femur")).toBe(false);
    expect(matchesText(c, "")).toBe(true);
  });

  it("filtre par espèce, statut et période, puis trie", () => {
    const cases = [
      mk({ title: "Zèbre", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" }),
      mk({ title: "abricot", species: "cat", createdAt: "2026-11-15T00:00:00Z" }),
      mk({ title: "Éclair", status: "planned", createdAt: "2026-11-20T23:59:00Z" }),
    ];
    expect(applyCaseQuery(cases, { species: "dog" }).length).toBe(2);
    expect(applyCaseQuery(cases, { status: "planned" }).map((c) => c.title)).toEqual(["Éclair"]);
    expect(applyCaseQuery(cases, { from: "2026-11-01", to: "2026-11-20" }).length).toBe(2);
    expect(applyCaseQuery(cases, { sort: "title_asc" }).map((c) => c.title)).toEqual([
      "abricot",
      "Éclair",
      "Zèbre",
    ]);
    expect(applyCaseQuery(cases, {})[0]?.title).toBe("Zèbre");
    expect(applyCaseQuery(cases, { sort: "created_desc" })[0]?.title).toBe("Éclair");
  });

  it("traduit le texte en requête tsquery préfixée (accents conservés)", () => {
    expect(toPrefixTsQuery("Fémur  distal")).toBe("fémur:* & distal:*");
    expect(toPrefixTsQuery("  ")).toBeNull();
    expect(toPrefixTsQuery("a'b|c")).toBe("a:* & b:* & c:*");
  });
});
