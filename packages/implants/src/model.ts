/**
 * Modèle d'implant GÉNÉRIQUE (aucune donnée de fabricant, voir ARCHITECTURE.md D32).
 *
 * Un implant regroupe des tailles ; chaque taille porte des dimensions en millimètres. La forme
 * dessinée à l'échelle se déduit du type et des dimensions (voir shapes.ts) : il n'y a pas de
 * dessin libre à importer, ce qui garantit des formes cohérentes et aucun dessin protégé.
 */
import { z } from "zod";

/** Mêmes valeurs que l'énumération `implant_type` de la base. */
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

const mm = (max: number) => z.number().positive().max(max);

/**
 * Dimensions d'une taille, en mm. Seules celles utiles au type sont exigées
 * (voir `REQUIRED_DIMENSIONS`).
 */
export const Dimensions = z
  .object({
    lengthMm: mm(400).optional(),
    widthMm: mm(80).optional(),
    diameterMm: mm(80).optional(),
    thicknessMm: mm(20).optional(),
    holes: z.number().int().min(0).max(40).optional(),
    holeDiameterMm: mm(10).optional(),
    headWidthMm: mm(80).optional(),
    headLengthMm: mm(80).optional(),
    distalWidthMm: mm(80).optional(),
    neckLengthMm: mm(60).optional(),
  })
  .strict();
export type Dimensions = z.infer<typeof Dimensions>;

export const REQUIRED_DIMENSIONS: Record<ImplantType, (keyof Dimensions)[]> = {
  plate: ["lengthMm", "widthMm", "holes"],
  tplo_plate: ["lengthMm", "widthMm", "holes", "headWidthMm"],
  screw: ["lengthMm", "diameterMm"],
  cage: ["lengthMm", "widthMm"],
  pin: ["lengthMm", "diameterMm"],
  wire: ["diameterMm"],
  thr_cup: ["diameterMm"],
  thr_stem: ["lengthMm", "widthMm"],
  thr_head: ["diameterMm"],
  other: ["lengthMm", "widthMm"],
};

const text = (max: number) => z.string().trim().min(1).max(max);

export const ImplantSize = z
  .object({
    id: text(64),
    label: text(60),
    reference: z.string().trim().max(80).optional(),
    dimensions: Dimensions,
  })
  .strict();
export type ImplantSize = z.infer<typeof ImplantSize>;

export const Implant = z
  .object({
    id: text(64),
    manufacturer: text(120),
    name: text(200),
    type: ImplantType,
    /** Système (diamètre de vis associé, par ex. « 2,7 mm »), facultatif. */
    system: z.string().trim().max(40).optional(),
    reference: z.string().trim().max(80).optional(),
    /** `demo` : catalogue générique livré avec l'app ; `custom` : importé par l'utilisateur. */
    source: z.enum(["demo", "custom"]),
    sizes: z.array(ImplantSize).min(1).max(200),
  })
  .strict()
  .superRefine((implant, ctx) => {
    const ids = new Set<string>();
    implant.sizes.forEach((s, i) => {
      if (ids.has(s.id))
        ctx.addIssue({
          code: "custom",
          path: ["sizes", i, "id"],
          message: `taille en double : ${s.id}`,
        });
      ids.add(s.id);
      for (const key of REQUIRED_DIMENSIONS[implant.type]) {
        if (s.dimensions[key] === undefined)
          ctx.addIssue({
            code: "custom",
            path: ["sizes", i, "dimensions", key],
            message: `dimension requise pour ${implant.type} : ${key}`,
          });
      }
    });
  });
export type Implant = z.infer<typeof Implant>;

export const Catalog = z.array(Implant).max(5000);

/** Identifiant d'objet sûr, dérivé d'un libellé (minuscules, a–z 0–9 et tirets). */
export function slug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

export function findSize(implant: Implant, sizeId: string): ImplantSize | undefined {
  return implant.sizes.find((s) => s.id === sizeId);
}
