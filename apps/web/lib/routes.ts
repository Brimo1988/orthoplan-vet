/**
 * Adresses des pages d'un cas. L'export statique (GitHub Pages, D56) ne peut pas
 * servir de segments dynamiques : il utilise des pages à paramètres de requête.
 */
export const STATIC_EXPORT = process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";

/** Préfixe de déploiement (ex. « /orthoplan-vet » sur GitHub Pages) pour les fichiers de public/. */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export function assetPath(path: string): string {
  return `${BASE_PATH}${path}`;
}

export function caseHref(id: string): string {
  return STATIC_EXPORT ? `/cases/view?id=${encodeURIComponent(id)}` : `/cases/${id}`;
}

export function resultsHref(id: string): string {
  return STATIC_EXPORT ? `/cases/results?id=${encodeURIComponent(id)}` : `/cases/${id}/results`;
}

export function workshopHref(caseId: string, radioId: string): string {
  return STATIC_EXPORT
    ? `/cases/workshop?id=${encodeURIComponent(caseId)}&radio=${encodeURIComponent(radioId)}`
    : `/cases/${caseId}/workshop/${radioId}`;
}
