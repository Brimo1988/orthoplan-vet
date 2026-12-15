"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { CaseForm } from "@/components/cases/case-form";
import { Card } from "@/components/ui/field";
import { qk, useRepository } from "@/lib/data/repository-context";
import { caseHref } from "@/lib/routes";

export default function NewCasePage() {
  const t = useTranslations();
  const repo = useRepository();
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <Link
        href="/cases"
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg lg:hidden"
      >
        <ArrowLeft size={16} aria-hidden /> {t("actions.back")}
      </Link>
      <h1 className="text-xl font-semibold">{t("case.newTitle")}</h1>
      <Card>
        <CaseForm
          submitLabel={t("actions.save")}
          onSubmit={async (f) => {
            const c = await repo.createCase(f);
            await qc.invalidateQueries({ queryKey: qk.allCases });
            router.push(caseHref(c.id));
          }}
        />
      </Card>
    </div>
  );
}
