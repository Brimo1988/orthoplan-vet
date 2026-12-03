/**
 * Mesures : distance, angles, aire. Les objets du plan stockent des pixels ; les millimètres
 * sont toujours recalculés à partir de `mmPerPx` (voir calibration.ts).
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { cross, direction, distancePx, dot, norm, radToDeg, sub, type Line } from "./vec.js";
import { assertMmPerPx } from "./calibration.js";

/** Distance en millimètres entre deux points. */
export function distanceMm(a: Point, b: Point, mmPerPx: number): number {
  assertMmPerPx(mmPerPx);
  return distancePx(a, b) * mmPerPx;
}

/**
 * Angle orienté de `from` vers `to`, en degrés dans ]-180°, 180°].
 * Positif = rotation horaire à l'écran (repère image y vers le bas).
 */
export function signedAngleDeg(from: Point, to: Point): number {
  if (!(norm(from) > 0) || !(norm(to) > 0)) {
    throw new GeometryError("DEGENERATE", "vecteur de longueur nulle");
  }
  const deg = radToDeg(Math.atan2(cross(from, to), dot(from, to)));
  return deg === -180 ? 180 : deg;
}

/** Angle non orienté entre deux vecteurs, dans [0°, 180°]. */
export function angleBetweenVectorsDeg(u: Point, v: Point): number {
  return Math.abs(signedAngleDeg(u, v));
}

/** Angle à trois points, au sommet `vertex`, dans [0°, 180°]. */
export function angle3Deg(a: Point, vertex: Point, c: Point): number {
  return angleBetweenVectorsDeg(sub(a, vertex), sub(c, vertex));
}

/**
 * Angle aigu entre deux droites (non orientées), dans [0°, 90°].
 * C'est l'angle affiché par l'outil « angle entre deux droites ».
 */
export function angleBetweenLinesDeg(line1: Line, line2: Line): number {
  const a = angleBetweenVectorsDeg(direction(line1), direction(line2));
  return a > 90 ? 180 - a : a;
}

/**
 * Angle entre deux segments ORIENTÉS (de leur 1er vers leur 2e point), dans [0°, 180°].
 * Utile quand le sens a une signification anatomique (axe proximal → distal, par exemple).
 */
export function angleBetweenSegmentsDeg(line1: Line, line2: Line): number {
  return angleBetweenVectorsDeg(direction(line1), direction(line2));
}

/** Aire signée (formule du lacet), en px². Positive si les sommets tournent dans le sens horaire à l'écran. */
export function signedPolygonAreaPx2(points: readonly Point[]): number {
  if (points.length < 3) throw new GeometryError("INVALID_INPUT", "au moins 3 sommets requis");
  // Centrage sur le premier sommet : limite la perte de précision pour de grandes coordonnées.
  const o = points[0] as Point;
  let twice = 0;
  for (let i = 1; i < points.length - 1; i++) {
    twice += cross(sub(points[i] as Point, o), sub(points[i + 1] as Point, o));
  }
  return twice / 2;
}

/**
 * Aire d'un polygone simple (fermé implicitement), en px².
 * Un polygone auto-intersecté donne la somme algébrique des aires de ses boucles : l'interface
 * doit empêcher ce cas.
 */
export function polygonAreaPx2(points: readonly Point[]): number {
  return Math.abs(signedPolygonAreaPx2(points));
}

/** Aire d'un polygone simple en mm². */
export function polygonAreaMm2(points: readonly Point[], mmPerPx: number): number {
  assertMmPerPx(mmPerPx);
  return polygonAreaPx2(points) * mmPerPx * mmPerPx;
}

/** Périmètre d'un polygone fermé, en px. */
export function polygonPerimeterPx(points: readonly Point[]): number {
  if (points.length < 3) throw new GeometryError("INVALID_INPUT", "au moins 3 sommets requis");
  let p = 0;
  for (let i = 0; i < points.length; i++) {
    p += distancePx(points[i] as Point, points[(i + 1) % points.length] as Point);
  }
  return p;
}
