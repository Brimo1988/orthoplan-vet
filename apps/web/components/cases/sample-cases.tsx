"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { qk, useRepository } from "@/lib/data/repository-context";
import { CaseInput } from "@/lib/domain/case";
import { prepareRadiograph } from "@/lib/imaging/prepare";
import { SAMPLE_CASES, creditLine, type SampleCase } from "@/lib/samples";
import { assetPath, caseHref } from "@/lib/routes";

/** Crée un cas d'exemple à partir d'une vraie radiographie sous licence libre. */
export function SampleCases() {
  const t = useTranslations("samples");
  const repo = useRepository();
  const qc = useQueryClient();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);

  async function open(s: SampleCase) {
    setBusy(s.id);
    setError(false);
    try {
      const res = await fetch(assetPath(s.file));
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const file = new File([blob], s.fileName, { type: blob.type || "image/png" });
      const fields = CaseInput.parse({
        ...s.fields,
        title: t(`items.${s.id}.title`),
        clinicalNotes: `${t(`items.${s.id}.notes`)}\n\n${t("creditPrefix")} ${creditLine(s)}`,
      });
      const c = await repo.createCase(fields);
      const r = await prepareRadiograph(file);
      await repo.addRadiograph(c.id, { ...r, view: s.view, laterality: s.laterality });
      await qc.invalidateQueries({ queryKey: qk.allCases });
      router.push(caseHref(c.id));
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="w-full max-w-xl space-y-3 rounded-lg border border-border bg-surface p-4 text-left">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
        <FlaskConical size={16} aria-hidden /> {t("title")}
      </h2>
      <p className="text-sm text-muted">{t("intro")}</p>
      <ul className="space-y-3">
        {SAMPLE_CASES.map((s) => (
          <li
            key={s.id}
            className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"
          >
            <div className="min-w-0 text-sm">
              <p className="font-medium text-fg">{t(`items.${s.id}.title`)}</p>
              <p className="text-xs text-muted">
                {t("credit", { author: s.credit.author, license: s.credit.license })} ·{" "}
                <a
                  href={s.credit.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-fg"
                >
                  {t("source")}
                </a>
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy !== null}
              onClick={() => void open(s)}
            >
              {busy === s.id ? t("opening") : t("open")}
            </Button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t("error")}
        </p>
      )}
    </section>
  );
}
