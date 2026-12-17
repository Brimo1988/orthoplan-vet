/**
 * Ostéotomie virtuelle : contour du fragment découpé, appartenance d'un point au fragment et
 * transformations utiles au repositionnement (alignement sur deux repères).
 *
 * Toutes les coordonnées sont en pixels de l'image originale (y vers le bas). « Gauche » d'une
 * droite a→b désigne le côté situé à gauche À L'ÉCRAN quand on parcourt la droite de a vers b.
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { type FragmentTransform } from "./transform.js";
import { cross, degToRad, normalizeDeg180, radToDeg, sub } from "./vec.js";

export type OsteotomyCut =
  | { kind: "polygon"; points: readonly Point[] }
  | { kind: "line"; a: Point; b: Point; keepSide: "left" | "right" }
  | {
      kind: "arc";
      center: Point;
      radiusPx: number;
      startDeg: number;
      endDeg: number;
      /**
       * Interligne articulaire (deux points) : le fragment s'arrête à cette droite (rien côté
       * fémur) et englobe toute la partie proximale du tibia entre l'arc et cette droite.
       */
      limit?: { a: Point; b: Point };
    };

/** Côté d'un point par rapport à la droite orientée a→b (à l'écran, y vers le bas). */
export function lineSide(a: Point, b: Point, p: Point): "left" | "right" | "on" {
  const c = cross(sub(b, a), sub(p, a));
  if (Math.abs(c) < 1e-9) return "on";
  // Repère y-bas : un produit vectoriel négatif correspond à la gauche visuelle.
  return c < 0 ? "left" : "right";
}

/** Point dans un polygone (règle pair-impair). Les points du bord peuvent être classés d'un côté ou de l'autre. */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const pi = polygon[i]!;
    const pj = polygon[j]!;
    if (pi.y > p.y !== pj.y > p.y) {
      const xCross = ((pj.x - pi.x) * (p.y - pi.y)) / (pj.y - pi.y) + pi.x;
      if (p.x < xCross) inside = !inside;
    }
  }
  return inside;
}

/** Découpe de Sutherland-Hodgman d'un polygone par le demi-plan `keepSide` de la droite a→b. */
export function clipPolygonByLine(
  polygon: readonly Point[],
  a: Point,
  b: Point,
  keepSide: "left" | "right",
): Point[] {
  const d = sub(b, a);
  if (!(Math.hypot(d.x, d.y) > 0)) {
    throw new GeometryError("DEGENERATE", "ligne de coupe définie par deux points confondus");
  }
  const sgn = keepSide === "left" ? -1 : 1;
  const value = (p: Point) => sgn * cross(d, sub(p, a)); // ≥ 0 : côté conservé
  const out: Point[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const cur = polygon[i]!;
    const prev = polygon[(i + polygon.length - 1) % polygon.length]!;
    const vc = value(cur);
    const vp = value(prev);
    if (vc >= 0) {
      if (vp < 0) out.push(interpolate(prev, cur, vp / (vp - vc)));
      out.push(cur);
    } else if (vp >= 0) {
      out.push(interpolate(prev, cur, vp / (vp - vc)));
    }
  }
  return out;
}

const interpolate = (p: Point, q: Point, t: number): Point => ({
  x: p.x + (q.x - p.x) * t,
  y: p.y + (q.y - p.y) * t,
});

/** Étendue angulaire (degrés, dans ]0°, 360°]) parcourue en sens horaire de `startDeg` à `endDeg`. */
export function arcSweepDeg(startDeg: number, endDeg: number): number {
  let s = (endDeg - startDeg) % 360;
  if (s <= 0) s += 360;
  return s;
}

/**
 * Contour fermé du fragment (pixels image).
 *  - polygone : les sommets tels quels ;
 *  - ligne : le rectangle de l'image restreint au côté conservé ;
 *  - arc : segment circulaire limité par l'arc (parcouru en sens horaire de `startDeg` à `endDeg`)
 *    et par sa corde. Pour une TPLO, on trace l'arc sur la face proximale de la coupe en
 *    englobant le plateau tibial.
 */
export function fragmentPolygon(
  cut: OsteotomyCut,
  imageWidthPx: number,
  imageHeightPx: number,
  arcSegments = 72,
): Point[] {
  switch (cut.kind) {
    case "polygon":
      if (cut.points.length < 3) {
        throw new GeometryError("INVALID_INPUT", "un fragment polygonal exige au moins 3 points");
      }
      return cut.points.map((p) => ({ x: p.x, y: p.y }));
    case "line":
      return clipPolygonByLine(
        [
          { x: 0, y: 0 },
          { x: imageWidthPx, y: 0 },
          { x: imageWidthPx, y: imageHeightPx },
          { x: 0, y: imageHeightPx },
        ],
        cut.a,
        cut.b,
        cut.keepSide,
      );
    case "arc": {
      if (!(cut.radiusPx > 0)) {
        throw new GeometryError("INVALID_INPUT", "le rayon de l'arc doit être strictement positif");
      }
      const sweep = arcSweepDeg(cut.startDeg, cut.endDeg);
      const n = Math.max(2, Math.ceil((arcSegments * sweep) / 360));
      const pts: Point[] = [];
      for (let i = 0; i <= n; i++) {
        const t = degToRad(cut.startDeg + (sweep * i) / n);
        pts.push({
          x: cut.center.x + cut.radiusPx * Math.cos(t),
          y: cut.center.y + cut.radiusPx * Math.sin(t),
        });
      }
      return cut.limit ? limitArcFragment(pts, cut.limit.a, cut.limit.b, cut.center) : pts;
    }
  }
}

/**
 * Fragment d'arc limité par l'interligne (TPLO) : l'arc, puis ses extrémités prolongées
 * perpendiculairement jusqu'à l'interligne, le tout découpé du côté de l'arc. Ainsi le plateau
 * entier est pris dans le fragment et rien n'est pris au-delà de l'interligne (fémur).
 */
export function limitArcFragment(
  arc: readonly Point[],
  a: Point,
  b: Point,
  center: Point,
): Point[] {
  const d = sub(b, a);
  const len2 = d.x * d.x + d.y * d.y;
  if (!(len2 > 1e-9) || arc.length < 2) return [...arc];
  const foot = (p: Point): Point => {
    const t = ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / len2;
    return { x: a.x + d.x * t, y: a.y + d.y * t };
  };
  const first = arc[0]!;
  const last = arc[arc.length - 1]!;
  const poly = [...arc, foot(last), foot(first)];
  // Côté conservé : celui du milieu de l'arc (le tibia), sinon celui du centre.
  const mid = arc[Math.floor(arc.length / 2)]!;
  let side = lineSide(a, b, mid);
  if (side === "on") side = lineSide(a, b, center);
  if (side === "on") return poly;
  return clipPolygonByLine(poly, a, b, side);
}

/** Angle (degrés) d'un point vu depuis un centre, dans la convention horaire du plan. */
export function bearingDeg(center: Point, p: Point): number {
  return normalizeDeg180(radToDeg(Math.atan2(p.y - center.y, p.x - center.x)));
}

/**
 * Déplacement rigide qui amène le segment source [s0, s1] sur la direction du segment cible
 * [t0, t1], avec s0 posé exactement sur t0 (pivot = s0). Sert à la réduction des fractures :
 * deux repères du fragment, deux positions visées.
 */
export function rigidAlign(
  source: readonly [Point, Point],
  target: readonly [Point, Point],
): FragmentTransform {
  const vs = sub(source[1], source[0]);
  const vt = sub(target[1], target[0]);
  if (!(Math.hypot(vs.x, vs.y) > 0) || !(Math.hypot(vt.x, vt.y) > 0)) {
    throw new GeometryError("DEGENERATE", "repères d'alignement confondus");
  }
  const rotationDeg = normalizeDeg180(radToDeg(Math.atan2(vt.y, vt.x) - Math.atan2(vs.y, vs.x)));
  return {
    pivot: { x: source[0].x, y: source[0].y },
    rotationDeg,
    translation: sub(target[0], source[0]),
  };
}

/** Sélectionne une taille dans une liste : la plus proche, ou la plus petite ≥ valeur (« up »). */
export function pickSize(
  sizes: readonly number[],
  value: number,
  mode: "nearest" | "up" = "nearest",
): number | null {
  const sorted = [...sizes].filter(Number.isFinite).sort((x, y) => x - y);
  if (sorted.length === 0 || !Number.isFinite(value)) return null;
  if (mode === "up") return sorted.find((s) => s >= value - 1e-9) ?? null;
  return sorted.reduce((best, s) => (Math.abs(s - value) < Math.abs(best - value) ? s : best));
}
