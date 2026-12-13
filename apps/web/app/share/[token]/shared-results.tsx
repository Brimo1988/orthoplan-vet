"use client";
/** Page publique d'un lien partagé : lecture seule, sans compte, sans coordonnées. */
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Eye } from "lucide-react";
import { DEMO_CATALOG, type Implant } from "@orthoplan/implants";
import { Disclaimer } from "@/components/disclaimer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Logo } from "@/components/logo";
import { ResultsView, useExportContext } from "@/components/results/results-view";
import { useRepository } from "@/lib/data/repository-context";

const byId = new Map<string, Implant>(DEMO_CATALOG.map((i) => [i.id, i]));
const lookup = (id: string) => byId.get(id);
/** Identifiant neutre pour une radiographie sans plan (rendu de l’image seule). */
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

export function SharedResults({ token }: { token: string }) {
  const t = useTranslations();
  const repo = useRepository();
  const ctx = useExportContext(lookup);
  const q = useQuery({
    queryKey: ["shared", token],
    queryFn: () => repo.getSharedCase(token),
    retry: false,
  });

  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-3 sm:px-4">
        <Link href="/" aria-label={t("share.page.home")}>
          <Logo size={28} />
        </Link>
        <span className="inline-flex items-center gap-1 rounded-sm bg-surface-2 px-2 py-0.5 text-xs text-muted">
          <Eye size={13} aria-hidden /> {t("share.page.readOnly")}
        </span>
        <div className="ml-auto">
          <LocaleSwitcher />
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        {q.isLoading ? (
          <p className="text-sm text-muted">{t("actions.loading")}</p>
        ) : q.isError ? (
          <p className="text-sm text-muted">{t("share.page.loadError")}</p>
        ) : !q.data ? (
          <p className="text-sm text-muted">{t("share.page.notFound")}</p>
        ) : (
          <>
            <div>
              <p className="text-xs font-medium tracking-wide text-muted uppercase">
                {t("share.page.title")}
              </p>
              <h1 className="text-xl font-semibold">{q.data.case.title}</h1>
            </div>
            <ResultsView
              caseInfo={q.data.case}
              items={q.data.radiographs.map((r) => ({ ...r, caseId: r.plan?.caseId ?? NIL_UUID }))}
              ctx={ctx}
              clinic={null}
            />
          </>
        )}
        <Disclaimer text={t("app.disclaimer")} />
      </main>
    </div>
  );
}
