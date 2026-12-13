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

function plate(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const hr = (d.holeDiameterMm ?? W * 0.45) / 2;
  return {
    outline: stadium(L, W),
    holes: evenlySpaced(-L / 2, L / 2, d.holes!).map((x) => ({ x, y: 0, r: hr })),
    details: [],
  };
}

/** Plaque de nivellement : fût droit + tête élargie à l'extrémité proximale (x > 0). */
function tploPlate(d: Dimensions): ImplantShape {
  const L = d.lengthMm!;
  const W = d.widthMm!;
  const Wh = d.headWidthMm!;
  const Lh = d.headLengthMm ?? Math.min(Wh * 0.95, L * 0.45);
  const hr = (d.holeDiameterMm ?? W * 0.45) / 2;
  const xs = L / 2 - Lh;
  const xh = xs + Lh * 0.25;
  const rx = L / 2 - xh;
  const ry = Wh / 2;
  const outline: Pt[] = [
    ...arc({ x: -L / 2 + W / 2, y: 0 }, W / 2, W / 2, Math.PI / 2, (3 * Math.PI) / 2, 10),
    { x: xs, y: -W / 2 },
    ...arc({ x: xh, y: 0 }, rx, ry, -Math.PI / 2, Math.PI / 2, 24),
    { x: xs, y: W / 2 },
  ];
  const shaft = evenlySpaced(-L / 2, xs, d.holes!).map((x) => ({ x, y: 0, r: hr }));
  const head = [
    { x: xh + rx * 0.2, y: -ry * 0.5, r: hr },
    { x: xh + rx * 0.2, y: ry * 0.5, r: hr },
    { x: xh + rx * 0.62, y: 0, r: hr },
  ];
  return { outline, holes: [...shaft, ...head], details: [] };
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
export function implantShape(type: ImplantType, dims: Dimensions): ImplantShape {
  const raw = BUILDERS[type](dims);
  const b = boundsOfPoints(raw.outline);
  if (!Number.isFinite(b.minX)) throw new Error(`forme vide pour ${type}`);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const mv = (p: Pt): Pt => ({ x: p.x - cx, y: p.y - cy });
  return {
    outline: raw.outline.map(mv),
    holes: raw.holes.map((h) => ({ ...mv(h), r: h.r })),
    details: raw.details.map((l) => l.map(mv)),
  };
}

/** Encombrement (longueur × largeur) de la forme, en mm. */
export function shapeExtent(shape: ImplantShape): { lengthMm: number; widthMm: number } {
  const b = boundsOfPoints(shape.outline);
  return { lengthMm: b.maxX - b.minX, widthMm: b.maxY - b.minY };
}
