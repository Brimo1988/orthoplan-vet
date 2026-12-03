/**
 * Erreurs géométriques. Les codes sont identiques en Swift (`GeometryError`) et sont utilisés
 * par les cas de référence partagés (`"expected": { "error": "DEGENERATE" }`).
 *
 * - DEGENERATE : entrée sans sens géométrique (points confondus, alignés, segment nul…).
 * - INVALID_INPUT : valeur hors domaine (longueur connue ≤ 0, nombre de points insuffisant…).
 */
export type GeometryErrorCode = "DEGENERATE" | "INVALID_INPUT";

export class GeometryError extends Error {
  readonly code: GeometryErrorCode;
  constructor(code: GeometryErrorCode, message: string) {
    super(message);
    this.name = "GeometryError";
    this.code = code;
  }
}
