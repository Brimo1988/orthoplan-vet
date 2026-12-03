/**
 * Implants favoris : préférence d'affichage propre au navigateur (aucune donnée clinique).
 * Le stockage local peut être indisponible (navigation privée) : on retombe alors sur la mémoire.
 */
const KEY = "op-implant-favorites";

export function readFavorites(storage: Pick<Storage, "getItem"> | null): Set<string> {
  try {
    const raw = storage?.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeFavorites(storage: Pick<Storage, "setItem"> | null, ids: Set<string>): void {
  try {
    storage?.setItem(KEY, JSON.stringify([...ids].slice(0, 500)));
  } catch {
    // Stockage plein ou bloqué : la préférence reste en mémoire pour la session.
  }
}

export function toggleFavorite(ids: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ids);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
