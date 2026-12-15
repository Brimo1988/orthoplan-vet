"use client";
/**
 * Fiche récapitulative (écran) : une carte par radiographie avec l'image annotée et les tableaux
 * de valeurs, plus les exports PNG/PDF. Partagée par la page Résultats et la page publique.
 */
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, FileDown, PenTool } from "lucide-react";
import type { Implant } from "@orthoplan/implants";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import type { ClinicProfile } from "@/lib/results/clinic";
import {
  effectivePlan,
  exportPdf,
  exportPng,
  itemTitle,
  patientRows,
  renderItem,
  type ExportContext,
  type ResultCase,
  type ResultItem,
} from "@/lib/results/export";
import { buildReport, type ReportRow, type Translate } from "@/lib/results/report";
import { cn } from "@/lib/utils";
import { workshopHref } from "@/lib/routes";

export function useExportContext(lookup: (id: string) => Implant | undefined): ExportContext {
  const t = useTranslations();
  const locale = useLocale();
  return useMemo(
    () => ({
      tr: ((key, values) => t(key, values)) as Translate,
      locale,
      lookup,
    }),
    [t, locale, lookup],
  );
}

function RowsTable({ rows }: { rows: ReportRow[] }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-1.5">
          <dt className={cn("text-muted", r.warning && "font-medium text-danger")}>{r.label}</dt>
          <dd className={cn("tabular-nums", r.warning && "font-medium text-danger")}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AnnotatedImage({ item, ctx }: { item: ResultItem; ctx: ExportContext }) {
  const t = useTranslations("results");
  const [state, setState] = useState<{ key: string; url?: string; error?: boolean }>({ key: "" });
  const key = `${item.imageUrl}|${item.plan?.revision ?? -1}|${ctx.locale}`;
  useEffect(() => {
    let alive = true;
    renderItem(item, ctx, 1600)
      .then((canvas) => {
        if (!alive) return;
        setState(canvas ? { key, url: canvas.toDataURL("image/png") } : { key, error: true });
      })
      .catch(() => alive && setState({ key, error: true }));
    return () => {
      alive = false;
    };
  }, [item, ctx, key]);

  const current = state.key === key ? state : { key };
  if (current.error || !item.imageUrl) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-md bg-surface-2 text-sm text-muted">
        {t("imageUnavailable")}
      </div>
    );
  }
  if (!current.url) {
    return (
      <div className="flex aspect-[4/3] animate-pulse items-center justify-center rounded-md bg-surface-2 text-sm text-muted">
        {t("rendering")}
      </div>
    );
  }
  return <img src={current.url} alt="" className="w-full rounded-md bg-black" />;
}

export function ResultsView({
  caseInfo,
  items,
  ctx,
  clinic,
  workshopLinks = false,
  aside,
}: {
  caseInfo: ResultCase;
  items: ResultItem[];
  ctx: ExportContext;
  clinic: ClinicProfile | null;
  /** Lien « Ouvrir dans l'atelier » sous chaque radiographie (page privée seulement). */
  workshopLinks?: boolean;
  aside?: ReactNode;
}) {
  const t = useTranslations();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const run = async (id: string, job: () => Promise<void>) => {
    setBusy(id);
    setError(false);
    try {
      await job();
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <Card
        title={t("results.patient")}
        actions={
          items.length > 0 && (
            <Button
              size="sm"
              disabled={busy !== null}
              onClick={() => run("pdf", () => exportPdf(caseInfo, items, clinic, ctx))}
            >
              <FileDown size={15} aria-hidden />
              {busy === "pdf" ? t("results.generating") : t("results.downloadPdf")}
            </Button>
          )
        }
      >
        <RowsTable rows={patientRows(caseInfo, ctx.tr, ctx.locale)} />
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {t("results.exportError")}
          </p>
        )}
      </Card>
      {aside}
      {items.length === 0 && <p className="text-sm text-muted">{t("results.noRadiographs")}</p>}
      {items.map((item, i) => {
        const sections = buildReport(effectivePlan(item), ctx.tr, ctx.locale, ctx.lookup);
        return (
          <Card
            key={item.id}
            title={itemTitle(item, i, ctx.tr)}
            actions={
              <div className="flex flex-wrap gap-2">
                {workshopLinks && (
                  <Link
                    href={workshopHref(item.caseId, item.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm hover:bg-surface-2"
                  >
                    <PenTool size={15} aria-hidden /> {t("results.openWorkshop")}
                  </Link>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy !== null || !item.imageUrl}
                  onClick={() => run(item.id, () => exportPng(caseInfo, item, i, ctx))}
                >
                  <Download size={15} aria-hidden />
                  {busy === item.id ? t("results.generating") : t("results.downloadPng")}
                </Button>
              </div>
            }
          >
            <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <AnnotatedImage item={item} ctx={ctx} />
              <div className="space-y-4">
                {!item.plan && <p className="text-sm text-muted">{t("results.noPlan")}</p>}
                {sections.map((s) => (
                  <section key={s.key}>
                    <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
                      {s.title}
                    </h3>
                    <RowsTable rows={s.rows} />
                  </section>
                ))}
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}
