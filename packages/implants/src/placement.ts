/**
 * Placement d'un implant sur la radiographie : passage du repère local (mm) au repère image
 * (pixels de l'image originale) via la calibration, et détection simple des chevauchements.
 */
import type { PlanObject } from "@orthoplan/plan-schema";
import type { Implant, ImplantSize } from "./model.js";
import { implantShape, type Hole, type ImplantShape, type Pt } from "./shapes.js";

export type ImplantPlanObject = Extract<PlanObject, { type: "implant" }>;

export interface Pose {
  position: Pt;
  rotationDeg: number;
  flipped: boolean;
}

/** Transforme un point local (mm) en pixels image. */
export function localToImage(p: Pt, pose: Pose, mmPerPx: number): Pt {
  if (!(mmPerPx > 0)) throw new Error("calibration requise");
  const y = pose.flipped ? -p.y : p.y;
  const t = (pose.rotationDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return {
    x: pose.position.x + (p.x * c - y * s) / mmPerPx,
    y: pose.position.y + (p.x * s + y * c) / mmPerPx,
  };
}

/** Trou placé (pixels image) ; un trou oblong porte la direction de son grand axe. */
export interface PlacedHole extends Hole {
  /** Vecteur unitaire du grand axe local (x) en repère image, pour les trous oblongs. */
  dir?: Pt;
}

export interface PlacedShape {
  outline: Pt[];
  holes: PlacedHole[];
  details: Pt[][];
}

/** Forme placée en pixels image. */
export function placeShape(shape: ImplantShape, pose: Pose, mmPerPx: number): PlacedShape {
  const f = (p: Pt) => localToImage(p, pose, mmPerPx);
  return {
    outline: shape.outline.map(f),
    holes: shape.holes.map((h): PlacedHole => {
      const c = f(h);
      if (!h.len) return { ...c, r: h.r / mmPerPx };
      const e = f({ x: h.x + 1, y: h.y });
      const n = Math.hypot(e.x - c.x, e.y - c.y) || 1;
      return {
        ...c,
        r: h.r / mmPerPx,
        len: h.len / mmPerPx,
        dir: { x: (e.x - c.x) / n, y: (e.y - c.y) / n },
      };
    }),
    details: shape.details.map((l) => l.map(f)),
  };
}

/** Angle (degrés, sens horaire en repère image) qui oriente le grand axe vers `target`. */
export function rotationToward(position: Pt, target: Pt): number {
  const deg = (Math.atan2(target.y - position.y, target.x - position.x) * 180) / Math.PI;
  return Math.round(deg * 10) / 10;
}

export function normalizeDeg(deg: number): number {
  const r = (((deg % 360) + 540) % 360) - 180;
  return Object.is(r, -0) ? 0 : r;
}

export interface NewImplantContext {
  id: string;
  layerId: string;
  now: string;
  position: Pt;
  rotationDeg?: number;
  color?: string;
}

/** Objet de plan pour un implant ; la copie figée du catalogue sert à l'export PDF. */
export function buildImplantObject(
  implant: Implant,
  size: ImplantSize,
  ctx: NewImplantContext,
): ImplantPlanObject {
  const reference = size.reference ?? implant.reference;
  return {
    id: ctx.id,
    layerId: ctx.layerId,
    type: "implant",
    label: `${implant.name} — ${size.label}`.slice(0, 120),
    locked: false,
    visible: true,
    style: { color: ctx.color ?? "#7BD389", strokeWidth: 2, labelVisible: true },
    createdAt: ctx.now,
    implantId: implant.id,
    sizeId: size.id,
    catalogSnapshot: {
      manufacturer: implant.manufacturer,
      name: implant.name,
      sizeLabel: size.label,
      ...(reference ? { reference } : {}),
    },
    position: ctx.position,
    rotationDeg: ctx.rotationDeg ?? 0,
    flipped: false,
  };
}

/** Change la taille d'un implant posé, sans toucher à sa position ni à son orientation. */
export function withSize(
  o: ImplantPlanObject,
  implant: Implant,
  size: ImplantSize,
): ImplantPlanObject {
  const reference = size.reference ?? implant.reference;
  return {
    ...o,
    sizeId: size.id,
    label: `${implant.name} — ${size.label}`.slice(0, 120),
    catalogSnapshot: {
      manufacturer: implant.manufacturer,
      name: implant.name,
      sizeLabel: size.label,
      ...(reference ? { reference } : {}),
    },
  };
}

/* ----------------------------------------------------------------- collisions */

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Enveloppe convexe (chaîne monotone d'Andrew). */
export function convexHull(points: readonly Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length <= 2) return pts;
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function project(poly: readonly Pt[], axis: Pt): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of poly) {
    const d = p.x * axis.x + p.y * axis.y;
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return [min, max];
}

/**
 * Chevauchement de deux polygones convexes (théorème de l'axe séparateur). Un simple contact
 * (recouvrement < `epsilon`) ne compte pas.
 */
export function convexOverlap(a: readonly Pt[], b: readonly Pt[], epsilon = 1e-6): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const axis = { x: q.y - p.y, y: p.x - q.x };
      const len = Math.hypot(axis.x, axis.y);
      if (len === 0) continue;
      const n = { x: axis.x / len, y: axis.y / len };
      const [amin, amax] = project(a, n);
      const [bmin, bmax] = project(b, n);
      if (amax - bmin <= epsilon || bmax - amin <= epsilon) return false;
    }
  }
  return true;
}

export interface Footprint {
  id: string;
  hull: Pt[];
}

/**
 * Paires d'implants qui se chevauchent (enveloppes convexes). Approximation volontairement
 * simple : signale un conflit probable, ne remplace pas l'appréciation du chirurgien.
 */
export function findCollisions(items: readonly Footprint[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (convexOverlap(items[i]!.hull, items[j]!.hull)) out.push([items[i]!.id, items[j]!.id]);
    }
  }
  return out;
}

/** Empreinte d'un implant posé, ou null si son catalogue est introuvable. */
export function footprintOf(
  o: ImplantPlanObject,
  lookup: (implantId: string) => Implant | undefined,
  mmPerPx: number,
): { placed: PlacedShape; hull: Pt[] } | null {
  const implant = lookup(o.implantId);
  const size = implant?.sizes.find((s) => s.id === o.sizeId);
  if (!implant || !size) return null;
  const placed = placeShape(implantShape(implant.type, size.dimensions), o, mmPerPx);
  return { placed, hull: convexHull(placed.outline) };
}
