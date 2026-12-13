"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { ClinicForm, useClinicProfile } from "@/components/results/clinic-form";
import { ResultsView, useExportContext } from "@/components/results/results-view";
import { SharePanel } from "@/components/results/share-panel";
import { useImplantCatalog } from "@/components/workshop/implants";
import { Disclaimer } from "@/components/disclaimer";
import { qk, useRepository } from "@/lib/data/repository-context";
import type { ResultItem } from "@/lib/results/export";

export default function ResultsPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations();
  const repo = useRepository();
  const catalog = useImplantCatalog();
  const ctx = useExportContext(catalog.byId);
  const [clinic, saveClinic] = useClinicProfile();
  const caseQ = useQuery({ queryKey: qk.case(id), queryFn: () => repo.getCase(id) });
  const itemsQ = useQuery({
    queryKey: ["results", id],
    queryFn: async (): Promise<ResultItem[]> => {
      const rs = await repo.listRadiographs(id);
      return Promise.all(
        rs.map(async (r) => ({
          id: r.id,
          caseId: r.caseId,
          view: r.view,
          laterality: r.laterality,
          widthPx: r.widthPx,
          heightPx: r.heightPx,
          imageUrl: await repo.radiographUrl(r, "display").catch(() => null),
          plan: await repo.getLatestPlan(r.id),
        })),
      );
    },
    staleTime: 0,
  });

  if (caseQ.isLoading || itemsQ.isLoading)
    return <p className="p-6 text-sm text-muted">{t("actions.loading")}</p>;
  const c = caseQ.data;
  if (!c) return <p className="p-6 text-sm text-muted">{t("case.notFound")}</p>;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <Link
        href={`/cases/${id}`}
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"
      >
        <ArrowLeft size={16} aria-hidden /> {t("workshop.backToCase")}
      </Link>
      <div>
        <h1 className="text-xl font-semibold">
          {t("results.title")} — {c.title}
        </h1>
        <p className="text-sm text-muted">{t("results.intro")}</p>
      </div>
      <ResultsView caseInfo={c} items={itemsQ.data ?? []} ctx={ctx} clinic={clinic} workshopLinks />
      <SharePanel caseId={id} />
      <ClinicForm clinic={clinic} onSave={saveClinic} />
      <Disclaimer text={t("app.disclaimer")} />
    </div>
  );
}
