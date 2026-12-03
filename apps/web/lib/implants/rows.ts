/**
 * Correspondance entre un implant importé (`ImplantDefinition`) et les tables Supabase
 * `implants` / `implant_sizes` (phase 5). Le nom anglais, la forme, le système et les notes
 * vivent dans `characteristics` ; les dimensions dans `dimensions_mm`.
 */
import { ImplantDefinition, type ImplantDimensions } from "@orthoplan/plan-schema";

export interface ImplantRow {
  id: string;
  key: string | null;
  manufacturer: string;
  name: string;
  type: string;
  characteristics: Record<string, unknown> | null;
  implant_sizes?: ImplantSizeRow[];
}
export interface ImplantSizeRow {
  key: string | null;
  label: string;
  reference: string | null;
  dimensions_mm: ImplantDimensions | null;
  sort_order: number;
}

export const IMPLANT_SELECT =
  "id,key,manufacturer,name,type,characteristics,implant_sizes(key,label,reference,dimensions_mm,sort_order)";

export function implantToRow(d: ImplantDefinition, ownerId: string) {
  return {
    owner_id: ownerId,
    key: d.id,
    manufacturer: d.manufacturer,
    name: d.name.fr,
    type: d.type,
    characteristics: {
      shape: d.shape,
      nameEn: d.name.en,
      ...(d.system ? { system: d.system } : {}),
      ...(d.notes ? { notes: d.notes } : {}),
    },
  };
}

export function sizesToRows(d: ImplantDefinition, implantId: string) {
  return d.sizes.map((s, i) => ({
    implant_id: implantId,
    key: s.id,
    label: s.label,
    reference: s.reference ?? null,
    dimensions_mm: s.dimensionsMm,
    sort_order: i,
  }));
}

/** Ligne → définition validée ; null si la ligne n'est pas un implant importé lisible. */
export function implantFromRow(r: ImplantRow): ImplantDefinition | null {
  const c = r.characteristics ?? {};
  const sizes = [...(r.implant_sizes ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const parsed = ImplantDefinition.safeParse({
    id: r.key ?? r.id,
    name: { fr: r.name, en: typeof c.nameEn === "string" ? c.nameEn : r.name },
    manufacturer: r.manufacturer,
    type: r.type,
    shape: c.shape,
    ...(typeof c.system === "string" ? { system: c.system } : {}),
    ...(typeof c.notes === "string" ? { notes: c.notes } : {}),
    sizes: sizes.map((s, i) => ({
      id: s.key ?? String(i + 1),
      label: s.label,
      ...(s.reference ? { reference: s.reference } : {}),
      dimensionsMm: s.dimensions_mm ?? {},
    })),
  });
  return parsed.success ? parsed.data : null;
}
