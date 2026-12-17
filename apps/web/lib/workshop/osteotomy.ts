/**
 * Ostéotomie virtuelle côté interface : construction des objets, poignées du fragment déplacé
 * (pivot, rotation) et conversions. Toute la géométrie vient de @orthoplan/core.
 */
import {
  applyToPoint,
  arcSweepDeg,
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

/**
 * Direction (degrés) de la poignée de rotation quand la rotation est nulle : au-dessus du pivot,
 * ou, pour une lame (coupe en arc), du côté opposé à l'arc (vers l'articulation).
 */
function restHandleDeg(o: Osteotomy): number {
  return o.cut.kind === "arc" ? bladeRingDeg(o.cut) : -90;
}

/** Position de la poignée de rotation (elle tourne avec le fragment). */
export function rotateHandlePoint(o: Osteotomy, armPx = rotateArmPx(o)): Point {
  const c = displayedPivot(o.transform);
  const arm = o.cut.kind === "arc" ? bladeRingArmPx(o.cut) : armPx;
  const a = ((o.transform.rotationDeg + restHandleDeg(o)) * Math.PI) / 180;
  return { x: c.x + arm * Math.cos(a), y: c.y + arm * Math.sin(a) };
}

/** Rotation qui place la poignée de rotation sur `at`. */
export function rotationFromHandle(o: Osteotomy, at: Point): Transform {
  const c = displayedPivot(o.transform);
  if (Math.hypot(at.x - c.x, at.y - c.y) < 1e-6) return o.transform;
  return { ...o.transform, rotationDeg: normalizeDeg180(bearingDeg(c, at) - restHandleDeg(o)) };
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

/* ------------------------------------------------------------- lame (scie circulaire) */

type ArcCut = Extract<OsteotomyCut, { kind: "arc" }>;

/** Ouverture par défaut de la lame : demi-cercle, la corde passe par le centre. */
export const BLADE_SWEEP_DEFAULT = 180;
/** Bornes de l'ouverture réglable (degrés). */
export const BLADE_SWEEP_RANGE = { min: 60, max: 300, step: 5 } as const;

/** Milieu de l'arc (degrés, sens horaire du plan). */
export function arcMidDeg(cut: ArcCut): number {
  return normalizeDeg180(cut.startDeg + arcSweepDeg(cut.startDeg, cut.endDeg) / 2);
}

/** Direction de l'anneau d'orientation : à l'opposé du milieu de l'arc. */
export function bladeRingDeg(cut: ArcCut): number {
  return normalizeDeg180(arcMidDeg(cut) + 180);
}

/** Distance centre → anneau d'orientation (px image) : un peu au-delà du cercle de lame. */
export function bladeRingArmPx(cut: ArcCut): number {
  return cut.radiusPx * 1.25;
}

/** Point de l'anneau d'orientation d'une lame non tournée. */
export function bladeRingPoint(cut: ArcCut): Point {
  const a = (bladeRingDeg(cut) * Math.PI) / 180;
  const arm = bladeRingArmPx(cut);
  return { x: cut.center.x + arm * Math.cos(a), y: cut.center.y + arm * Math.sin(a) };
}

/** Lame centrée sur `center`, arc tourné vers `midDeg`, ouverte de `sweepDeg`. */
export function bladeCut(
  center: Point,
  radiusPx: number,
  midDeg: number,
  sweepDeg = BLADE_SWEEP_DEFAULT,
): ArcCut {
  return {
    kind: "arc",
    center,
    radiusPx,
    startDeg: normalizeDeg180(midDeg - sweepDeg / 2),
    endDeg: normalizeDeg180(midDeg + sweepDeg / 2),
  };
}

/** Recul de l'interligne par défaut au-delà du centre, en fraction du rayon (côté proximal). */
export const DEFAULT_LIMIT_OFFSET = 0.6;

/**
 * Interligne par défaut : droite parallèle à la corde de la lame, reculée de 0,6 r du côté
 * proximal (à l'opposé de l'arc), assez longue pour être saisie aux deux bouts. Le fragment va
 * donc de l'arc jusqu'à elle ; on la glisse ensuite sur l'interligne fémoro-tibial.
 */
export function defaultBladeLimit(cut: ArcCut): { a: Point; b: Point } {
  const mid = (arcMidDeg(cut) * Math.PI) / 180;
  const off = cut.radiusPx * DEFAULT_LIMIT_OFFSET;
  const c = { x: cut.center.x - off * Math.cos(mid), y: cut.center.y - off * Math.sin(mid) };
  const t = mid + Math.PI / 2;
  const h = cut.radiusPx * 1.3;
  const dx = h * Math.cos(t);
  const dy = h * Math.sin(t);
  return { a: { x: c.x - dx, y: c.y - dy }, b: { x: c.x + dx, y: c.y + dy } };
}

/** L'interligne est-il encore celui par défaut (il suit alors la lame) ? */
export function limitFollowsBlade(cut: ArcCut): boolean {
  const l = cut.limit;
  if (!l) return true;
  const d = defaultBladeLimit(cut);
  const near = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5;
  return near(l.a, d.a) && near(l.b, d.b);
}

/** Oriente la lame : l'anneau va vers `at`, l'arc passe de l'autre côté (ouverture conservée). */
export function orientBlade(cut: ArcCut, at: Point): ArcCut {
  if (Math.hypot(at.x - cut.center.x, at.y - cut.center.y) < 1e-6) return cut;
  const sweep = arcSweepDeg(cut.startDeg, cut.endDeg);
  const next = bladeCut(cut.center, cut.radiusPx, bearingDeg(cut.center, at) + 180, sweep);
  return withLimit(cut, next);
}

/** Change l'ouverture de la lame autour du même milieu. */
export function setBladeSweep(cut: ArcCut, sweepDeg: number): ArcCut {
  const s = Math.min(BLADE_SWEEP_RANGE.max, Math.max(BLADE_SWEEP_RANGE.min, sweepDeg));
  return withLimit(cut, bladeCut(cut.center, cut.radiusPx, arcMidDeg(cut), s));
}

/** Reporte l'interligne : celui par défaut suit la lame, celui posé sur l'os ne bouge pas. */
export function withLimit(prev: ArcCut, next: ArcCut): ArcCut {
  if (!prev.limit) return next;
  return { ...next, limit: limitFollowsBlade(prev) ? defaultBladeLimit(next) : prev.limit };
}

/** Déplace une extrémité de l'interligne. */
export function setBladeLimitEnd(cut: ArcCut, end: "a" | "b", at: Point): ArcCut {
  const l = cut.limit ?? defaultBladeLimit(cut);
  return { ...cut, limit: { ...l, [end]: at } };
}

/**
 * Déplace la lame entière (centre de coupe ET pivot). Le fragment n'ayant pas encore bougé, le
 * pivot reste au centre de la lame, comme une scie posée sur l'os.
 */
export function moveBlade(o: Osteotomy, at: Point): Osteotomy {
  if (o.cut.kind !== "arc") return o;
  const cut = o.cut;
  const moved: ArcCut = { ...cut, center: at };
  if (cut.limit && limitFollowsBlade(cut)) {
    const dx = at.x - cut.center.x;
    const dy = at.y - cut.center.y;
    moved.limit = {
      a: { x: cut.limit.a.x + dx, y: cut.limit.a.y + dy },
      b: { x: cut.limit.b.x + dx, y: cut.limit.b.y + dy },
    };
  }
  return {
    ...o,
    cut: moved,
    transform: { ...o.transform, pivot: at, translation: { x: 0, y: 0 } },
  };
}

/**
 * Déplacement du plateau le long de la lame pour une rotation donnée : longueur d'arc (r·θ) et
 * corde (2r·sin θ/2), en pixels image, signés comme la rotation.
 */
export function bladeTravelPx(o: Osteotomy): { arc: number; chord: number } | null {
  if (o.cut.kind !== "arc") return null;
  const th = (o.transform.rotationDeg * Math.PI) / 180;
  const r = o.cut.radiusPx;
  return { arc: r * th, chord: 2 * r * Math.sin(th / 2) };
}

/**
 * Lame TPLO : la corde suit le plateau tibial et passe par le centre, l'arc part du côté distal
 * (vers le point de l'axe le plus éloigné du centre, sinon vers le bas de l'image). Le fragment
 * est limité par l'interligne (le plateau s'il est tracé) : tout le tibia proximal à l'arc, rien
 * du fémur.
 */
/** Marge de l'interligne au-dessus du plateau, en fraction du rayon de lame (D63). */
export const JOINT_LINE_MARGIN = 0.12;

export function tploBladeCut(
  center: Point,
  radiusPx: number,
  plateau: readonly [Point, Point] | null,
  axis: readonly [Point, Point] | null,
): ArcCut {
  let distal = { x: 0, y: 1 };
  if (axis) {
    const far =
      Math.hypot(axis[0].x - center.x, axis[0].y - center.y) >
      Math.hypot(axis[1].x - center.x, axis[1].y - center.y)
        ? axis[0]
        : axis[1];
    const d = { x: far.x - center.x, y: far.y - center.y };
    if (Math.hypot(d.x, d.y) > 1e-6) distal = d;
  }
  let mid = radToDeg(Math.atan2(distal.y, distal.x));
  if (plateau) {
    const a = radToDeg(Math.atan2(plateau[1].y - plateau[0].y, plateau[1].x - plateau[0].x));
    // Perpendiculaire au plateau, du côté distal.
    const n1 = a + 90;
    const dot =
      Math.cos((n1 * Math.PI) / 180) * distal.x + Math.sin((n1 * Math.PI) / 180) * distal.y;
    mid = dot >= 0 ? n1 : a - 90;
  }
  const cut = bladeCut(center, radiusPx, mid, BLADE_SWEEP_DEFAULT);
  if (!plateau) return { ...cut, limit: defaultBladeLimit(cut) };
  // Interligne : le plateau remonté de JOINT_LINE_MARGIN·r côté proximal, pour garder le bombement
  // caudal du plateau (au-dessus de la droite entre ses deux points) dans le fragment.
  const m = JOINT_LINE_MARGIN * radiusPx;
  const ux = -Math.cos((mid * Math.PI) / 180) * m;
  const uy = -Math.sin((mid * Math.PI) / 180) * m;
  return {
    ...cut,
    limit: {
      a: { x: plateau[0].x + ux, y: plateau[0].y + uy },
      b: { x: plateau[1].x + ux, y: plateau[1].y + uy },
    },
  };
}
