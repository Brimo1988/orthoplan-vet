/**
 * Formes d'implants à l'échelle réelle, en millimètres, dans le repère LOCAL de l'implant :
 * axe x = grand axe (longueur), origine au centre de la boîte englobante, y vers le bas
 * (même convention que le repère image).
 *
 * Les formes sont volontairement schématiques et originales : elles reproduisent l'encombrement
 * (longueur, largeur, trous) utile à la planification, jamais le dessin d'un produit existant.
 */
import type { Dimensions, ImplantType } from "./model.js";

export interface Pt {
  x: number;
  y: number;
}
export interface Hole {
  x: number;
  y: number;
  r: number;
  /**
   * Trou oblong (trou « combiné » ou de compression) : distance entre les centres des deux
   * demi-cercles, le long du grand axe (x local). Absent ou 0 : trou rond.
   */
  len?: number;
}
export interface ImplantShape {
  /** Contour fermé (sens quelconque). */
  outline: Pt[];
  /** Trous de vis (dessinés évidés). */
  holes: Hole[];
  /** Détails dessinés en trait fin (filets, cône morse…). Chaque tracé est une polyligne. */
  details: Pt[][];
}

const TAU = Math.PI * 2;

function arc(c: Pt, rx: number, ry: number, fromRad: number, toRad: number, n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = fromRad + ((toRad - fromRad) * i) / n;
    out.push({ x: c.x + rx * Math.cos(t), y: c.y + ry * Math.sin(t) });
  }
  return out;
}

function circle(c: Pt, r: number, n = 32): Pt[] {
  return arc(c, r, r, 0, TAU, n).slice(0, n);
}

/** Rectangle aux extrémités arrondies (stade), centré sur l'origine. */
function stadium(length: number, width: number, n = 10): Pt[] {
  const r = Math.min(width / 2, length / 2);
  const cx = length / 2 - r;
  return [
    ...arc({ x: cx, y: 0 }, r, r, -Math.PI / 2, Math.PI / 2, n),
    ...arc({ x: -cx, y: 0 }, r, r, Math.PI / 2, (3 * Math.PI) / 2, n),
  ];
}

function evenlySpaced(from: number, to: number, count: number): number[] {
  if (count <= 0) return [];
  const pitch = (to - from) / count;
  return Array.from({ length: count }, (_, i) => from + pitch * (i + 0.5));
}

/* ------------------------------------------------------------------ contours lissés */

/**
 * Les plaques sont décrites par une fonction de distance signée (négative dedans), assemblée
 * par unions lissées de capsules et de disques : on obtient les congés et les festons d'une
 * vraie plaque. Le contour est ensuite extrait par « marching squares » puis simplifié.
 */
type Sdf = (x: number, y: number) => number;

function sdCapsule(a: Pt, b: Pt, r: number): Sdf {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1e-12;
  return (x, y) => {
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    return Math.hypot(x - a.x - dx * t, y - a.y - dy * t) - r;
  };
}

function sdDisc(c: Pt, r: number): Sdf {
  return (x, y) => Math.hypot(x - c.x, y - c.y) - r;
}

/** Triangle (ou polygone convexe, sens quelconque) gonflé de `r`. */
function sdConvex(pts: readonly Pt[], r: number): Sdf {
  const n = pts.length;
  const area = pts.reduce((acc, p, i) => {
    const q = pts[(i + 1) % n]!;
    return acc + p.x * q.y - q.x * p.y;
  }, 0);
  const sign = area > 0 ? 1 : -1;
  const edges = pts.map((a, i) => sdCapsule(a, pts[(i + 1) % n]!, 0));
  return (x, y) => {
    let inside = true;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      if (sign * ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) < 0) inside = false;
    }
    const d = Math.min(...edges.map((e) => e(x, y)));
    return (inside ? -d : d) - r;
  };
}

/** Union lissée (congé de rayon ≈ k). */
function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function unionAll(parts: readonly Sdf[], k: number): Sdf {
  return (x, y) => {
    let d = parts[0]!(x, y);
    for (let i = 1; i < parts.length; i++) d = smin(d, parts[i]!(x, y), k);
    return d;
  };
}

/** Distance d'un point à un segment (pour la simplification). */
function segDist(p: Pt, a: Pt, b: Pt): number {
  return sdCapsule(a, b, 0)(p.x, p.y);
}

/** Ramer–Douglas–Peucker sur une polyligne ouverte. */
function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  let iMax = 0;
  let dMax = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i]!, pts[0]!, pts[pts.length - 1]!);
    if (d > dMax) {
      dMax = d;
      iMax = i;
    }
  }
  if (dMax <= eps) return [pts[0]!, pts[pts.length - 1]!];
  return [...rdp(pts.slice(0, iMax + 1), eps).slice(0, -1), ...rdp(pts.slice(iMax), eps)];
}

/**
 * Contour extérieur de { sdf < 0 } dans la boîte donnée (marching squares, interpolation
 * linéaire), simplifié à `step × 0,1` près.
 */
function contour(
  sdf: Sdf,
  box: { x0: number; y0: number; x1: number; y1: number },
  step: number,
): Pt[] {
  const nx = Math.ceil((box.x1 - box.x0) / step) + 1;
  const ny = Math.ceil((box.y1 - box.y0) / step) + 1;
  const v: number[] = new Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) v[j * nx + i] = sdf(box.x0 + i * step, box.y0 + j * step);
  const at = (i: number, j: number) => v[j * nx + i]!;
  const P = (i: number, j: number): Pt => ({ x: box.x0 + i * step, y: box.y0 + j * step });
  const lerp = (a: Pt, b: Pt, va: number, vb: number): Pt => {
    const t = va / (va - vb);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  // Arêtes : identifiant → point de passage ; segments reliant deux arêtes.
  const pt = new Map<string, Pt>();
  const next = new Map<string, string>();
  const edge = (kind: "h" | "v", i: number, j: number): string => {
    const key = `${kind}${i},${j}`;
    if (!pt.has(key)) {
      const a = P(i, j);
      const b = kind === "h" ? P(i + 1, j) : P(i, j + 1);
      const va = at(i, j);
      const vb = kind === "h" ? at(i + 1, j) : at(i, j + 1);
      pt.set(key, lerp(a, b, va, vb));
    }
    return key;
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = at(i, j) < 0 ? 1 : 0; // haut-gauche
      const b = at(i + 1, j) < 0 ? 2 : 0; // haut-droite
      const c = at(i + 1, j + 1) < 0 ? 4 : 0; // bas-droite
      const d = at(i, j + 1) < 0 ? 8 : 0; // bas-gauche
      const code = a | b | c | d;
      if (code === 0 || code === 15) continue;
      const top = () => edge("h", i, j);
      const right = () => edge("v", i + 1, j);
      const bottom = () => edge("h", i, j + 1);
      const left = () => edge("v", i, j);
      // Segments orientés (intérieur à droite), cas ambigus tranchés par le centre.
      const centre = (at(i, j) + at(i + 1, j) + at(i + 1, j + 1) + at(i, j + 1)) / 4 < 0;
      const segs: [() => string, () => string][] = (() => {
        switch (code) {
          case 1:
            return [[left, top]];
          case 2:
            return [[top, right]];
          case 3:
            return [[left, right]];
          case 4:
            return [[right, bottom]];
          case 5:
            return centre
              ? [
                  [left, bottom],
                  [right, top],
                ]
              : [
                  [left, top],
                  [right, bottom],
                ];
          case 6:
            return [[top, bottom]];
          case 7:
            return [[left, bottom]];
          case 8:
            return [[bottom, left]];
          case 9:
            return [[bottom, top]];
          case 10:
            return centre
              ? [
                  [top, left],
                  [bottom, right],
                ]
              : [
                  [top, right],
                  [bottom, left],
                ];
          case 11:
            return [[bottom, right]];
          case 12:
            return [[right, left]];
          case 13:
            return [[right, top]];
          case 14:
            return [[top, left]];
          default:
            return [];
        }
      })();
      for (const [f, t] of segs) next.set(f(), t());
    }
  }
  // Boucles ; on garde la plus longue (le contour extérieur).
  let best: Pt[] = [];
  const seen = new Set<string>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: Pt[] = [];
    let k: string | undefined = start;
    while (k && !seen.has(k)) {
      seen.add(k);
      loop.push(pt.get(k)!);
      k = next.get(k);
    }
    if (loop.length > best.length) best = loop;
  }
  if (best.length < 4) return best;
  // Simplification : on coupe la boucle en deux et on applique RDP à chaque moitié.
  const half = Math.floor(best.length / 2);
  const eps = step * 0.1;
  const a = rdp(best.slice(0, half + 1), eps);
  const b = rdp([...best.slice(half), best[0]!], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function gridStep(minFeature: number, extent: number): number {
  return Math.max(minFeature / 24, extent / 600, 0.05);
}

/**
 * Recale la forme sur l'encombrement nominal (longueur × largeur) : les congés et la grille
 * décalent le contour de quelques dixièmes de millimètre, l'encombrement doit rester exact.
 * Les centres des trous suivent ; leurs rayons ne changent pas.
 */
function fitTo(shape: ImplantShape, lengthMm: number, widthMm: number): ImplantShape {
  const b = boundsOfPoints(shape.outline);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const sx = lengthMm / (b.maxX - b.minX || 1);
  const sy = widthMm / (b.maxY - b.minY || 1);
  const f = (p: Pt): Pt => ({ x: cx + (p.x - cx) * sx, y: cy + (p.y - cy) * sy });
  return {
    outline: shape.outline.map(f),
    // Les trous gardent leur position nominale (pas exact entre trous) : la correction
    // ne porte que sur le contour, de quelques dixièmes de millimètre au plus.
    holes: shape.holes,
    details: shape.details,
  };
}

/* ------------------------------------------------------------------ plaques */

/**
 * Plaque droite générique : fût à festons (rétrécissements entre les trous) et trous oblongs
 * de compression. Dessin original, inspiré de la famille des plaques à compression dynamique.
 */
function plate(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const n = d.holes!;
  const hr = (d.holeDiameterMm ?? W * 0.45) / 2;
  const xs = evenlySpaced(-L / 2, L / 2, n);
  const body = sdCapsule({ x: -L / 2 + W / 2, y: 0 }, { x: L / 2 - W / 2, y: 0 }, W / 2);
  // Festons : petits disques retirés sur les deux bords, entre deux trous.
  const notchR = W * 0.3;
  const notches = xs.slice(1).flatMap((x, i) => {
    const mid = (x + xs[i]!) / 2;
    return [
      sdDisc({ x: mid, y: -W / 2 - notchR * 0.62 }, notchR),
      sdDisc({ x: mid, y: W / 2 + notchR * 0.62 }, notchR),
    ];
  });
  const k = W * 0.18;
  const sdf: Sdf = (x, y) => {
    let v = body(x, y);
    for (const nf of notches) v = -smin(-v, nf(x, y), k); // soustraction lissée
    return v;
  };
  const step = gridStep(W, L);
  const outline = contour(
    sdf,
    { x0: -L / 2 - step * 2, y0: -W / 2 - step * 2, x1: L / 2 + step * 2, y1: W / 2 + step * 2 },
    step,
  );
  const pitch = L / Math.max(n, 1);
  const len = Math.min(hr * 0.9, Math.max(pitch - 2 * hr - 1, 0));
  return fitTo({ outline, holes: xs.map((x) => ({ x, y: 0, r: hr, len })), details: [] }, L, W);
}

/**
 * Plaque de nivellement générique : fût droit à trous alternés (oblong / rond), col incurvé et
 * tête en trèfle à trois trous, déportée d'un côté, avec un petit trou de broche au centre.
 * Dessin original : il donne l'encombrement et l'allure d'une plaque, pas celle d'un produit.
 */
function tploPlate(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const Wh = Math.max(d.headWidthMm!, W * 1.4);
  const Lh = d.headLengthMm ?? Math.min(Wh * 0.95, L * 0.45);
  const n = d.holes!;
  const hr = (d.holeDiameterMm ?? W * 0.45) / 2;
  const xs = L / 2 - Lh; // début de la tête
  // Lobes de la tête : rayon = trou + collerette, bornés par la largeur de tête.
  const rl = Math.min(hr + Math.max(1.2, W * 0.28), Wh * 0.3, Lh * 0.3);
  const A = { x: xs + rl + Lh * 0.15, y: W / 2 - rl }; // côté du fût
  const B = { x: xs + rl + Lh * 0.15, y: W / 2 - Wh + rl }; // côté déporté
  const C = { x: L / 2 - rl, y: W / 2 - Wh * 0.55 }; // pointe proximale
  const parts: Sdf[] = [
    sdCapsule({ x: -L / 2 + W / 2, y: 0 }, { x: xs, y: 0 }, W / 2), // fût
    sdCapsule({ x: xs - W * 0.6, y: 0 }, A, W / 2), // col
    sdDisc(A, rl),
    sdDisc(B, rl),
    sdDisc(C, rl),
    sdConvex([A, B, C], rl * 0.55), // voile de la tête, en retrait des lobes (festons)
  ];
  const sdf = unionAll(parts, W * 0.45);
  const step = gridStep(W, Math.max(L, Wh));
  const m = step * 2 + W * 0.2;
  const outline = contour(
    sdf,
    { x0: -L / 2 - m, y0: W / 2 - Wh - m, x1: L / 2 + m, y1: W / 2 + m },
    step,
  );
  // Trous du fût : en partant de la tête, oblong (combiné), rond, oblong…
  const shaftX = evenlySpaced(-L / 2, xs, n);
  const pitch = (xs + L / 2) / Math.max(n, 1);
  const slot = Math.min(hr * 1.1, Math.max(pitch - 2 * hr - 1, 0));
  const shaft = shaftX.map((x, i) => {
    const fromHead = n - 1 - i;
    return fromHead % 2 === 0 && slot > 0 ? { x, y: 0, r: hr, len: slot } : { x, y: 0, r: hr };
  });
  const head = [A, B, C].map((c) => ({ x: c.x, y: c.y, r: hr }));
  const g = { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 };
  const kwire = { x: g.x, y: g.y, r: Math.max(0.5, hr * 0.38) };
  return fitTo({ outline, holes: [...shaft, ...head, kwire], details: [] }, L, Wh);
}

/** Vis : tête à gauche (x < 0), pointe à droite. La longueur exclut la tête. */
function screw(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const D = d.diameterMm!;
  const hw = d.headWidthMm ?? D * 1.8;
  const hl = D * 0.6;
  const tip = Math.min(D * 0.8, L * 0.3);
  const x0 = -L / 2;
  const outline: Pt[] = [
    { x: x0 - hl, y: -hw / 2 },
    { x: x0, y: -hw / 2 },
    { x: x0, y: -D / 2 },
    { x: L / 2 - tip, y: -D / 2 },
    { x: L / 2, y: 0 },
    { x: L / 2 - tip, y: D / 2 },
    { x: x0, y: D / 2 },
    { x: x0, y: hw / 2 },
    { x: x0 - hl, y: hw / 2 },
  ];
  const pitch = Math.max(D * 0.45, 0.4);
  const details: Pt[][] = [];
  for (let x = x0 + pitch; x + pitch / 2 < L / 2 - tip; x += pitch) {
    details.push([
      { x, y: -D / 2 },
      { x: x + pitch / 2, y: D / 2 },
    ]);
  }
  return { outline, holes: [], details };
}

/** Broche lisse à pointe trocart. */
function pin(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const D = d.diameterMm!;
  const tip = Math.min(D * 1.5, L * 0.3);
  return {
    outline: [
      { x: -L / 2, y: -D / 2 },
      { x: L / 2 - tip, y: -D / 2 },
      { x: L / 2, y: 0 },
      { x: L / 2 - tip, y: D / 2 },
      { x: -L / 2, y: D / 2 },
    ],
    holes: [],
    details: [],
  };
}

/** Cerclage : boucle de diamètre D, fil d'épaisseur `thicknessMm`. */
function wire(d: Dimensions): ImplantShape {
  const D = d.diameterMm!;
  const t = Math.min(d.thicknessMm ?? 1, D / 4);
  const c = { x: 0, y: 0 };
  return {
    outline: circle(c, D / 2, 48),
    holes: [{ x: 0, y: 0, r: D / 2 - t }],
    details: [
      [
        { x: D / 2 - t, y: -t },
        { x: D / 2 + t * 2.5, y: 0 },
        { x: D / 2 - t, y: t },
      ],
    ],
  };
}

/** Cage d'avancement : bloc rectangulaire à trois trous et entretoises. */
function cage(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const r = Math.min(W, L) * 0.18;
  const hr = Math.min(W * 0.18, 1.6);
  return {
    outline: [
      { x: -L / 2, y: -W / 2 },
      { x: L / 2, y: -W / 2 },
      { x: L / 2, y: W / 2 },
      { x: -L / 2, y: W / 2 },
    ],
    holes: evenlySpaced(-L / 2, L / 2, 3).map((x) => ({ x, y: 0, r: hr })),
    details: [
      [
        { x: -L / 2 + r, y: -W / 2 },
        { x: L / 2 - r, y: W / 2 },
      ],
      [
        { x: -L / 2 + r, y: W / 2 },
        { x: L / 2 - r, y: -W / 2 },
      ],
    ],
  };
}

/** Cupule : profil d'une demi-coque (bord en y = 0 avant recentrage, dôme vers -y). */
function cup(d: Dimensions): ImplantShape {
  const R = d.diameterMm! / 2;
  const t = Math.max(R * 0.16, 1.2);
  const c = { x: 0, y: 0 };
  return {
    outline: [...arc(c, R, R, Math.PI, TAU, 32), ...arc(c, R - t, R - t, TAU, Math.PI, 32)],
    holes: [],
    details: [],
  };
}

/** Tige fémorale : profil effilé, cône d'emmanchement dessiné en détail. */
function stem(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const dw = d.distalWidthMm ?? W * 0.35;
  const nl = d.neckLengthMm ?? W * 0.7;
  const top = L / 2;
  const outline: Pt[] = [
    ...arc({ x: -L / 2 + dw / 2, y: 0 }, dw / 2, dw / 2, Math.PI / 2, (3 * Math.PI) / 2, 8),
    { x: top - L * 0.38, y: -W * 0.33 },
    { x: top - L * 0.12, y: -W / 2 },
    { x: top, y: -W / 2 },
    { x: top, y: W * 0.42 },
    { x: top - L * 0.3, y: W * 0.38 },
  ];
  const u = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
  const p = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
  const nw = W * 0.32;
  const base = { x: top - W * 0.12, y: -W * 0.32 };
  const at = (k: number, s: number) => ({
    x: base.x + u.x * k + p.x * s,
    y: base.y + u.y * k + p.y * s,
  });
  return {
    outline,
    holes: [],
    details: [[at(0, -nw / 2), at(nl, -nw / 2.6), at(nl, nw / 2.6), at(0, nw / 2), at(0, -nw / 2)]],
  };
}

function head(d: Dimensions): ImplantShape {
  const R = d.diameterMm! / 2;
  const bore = R * 0.35;
  return {
    outline: circle({ x: 0, y: 0 }, R, 40),
    holes: [],
    details: [
      [
        { x: -bore, y: R },
        { x: -bore * 0.7, y: R * 0.1 },
        { x: bore * 0.7, y: R * 0.1 },
        { x: bore, y: R },
      ],
    ],
  };
}

function other(d: Dimensions): ImplantShape {
  return { outline: stadium(d.lengthMm!, d.widthMm!), holes: [], details: [] };
}

const BUILDERS: Record<ImplantType, (d: Dimensions) => ImplantShape> = {
  plate,
  tplo_plate: tploPlate,
  screw,
  cage,
  pin,
  wire,
  thr_cup: cup,
  thr_stem: stem,
  thr_head: head,
  other,
};

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boundsOfPoints(pts: readonly Pt[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Forme d'un implant, recentrée sur sa boîte englobante. Les dimensions doivent avoir été
 * validées (`Implant`) : une dimension requise manquante lève une erreur.
 */
const CACHE = new Map<string, ImplantShape>();
const CACHE_MAX = 400;

export function implantShape(type: ImplantType, dims: Dimensions): ImplantShape {
  // Les plaques sont calculées sur une grille : on garde les formes déjà construites (le
  // placement les redemande à chaque déplacement).
  const key = `${type}|${JSON.stringify(dims)}`;
  const hit = CACHE.get(key);
  if (hit) return hit;
  const shape = buildShape(type, dims);
  if (CACHE.size >= CACHE_MAX) CACHE.delete(CACHE.keys().next().value!);
  CACHE.set(key, shape);
  return shape;
}

function buildShape(type: ImplantType, dims: Dimensions): ImplantShape {
  const raw = BUILDERS[type](dims);
  const b = boundsOfPoints(raw.outline);
  if (!Number.isFinite(b.minX)) throw new Error(`forme vide pour ${type}`);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const mv = (p: Pt): Pt => ({ x: p.x - cx, y: p.y - cy });
  return {
    outline: raw.outline.map(mv),
    holes: raw.holes.map((h) => ({ ...h, ...mv(h) })),
    details: raw.details.map((l) => l.map(mv)),
  };
}

/** Encombrement (longueur × largeur) de la forme, en mm. */
export function shapeExtent(shape: ImplantShape): { lengthMm: number; widthMm: number } {
  const b = boundsOfPoints(shape.outline);
  return { lengthMm: b.maxX - b.minX, widthMm: b.maxY - b.minY };
}
