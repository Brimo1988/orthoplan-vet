/** Conversion lignes SQL (snake_case) ↔ modèle de l'app (camelCase). Pure, testée. */
import type { SubscriptionSnapshot } from "@orthoplan/core";
import type { AttachmentRecord, CaseFields, CaseRecord, RadiographRecord } from "@/lib/domain/case";
import { Implant } from "@orthoplan/implants";

export interface CaseRow {
  id: string;
  title: string;
  species: CaseRecord["species"];
  breed: string | null;
  age_months: number | null;
  sex: CaseRecord["sex"];
  weight_kg: number | string | null;
  affected_side: CaseRecord["affectedSide"];
  status: CaseRecord["status"];
  clinical_notes: string | null;
  history: string | null;
  workup: string | null;
  created_at: string;
  updated_at: string;
}

export const CASE_COLUMNS =
  "id,title,species,breed,age_months,sex,weight_kg,affected_side,status,clinical_notes,history,workup,created_at,updated_at";

export function caseFromRow(
  r: CaseRow,
  stats: { radiographCount: number; coverThumbnail: string | null },
): CaseRecord {
  return {
    id: r.id,
    title: r.title,
    species: r.species,
    breed: r.breed,
    ageMonths: r.age_months,
    sex: r.sex,
    // numeric(5,2) arrive en chaîne depuis PostgREST
    weightKg: r.weight_kg == null ? null : Number(r.weight_kg),
    affectedSide: r.affected_side,
    status: r.status,
    clinicalNotes: r.clinical_notes,
    history: r.history,
    workup: r.workup,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...stats,
  };
}

export function caseToRow(f: CaseFields) {
  return {
    title: f.title,
    species: f.species,
    breed: f.breed,
    age_months: f.ageMonths,
    sex: f.sex,
    weight_kg: f.weightKg,
    affected_side: f.affectedSide,
    status: f.status,
    clinical_notes: f.clinicalNotes,
    history: f.history,
    workup: f.workup,
  };
}

export interface RadiographRow {
  id: string;
  case_id: string;
  storage_path: string;
  thumbnail_path: string | null;
  display_path: string | null;
  mime_type: RadiographRecord["mimeType"];
  width_px: number;
  height_px: number;
  view: RadiographRecord["view"];
  laterality: RadiographRecord["laterality"];
  taken_on: string | null;
  sort_order: number;
  created_at: string;
}

export function radiographFromRow(r: RadiographRow): RadiographRecord {
  return {
    id: r.id,
    caseId: r.case_id,
    fileName: r.storage_path.split("/").pop() ?? r.storage_path,
    mimeType: r.mime_type,
    widthPx: r.width_px,
    heightPx: r.height_px,
    view: r.view,
    laterality: r.laterality,
    takenOn: r.taken_on,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
  };
}

export interface AttachmentRow {
  id: string;
  case_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export function attachmentFromRow(r: AttachmentRow): AttachmentRecord {
  return {
    id: r.id,
    caseId: r.case_id,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes),
    createdAt: r.created_at,
  };
}

/** Nom de fichier sûr pour un chemin de stockage (pas de « / », pas de caractères de contrôle). */
export function safeFileName(name: string): string {
  const cleaned = name
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex -- on retire précisément les caractères de contrôle
    .replace(/[/\\\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-120);
  return cleaned || "fichier";
}

export function extensionFor(mime: RadiographRecord["mimeType"]): string {
  return mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "dcm";
}

// --- Implants personnels ------------------------------------------------------------------------

export interface ImplantRow {
  id?: string;
  owner_id: string;
  catalog_key: string;
  manufacturer: string;
  name: string;
  type: Implant["type"];
  reference: string | null;
  /** `system` et les clés stables des tailles (dans l'ordre de `sort_order`). */
  characteristics: { system?: string; sizeKeys?: string[] };
  is_demo: false;
}

export interface ImplantSizeRow {
  implant_id: string;
  label: string;
  reference: string | null;
  dimensions_mm: Record<string, number>;
  sort_order: number;
}

export function implantToRow(i: Implant, ownerId: string): ImplantRow {
  return {
    owner_id: ownerId,
    catalog_key: i.id,
    manufacturer: i.manufacturer,
    name: i.name,
    type: i.type,
    reference: i.reference ?? null,
    characteristics: {
      ...(i.system ? { system: i.system } : {}),
      sizeKeys: i.sizes.map((s) => s.id),
    },
    is_demo: false,
  };
}

export function implantSizesToRows(i: Implant, implantRowId: string): ImplantSizeRow[] {
  return i.sizes.map((s, n) => ({
    implant_id: implantRowId,
    label: s.label,
    reference: s.reference ?? null,
    dimensions_mm: s.dimensions as Record<string, number>,
    sort_order: n,
  }));
}

/** Reconstitue un implant depuis la base ; renvoie null si la ligne n'est plus valide. */
export function implantFromRows(
  row: Omit<ImplantRow, "is_demo" | "owner_id"> & { id: string },
  sizes: Omit<ImplantSizeRow, "implant_id">[],
): Implant | null {
  const ordered = [...sizes].sort((a, b) => a.sort_order - b.sort_order);
  const keys = row.characteristics.sizeKeys ?? [];
  const parsed = Implant.safeParse({
    id: row.catalog_key,
    manufacturer: row.manufacturer,
    name: row.name,
    type: row.type,
    ...(row.characteristics.system ? { system: row.characteristics.system } : {}),
    ...(row.reference ? { reference: row.reference } : {}),
    source: "custom",
    sizes: ordered.map((s, n) => ({
      id: keys[n] ?? `${row.catalog_key}-${n + 1}`.slice(-64),
      label: s.label,
      ...(s.reference ? { reference: s.reference } : {}),
      dimensions: s.dimensions_mm,
    })),
  });
  return parsed.success ? parsed.data : null;
}

/** Ligne `public.subscriptions` (colonnes lues par l'app). */
export interface SubscriptionRow {
  status: SubscriptionSnapshot["status"];
  plan: SubscriptionSnapshot["plan"];
  provider: SubscriptionSnapshot["provider"];
  trial_ends_at: string | null;
  current_period_end: string | null;
}

const iso = (v: string | null): string | null => (v ? new Date(v).toISOString() : null);

export function subscriptionFromRow(r: SubscriptionRow): SubscriptionSnapshot {
  return {
    status: r.status,
    plan: r.plan,
    provider: r.provider,
    trialEndsAt: iso(r.trial_ends_at),
    currentPeriodEnd: iso(r.current_period_end),
  };
}
