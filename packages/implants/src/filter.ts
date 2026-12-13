/** Recherche et filtres de la bibliothèque. */
import type { Implant, ImplantType } from "./model.js";

export interface CatalogFilter {
  text?: string;
  type?: ImplantType | "all";
  manufacturer?: string | "all";
  favoritesOnly?: boolean;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function filterCatalog(
  list: readonly Implant[],
  f: CatalogFilter,
  favorites: ReadonlySet<string> = new Set(),
): Implant[] {
  const words = fold(f.text ?? "")
    .split(/\s+/)
    .filter(Boolean);
  return list.filter((i) => {
    if (f.type && f.type !== "all" && i.type !== f.type) return false;
    if (f.manufacturer && f.manufacturer !== "all" && i.manufacturer !== f.manufacturer)
      return false;
    if (f.favoritesOnly && !favorites.has(i.id)) return false;
    if (words.length === 0) return true;
    const hay = fold(
      [
        i.name,
        i.manufacturer,
        i.system ?? "",
        i.reference ?? "",
        ...i.sizes.map((s) => s.label),
      ].join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
}

export function manufacturersOf(list: readonly Implant[]): string[] {
  return [...new Set(list.map((i) => i.manufacturer))].sort((a, b) => a.localeCompare(b, "fr"));
}

/** Fusionne catalogues de démonstration et personnel ; l'implant personnel l'emporte à id égal. */
export function mergeCatalogs(demo: readonly Implant[], custom: readonly Implant[]): Implant[] {
  const ids = new Set(custom.map((i) => i.id));
  return [...demo.filter((i) => !ids.has(i.id)), ...custom];
}
