"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowLeft, FileText, Trash2 } from "lucide-react";
import { AttachmentsPanel } from "@/components/cases/attachments-panel";
import { CaseForm } from "@/components/cases/case-form";
import { ContactsSection } from "@/components/cases/contacts-form";
import { RadiographPanel } from "@/components/cases/radiograph-panel";
import { Disclaimer } from "@/components/disclaimer";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { qk, useRepository } from "@/lib/data/repository-context";

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations();
  const format = useFormatter();
  const repo = useRepository();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: c, isLoading } = useQuery({
    queryKey: qk.case(id),
    queryFn: () => repo.getCase(id),
  });
  const del = useMutation({
    mutationFn: () => repo.deleteCase(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.allCases });
      router.push("/cases");
    },
  });

  if (isLoading) return <p className="p-6 text-sm text-muted">{t("actions.loading")}</p>;
  if (!c) return <p className="p-6 text-sm text-muted">{t("case.notFound")}</p>;

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <Link
        href="/cases"
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg lg:hidden"
      >
        <ArrowLeft size={16} aria-hidden /> {t("actions.back")}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{c.title}</h1>
          <p className="text-sm text-muted">
            {t(`species.${c.species}`)}
            {c.breed ? ` · ${c.breed}` : ""} · {t(`statuses.${c.status}`)} ·{" "}
            {t("case.updated", {
              date: format.dateTime(new Date(c.updatedAt), {
                dateStyle: "medium",
                timeStyle: "short",
              }),
            })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/cases/${id}/results`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
          >
            <FileText size={15} aria-hidden /> {t("results.open")}
          </Link>
          <Button
            variant="ghost"
            size="sm"
            disabled={del.isPending}
            onClick={() => window.confirm(t("case.deleteConfirm")) && del.mutate()}
          >
            <Trash2 size={15} aria-hidden /> {t("actions.delete")}
          </Button>
        </div>
      </div>
      <Card title={t("case.sections.radiographs")}>
        <RadiographPanel caseId={id} />
      </Card>
      <Card title={t("case.sections.signalement")}>
        <CaseForm
          key={c.id}
          initial={c}
          submitLabel={t("actions.save")}
          onSubmit={async (f) => {
            const u = await repo.updateCase(id, f);
            qc.setQueryData(qk.case(id), u);
            await qc.invalidateQueries({ queryKey: qk.allCases });
          }}
        />
      </Card>
      <Card title={t("case.sections.contacts")}>
        <ContactsSection key={c.id} caseId={id} />
      </Card>
      <Card title={t("case.sections.attachments")}>
        <AttachmentsPanel caseId={id} />
      </Card>
      <Disclaimer text={t("app.disclaimer")} />
    </div>
  );
}
