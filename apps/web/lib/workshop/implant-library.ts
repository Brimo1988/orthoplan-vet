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
