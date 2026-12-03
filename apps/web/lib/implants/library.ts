/**
 * Bibliothèque d'implants de l'atelier (phase 5) : catalogue générique livré + implants importés
 * par l'utilisateur, et opérations pures pour placer un implant sur le plan.
 */
import { implantOutline, implantOutlinesOverlap, placeImplantOutline } from "@orthoplan/core";
import {
  GENERIC_IMPLANT_CATALOG,
  GENERIC_MANUFACTURER,
  type ImplantDefinition,
  type ImplantDimensions,
  type ImplantSize,
  type ImplantType,
  type Plan,
  type PlanObject,
  type Point,
} from "@orthoplan/plan-schema";

export type ImplantObject = Extract<PlanObject, { type: "implant" }>;
export type ImplantSource = "generic" | "custom";

export interface LibraryEntry {
  def: ImplantDefinition;
  source: ImplantSource;
}

export const IMPLANT_COLOR = "#7BD389";

export const isImplant = (o: PlanObject): o is ImplantObject => o.type === "implant";

/** Catalogue complet : générique d'abord, puis les implants importés (identifiants distincts). */
export function buildLibrary(custom: readonly ImplantDefinition[]): LibraryEntry[] {
  const generic = GENERIC_IMPLANT_CATALOG.implants.map((def) => ({
    def,
    source: "generic" as const,
  }));
  const taken = new Set(generic.map((e) => e.def.id));
  return [
    ...generic,
    ...custom.filter((d) => !taken.has(d.id)).map((def) => ({ def, source: "custom" as const })),
  ];
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export interface LibraryFilter {
  /** Fabricant exact (« Générique » pour le catalogue livré) ; absent = tous. */
  manufacturer?: string;
  /** Ne garder que ces identifiants (favoris) ; absent = tous. */
  only?: ReadonlySet<string>;
}

/** Filtre par texte (nom FR/EN, système, fabricant, libellé de taille), catégorie, fabricant, favoris. */
export function filterLibrary(
  entries: readonly LibraryEntry[],
  query: string,
  type: ImplantType | "all",
  opts: LibraryFilter = {},
): LibraryEntry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return entries.filter(({ def }) => {
    if (type !== "all" && def.type !== type) return false;
    if (opts.manufacturer !== undefined && def.manufacturer !== opts.manufacturer) return false;
    if (opts.only && !opts.only.has(def.id)) return false;
    if (words.length === 0) return true;
    const hay = fold(
      [
        def.name.fr,
        def.name.en,
        def.system ?? "",
        def.manufacturer,
        ...def.sizes.map((s) => s.label),
      ].join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
}

/** Fabricants présents dans la bibliothèque (générique d'abord), sans doublon. */
export function manufacturersOf(entries: readonly LibraryEntry[]): string[] {
  return [...new Set(entries.map((e) => e.def.manufacturer))];
}

export function localizedName(def: ImplantDefinition, locale: string): string {
  return locale.startsWith("en") ? def.name.en : def.name.fr;
}

/** Calque implants par défaut (3e calque dans l'ordre), sinon le calque actif. */
export function implantLayerId(plan: Plan, fallback: string): string {
  const byOrder = [...plan.layers].sort((a, b) => a.order - b.order);
  return byOrder[2]?.id ?? fallback;
}

function snapshot(def: ImplantDefinition, size: ImplantSize, name: string) {
  return {
    manufacturer: def.manufacturer,
    name,
    sizeLabel: size.label,
    ...(size.reference ? { reference: size.reference } : {}),
    shape: def.shape,
    dimensionsMm: size.dimensionsMm,
  };
}

export function createImplantObject(args: {
  def: ImplantDefinition;
  size: ImplantSize;
  name: string;
  /** Libellé affiché (liste des objets, PDF), p. ex. « Plaque 3,5 mm · 8 trous ». */
  label?: string;
  at: Point;
  layerId: string;
  id: string;
  now: string;
  rotationDeg?: number;
}): ImplantObject {
  return {
    id: args.id,
    layerId: args.layerId,
    type: "implant",
    ...(args.label ? { label: args.label.slice(0, 120) } : {}),
    locked: false,
    visible: true,
    style: { color: IMPLANT_COLOR, strokeWidth: 1.5, labelVisible: true },
    createdAt: args.now,
    implantId: args.def.id,
    sizeId: args.size.id,
    catalogSnapshot: snapshot(args.def, args.size, args.name),
    position: args.at,
    rotationDeg: args.rotationDeg ?? 0,
    flipped: false,
  };
}

/**
 * Change la taille d'un implant posé (même position, même orientation). Le libellé suit s'il
 * était automatique (`prevLabel`), sinon le libellé saisi par l'utilisateur est conservé.
 */
export function withSize(
  o: ImplantObject,
  def: ImplantDefinition,
  size: ImplantSize,
  name: string,
  labels?: { prev: string; next: string },
): ImplantObject {
  const label = labels && (!o.label || o.label === labels.prev) ? labels.next : o.label;
  return {
    ...o,
    ...(label ? { label: label.slice(0, 120) } : {}),
    implantId: def.id,
    sizeId: size.id,
    catalogSnapshot: snapshot(def, size, name),
  };
}

/** Rotation ramenée dans ]-180 ; 180]. */
export function normalizeRotation(deg: number): number {
  let r = ((deg % 360) + 360) % 360;
  if (r > 180) r -= 360;
  return Math.round(r * 10) / 10;
}

/** Poignée de rotation : l'implant pointe son extrémité « haute » (−y local) vers `at`. */
export function rotationToward(o: ImplantObject, at: Point): number {
  const dx = at.x - o.position.x;
  const dy = at.y - o.position.y;
  if (Math.hypot(dx, dy) < 1e-6) return o.rotationDeg;
  return normalizeRotation((Math.atan2(dx, -dy) * 180) / Math.PI);
}

/** Taille d'un implant par identifiant. */
export function findSize(def: ImplantDefinition, sizeId: string): ImplantSize | undefined {
  return def.sizes.find((s) => s.id === sizeId);
}

export interface SizeDescriptor {
  holes?: number;
  headHoles?: number;
  lengthMm?: number;
  diameterMm?: number;
  widthMm?: number;
}

/** Éléments chiffrés à afficher pour une taille, selon la forme. */
export function describeSize(
  shape: ImplantDefinition["shape"],
  d: ImplantDimensions,
): SizeDescriptor {
  switch (shape) {
    case "plate":
    case "tPlate":
    case "tploPlate":
      return { holes: d.holes, headHoles: d.headHoles, lengthMm: d.lengthMm };
    case "screw":
    case "pin":
    case "nail":
      return { diameterMm: d.diameterMm, lengthMm: d.lengthMm };
    case "cup":
    case "head":
      return { diameterMm: d.diameterMm };
    case "cage":
      return { widthMm: d.widthMm, lengthMm: d.lengthMm };
    case "stem":
    case "rect":
      return { lengthMm: d.lengthMm, widthMm: d.widthMm };
  }
}

/**
 * Collisions simples entre implants visibles d'un plan calibré : pour chaque implant, la liste
 * des implants dont l'enveloppe chevauche la sienne. Sans calibration, l'échelle est inconnue et
 * rien n'est signalé.
 */
export function findCollisions(plan: Plan, visible: (o: PlanObject) => boolean = () => true) {
  const out = new Map<string, string[]>();
  const mmPerPx = plan.calibration?.mmPerPx;
  if (!mmPerPx) return out;
  const placed: { id: string; outline: ReturnType<typeof placeImplantOutline> }[] = [];
  for (const o of plan.objects) {
    if (!isImplant(o) || !visible(o)) continue;
    const { shape, dimensionsMm } = o.catalogSnapshot;
    if (!shape || !dimensionsMm) continue;
    try {
      placed.push({
        id: o.id,
        outline: placeImplantOutline(implantOutline(shape, dimensionsMm), {
          position: o.position,
          rotationDeg: o.rotationDeg,
          flipped: o.flipped,
          mmPerPx,
        }),
      });
    } catch {
      // Dimensions incomplètes : implant non dessiné, donc pas de collision à signaler.
    }
  }
  for (let i = 0; i < placed.length; i++)
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i]!;
      const b = placed[j]!;
      if (!implantOutlinesOverlap(a.outline, b.outline)) continue;
      out.set(a.id, [...(out.get(a.id) ?? []), b.id]);
      out.set(b.id, [...(out.get(b.id) ?? []), a.id]);
    }
  return out;
}

export { GENERIC_MANUFACTURER };
