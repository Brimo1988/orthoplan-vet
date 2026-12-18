/**
 * Angle « au toucher » (D65) : un appui à l'endroit où deux lignes du plan se croisent crée la
 * mesure d'angle entre elles. Quand les deux lignes sont presque perpendiculaires (plateau tibial
 * et axe fonctionnel du tibia), la mesure est la pente du plateau tibial :
 * TPA = 90° − angle(plateau, axe), c'est-à-dire l'angle entre la ligne du plateau et la
 * perpendiculaire à l'axe, tracée au point de croisement.
 */
import { angleBetweenLinesDeg, distancePx, lineIntersection } from "@orthoplan/core";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import { isShown, objectsInDrawOrder } from "./plan-ops";

/** Libellé qui fait d'un angle entre deux lignes une mesure de TPA. */
export const TPA_LABEL = "TPA";
/** Libellé d'un angle simple créé au toucher. */
export const ANGLE_LABEL = "Angle";
/** Distance maximale (pixels écran) entre l'appui et le croisement. */
export const ANGLE_TAP_SCREEN_PX = 32;
/** Au-delà de cet angle aigu entre les lignes, la mesure est un TPA (lignes ~ perpendiculaires). */
export const TPA_MIN_LINE_ANGLE_DEG = 45;

type Seg = readonly [Point, Point];
type LineLike = Extract<PlanObject, { type: "distance" | "referenceLine" }>;

export interface AngleAtHit {
  /** Ligne du plateau (la plus courte) puis axe (la plus longue). */
  plateau: Seg;
  axis: Seg;
  point: Point;
  tpa: boolean;
}

export function isTpa(o: PlanObject): boolean {
  return o.type === "angle2Lines" && (o.label ?? "").trim().toUpperCase().startsWith(TPA_LABEL);
}

/**
 * TPA en degrés pour deux lignes : 90° − angle aigu entre elles. Toujours dans [0 ; 90].
 */
export function tpaDeg(plateau: Seg, axis: Seg): number {
  return 90 - angleBetweenLinesDeg(plateau, axis);
}

/**
 * Cherche, sous l'appui `at` (repère écran), le croisement de deux lignes visibles du plan.
 * `s` convertit un point image en point écran. Le croisement doit tomber sur les segments (ou
 * tout près de leurs extrémités : l'axe s'arrête souvent juste sous le plateau).
 */
export function findAngleAt(
  plan: Plan,
  at: Point,
  s: (p: Point) => Point,
  tol = ANGLE_TAP_SCREEN_PX,
): AngleAtHit | null {
  const lines = objectsInDrawOrder(plan).filter(
    (o): o is LineLike => (o.type === "distance" || o.type === "referenceLine") && isShown(plan, o),
  );
  let best: { hit: AngleAtHit; d: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const A = lines[i] as LineLike;
      const B = lines[j] as LineLike;
      const sa: Seg = [s(A.a), s(A.b)];
      const sb: Seg = [s(B.a), s(B.b)];
      let x;
      try {
        x = lineIntersection(sa, sb);
      } catch {
        continue;
      }
      if (!x) continue;
      const d = distancePx(x.point, at);
      if (d > tol) continue;
      // Sur chaque segment, à la tolérance près de ses extrémités.
      const onSeg = (t: number, seg: Seg) => {
        const len = distancePx(seg[0], seg[1]) || 1;
        const slack = tol / len;
        return t >= -slack && t <= 1 + slack;
      };
      if (!onSeg(x.t, sa) || !onSeg(x.u, sb)) continue;
      const la = distancePx(A.a, A.b);
      const lb = distancePx(B.a, B.b);
      const [plateau, axis] = la <= lb ? [A, B] : [B, A];
      const p: Seg = [plateau.a, plateau.b];
      const q: Seg = [axis.a, axis.b];
      let img: Point;
      try {
        img = lineIntersection(p, q)?.point ?? plateau.a;
      } catch {
        continue;
      }
      const hit: AngleAtHit = {
        plateau: p,
        axis: q,
        point: img,
        tpa: angleBetweenLinesDeg(p, q) >= TPA_MIN_LINE_ANGLE_DEG,
      };
      if (!best || d < best.d) best = { hit, d };
    }
  }
  return best?.hit ?? null;
}

/** Angle déjà mesuré au même croisement (pour le sélectionner au lieu d'en créer un second). */
export function existingAngleAt(plan: Plan, hit: AngleAtHit): PlanObject | null {
  const same = (u: Seg, v: Seg) =>
    (distancePx(u[0], v[0]) < 0.5 && distancePx(u[1], v[1]) < 0.5) ||
    (distancePx(u[0], v[1]) < 0.5 && distancePx(u[1], v[0]) < 0.5);
  return (
    plan.objects.find(
      (o) =>
        o.type === "angle2Lines" &&
        ((same(o.line1, hit.plateau) && same(o.line2, hit.axis)) ||
          (same(o.line1, hit.axis) && same(o.line2, hit.plateau))),
    ) ?? null
  );
}

/** Vrai si le segment coïncide avec une ligne (distance / ligne de référence) visible du plan. */
export function coincidesWithPlanLine(plan: Plan, seg: Seg): boolean {
  return plan.objects.some(
    (o) =>
      (o.type === "distance" || o.type === "referenceLine") &&
      isShown(plan, o) &&
      ((distancePx(o.a, seg[0]) < 0.5 && distancePx(o.b, seg[1]) < 0.5) ||
        (distancePx(o.a, seg[1]) < 0.5 && distancePx(o.b, seg[0]) < 0.5)),
  );
}

/**
 * Géométrie d'affichage d'un TPA (repère quelconque) : sommet, direction de la perpendiculaire à
 * l'axe et direction du plateau, orientées pour que l'arc couvre l'angle aigu entre elles.
 */
export function tpaGeometry(
  plateau: Seg,
  axis: Seg,
): { vertex: Point; perp: Point; plat: Point } | null {
  let x;
  try {
    x = lineIntersection(plateau, axis);
  } catch {
    return null;
  }
  if (!x) return null;
  const ax = { x: axis[1].x - axis[0].x, y: axis[1].y - axis[0].y };
  const al = Math.hypot(ax.x, ax.y) || 1;
  let perp = { x: -ax.y / al, y: ax.x / al };
  const pv = { x: plateau[1].x - plateau[0].x, y: plateau[1].y - plateau[0].y };
  const pl = Math.hypot(pv.x, pv.y) || 1;
  // Le plateau part du sommet vers son extrémité la plus éloignée (côté où le trait existe).
  const far =
    distancePx(plateau[0], x.point) > distancePx(plateau[1], x.point) ? plateau[0] : plateau[1];
  let plat = { x: (far.x - x.point.x) / pl, y: (far.y - x.point.y) / pl };
  const n = Math.hypot(plat.x, plat.y);
  plat = n > 1e-9 ? { x: plat.x / n, y: plat.y / n } : { x: pv.x / pl, y: pv.y / pl };
  if (perp.x * plat.x + perp.y * plat.y < 0) perp = { x: -perp.x, y: -perp.y };
  return { vertex: x.point, perp, plat };
}
