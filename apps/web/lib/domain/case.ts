/**
 * Modèle « cas clinique » partagé par les deux sources de données (Supabase et démonstration).
 * Les énumérations reprennent exactement celles de la base (backend/supabase/migrations).
 */
import { z } from "zod";

export const SPECIES = ["dog", "cat"] as const;
export const SEXES = ["male", "male_neutered", "female", "female_spayed", "unknown"] as const;
export const SIDES = ["left", "right", "bilateral", "not_applicable"] as const;
export const STATUSES = ["draft", "planned", "operated", "archived"] as const;
export const VIEWS = ["ML", "LM", "CrCd", "CdCr", "VD", "DV", "other"] as const;
export const CONTACT_KINDS = ["owner", "referrer"] as const;

export type Species = (typeof SPECIES)[number];
export type Sex = (typeof SEXES)[number];
export type Side = (typeof SIDES)[number];
export type CaseStatus = (typeof STATUSES)[number];
export type RadiographView = (typeof VIEWS)[number];
export type ContactKind = (typeof CONTACT_KINDS)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s))
    .nullable()
    .optional()
    .transform((s) => s ?? null);

/** Données saisies dans le formulaire de cas (validation identique côté client et serveur). */
export const CaseInput = z.object({
  title: z.string().trim().min(1).max(200),
  species: z.enum(SPECIES),
  breed: optionalText(120),
  ageMonths: z
    .number()
    .int()
    .min(0)
    .max(400)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  sex: z.enum(SEXES).default("unknown"),
  weightKg: z
    .number()
    .gt(0)
    .lt(200)
    .nullable()
    .optional()
    .transform((v) => (v == null ? null : Math.round(v * 100) / 100)),
  affectedSide: z.enum(SIDES).default("not_applicable"),
  status: z.enum(STATUSES).default("draft"),
  clinicalNotes: optionalText(20000),
  history: optionalText(20000),
  workup: optionalText(20000),
});
export type CaseInput = z.input<typeof CaseInput>;
export type CaseFields = z.output<typeof CaseInput>;

export interface CaseRecord extends CaseFields {
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Nombre de radiographies (affiché dans le tableau de bord). */
  radiographCount: number;
  /** Chemin ou URL de la première miniature, s'il y en a une. */
  coverThumbnail: string | null;
}

/** Coordonnées (propriétaire ou référent) : toujours facultatives. */
export const ContactInput = z.object({
  kind: z.enum(CONTACT_KINDS),
  name: optionalText(200),
  email: z
    .union([z.literal(""), z.email().max(254)])
    .nullable()
    .optional()
    .transform((s) => (s ? s : null)),
  phone: optionalText(40),
  clinic: optionalText(200),
  consent: z.boolean().default(false),
});
export type ContactInput = z.input<typeof ContactInput>;
export type ContactFields = z.output<typeof ContactInput>;

export function isEmptyContact(c: ContactFields): boolean {
  return !c.name && !c.email && !c.phone && !c.clinic;
}

export interface RadiographRecord {
  id: string;
  caseId: string;
  fileName: string;
  mimeType: "image/jpeg" | "image/png" | "application/dicom";
  widthPx: number;
  heightPx: number;
  view: RadiographView;
  laterality: Side;
  takenOn: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface AttachmentRecord {
  id: string;
  caseId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

/** Filtres et tri du tableau de bord. */
export const SORTS = ["updated_desc", "created_desc", "title_asc", "title_desc"] as const;
export type CaseSort = (typeof SORTS)[number];

export interface CaseQuery {
  text?: string;
  species?: Species | "all";
  status?: CaseStatus | "all";
  /** Date ISO (AAAA-MM-JJ) incluse, sur la date de création. */
  from?: string;
  to?: string;
  sort?: CaseSort;
}

/** Ensembles pour valider des valeurs venant de l'extérieur (ex. lien partagé). */
export const RADIOGRAPH_VIEWS_SET: ReadonlySet<string> = new Set(VIEWS);
export const SIDES_SET: ReadonlySet<string> = new Set(SIDES);
