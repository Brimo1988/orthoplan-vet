/**
 * Import d'implants de l'utilisateur (CSV ou JSON) — phase 5.
 *
 * Les implants importés suivent exactement le format du catalogue générique (`ImplantDefinition`,
 * validé par Zod). Ils restent dans le compte de l'utilisateur : l'application ne livre aucune
 * donnée de fabricant.
 *
 * CSV : une ligne par TAILLE, regroupées par `implant_id`. Colonnes reconnues (en-tête requis,
 * ordre libre, séparateur `,` ou `;` détecté) :
 *   implant_id, name, name_en, manufacturer, type, shape, system, notes,
 *   size_id, size_label, reference,
 *   length_mm, width_mm, diameter_mm, head_diameter_mm, head_width_mm, head_length_mm,
 *   holes, head_holes, hole_diameter_mm, hole_spacing_mm
 * Les décimales acceptent la virgule (« 3,5 ») si le séparateur est `;`.
 */
import {
  ImplantCatalog,
  ImplantDefinition,
  type ImplantDefinitionInput,
  type ImplantDimensions,
} from "@orthoplan/plan-schema";

export interface ImportIssue {
  /** Ligne du fichier (1 = en-tête CSV) ou chemin JSON. */
  where: string;
  message: string;
}

export interface ImportResult {
  implants: ImplantDefinition[];
  issues: ImportIssue[];
}

export const MAX_IMPORT_BYTES = 2_000_000;

export const CSV_COLUMNS = [
  "implant_id",
  "name",
  "name_en",
  "manufacturer",
  "type",
  "shape",
  "system",
  "notes",
  "size_id",
  "size_label",
  "reference",
  "length_mm",
  "width_mm",
  "diameter_mm",
  "head_diameter_mm",
  "head_width_mm",
  "head_length_mm",
  "holes",
  "head_holes",
  "hole_diameter_mm",
  "hole_spacing_mm",
] as const;
type CsvColumn = (typeof CSV_COLUMNS)[number];

const DIM_COLUMNS: Record<string, keyof ImplantDimensions> = {
  length_mm: "lengthMm",
  width_mm: "widthMm",
  diameter_mm: "diameterMm",
  head_diameter_mm: "headDiameterMm",
  head_width_mm: "headWidthMm",
  head_length_mm: "headLengthMm",
  holes: "holes",
  head_holes: "headHoles",
  hole_diameter_mm: "holeDiameterMm",
  hole_spacing_mm: "holeSpacingMm",
};

/** Découpe un CSV (RFC 4180 : guillemets, guillemets doublés, retours à la ligne dans un champ). */
export function parseCsvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

function detectSeparator(headerLine: string): string {
  const semi = (headerLine.match(/;/g) ?? []).length;
  const comma = (headerLine.match(/,/g) ?? []).length;
  return semi > comma ? ";" : ",";
}

function toNumber(raw: string, sep: string): number | null {
  const s = sep === ";" ? raw.replace(",", ".") : raw;
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** Libellé lisible d'une issue Zod. */
function zodIssues(
  where: string,
  error: { issues: { path: PropertyKey[]; message: string }[] },
): ImportIssue[] {
  return error.issues.map((i) => ({
    where: i.path.length ? `${where} › ${i.path.map(String).join(".")}` : where,
    message: i.message,
  }));
}

export function parseImplantCsv(text: string): ImportResult {
  const issues: ImportIssue[] = [];
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = detectSeparator(firstLine);
  const rows = parseCsvRows(clean, sep);
  if (rows.length < 2)
    return { implants: [], issues: [{ where: "fichier", message: "aucune ligne de données" }] };

  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const unknown = header.filter((h) => h && !(CSV_COLUMNS as readonly string[]).includes(h));
  if (unknown.length)
    issues.push({
      where: "ligne 1",
      message: `colonnes inconnues ignorées : ${unknown.join(", ")}`,
    });
  for (const req of ["implant_id", "name", "type", "shape", "size_label"] as const)
    if (!header.includes(req))
      return {
        implants: [],
        issues: [...issues, { where: "ligne 1", message: `colonne requise absente : ${req}` }],
      };

  const groups = new Map<string, { line: number; input: ImplantDefinitionInput }>();
  const order: string[] = [];
  rows.slice(1).forEach((cells, idx) => {
    const line = idx + 2;
    const get = (c: CsvColumn) => {
      const k = header.indexOf(c);
      return k >= 0 ? (cells[k] ?? "").trim() : "";
    };
    const implantId = get("implant_id");
    if (!implantId) {
      issues.push({ where: `ligne ${line}`, message: "implant_id manquant" });
      return;
    }
    const dims: Record<string, number> = {};
    let bad = false;
    for (const [col, key] of Object.entries(DIM_COLUMNS)) {
      const raw = get(col as CsvColumn);
      if (!raw) continue;
      const n = toNumber(raw, sep);
      if (n === null) {
        issues.push({ where: `ligne ${line} › ${col}`, message: `nombre invalide : « ${raw} »` });
        bad = true;
      } else dims[key] = n;
    }
    if (bad) return;
    const label = get("size_label");
    const size = {
      id: get("size_id") || label.replace(/[^A-Za-z0-9._:-]+/g, "-") || `s${line}`,
      label,
      ...(get("reference") ? { reference: get("reference") } : {}),
      dimensionsMm: dims,
    };
    let g = groups.get(implantId);
    if (!g) {
      const name = get("name");
      g = {
        line,
        input: {
          id: implantId,
          name: { fr: name, en: get("name_en") || name },
          ...(get("manufacturer") ? { manufacturer: get("manufacturer") } : {}),
          type: get("type") as ImplantDefinitionInput["type"],
          shape: get("shape") as ImplantDefinitionInput["shape"],
          ...(get("system") ? { system: get("system") } : {}),
          ...(get("notes") ? { notes: get("notes") } : {}),
          sizes: [],
        },
      };
      groups.set(implantId, g);
      order.push(implantId);
    }
    (g.input.sizes as unknown[]).push(size);
  });

  const implants: ImplantDefinition[] = [];
  for (const id of order) {
    const g = groups.get(id)!;
    const r = ImplantDefinition.safeParse(g.input);
    if (r.success) implants.push(r.data);
    else issues.push(...zodIssues(`implant « ${id} » (ligne ${g.line})`, r.error));
  }
  return { implants, issues };
}

/** JSON : un catalogue `{ catalogVersion: 1, implants: [...] }` ou un simple tableau d'implants. */
export function parseImplantJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { implants: [], issues: [{ where: "fichier", message: "JSON invalide" }] };
  }
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && "implants" in data
      ? (data as { implants: unknown }).implants
      : null;
  if (!Array.isArray(list))
    return {
      implants: [],
      issues: [
        { where: "fichier", message: "attendu : un tableau d'implants ou { implants: [...] }" },
      ],
    };
  if (!Array.isArray(data)) {
    const head = ImplantCatalog.safeParse({ ...(data as object), implants: [] });
    if (!head.success) return { implants: [], issues: zodIssues("catalogue", head.error) };
  }
  const implants: ImplantDefinition[] = [];
  const issues: ImportIssue[] = [];
  const seen = new Set<string>();
  list.forEach((raw, i) => {
    const r = ImplantDefinition.safeParse(raw);
    if (!r.success) {
      issues.push(...zodIssues(`implants[${i}]`, r.error));
      return;
    }
    if (seen.has(r.data.id)) {
      issues.push({ where: `implants[${i}]`, message: `implant en double : ${r.data.id}` });
      return;
    }
    seen.add(r.data.id);
    implants.push(r.data);
  });
  return { implants, issues };
}

/** Choisit le lecteur selon le nom ou le contenu du fichier. */
export function parseImplantFile(name: string, text: string): ImportResult {
  if (text.length > MAX_IMPORT_BYTES)
    return {
      implants: [],
      issues: [{ where: "fichier", message: "fichier trop volumineux (2 Mo max)" }],
    };
  const trimmed = text.trimStart().replace(/^\uFEFF/, "");
  const isJson = /\.json$/i.test(name) || trimmed.startsWith("{") || trimmed.startsWith("[");
  return isJson ? parseImplantJson(text) : parseImplantCsv(text);
}

/** Modèle CSV proposé au téléchargement (exemple générique). */
export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(","),
  'ma-plaque-3.5,"Ma plaque 3,5 mm",My 3.5 mm plate,,plate,plate,3.5 mm,,6,6 trous,,74,11,,,,,6,,3.5,12',
  'ma-plaque-3.5,"Ma plaque 3,5 mm",My 3.5 mm plate,,plate,plate,3.5 mm,,8,8 trous,,98,11,,,,,8,,3.5,12',
].join("\n");
