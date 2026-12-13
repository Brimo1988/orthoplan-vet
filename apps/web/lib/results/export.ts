/**
 * Phase 6 — assemblage des exports côté navigateur : image annotée (PNG) et fiche PDF.
 * Les images sont chargées depuis des URL temporaires (blob: ou signées) et ne sont envoyées nulle
 * part : tout est calculé sur l'appareil.
 */
import type { Implant } from "@orthoplan/implants";
import type { Plan } from "@orthoplan/plan-schema";
import type { SharedCase, SharedRadiograph } from "@/lib/domain/share";
import { APP_VERSION } from "@/lib/version";
import { DEFAULT_LAYER_NAMES, createPlan } from "@/lib/workshop/plan-ops";
import { clinicLines, logoBytes, type ClinicProfile } from "./clinic";
import { buildReportPdf, type ReportImage } from "./pdf";
import { canvasToBlob, loadImage, renderPlan } from "./render";
import { buildReport, type ReportRow, type Translate } from "./report";

export type ResultCase = SharedCase["case"];
export type ResultItem = SharedRadiograph & { caseId: string };

export interface ExportContext {
  tr: Translate;
  locale: string;
  lookup: (implantId: string) => Implant | undefined;
}

/** Plan à afficher : le dernier enregistré, sinon un plan vierge (image seule, sans mesure). */
export function effectivePlan(item: ResultItem): Plan {
  return (
    item.plan ??
    createPlan(
      {
        id: item.id,
        caseId: item.caseId,
        widthPx: Math.max(1, item.widthPx),
        heightPx: Math.max(1, item.heightPx),
        view: item.view,
        laterality: item.laterality,
      },
      { appVersion: APP_VERSION, layerNames: DEFAULT_LAYER_NAMES, now: new Date(0).toISOString() },
    )
  );
}

export async function renderItem(
  item: ResultItem,
  ctx: ExportContext,
  maxSide: number,
): Promise<HTMLCanvasElement | null> {
  if (!item.imageUrl) return null;
  const img = await loadImage(item.imageUrl);
  return renderPlan(img, effectivePlan(item), {
    maxSide,
    locale: ctx.locale,
    lookup: ctx.lookup,
  });
}

export function itemTitle(item: ResultItem, index: number, tr: Translate): string {
  return tr("results.radiograph", {
    n: index + 1,
    view: tr(`views.${item.view}`),
    side: tr(`sides.${item.laterality}`),
  });
}

export function patientRows(c: ResultCase, tr: Translate, locale: string): ReportRow[] {
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const rows: ReportRow[] = [
    { label: tr("case.fields.title"), value: c.title },
    { label: tr("case.fields.species"), value: tr(`species.${c.species}`) },
  ];
  if (c.breed) rows.push({ label: tr("case.fields.breed"), value: c.breed });
  if (c.ageMonths != null)
    rows.push({ label: tr("case.fields.ageMonths"), value: nf.format(c.ageMonths) });
  rows.push({ label: tr("case.fields.sex"), value: tr(`sexes.${c.sex}`) });
  if (c.weightKg != null)
    rows.push({ label: tr("case.fields.weightKg"), value: nf.format(c.weightKg) });
  rows.push({ label: tr("case.fields.affectedSide"), value: tr(`sides.${c.affectedSide}`) });
  return rows;
}

/** Nom de fichier sûr (ASCII, sans espaces). */
export function fileSlug(title: string): string {
  const s = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || "cas";
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function exportPng(
  c: ResultCase,
  item: ResultItem,
  index: number,
  ctx: ExportContext,
): Promise<void> {
  const canvas = await renderItem(item, ctx, 3000);
  if (!canvas) throw new Error("image_unavailable");
  downloadBlob(await canvasToBlob(canvas), `orthoplan-${fileSlug(c.title)}-${index + 1}.png`);
}

async function toReportImage(canvas: HTMLCanvasElement | null): Promise<ReportImage | null> {
  if (!canvas) return null;
  // JPEG : un PDF de plusieurs radiographies reste léger (qualité 0,92).
  const blob = await canvasToBlob(canvas, "image/jpeg");
  return { bytes: new Uint8Array(await blob.arrayBuffer()), kind: "jpg" };
}

export async function buildCasePdf(
  c: ResultCase,
  items: ResultItem[],
  clinic: ClinicProfile | null,
  ctx: ExportContext,
): Promise<Uint8Array> {
  const date = new Intl.DateTimeFormat(ctx.locale, { dateStyle: "long" }).format(new Date());
  const radiographs = await Promise.all(
    items.map(async (item, i) => ({
      title: itemTitle(item, i, ctx.tr),
      image: await toReportImage(await renderItem(item, ctx, 2000).catch(() => null)),
      sections: buildReport(effectivePlan(item), ctx.tr, ctx.locale, ctx.lookup),
    })),
  );
  return buildReportPdf({
    clinic: {
      name: clinic?.name || ctx.tr("app.name"),
      lines: clinic ? clinicLines(clinic) : [],
      logo: clinic ? logoBytes(clinic) : null,
    },
    title: ctx.tr("results.reportTitle"),
    subtitle: c.title,
    generatedAt: ctx.tr("results.generatedOn", { date }),
    patientTitle: ctx.tr("results.patient"),
    patient: patientRows(c, ctx.tr, ctx.locale),
    radiographs,
    disclaimer: ctx.tr("app.disclaimer"),
    pageLabel: (page, total) => ctx.tr("results.page", { page, total }),
  });
}

export async function exportPdf(
  c: ResultCase,
  items: ResultItem[],
  clinic: ClinicProfile | null,
  ctx: ExportContext,
): Promise<void> {
  const bytes = await buildCasePdf(c, items, clinic, ctx);
  downloadBlob(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }),
    `orthoplan-${fileSlug(c.title)}.pdf`,
  );
}
