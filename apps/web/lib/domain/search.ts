/**
 * Recherche plein texte et filtres côté client (mode démonstration). En mode Supabase, la même
 * requête est traduite en SQL (colonne `search`, config « french ») : voir supabase-repository.
 */
import type { CaseQuery, CaseRecord } from "./case";

/** Minuscules, sans accents ni ponctuation : « Fémur » et « femur » se valent. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function tokenize(text: string | undefined): string[] {
  if (!text) return [];
  return normalize(text).split(" ").filter(Boolean);
}

function haystack(c: CaseRecord): string {
  return normalize([c.title, c.breed, c.clinicalNotes, c.history].filter(Boolean).join(" "));
}

/** Chaque mot de la requête doit commencer un mot du cas (recherche par préfixe). */
export function matchesText(c: CaseRecord, text: string | undefined): boolean {
  const terms = tokenize(text);
  if (terms.length === 0) return true;
  const words = haystack(c).split(" ");
  return terms.every((t) => words.some((w) => w.startsWith(t)));
}

function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

export function applyCaseQuery(cases: readonly CaseRecord[], q: CaseQuery): CaseRecord[] {
  const out = cases.filter(
    (c) =>
      matchesText(c, q.text) &&
      (!q.species || q.species === "all" || c.species === q.species) &&
      (!q.status || q.status === "all" || c.status === q.status) &&
      (!q.from || dayOf(c.createdAt) >= q.from) &&
      (!q.to || dayOf(c.createdAt) <= q.to),
  );
  const sort = q.sort ?? "updated_desc";
  const byTitle = (a: CaseRecord, b: CaseRecord) =>
    a.title.localeCompare(b.title, "fr-CA", { sensitivity: "base" });
  out.sort((a, b) => {
    switch (sort) {
      case "created_desc":
        return b.createdAt.localeCompare(a.createdAt);
      case "title_asc":
        return byTitle(a, b);
      case "title_desc":
        return byTitle(b, a);
      default:
        return b.updatedAt.localeCompare(a.updatedAt);
    }
  });
  return out;
}

/**
 * Traduit le texte libre en requête `to_tsquery('french', …)` avec préfixes (`mot:*`).
 * Les accents sont conservés : la configuration « french » de PostgreSQL ne les retire pas.
 */
export function toPrefixTsQuery(text: string | undefined): string | null {
  if (!text) return null;
  const terms = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (terms.length === 0) return null;
  return terms.map((t) => `${t}:*`).join(" & ");
}
