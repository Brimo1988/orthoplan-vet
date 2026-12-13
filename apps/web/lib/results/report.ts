/**
 * Phase 6 — contenu de la fiche récapitulative d'une radiographie, sans mise en page : la même
 * structure alimente l'écran, le PDF et la page partagée. Aucun calcul nouveau : les valeurs
 * viennent des mêmes fonctions que l'atelier (mesures, assistants, implants).
 */
import { fragmentMatrix, rotationDegOf } from "@orthoplan/core";
import type { Implant } from "@orthoplan/implants";
import type { Plan } from "@orthoplan/plan-schema";
import { placeImplants } from "@/lib/workshop/implant-library";
import { formatMeasure, measuresOf } from "@/lib/workshop/measurements";
import { isMoved, isOsteotomy } from "@/lib/workshop/osteotomy";
import { isShown } from "@/lib/workshop/plan-ops";
import { computeWizard, readWizard, WIZARD_KINDS } from "@/lib/workshop/wizards";

/** Traduction par clé complète (ex. « workshop.values.length »). */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

export interface ReportRow {
  label: string;
  value: string;
  /** Ligne à mettre en évidence (chevauchement, avertissement). */
  warning?: boolean;
}

export interface ReportSection {
  key: "calibration" | "measures" | "osteotomies" | "implants" | "wizards";
  title: string;
  rows: ReportRow[];
}

const MEASURE_TYPES = new Set([
  "distance",
  "referenceLine",
  "angle3",
  "angle2Lines",
  "circle",
  "area",
]);

export function buildReport(
  plan: Plan,
  tr: Translate,
  locale: string,
  lookup: (implantId: string) => Implant | undefined,
): ReportSection[] {
  const nf1 = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const nf4 = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const k = plan.calibration?.mmPerPx ?? null;
  const shown = plan.objects.filter((o) => isShown(plan, o));
  const sections: ReportSection[] = [];

  sections.push({
    key: "calibration",
    title: tr("results.sections.calibration"),
    rows: plan.calibration
      ? [
          {
            label: tr("results.calibration.reference"),
            value: `${nf1.format(plan.calibration.knownLengthMm)} mm`,
          },
          {
            label: tr("results.calibration.scale"),
            value: `${nf4.format(plan.calibration.mmPerPx)} mm/px`,
          },
        ]
      : [{ label: tr("results.calibration.none"), value: "—", warning: true }],
  });

  const measures: ReportRow[] = [];
  let n = 0;
  for (const o of shown) {
    if (!MEASURE_TYPES.has(o.type)) continue;
    const ms = measuresOf(o, plan.calibration);
    if (ms.length === 0) continue;
    n += 1;
    measures.push({
      label: o.label || `${tr(`workshop.tools.${o.type}`)} ${n}`,
      value: ms
        .map((m) => `${tr(`workshop.values.${m.key}`)} ${formatMeasure(m, locale)}`)
        .join(" · "),
    });
  }
  if (measures.length) {
    sections.push({ key: "measures", title: tr("results.sections.measures"), rows: measures });
  }

  const osteo: ReportRow[] = [];
  for (const o of shown) {
    if (!isOsteotomy(o) || !isMoved(o.transform)) continue;
    const rot = rotationDegOf(fragmentMatrix(o.transform));
    const tPx = Math.hypot(o.transform.translation.x, o.transform.translation.y);
    const move = k ? `${nf1.format(tPx * k)} mm` : `${Math.round(tPx)} px`;
    osteo.push({
      label: o.label || tr("results.osteotomy"),
      value: tr("results.osteotomyValue", { rotation: nf1.format(rot), move }),
    });
  }
  if (osteo.length) {
    sections.push({ key: "osteotomies", title: tr("results.sections.osteotomies"), rows: osteo });
  }

  const implants: ReportRow[] = placeImplants(plan, lookup).map((p) => {
    const s = p.object.catalogSnapshot;
    return {
      label: `${s.name} — ${s.sizeLabel}`,
      value: [s.reference, s.manufacturer, p.colliding ? tr("results.collision") : null]
        .filter(Boolean)
        .join(" · "),
      warning: p.colliding,
    };
  });
  if (implants.length) {
    sections.push({ key: "implants", title: tr("results.sections.implants"), rows: implants });
  }

  const wizards: ReportRow[] = [];
  for (const kind of WIZARD_KINDS) {
    if (Object.keys(readWizard(plan, kind).points).length === 0) continue;
    const res = computeWizard(kind, plan);
    if (!res) continue;
    const name = tr(`planning.wizards.${kind}.name`);
    for (const r of res.rows) {
      if (r.value === null || r.value === undefined) continue;
      wizards.push({
        label: `${name} · ${tr(`planning.results.${r.key}`)}`,
        value: `${nf1.format(r.value)} ${r.unit === "deg" ? "°" : r.unit}`,
      });
    }
    for (const w of res.warnings) {
      wizards.push({ label: name, value: tr(`planning.warnings.${w}`), warning: true });
    }
  }
  if (wizards.length) {
    sections.push({ key: "wizards", title: tr("results.sections.wizards"), rows: wizards });
  }
  return sections;
}
