/**
 * Opérations pures sur un plan : chacune renvoie un NOUVEAU plan (ou le même s'il n'y a rien à
 * faire), ce qui alimente directement la pile d'annulation.
 */
import { PLAN_SCHEMA_VERSION, Plan, type PlanObject } from "@orthoplan/plan-schema";
import type { RadiographRecord } from "@/lib/domain/case";

type Layer = Plan["layers"][number];
type ImageSettings = Plan["image"];
type Orientation = Plan["orientation"];
type Calibration = NonNullable<Plan["calibration"]>;

export const DEFAULT_LAYER_NAMES = ["measures", "osteotomy", "implants"] as const;

/** Plan vierge pour une radiographie : 3 calques, aucun objet, non calibré. */
export function createPlan(
  radio: Pick<RadiographRecord, "id" | "caseId" | "widthPx" | "heightPx" | "view" | "laterality">,
  opts: { appVersion: string; layerNames: readonly string[]; now?: string; newId?: () => string },
): Plan {
  const now = opts.now ?? new Date().toISOString();
  const newId = opts.newId ?? (() => crypto.randomUUID());
  return Plan.parse({
    schemaVersion: PLAN_SCHEMA_VERSION,
    id: newId(),
    caseId: radio.caseId,
    radiographId: radio.id,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    image: { widthPx: radio.widthPx, heightPx: radio.heightPx },
    orientation: {
      laterality: radio.laterality === "not_applicable" ? "unknown" : radio.laterality,
      view: radio.view,
    },
    calibration: null,
    layers: opts.layerNames.map((name, order) => ({ id: newId(), name, order })),
    objects: [],
    wizards: [],
    client: { platform: "web", appVersion: opts.appVersion },
  });
}

export function findObject(plan: Plan, id: string): PlanObject | undefined {
  return plan.objects.find((o) => o.id === id);
}

export function layerOf(plan: Plan, layerId: string): Layer | undefined {
  return plan.layers.find((l) => l.id === layerId);
}

/** Un objet est modifiable s'il n'est pas verrouillé et que son calque ne l'est pas. */
export function isEditable(plan: Plan, o: PlanObject): boolean {
  return !o.locked && !layerOf(plan, o.layerId)?.locked;
}

/** Visible s'il l'est lui-même et que son calque l'est aussi. */
export function isShown(plan: Plan, o: PlanObject): boolean {
  return o.visible && (layerOf(plan, o.layerId)?.visible ?? true);
}

export function addObject(plan: Plan, o: PlanObject): Plan {
  return { ...plan, objects: [...plan.objects, o] };
}

/** Remplace un objet (même id). Refusé si l'objet ou son calque est verrouillé, sauf `force`. */
export function replaceObject(plan: Plan, next: PlanObject, force = false): Plan {
  const i = plan.objects.findIndex((o) => o.id === next.id);
  const prev = plan.objects[i];
  if (!prev || prev === next) return plan;
  if (!force && !isEditable(plan, prev)) return plan;
  const objects = plan.objects.slice();
  objects[i] = next;
  return { ...plan, objects };
}

export function patchObject(plan: Plan, id: string, patch: Partial<PlanObject>): Plan {
  const prev = findObject(plan, id);
  if (!prev) return plan;
  // Le verrou et la visibilité restent modifiables sur un objet verrouillé.
  const onlyFlags = Object.keys(patch).every((k) => k === "locked" || k === "visible");
  return replaceObject(plan, { ...prev, ...patch } as PlanObject, onlyFlags);
}

/** Supprime les objets donnés, sauf ceux qui sont verrouillés. */
export function removeObjects(plan: Plan, ids: readonly string[]): Plan {
  const set = new Set(ids);
  const objects = plan.objects.filter((o) => !set.has(o.id) || !isEditable(plan, o));
  return objects.length === plan.objects.length ? plan : { ...plan, objects };
}

export function setCalibration(plan: Plan, calibration: Calibration | null): Plan {
  return { ...plan, calibration };
}

export function patchImage(plan: Plan, patch: Partial<ImageSettings>): Plan {
  return { ...plan, image: { ...plan.image, ...patch } };
}

export function patchOrientation(plan: Plan, patch: Partial<Orientation>): Plan {
  return { ...plan, orientation: { ...plan.orientation, ...patch } };
}

/** Rotation d'affichage par pas de 90°, ramenée dans ]-360 ; 360[. */
export function rotateImage(plan: Plan, stepDeg: 90 | -90): Plan {
  const r = (plan.image.rotationDeg + stepDeg) % 360;
  return patchImage(plan, { rotationDeg: r });
}

export function addLayer(plan: Plan, layer: Omit<Layer, "order">): Plan {
  const order = plan.layers.reduce((m, l) => Math.max(m, l.order), -1) + 1;
  return { ...plan, layers: [...plan.layers, { ...layer, order }] };
}

export function patchLayer(plan: Plan, id: string, patch: Partial<Omit<Layer, "id">>): Plan {
  const i = plan.layers.findIndex((l) => l.id === id);
  if (i < 0) return plan;
  const layers = plan.layers.slice();
  layers[i] = { ...(layers[i] as Layer), ...patch };
  return { ...plan, layers };
}

/** Supprime un calque et ses objets. Le dernier calque ne peut pas être supprimé. */
export function removeLayer(plan: Plan, id: string): Plan {
  if (plan.layers.length <= 1 || !layerOf(plan, id)) return plan;
  return {
    ...plan,
    layers: plan.layers.filter((l) => l.id !== id),
    objects: plan.objects.filter((o) => o.layerId !== id),
  };
}

/** Calques du dessus vers le dessous (ordre d'affichage dans le panneau). */
export function layersTopDown(plan: Plan): Layer[] {
  return [...plan.layers].sort((a, b) => b.order - a.order);
}

/** Objets dans l'ordre de dessin : calque du dessous d'abord, puis ordre de création. */
export function objectsInDrawOrder(plan: Plan): PlanObject[] {
  const order = new Map(plan.layers.map((l) => [l.id, l.order]));
  return plan.objects
    .map((o, i) => ({ o, i }))
    .sort((p, q) => (order.get(p.o.layerId) ?? 0) - (order.get(q.o.layerId) ?? 0) || p.i - q.i)
    .map((x) => x.o);
}

/** Prépare l'enregistrement : révision suivante, horodatage, validation stricte du format. */
export function prepareForSave(plan: Plan, now = new Date().toISOString()): Plan {
  return Plan.parse({ ...plan, revision: plan.revision + 1, updatedAt: now });
}
