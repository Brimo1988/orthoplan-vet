/**
 * Tolérances contractuelles (§6 du cahier des charges) partagées par TS et Swift.
 * Toute mesure exposée à l'utilisateur doit être exacte à ±0,1° et ±0,1 mm.
 */
export const ANGLE_TOLERANCE_DEG = 0.1;
export const LENGTH_TOLERANCE_MM = 0.1;

/** Arrondi d'affichage : 1 décimale, demi vers le haut, sans -0. */
export function roundForDisplay(value: number): number {
  const r = Math.round(value * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

/** Espace insécable entre la valeur et l'unité (typographie française). */
const NBSP = String.fromCharCode(0xa0);

/** Formate une mesure pour l'affichage (1 décimale, séparateur décimal de la langue). */
export function formatMeasurement(
  value: number,
  unit: "mm" | "°" | "mm²",
  locale: "fr" | "en" = "fr",
): string {
  const n = new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(roundForDisplay(value));
  return unit === "°" ? `${n}°` : `${n}${NBSP}${unit}`;
}
