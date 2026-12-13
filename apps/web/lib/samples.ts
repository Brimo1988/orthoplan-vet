/**
 * Cas d'exemple construits sur de vraies radiographies sous licence libre (public/samples).
 * Chaque image garde sa licence et son auteur ; ils sont affichés et copiés dans le cas créé.
 */
import type { CaseInput, RadiographView, Side } from "@/lib/domain/case";

export interface SampleCase {
  id: string;
  /** Chemin public de l'image. */
  file: string;
  fileName: string;
  view: RadiographView;
  laterality: Side;
  /** Clé de traduction du titre et de la description (`samples.items.<id>`). */
  fields: Omit<CaseInput, "title" | "clinicalNotes">;
  credit: { author: string; license: string; licenseUrl: string; sourceUrl: string };
}

export const SAMPLE_CASES: readonly SampleCase[] = [
  {
    id: "stifle-ccl",
    file: "/samples/grasset-lccr-suture-ml.png",
    fileName: "grasset-lccr-suture-ml.png",
    view: "ML",
    laterality: "left",
    fields: { species: "dog", breed: "Bichon frisé", affectedSide: "left", status: "draft" },
    credit: {
      author: "Corak80",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      sourceUrl:
        "https://commons.wikimedia.org/wiki/File:Canine_lateral_fabellotibial_suture_-_postoperative_mediolateral_radiograph.png",
    },
  },
];

/** Ligne de crédit copiée dans les notes du cas créé. */
export function creditLine(s: SampleCase): string {
  return `${s.credit.author}, ${s.credit.license} (${s.credit.licenseUrl}), ${s.credit.sourceUrl}`;
}
