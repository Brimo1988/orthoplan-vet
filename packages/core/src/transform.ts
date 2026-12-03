/**
 * Transformations affines 2D (déplacement des fragments d'ostéotomie, placement des implants).
 *
 * Matrice au format DOMMatrix / CGAffineTransform :
 *   x' = a·x + c·y + e
 *   y' = b·x + d·y + f
 * Rotation positive = sens horaire à l'écran (repère image y vers le bas).
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { degToRad, normalizeDeg180, radToDeg } from "./vec.js";

export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/** Déplacement d'un fragment, tel que stocké dans le plan (`osteotomy.transform`). */
export interface FragmentTransform {
  pivot: Point;
  rotationDeg: number;
  translation: Point;
}

export const IDENTITY: Readonly<Affine> = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });

export function translation(t: Point): Affine {
  return { a: 1, b: 0, c: 0, d: 1, e: t.x, f: t.y };
}

/** Rotation de `deg` degrés (horaire à l'écran) autour de `pivot`. */
export function rotationAbout(pivot: Point, deg: number): Affine {
  // Valeurs exactes pour les multiples de 90° (évite cos(90°) ≈ 6e-17).
  const n = normalizeDeg180(deg);
  let cos: number;
  let sin: number;
  if (n === 0) [cos, sin] = [1, 0];
  else if (n === 90) [cos, sin] = [0, 1];
  else if (n === 180) [cos, sin] = [-1, 0];
  else if (n === -90) [cos, sin] = [0, -1];
  else [cos, sin] = [Math.cos(degToRad(n)), Math.sin(degToRad(n))];
  // T(pivot) · R · T(-pivot)
  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: pivot.x - cos * pivot.x + sin * pivot.y,
    f: pivot.y - sin * pivot.x - cos * pivot.y,
  };
}

/** Composition : applique `first`, PUIS `second` (produit matriciel second × first). */
export function compose(first: Affine, second: Affine): Affine {
  return {
    a: second.a * first.a + second.c * first.b,
    b: second.b * first.a + second.d * first.b,
    c: second.a * first.c + second.c * first.d,
    d: second.b * first.c + second.d * first.d,
    e: second.a * first.e + second.c * first.f + second.e,
    f: second.b * first.e + second.d * first.f + second.f,
  };
}

/** Compose une suite de transformations, appliquées dans l'ordre du tableau. */
export function composeAll(...steps: Affine[]): Affine {
  return steps.reduce<Affine>((acc, m) => compose(acc, m), { ...IDENTITY });
}

/** Inverse. Lève DEGENERATE si la matrice n'est pas inversible. */
export function invert(m: Affine): Affine {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) {
    throw new GeometryError("DEGENERATE", "transformation non inversible");
  }
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export function applyToPoint(m: Affine, p: Point): Point {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

/** Angle de rotation contenu dans une transformation rigide, en degrés ]-180°, 180°]. */
export function rotationDegOf(m: Affine): number {
  const deg = radToDeg(Math.atan2(m.b, m.a));
  return deg === -180 ? 180 : deg;
}

/** Matrice d'un déplacement de fragment : rotation autour de `pivot`, PUIS translation. */
export function fragmentMatrix(t: FragmentTransform): Affine {
  return compose(rotationAbout(t.pivot, t.rotationDeg), translation(t.translation));
}

/** Position d'un point du fragment après déplacement. */
export function applyFragmentTransform(t: FragmentTransform, p: Point): Point {
  return applyToPoint(fragmentMatrix(t), p);
}
