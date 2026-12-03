/**
 * Ostéotomie virtuelle côté interface : construction des objets, poignées du fragment déplacé
 * (pivot, rotation) et conversions. Toute la géométrie vient de @orthoplan/core.
 */
import {
  applyToPoint,
  bearingDeg,
  circleFrom3Points,
  fragmentMatrix,
  fragmentPolygon,
  invert,
  normalizeDeg180,
  radToDeg,
  rotationAbout,
  type OsteotomyCut,
} from "@orthoplan/core";
import type { PlanObject, Point } from "@orthoplan/plan-schema";

export type Osteotomy = Extract<PlanObject, { type: "osteotomy" }>;
type Transform = Osteotomy["transform"];

export const OSTEOTOMY_COLOR = "#F2A541";

export function isOsteotomy(o: PlanObject | undefined): o is Osteotomy {
  return o?.type === "osteotomy";
}

/** Le fragment a-t-il été déplacé ? */
export function isMoved(t: Transform): boolean {
  return Math.abs(t.rotationDeg) > 1e-9 || Math.hypot(t.translation.x, t.translation.y) > 1e-9;
}

/** Contour du fragment (pixels image), à sa place d'origine. */
export function outlineOf(o: Osteotomy, imageW: number, imageH: number): Point[] {
  return fragmentPolygon(o.cut as OsteotomyCut, imageW, imageH);
}

/** Contour du fragment après déplacement. */
export function movedOutlineOf(o: Osteotomy, imageW: number, imageH: number): Point[] {
  const m = fragmentMatrix(o.transform);
  return outlineOf(o, imageW, imageH).map((p) => applyToPoint(m, p));
}

/** Position affichée du pivot (il ne bouge pas avec la rotation, seulement avec la translation). */
export function displayedPivot(t: Transform): Point {
  return { x: t.pivot.x + t.translation.x, y: t.pivot.y + t.translation.y };
}

/** Longueur (px image) du bras de la poignée de rotation, proportionnelle à la taille de la coupe. */
export function rotateArmPx(o: Osteotomy): number {
  const cut = o.cut;
  let size: number;
  if (cut.kind === "arc") size = cut.radiusPx * 2;
  else if (cut.kind === "line") size = Math.hypot(cut.b.x - cut.a.x, cut.b.y - cut.a.y);
  else {
    const xs = cut.points.map((p) => p.x);
    const ys = cut.points.map((p) => p.y);
    size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  }
  return Math.max(size / 4, 10);
}

/** Position de la poignée de rotation : au-dessus du pivot quand la rotation est nulle. */
export function rotateHandlePoint(o: Osteotomy, armPx = rotateArmPx(o)): Point {
  const c = displayedPivot(o.transform);
  const a = ((o.transform.rotationDeg - 90) * Math.PI) / 180;
  return { x: c.x + armPx * Math.cos(a), y: c.y + armPx * Math.sin(a) };
}

/** Rotation qui place la poignée de rotation sur `at`. */
export function rotationFromHandle(o: Osteotomy, at: Point): Transform {
  const c = displayedPivot(o.transform);
  if (Math.hypot(at.x - c.x, at.y - c.y) < 1e-6) return o.transform;
  return { ...o.transform, rotationDeg: normalizeDeg180(bearingDeg(c, at) + 90) };
}

/**
 * Déplace le pivot SANS bouger le fragment : `at` est la nouvelle position affichée du pivot.
 * La translation est recalculée pour que la transformation globale reste identique.
 */
export function movePivot(t: Transform, at: Point): Transform {
  const m = fragmentMatrix(t);
  const p2 = applyToPoint(invert(m), at); // point du fragment d'origine sous `at`
  const r = rotationAbout({ x: 0, y: 0 }, t.rotationDeg);
  const d = { x: t.pivot.x - p2.x, y: t.pivot.y - p2.y };
  const rd = applyToPoint(r, d);
  return {
    pivot: p2,
    rotationDeg: t.rotationDeg,
    translation: { x: t.translation.x + d.x - rd.x, y: t.translation.y + d.y - rd.y },
  };
}

/** Centre de gravité approximatif (moyenne des sommets) : pivot par défaut. */
export function centroid(pts: readonly Point[]): Point {
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  };
}

/** Coupe en arc passant par trois points (dans l'ordre de tracé). */
export function arcCutFrom3Points(
  a: Point,
  b: Point,
  c: Point,
): Extract<OsteotomyCut, { kind: "arc" }> {
  const circle = circleFrom3Points(a, b, c);
  const sa = bearingDeg(circle.center, a);
  const sb = bearingDeg(circle.center, b);
  const sc = bearingDeg(circle.center, c);
  const cw = (from: number, to: number) => (((to - from) % 360) + 360) % 360;
  // On parcourt l'arc en sens horaire de a vers c s'il passe par b ; sinon de c vers a.
  const throughB = cw(sa, sb) < cw(sa, sc);
  return {
    kind: "arc",
    center: circle.center,
    radiusPx: circle.radiusPx,
    startDeg: throughB ? sa : sc,
    endDeg: throughB ? sc : sa,
  };
}

/** Coupe en arc centrée sur `center`, englobant `toward` sur `sweepDeg` degrés. */
export function arcCutToward(
  center: Point,
  radiusPx: number,
  toward: Point,
  sweepDeg = 220,
): Extract<OsteotomyCut, { kind: "arc" }> {
  const mid = radToDeg(Math.atan2(toward.y - center.y, toward.x - center.x));
  return {
    kind: "arc",
    center,
    radiusPx,
    startDeg: normalizeDeg180(mid - sweepDeg / 2),
    endDeg: normalizeDeg180(mid + sweepDeg / 2),
  };
}

export function buildOsteotomy(
  cut: OsteotomyCut,
  opts: {
    id: string;
    layerId: string;
    now: string;
    imageW: number;
    imageH: number;
    label?: string;
    transform?: Partial<Transform>;
  },
): Osteotomy {
  const outline = fragmentPolygon(cut, opts.imageW, opts.imageH);
  const pivot = cut.kind === "arc" ? cut.center : centroid(outline);
  return {
    id: opts.id,
    layerId: opts.layerId,
    type: "osteotomy",
    label: opts.label,
    locked: false,
    visible: true,
    style: { color: OSTEOTOMY_COLOR, strokeWidth: 2, labelVisible: true },
    createdAt: opts.now,
    cut: (cut.kind === "polygon"
      ? { kind: "polygon", points: [...cut.points] }
      : cut) as Osteotomy["cut"],
    transform: {
      pivot: opts.transform?.pivot ?? pivot,
      rotationDeg: opts.transform?.rotationDeg ?? 0,
      translation: opts.transform?.translation ?? { x: 0, y: 0 },
    },
  };
}
