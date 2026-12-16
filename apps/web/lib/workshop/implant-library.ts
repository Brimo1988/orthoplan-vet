/**
 * Phase 5 — logique pure de la bibliothèque d'implants dans l'atelier : empreintes placées,
 * collisions, poignée de rotation et boîte à outils des implants récents. Testée sans React.
 */
import {
  convexHull,
  findCollisions,
  implantShape,
  localToImage,
  placeShape,
  shapeExtent,
  type Implant,
  type ImplantPlanObject,
  type PlacedShape,
  type Pt,
} from "@orthoplan/implants";
import type { Plan, PlanObject } from "@orthoplan/plan-schema";
import { isShown } from "./plan-ops";

export function isImplant(o: PlanObject | undefined): o is ImplantPlanObject {
  return o?.type === "implant";
}

export interface PlacedImplant {
  object: ImplantPlanObject;
  /** null si l'implant n'est plus dans le catalogue (implant personnel supprimé, par ex.). */
  placed: PlacedShape | null;
  /** Poignée de rotation (pixels image), au-delà de l'extrémité du grand axe. */
  rotateHandle: Pt | null;
  colliding: boolean;
}

/** Distance (mm) entre l'extrémité de l'implant et sa poignée de rotation. */
const ROTATE_HANDLE_GAP_MM = 6;

/**
 * Implants visibles, placés à l'échelle grâce à la calibration, avec les chevauchements.
 * Sans calibration, `placed` est null : l'atelier n'affiche qu'un repère.
 */
export function placeImplants(
  plan: Plan,
  lookup: (implantId: string) => Implant | undefined,
): PlacedImplant[] {
  const mmPerPx = plan.calibration?.mmPerPx ?? null;
  const items = plan.objects.filter(isImplant).filter((o) => isShown(plan, o));
  const out: PlacedImplant[] = items.map((o) => {
    const implant = lookup(o.implantId);
    const size = implant?.sizes.find((s) => s.id === o.sizeId);
    if (!implant || !size || !mmPerPx) {
      return { object: o, placed: null, rotateHandle: null, colliding: false };
    }
    const shape = implantShape(implant.type, size.dimensions);
    const half = shapeExtent(shape).lengthMm / 2;
    return {
      object: o,
      placed: placeShape(shape, o, mmPerPx),
      rotateHandle: localToImage({ x: half + ROTATE_HANDLE_GAP_MM, y: 0 }, o, mmPerPx),
      colliding: false,
    };
  });
  const collisions = findCollisions(
    out.flatMap((p) => (p.placed ? [{ id: p.object.id, hull: convexHull(p.placed.outline) }] : [])),
  );
  const hit = new Set(collisions.flat());
  for (const p of out) p.colliding = hit.has(p.object.id);
  return out;
}

/* --------------------------------------------------------------- boîte à outils */

export const RECENT_KEY = "orthoplan.implants.recent";
export const RECENT_MAX = 8;

export interface RecentEntry {
  implantId: string;
  sizeId: string;
}

/** Ajoute en tête (sans doublon d'implant) et tronque. */
export function pushRecent(list: readonly RecentEntry[], e: RecentEntry): RecentEntry[] {
  return [e, ...list.filter((r) => r.implantId !== e.implantId)].slice(0, RECENT_MAX);
}

/** Lecture tolérante : une valeur altérée donne une liste vide. */
export function parseRecent(raw: string | null): RecentEntry[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter(
        (x): x is RecentEntry =>
          typeof x === "object" &&
          x !== null &&
          typeof (x as RecentEntry).implantId === "string" &&
          typeof (x as RecentEntry).sizeId === "string",
      )
      .slice(0, RECENT_MAX);
  } catch {
    return [];
  }
}

/**
 * Teintes de métal proposées pour les implants (couleur de l'objet du plan) : acier inoxydable
 * et titane, nu ou anodisé. Couleurs génériques, sans lien avec un fabricant.
 */
export const IMPLANT_FINISHES = [
  { key: "steel", color: "#C6CCD3" },
  { key: "titanium", color: "#A7AFB9" },
  { key: "gold", color: "#D8B55B" },
  { key: "blue", color: "#6F9AD8" },
  { key: "green", color: "#77B98A" },
  { key: "violet", color: "#A68AD6" },
] as const;
export type ImplantFinish = (typeof IMPLANT_FINISHES)[number]["key"];
export const DEFAULT_FINISH_COLOR = IMPLANT_FINISHES[0].color;

/** Teinte de l'implant : une couleur hors de la liste (anciens plans) est rendue en acier. */
export function finishOf(color: string): (typeof IMPLANT_FINISHES)[number] {
  const c = color.toUpperCase();
  return IMPLANT_FINISHES.find((f) => f.color === c) ?? IMPLANT_FINISHES[0];
}

const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const mix = (rgb: number[], to: number, t: number) =>
  `#${rgb
    .map((v) =>
      Math.round(v + (to - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * Arrêts du dégradé « métal » dans l'épaisseur de la pièce : bords sombres, reflet clair au
 * premier tiers, d'après la teinte choisie.
 */
export function metalStops(color: string): [number, string][] {
  const rgb = hex(finishOf(color).color);
  return [
    [0, mix(rgb, 0, 0.72)],
    [0.16, mix(rgb, 0, 0.3)],
    [0.4, mix(rgb, 255, 0.78)],
    [0.58, mix(rgb, 255, 0.15)],
    [0.84, mix(rgb, 0, 0.38)],
    [1, mix(rgb, 0, 0.74)],
  ];
}
