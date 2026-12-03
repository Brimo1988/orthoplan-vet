/**
 * Bibliothèque d'implants GÉNÉRIQUES — format partagé web/iOS.
 *
 * Règles (ARCHITECTURE.md, D32 et D36–D40) :
 *  - aucun nom, dessin, référence ou abaque de fabricant n'est livré avec l'app ;
 *  - un implant est décrit par une FORME paramétrique (`shape`) et des DIMENSIONS en millimètres :
 *    le contour est calculé par `@orthoplan/core` (`implantOutline`), jamais par un dessin importé ;
 *  - les implants importés par l'utilisateur (CSV/JSON) suivent exactement le même format et
 *    restent dans son compte.
 */
import { z } from "zod";

/** Catégorie (même énumération que `public.implant_type` en base). */
export const IMPLANT_TYPES = [
  "plate",
  "tplo_plate",
  "screw",
  "cage",
  "pin",
  "wire",
  "thr_cup",
  "thr_stem",
  "thr_head",
  "other",
] as const;
export const ImplantType = z.enum(IMPLANT_TYPES);
export type ImplantType = z.infer<typeof ImplantType>;

/** Forme paramétrique dessinée à l'échelle. */
export const IMPLANT_SHAPES = [
  "plate",
  "tPlate",
  "tploPlate",
  "screw",
  "pin",
  "nail",
  "cage",
  "cup",
  "stem",
  "head",
  "rect",
] as const;
export const ImplantShape = z.enum(IMPLANT_SHAPES);
export type ImplantShape = z.infer<typeof ImplantShape>;

const mm = (max: number) => z.number().positive().max(max);

export const ImplantDimensions = z
  .object({
    lengthMm: mm(500).optional().describe("Longueur totale le long de l'axe principal"),
    widthMm: mm(100).optional().describe("Largeur (plaque, cage, tige proximale)"),
    diameterMm: mm(80).optional().describe("Diamètre (vis, broche, clou, cupule, tête)"),
    headDiameterMm: mm(30).optional().describe("Diamètre de la tête de vis"),
    headWidthMm: mm(100).optional().describe("Largeur de la tête de plaque (T, TPLO)"),
    headLengthMm: mm(100).optional().describe("Longueur de la tête de plaque (T, TPLO)"),
    holes: z.number().int().min(0).max(40).optional().describe("Trous de la partie droite"),
    headHoles: z.number().int().min(0).max(10).optional().describe("Trous de la tête"),
    holeDiameterMm: mm(15).optional(),
    holeSpacingMm: mm(50).optional().describe("Entraxe des trous (défaut : réparti)"),
  })
  .strict();
export type ImplantDimensions = z.infer<typeof ImplantDimensions>;
type DimKey = keyof ImplantDimensions;

/** Dimensions obligatoires pour dessiner chaque forme. */
export const REQUIRED_DIMENSIONS: Record<ImplantShape, readonly DimKey[]> = {
  plate: ["lengthMm", "widthMm"],
  tPlate: ["lengthMm", "widthMm", "headWidthMm", "headLengthMm"],
  tploPlate: ["lengthMm", "widthMm", "headWidthMm", "headLengthMm"],
  screw: ["lengthMm", "diameterMm"],
  pin: ["lengthMm", "diameterMm"],
  nail: ["lengthMm", "diameterMm"],
  cage: ["lengthMm", "widthMm"],
  cup: ["diameterMm"],
  stem: ["lengthMm", "widthMm"],
  head: ["diameterMm"],
  rect: ["lengthMm", "widthMm"],
};

/** Dimensions manquantes pour une forme (liste vide si le dessin est possible). */
export function missingDimensions(shape: ImplantShape, d: ImplantDimensions): DimKey[] {
  return REQUIRED_DIMENSIONS[shape].filter((k) => d[k] === undefined);
}

const id = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/, "identifiant : lettres, chiffres, . _ : - uniquement");

export const ImplantSize = z
  .object({
    id,
    label: z.string().min(1).max(60),
    reference: z.string().max(80).optional(),
    dimensionsMm: ImplantDimensions,
  })
  .strict();
export type ImplantSize = z.infer<typeof ImplantSize>;

export const LocalizedName = z
  .object({ fr: z.string().min(1).max(200), en: z.string().min(1).max(200) })
  .strict();

export const GENERIC_MANUFACTURER = "Générique";

export const ImplantDefinition = z
  .object({
    id,
    name: LocalizedName,
    /** « Générique » pour le catalogue livré ; texte libre pour un import de l'utilisateur. */
    manufacturer: z.string().min(1).max(120).default(GENERIC_MANUFACTURER),
    type: ImplantType,
    shape: ImplantShape,
    /** Système (ex. « 3,5 mm ») pour regrouper et filtrer. */
    system: z.string().max(40).optional(),
    notes: z.string().max(500).optional(),
    sizes: z.array(ImplantSize).min(1).max(100),
  })
  .strict()
  .superRefine((imp, ctx) => {
    const seen = new Set<string>();
    imp.sizes.forEach((s, i) => {
      if (seen.has(s.id))
        ctx.addIssue({
          code: "custom",
          path: ["sizes", i, "id"],
          message: `taille en double : ${s.id}`,
        });
      seen.add(s.id);
      const miss = missingDimensions(imp.shape, s.dimensionsMm);
      if (miss.length)
        ctx.addIssue({
          code: "custom",
          path: ["sizes", i, "dimensionsMm"],
          message: `dimensions manquantes pour « ${imp.shape} » : ${miss.join(", ")}`,
        });
    });
  });
export type ImplantDefinition = z.infer<typeof ImplantDefinition>;
export type ImplantDefinitionInput = z.input<typeof ImplantDefinition>;

export const IMPLANT_CATALOG_VERSION = 1 as const;

export const ImplantCatalog = z
  .object({
    $schema: z.string().optional(),
    catalogVersion: z.literal(IMPLANT_CATALOG_VERSION),
    implants: z.array(ImplantDefinition).max(2000),
  })
  .strict()
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    c.implants.forEach((imp, i) => {
      if (seen.has(imp.id))
        ctx.addIssue({
          code: "custom",
          path: ["implants", i, "id"],
          message: `implant en double : ${imp.id}`,
        });
      seen.add(imp.id);
    });
  });
export type ImplantCatalog = z.infer<typeof ImplantCatalog>;
