/** Intersections de droites et de segments. */
import type { Point } from "@orthoplan/plan-schema";
import { add, cross, direction, norm, scale, sub, type Line } from "./vec.js";

export interface LineIntersection {
  point: Point;
  /** Paramètre sur la droite 1 : point = line1[0] + t·(line1[1] − line1[0]). Dans [0, 1] = sur le segment. */
  t: number;
  /** Paramètre sur la droite 2, même convention. */
  u: number;
}

/** Sinus minimal de l'angle entre deux droites pour les considérer sécantes (~0,0006°). */
const PARALLEL_SIN = 1e-8;

/**
 * Intersection de deux droites INFINIES. Renvoie null si elles sont parallèles (ou confondues).
 * Lève DEGENERATE si l'une des droites a ses deux points confondus.
 */
export function lineIntersection(line1: Line, line2: Line): LineIntersection | null {
  const r = direction(line1);
  const s = direction(line2);
  const denom = cross(r, s);
  if (Math.abs(denom) <= PARALLEL_SIN * norm(r) * norm(s)) return null;
  const qp = sub(line2[0], line1[0]);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  return { point: add(line1[0], scale(r, t)), t, u };
}

/** Intersection de deux SEGMENTS (extrémités incluses), ou null. */
export function segmentIntersection(seg1: Line, seg2: Line): Point | null {
  const hit = lineIntersection(seg1, seg2);
  if (!hit) return null;
  const eps = 1e-12;
  const inside = (v: number) => v >= -eps && v <= 1 + eps;
  return inside(hit.t) && inside(hit.u) ? hit.point : null;
}
