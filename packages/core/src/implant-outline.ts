/**
 * Contours d'implants GÉNÉRIQUES calculés à partir de dimensions (phase 5).
 *
 * Repère local de l'implant, en millimètres : origine au CENTRE de l'implant, axe principal le
 * long de +y (vers le bas). Ainsi, une rotation de 0° place l'implant vertical, ce qui correspond
 * à l'orientation habituelle d'un os long sur une radiographie.
 *
 * Les formes sont volontairement schématiques (plaques en stade, vis à filet stylisé, cupule
 * hémisphérique…) : elles servent à juger l'encombrement et la longueur, pas à reproduire un
 * produit. Aucun dessin de fabricant n'est utilisé.
 */
import type { ImplantDimensions, ImplantShape, Point } from "@orthoplan/plan-schema";
import { missingDimensions } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { degToRad } from "./vec.js";

export interface ImplantOutline {
  /** Contours fermés. */
  polygons: Point[][];
  /** Traits ouverts (filet, détails internes). */
  polylines: Point[][];
  /** Trous (cercles). */
  holes: { center: Point; radius: number }[];
}

const ARC_STEPS = 10;
const P = (x: number, y: number): Point => ({ x, y });

/** Arc de cercle échantillonné, angles en radians (sens du repère image, y vers le bas). */
function arc(c: Point, r: number, from: number, to: number, steps = ARC_STEPS): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    out.push(P(c.x + r * Math.cos(a), c.y + r * Math.sin(a)));
  }
  return out;
}

/** Stade (rectangle aux extrémités arrondies) centré, axe le long de y. */
function stadium(length: number, width: number, cx = 0, cy = 0): Point[] {
  const r = Math.min(width / 2, length / 2);
  const top = cy - length / 2 + r;
  const bottom = cy + length / 2 - r;
  return [...arc(P(cx, top), r, Math.PI, 2 * Math.PI), ...arc(P(cx, bottom), r, 0, Math.PI)];
}

/** Trous répartis le long de l'axe y, centrés sur [y0 ; y1]. */
function holesAlong(
  n: number,
  y0: number,
  y1: number,
  radius: number,
  spacing?: number,
  x = 0,
): ImplantOutline["holes"] {
  if (n <= 0) return [];
  const span = y1 - y0;
  const step = spacing ?? span / n;
  const used = step * (n - 1);
  const start = (y0 + y1) / 2 - used / 2;
  return Array.from({ length: n }, (_, i) => ({ center: P(x, start + i * step), radius }));
}

function plate(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const r = (d.holeDiameterMm ?? W * 0.4) / 2;
  return {
    polygons: [stadium(L, W)],
    polylines: [],
    holes: holesAlong(d.holes ?? 0, -L / 2 + W / 2, L / 2 - W / 2, r, d.holeSpacingMm),
  };
}

/**
 * Plaque à tête (T ou TPLO) : tête élargie en haut, partie droite en dessous. La variante TPLO
 * dispose les trous de tête en arc (schéma générique, pas un dessin de produit).
 */
function headPlate(d: ImplantDimensions, arcHead: boolean): ImplantOutline {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const HW = Math.max(d.headWidthMm!, W);
  const HL = Math.min(d.headLengthMm!, L * 0.8);
  const r = (d.holeDiameterMm ?? W * 0.4) / 2;
  const top = -L / 2;
  const neck = top + HL;
  const taper = Math.min(W, (L - HL) / 3);
  const hr = Math.min(HL / 2, HW / 4);
  const polygon: Point[] = [
    ...arc(P(-HW / 2 + hr, top + hr), hr, Math.PI, 1.5 * Math.PI, 5),
    ...arc(P(HW / 2 - hr, top + hr), hr, 1.5 * Math.PI, 2 * Math.PI, 5),
    P(HW / 2, neck),
    P(W / 2, neck + taper),
    ...arc(P(0, L / 2 - W / 2), W / 2, 0, Math.PI),
    P(-W / 2, neck + taper),
    P(-HW / 2, neck),
  ];
  const nh = d.headHoles ?? 0;
  const headY = top + HL / 2;
  const headHoles: ImplantOutline["holes"] = [];
  const spread = HW - 2 * r - Math.max(1, r);
  for (let i = 0; i < nh; i++) {
    const t = nh === 1 ? 0.5 : i / (nh - 1);
    const x = -spread / 2 + t * spread;
    // En arc : les trous extrêmes descendent légèrement.
    const y = arcHead ? headY + HL * 0.22 * (2 * Math.abs(t - 0.5)) ** 2 - HL * 0.08 : headY;
    headHoles.push({ center: P(x, y), radius: r });
  }
  return {
    polygons: [polygon],
    polylines: [],
    holes: [
      ...headHoles,
      ...holesAlong(d.holes ?? 0, neck + taper * 0.5, L / 2 - W / 2, r, d.holeSpacingMm),
    ],
  };
}

/** Vis : tête au-dessus du centre de la longueur filetée, pointe en bas, filet stylisé. */
function screw(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const D = d.diameterMm!;
  const HD = Math.max(d.headDiameterMm ?? D * 1.8, D);
  const HH = Math.max(D * 0.6, 0.8);
  const top = -L / 2;
  const tip = Math.min(D * 0.8, L / 3);
  const core = D * 0.35;
  const head: Point[] = [
    P(-HD / 2, top - HH),
    P(HD / 2, top - HH),
    P(HD / 2, top - HH * 0.3),
    P(D / 2, top),
    P(-D / 2, top),
    P(-HD / 2, top - HH * 0.3),
  ];
  const shaft: Point[] = [
    P(-core, top),
    P(core, top),
    P(core, L / 2 - tip),
    P(0, L / 2),
    P(-core, L / 2 - tip),
  ];
  // Filet : dents en dents de scie de chaque côté (pas ≈ 0,4 × diamètre).
  const pitch = Math.max(D * 0.4, 0.3);
  const threads: Point[][] = [];
  for (const side of [-1, 1]) {
    const line: Point[] = [];
    for (let y = top; y <= L / 2 - tip + 1e-9; y += pitch) {
      line.push(P(side * core, y));
      if (y + pitch / 2 <= L / 2 - tip) line.push(P((side * D) / 2, y + pitch / 2));
    }
    line.push(P(0, L / 2));
    threads.push(line);
  }
  return { polygons: [head, shaft], polylines: threads, holes: [] };
}

/** Broche ou fil : cylindre fin à pointe trocart. */
function pin(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const D = d.diameterMm!;
  const tip = Math.min(D * 1.5, L / 4);
  return {
    polygons: [
      [
        P(-D / 2, -L / 2),
        P(D / 2, -L / 2),
        P(D / 2, L / 2 - tip),
        P(0, L / 2),
        P(-D / 2, L / 2 - tip),
      ],
    ],
    polylines: [],
    holes: [],
  };
}

/** Clou verrouillé : cylindre arrondi, trous de verrouillage répartis aux deux extrémités. */
function nail(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const D = d.diameterMm!;
  const n = d.holes ?? 0;
  const r = (d.holeDiameterMm ?? D * 0.45) / 2;
  const holes: ImplantOutline["holes"] = [];
  const nTop = Math.ceil(n / 2);
  const gap = Math.max(D * 1.6, r * 3);
  for (let i = 0; i < nTop; i++)
    holes.push({ center: P(0, -L / 2 + D * 1.5 + i * gap), radius: r });
  for (let i = 0; i < n - nTop; i++)
    holes.push({ center: P(0, L / 2 - D * 1.5 - i * gap), radius: r });
  return { polygons: [stadium(L, D)], polylines: [], holes };
}

/** Cage : bloc rectangulaire, évidement central figuré par un trait. */
function cage(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const m = Math.min(W, L) * 0.22;
  return {
    polygons: [[P(-W / 2, -L / 2), P(W / 2, -L / 2), P(W / 2, L / 2), P(-W / 2, L / 2)]],
    polylines: [
      [
        P(-W / 2 + m, -L / 2 + m),
        P(W / 2 - m, -L / 2 + m),
        P(W / 2 - m, L / 2 - m),
        P(-W / 2 + m, L / 2 - m),
        P(-W / 2 + m, -L / 2 + m),
      ],
    ],
    holes: [],
  };
}

/** Cupule : hémisphère, dôme vers le haut (−y), bord sur l'axe des x ; centre = centre de rotation. */
function cup(d: ImplantDimensions): ImplantOutline {
  const R = d.diameterMm! / 2;
  const wall = R * 0.16;
  return {
    polygons: [[...arc(P(0, 0), R, Math.PI, 2 * Math.PI, 24)]],
    polylines: [arc(P(0, 0), R - wall, Math.PI, 2 * Math.PI, 24)],
    holes: [],
  };
}

/** Tige fémorale : corps effilé, col oblique vers le haut et le côté (−x). */
function stem(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const top = -L / 2;
  const distal = W * 0.32;
  const neckLen = Math.min(L * 0.22, W * 1.4);
  const neckW = W * 0.38;
  const body: Point[] = [
    P(-W / 2, top + W * 0.25),
    P(W / 2 - W * 0.15, top),
    P(W / 2, top + W * 0.6),
    P(distal / 2, L / 2 - distal / 2),
    ...arc(P(0, L / 2 - distal / 2), distal / 2, 0, Math.PI, 6),
    P(-W / 2 + W * 0.05, top + L * 0.45),
  ];
  // Col à 45° depuis le haut-médial du corps.
  const base = P(-W * 0.15, top + W * 0.15);
  const dir = P(-Math.SQRT1_2, -Math.SQRT1_2);
  const n = P(-dir.y, dir.x);
  const end = P(base.x + dir.x * neckLen, base.y + dir.y * neckLen);
  const neck: Point[] = [
    P(base.x + (n.x * neckW) / 2, base.y + (n.y * neckW) / 2),
    P(end.x + (n.x * neckW) / 2.6, end.y + (n.y * neckW) / 2.6),
    P(end.x - (n.x * neckW) / 2.6, end.y - (n.y * neckW) / 2.6),
    P(base.x - (n.x * neckW) / 2, base.y - (n.y * neckW) / 2),
  ];
  return { polygons: [body, neck], polylines: [], holes: [] };
}

/** Tête fémorale : sphère ; le centre de l'implant est le centre de rotation. */
function head(d: ImplantDimensions): ImplantOutline {
  const R = d.diameterMm! / 2;
  return {
    polygons: [arc(P(0, 0), R, 0, 2 * Math.PI, 40).slice(0, -1)],
    polylines: [[P(-R * 0.25, R), P(-R * 0.18, R * 0.35), P(R * 0.18, R * 0.35), P(R * 0.25, R)]],
    holes: [],
  };
}

function rect(d: ImplantDimensions): ImplantOutline {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  return {
    polygons: [[P(-W / 2, -L / 2), P(W / 2, -L / 2), P(W / 2, L / 2), P(-W / 2, L / 2)]],
    polylines: [],
    holes: [],
  };
}

/** Contour d'un implant en millimètres (repère local). */
export function implantOutline(shape: ImplantShape, d: ImplantDimensions): ImplantOutline {
  const miss = missingDimensions(shape, d);
  if (miss.length)
    throw new GeometryError("INVALID_INPUT", `dimensions manquantes : ${miss.join(", ")}`);
  switch (shape) {
    case "plate":
      return plate(d);
    case "tPlate":
      return headPlate(d, false);
    case "tploPlate":
      return headPlate(d, true);
    case "screw":
      return screw(d);
    case "pin":
      return pin(d);
    case "nail":
      return nail(d);
    case "cage":
      return cage(d);
    case "cup":
      return cup(d);
    case "stem":
      return stem(d);
    case "head":
      return head(d);
    case "rect":
      return rect(d);
  }
}

export interface ImplantPlacement {
  /** Centre de l'implant, en pixels de l'image. */
  position: Point;
  /** Rotation en degrés, sens horaire positif dans le repère image (y vers le bas). */
  rotationDeg: number;
  /** Miroir gauche/droite dans le repère de l'implant (avant rotation). */
  flipped: boolean;
  /** Calibration de l'image. */
  mmPerPx: number;
}

/** Point du repère implant (mm) → pixels de l'image. */
export function implantToImage(p: Point, pl: ImplantPlacement): Point {
  if (!(pl.mmPerPx > 0)) throw new GeometryError("INVALID_INPUT", "calibration requise");
  const k = 1 / pl.mmPerPx;
  const x = (pl.flipped ? -p.x : p.x) * k;
  const y = p.y * k;
  const a = degToRad(pl.rotationDeg);
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: pl.position.x + x * c - y * s, y: pl.position.y + x * s + y * c };
}

/** Contour placé sur l'image : mêmes éléments, en pixels de l'image. */
export function placeImplantOutline(o: ImplantOutline, pl: ImplantPlacement): ImplantOutline {
  const f = (p: Point) => implantToImage(p, pl);
  return {
    polygons: o.polygons.map((poly) => poly.map(f)),
    polylines: o.polylines.map((l) => l.map(f)),
    holes: o.holes.map((h) => ({ center: f(h.center), radius: h.radius / pl.mmPerPx })),
  };
}

/** Boîte englobante d'un contour (mêmes unités que le contour). */
export function outlineBounds(o: ImplantOutline): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const pts = [
    ...o.polygons.flat(),
    ...o.polylines.flat(),
    ...o.holes.flatMap((h) => [
      P(h.center.x - h.radius, h.center.y - h.radius),
      P(h.center.x + h.radius, h.center.y + h.radius),
    ]),
  ];
  if (pts.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}

/* ------------------------------------------------------------------ collisions simples */

const cross = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Enveloppe convexe (chaîne monotone d'Andrew), sens trigonométrique du repère. */
export function convexHull(points: readonly Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Deux polygones convexes se chevauchent-ils ? (axes séparateurs ; un simple contact ne compte pas) */
export function convexPolygonsOverlap(
  a: readonly Point[],
  b: readonly Point[],
  eps = 1e-9,
): boolean {
  if (a.length === 0 || b.length === 0) return false;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const n = { x: q.y - p.y, y: p.x - q.x };
      if (n.x === 0 && n.y === 0) continue;
      const proj = (pts: readonly Point[]) => {
        let min = Infinity;
        let max = -Infinity;
        for (const r of pts) {
          const d = r.x * n.x + r.y * n.y;
          if (d < min) min = d;
          if (d > max) max = d;
        }
        return [min, max] as const;
      };
      const [aMin, aMax] = proj(a);
      const [bMin, bMax] = proj(b);
      const scale = Math.hypot(n.x, n.y);
      if (aMax - bMin <= eps * scale || bMax - aMin <= eps * scale) return false;
    }
  }
  return true;
}

/**
 * Collision SIMPLE entre deux implants placés (mêmes unités) : on compare les enveloppes
 * convexes de leurs contours. Approximation volontairement prudente — une vis posée dans un trou
 * de plaque est signalée comme chevauchement ; c'est au chirurgien de juger.
 */
export function implantOutlinesOverlap(a: ImplantOutline, b: ImplantOutline): boolean {
  const ha = convexHull(a.polygons.flat());
  const hb = convexHull(b.polygons.flat());
  return convexPolygonsOverlap(ha, hb);
}
