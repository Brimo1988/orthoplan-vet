/**
 * Cercles : cercle passant par 3 points, et ajustement d'un cercle sur N points (tête fémorale,
 * cotyle, bille de calibration, plateau tibial…).
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { add, cross, distancePx, dot, norm, sub } from "./vec.js";

export interface Circle {
  center: Point;
  radiusPx: number;
}

export interface CircleFit extends Circle {
  /** Écart quadratique moyen des points au cercle ajusté (px). 0 si les points sont exactement sur un cercle. */
  rmsResidualPx: number;
}

/** Cercle circonscrit à trois points. Lève DEGENERATE si les points sont alignés ou confondus. */
export function circleFrom3Points(a: Point, b: Point, c: Point): Circle {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const d = 2 * cross(ab, ac);
  const scaleRef = norm(ab) * norm(ac);
  if (!(scaleRef > 0) || Math.abs(d) <= 1e-12 * scaleRef) {
    throw new GeometryError("DEGENERATE", "points alignés ou confondus : aucun cercle unique");
  }
  const ab2 = dot(ab, ab);
  const ac2 = dot(ac, ac);
  const u = { x: (ab2 * ac.y - ac2 * ab.y) / d, y: (ac2 * ab.x - ab2 * ac.x) / d };
  return { center: add(a, u), radiusPx: norm(u) };
}

/** Résout un système 3×3 par élimination de Gauss avec pivot partiel. Renvoie null si singulier. */
function solve3(m: number[][], rhs: number[]): number[] | null {
  const a = m.map((row, i) => [...row, rhs[i] as number]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(a[r]![col]!) > Math.abs(a[piv]![col]!)) piv = r;
    }
    if (Math.abs(a[piv]![col]!) < 1e-300) return null;
    [a[col], a[piv]] = [a[piv]!, a[col]!];
    for (let r = col + 1; r < 3; r++) {
      const f = a[r]![col]! / a[col]![col]!;
      for (let k = col; k < 4; k++) a[r]![k]! -= f * a[col]![k]!;
    }
  }
  const x = [0, 0, 0];
  for (let r = 2; r >= 0; r--) {
    let s = a[r]![3]!;
    for (let k = r + 1; k < 3; k++) s -= a[r]![k]! * x[k]!;
    x[r] = s / a[r]![r]!;
  }
  return x;
}

const MAX_ITERATIONS = 100;

/**
 * Ajustement d'un cercle par moindres carrés GÉOMÉTRIQUES (minimise la somme des carrés des
 * distances des points au cercle).
 *
 * 1. Estimation initiale algébrique (méthode de Kåsa, coordonnées centrées).
 * 2. Raffinement de Gauss-Newton sur la distance géométrique, jusqu'à convergence.
 *
 * L'étape 2 corrige le biais connu de Kåsa (rayon surestimé) quand les points sont bruités ou ne
 * couvrent qu'un arc, situation fréquente pour une tête fémorale partiellement visible.
 * Lève INVALID_INPUT (< 3 points) ou DEGENERATE (points alignés ou confondus).
 */
export function fitCircle(points: readonly Point[]): CircleFit {
  const n = points.length;
  if (n < 3) throw new GeometryError("INVALID_INPUT", "au moins 3 points requis");

  // --- 1. Kåsa centré ---
  let mx = 0;
  let my = 0;
  for (const p of points) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of points) {
    const u = p.x - mx;
    const v = p.y - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  const spread = suu + svv;
  if (!(spread > 0) || det <= 1e-12 * spread * spread) {
    throw new GeometryError("DEGENERATE", "points alignés ou confondus : aucun cercle ajustable");
  }
  const bu = (suuu + suvv) / 2;
  const bv = (svvv + svuu) / 2;
  let cx = (bu * svv - bv * suv) / det;
  let cy = (bv * suu - bu * suv) / det;
  let r = Math.sqrt(cx * cx + cy * cy + spread / n);
  cx += mx;
  cy += my;

  // --- 2. Gauss-Newton géométrique ---
  const tol = 1e-12 * Math.max(1, r);
  for (let it = 0; it < MAX_ITERATIONS; it++) {
    const jtj = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    const jtr = [0, 0, 0];
    for (const p of points) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d = Math.hypot(dx, dy);
      if (d === 0) continue; // point au centre : dérivée indéfinie, ignoré pour ce pas
      const j = [-dx / d, -dy / d, -1];
      const res = d - r;
      for (let i = 0; i < 3; i++) {
        jtr[i]! += j[i]! * res;
        for (let k = 0; k < 3; k++) jtj[i]![k]! += j[i]! * j[k]!;
      }
    }
    const step = solve3(
      jtj,
      jtr.map((v) => -v),
    );
    if (!step) break;
    cx += step[0]!;
    cy += step[1]!;
    r += step[2]!;
    if (Math.hypot(step[0]!, step[1]!, step[2]!) < tol) break;
  }
  r = Math.abs(r);

  const center = { x: cx, y: cy };
  let ss = 0;
  for (const p of points) {
    const e = distancePx(p, center) - r;
    ss += e * e;
  }
  return { center, radiusPx: r, rmsResidualPx: Math.sqrt(ss / n) };
}
