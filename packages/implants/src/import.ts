/**
 * Import de catalogues d'implants par l'utilisateur (CSV ou JSON), avec validation stricte.
 * Chaque erreur indique la ligne (CSV) ou le chemin (JSON) fautif ; les implants valides sont
 * importés, les autres sont écartés avec leur message.
 */
import { z } from "zod";
import { IMPLANT_TYPES, Implant, ImplantType, slug, type Dimensions } from "./model.js";

export interface ImportIssue {
  /** Ligne du fichier (CSV, 1 = en-tête) ou chemin JSON (« 0.sizes.2.dimensions »). */
  where: string;
  message: string;
}
export interface ImportResult {
  implants: Implant[];
  issues: ImportIssue[];
}

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

const TYPE_ALIASES: Record<string, ImplantType> = {
  plaque: "plate",
  plaque_droite: "plate",
  plaque_tplo: "tplo_plate",
  plaque_nivellement: "tplo_plate",
  tplo: "tplo_plate",
  vis: "screw",
  broche: "pin",
  clou: "pin",
  cerclage: "wire",
  fil: "wire",
  cupule: "thr_cup",
  cup: "thr_cup",
  tige: "thr_stem",
  stem: "thr_stem",
  tete: "thr_head",
  head: "thr_head",
  autre: "other",
};

export function parseType(raw: string): ImplantType | null {
  const k = slug(raw).replace(/-/g, "_");
  if ((IMPLANT_TYPES as readonly string[]).includes(k)) return k as ImplantType;
  return TYPE_ALIASES[k] ?? null;
}

function idFor(manufacturer: string, name: string, type: string): string {
  return `cus-${slug(`${manufacturer}-${name}-${type}`)}`.slice(0, 64);
}

/* ------------------------------------------------------------------------ JSON */

const SizeIn = z
  .object({
    id: z.string().optional(),
    label: z.string(),
    reference: z.string().optional(),
    dimensions: z.record(z.string(), z.unknown()),
  })
  .loose();
const ImplantIn = z
  .object({
    id: z.string().optional(),
    manufacturer: z.string(),
    name: z.string(),
    type: z.string(),
    system: z.string().optional(),
    reference: z.string().optional(),
    sizes: z.array(SizeIn),
  })
  .loose();

function issuesOf(err: z.ZodError, prefix: string): ImportIssue[] {
  return err.issues.map((i) => ({
    where: [prefix, ...i.path.map(String)].filter(Boolean).join("."),
    message: i.message,
  }));
}

export function parseCatalogJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { implants: [], issues: [{ where: "fichier", message: "JSON illisible" }] };
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { implants?: unknown }).implants)
      ? (data as { implants: unknown[] }).implants
      : null;
  if (!list) {
    return {
      implants: [],
      issues: [{ where: "fichier", message: "tableau d'implants ou { implants: [...] } attendu" }],
    };
  }
  if (list.length > MAX_IMPORT_ROWS) {
    return {
      implants: [],
      issues: [{ where: "fichier", message: `plus de ${MAX_IMPORT_ROWS} implants` }],
    };
  }
  const implants: Implant[] = [];
  const issues: ImportIssue[] = [];
  list.forEach((raw, i) => {
    const shape = ImplantIn.safeParse(raw);
    if (!shape.success) {
      issues.push(...issuesOf(shape.error, String(i)));
      return;
    }
    const v = shape.data;
    const type = parseType(v.type);
    if (!type) {
      issues.push({ where: `${i}.type`, message: `type inconnu : ${v.type}` });
      return;
    }
    const id = idFor(v.manufacturer, v.name, type);
    const candidate = {
      id,
      manufacturer: v.manufacturer,
      name: v.name,
      type,
      ...(v.system ? { system: v.system } : {}),
      ...(v.reference ? { reference: v.reference } : {}),
      source: "custom" as const,
      sizes: v.sizes.map((s, j) => ({
        id: `${id}-${j + 1}`.slice(-64),
        label: s.label,
        ...(s.reference ? { reference: s.reference } : {}),
        dimensions: s.dimensions,
      })),
    };
    const parsed = Implant.safeParse(candidate);
    if (parsed.success) implants.push(parsed.data);
    else issues.push(...issuesOf(parsed.error, String(i)));
  });
  return { implants: dedupe(implants, issues), issues };
}

/* ------------------------------------------------------------------------- CSV */

const COLUMNS: Record<string, string[]> = {
  manufacturer: ["manufacturer", "fabricant", "marque"],
  name: ["name", "nom", "implant"],
  type: ["type"],
  system: ["system", "systeme"],
  size: ["size", "size_label", "taille"],
  reference: ["reference", "ref"],
  lengthMm: ["length_mm", "longueur_mm"],
  widthMm: ["width_mm", "largeur_mm"],
  diameterMm: ["diameter_mm", "diametre_mm"],
  thicknessMm: ["thickness_mm", "epaisseur_mm"],
  holes: ["holes", "trous"],
  holeDiameterMm: ["hole_diameter_mm", "diametre_trou_mm"],
  headWidthMm: ["head_width_mm", "largeur_tete_mm"],
  headLengthMm: ["head_length_mm", "longueur_tete_mm"],
  distalWidthMm: ["distal_width_mm", "largeur_distale_mm"],
  neckLengthMm: ["neck_length_mm", "longueur_col_mm"],
};
const DIMENSION_KEYS = [
  "lengthMm",
  "widthMm",
  "diameterMm",
  "thicknessMm",
  "holes",
  "holeDiameterMm",
  "headWidthMm",
  "headLengthMm",
  "distalWidthMm",
  "neckLengthMm",
] as const satisfies readonly (keyof Dimensions)[];

/** Modèle de fichier proposé au téléchargement (séparateur « ; », virgule décimale). */
export const CSV_TEMPLATE = [
  "fabricant;nom;type;systeme;taille;reference;longueur_mm;largeur_mm;diametre_mm;trous;diametre_trou_mm;largeur_tete_mm",
  "Ma clinique;Plaque droite 2,7;plaque;2,7 mm;6 trous;;48;8;;6;3;",
  "Ma clinique;Plaque droite 2,7;plaque;2,7 mm;8 trous;;64;8;;8;3;",
  "Ma clinique;Vis corticale 2,7;vis;2,7 mm;2,7 × 20 mm;;20;;2,7;;;",
].join("\n");

/** Découpe une ligne CSV (guillemets RFC 4180). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function toNumber(raw: string): number | null {
  const v = raw.replace(/\s/g, "").replace(",", ".");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

export function parseCatalogCsv(text: string): ImportResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = lines[0] ?? "";
  if (!header.trim()) return { implants: [], issues: [{ where: "1", message: "fichier vide" }] };
  if (lines.length - 1 > MAX_IMPORT_ROWS)
    return {
      implants: [],
      issues: [{ where: "fichier", message: `plus de ${MAX_IMPORT_ROWS} lignes` }],
    };
  const sep = (header.match(/;/g)?.length ?? 0) >= (header.match(/,/g)?.length ?? 0) ? ";" : ",";
  const cols = splitCsvLine(header, sep).map((c) => slug(c).replace(/-/g, "_"));
  const index: Partial<Record<string, number>> = {};
  for (const [key, aliases] of Object.entries(COLUMNS)) {
    const at = cols.findIndex((c) => aliases.includes(c));
    if (at >= 0) index[key] = at;
  }
  const missing = ["manufacturer", "name", "type", "size"].filter((k) => index[k] === undefined);
  if (missing.length)
    return {
      implants: [],
      issues: [{ where: "1", message: `colonnes obligatoires manquantes : ${missing.join(", ")}` }],
    };

  const issues: ImportIssue[] = [];
  const groups = new Map<
    string,
    {
      manufacturer: string;
      name: string;
      type: ImplantType;
      system?: string;
      rows: { line: number; size: unknown }[];
    }
  >();
  lines.slice(1).forEach((line, k) => {
    const lineNo = k + 2;
    if (!line.trim()) return;
    const cells = splitCsvLine(line, sep);
    const get = (key: string) => {
      const at = index[key];
      return at === undefined ? "" : (cells[at] ?? "");
    };
    const type = parseType(get("type"));
    if (!type) {
      issues.push({ where: String(lineNo), message: `type inconnu : « ${get("type")} »` });
      return;
    }
    const dims: Record<string, number> = {};
    for (const key of DIMENSION_KEYS) {
      const n = toNumber(get(key));
      if (n === null) continue;
      if (Number.isNaN(n)) {
        issues.push({
          where: String(lineNo),
          message: `nombre invalide (${key}) : « ${get(key)} »`,
        });
        return;
      }
      dims[key] = n;
    }
    const manufacturer = get("manufacturer");
    const name = get("name");
    const groupKey = `${manufacturer}\u0000${name}\u0000${type}`;
    let g = groups.get(groupKey);
    if (!g) {
      const system = get("system");
      g = { manufacturer, name, type, ...(system ? { system } : {}), rows: [] };
      groups.set(groupKey, g);
    }
    const reference = get("reference");
    g.rows.push({
      line: lineNo,
      size: { label: get("size"), ...(reference ? { reference } : {}), dimensions: dims },
    });
  });

  const implants: Implant[] = [];
  for (const g of groups.values()) {
    const id = idFor(g.manufacturer, g.name, g.type);
    const candidate = {
      id,
      manufacturer: g.manufacturer,
      name: g.name,
      type: g.type,
      ...(g.system ? { system: g.system } : {}),
      source: "custom" as const,
      sizes: g.rows.map((r, j) => ({ id: `${id}-${j + 1}`.slice(-64), ...(r.size as object) })),
    };
    const parsed = Implant.safeParse(candidate);
    if (parsed.success) {
      implants.push(parsed.data);
      continue;
    }
    for (const issue of parsed.error.issues) {
      const [first, sizeIdx] = issue.path;
      const line =
        first === "sizes" && typeof sizeIdx === "number" ? g.rows[sizeIdx]?.line : g.rows[0]?.line;
      issues.push({
        where: String(line ?? "?"),
        message: `${g.name} : ${issue.path.slice(first === "sizes" ? 2 : 0).join(".") || "implant"} — ${issue.message}`,
      });
    }
  }
  return { implants: dedupe(implants, issues), issues };
}

function dedupe(implants: Implant[], issues: ImportIssue[]): Implant[] {
  const seen = new Set<string>();
  return implants.filter((i) => {
    if (seen.has(i.id)) {
      issues.push({ where: i.name, message: "implant en double dans le fichier (ignoré)" });
      return false;
    }
    seen.add(i.id);
    return true;
  });
}

/** Choisit le lecteur d'après le nom du fichier ou, à défaut, le contenu. */
export function parseCatalogFile(fileName: string, text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES)
    return {
      implants: [],
      issues: [{ where: "fichier", message: "fichier trop volumineux (2 Mo max.)" }],
    };
  const json = /\.json$/i.test(fileName) || /^\s*[[{]/.test(text);
  return json ? parseCatalogJson(text) : parseCatalogCsv(text);
}
