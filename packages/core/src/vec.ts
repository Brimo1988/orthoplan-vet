/**
 * Opérations vectorielles de base dans le repère image (pixels de l'image originale,
 * origine en haut à gauche, x vers la droite, y vers le bas).
 *
 * Convention d'angle : degrés, sens HORAIRE positif à l'écran. Dans un repère y-bas, c'est
 * exactement la convention mathématique usuelle (atan2, matrice de rotation standard).
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";

/** Segment ou droite définie par deux points. */
export type Line = readonly [Point, Point];

export const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
export const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
export const scale = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });
export const dot = (p: Point, q: Point): number => p.x * q.x + p.y * q.y;
/** Produit vectoriel 2D (composante z). Positif si `q` est « horaire » par rapport à `p` à l'écran. */
export const cross = (p: Point, q: Point): number => p.x * q.y - p.y * q.x;
export const norm = (p: Point): number => Math.hypot(p.x, p.y);
export const distancePx = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** Vecteur perpendiculaire obtenu par rotation de +90° (horaire à l'écran). */
export const perp = (p: Point): Point => ({ x: -p.y, y: p.x });

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/** Ramène un angle dans l'intervalle ]-180°, 180°]. */
export function normalizeDeg180(deg: number): number {
  let r = deg % 360;
  if (r <= -180) r += 360;
  else if (r > 180) r -= 360;
  return r;
}

/** Vecteur unitaire ; lève DEGENERATE si le vecteur est nul. */
export function unit(p: Point): Point {
  const n = norm(p);
  if (!(n > 0)) throw new GeometryError("DEGENERATE", "vecteur de longueur nulle");
  return { x: p.x / n, y: p.y / n };
}

/** Direction (non normalisée) d'une droite ; lève DEGENERATE si ses deux points sont confondus. */
export function direction(line: Line): Point {
  const d = sub(line[1], line[0]);
  if (!(norm(d) > 0))
    throw new GeometryError("DEGENERATE", "droite définie par deux points confondus");
  return d;
}
