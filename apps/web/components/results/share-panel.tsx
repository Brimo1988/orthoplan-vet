"use client";
/** Création, copie et révocation des liens de partage en lecture seule d'un cas. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Check, Copy, Link2, Link2Off } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input, Select } from "@/components/ui/field";
import { useRepository } from "@/lib/data/repository-context";
import {
  SHARE_DURATIONS,
  shareIsActive,
  type ShareDuration,
  type ShareRecord,
} from "@/lib/domain/share";

const sharesKey = (caseId: string) => ["shares", caseId] as const;

function statusOf(s: ShareRecord): "active" | "expired" | "revoked" {
  if (s.revokedAt) return "revoked";
  return shareIsActive(s) ? "active" : "expired";
}

export function SharePanel({ caseId }: { caseId: string }) {
  const t = useTranslations("share");
  const format = useFormatter();
  const repo = useRepository();
  const qc = useQueryClient();
  const [days, setDays] = useState<ShareDuration>(7);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shares = useQuery({ queryKey: sharesKey(caseId), queryFn: () => repo.listShares(caseId) });
  const create = useMutation({
    mutationFn: () => repo.createShare(caseId, days),
    onSuccess: ({ token }) => {
      setLink(`${window.location.origin}/share/${token}`);
      setCopied(false);
      void qc.invalidateQueries({ queryKey: sharesKey(caseId) });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => repo.revokeShare(id),
    onSettled: () => qc.invalidateQueries({ queryKey: sharesKey(caseId) }),
  });
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });

  return (
    <Card title={t("title")}>
      <div className="space-y-4">
        <p className="text-sm text-muted">{t("hint")}</p>
        {repo.mode === "demo" && (
          <p className="rounded-md bg-surface-2 px-3 py-2 text-xs text-muted">{t("demoNote")}</p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("duration")} htmlFor="share-duration" className="w-44">
            <Select
              id="share-duration"
              value={days === null ? "never" : String(days)}
              onChange={(e) =>
                setDays(
                  e.target.value === "never" ? null : (Number(e.target.value) as ShareDuration),
                )
              }
            >
              {SHARE_DURATIONS.map((d) => (
                <option key={String(d)} value={d === null ? "never" : String(d)}>
                  {t(`durations.${d === null ? "never" : d}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Button disabled={create.isPending} onClick={() => create.mutate()}>
            <Link2 size={16} aria-hidden /> {t("create")}
          </Button>
        </div>
        {link && (
          <div className="space-y-1.5 rounded-md border border-primary/40 bg-surface-2 p-3">
            <p className="text-sm">{t("created")}</p>
            <div className="flex gap-2">
              <Input
                readOnly
                value={link}
                aria-label={t("title")}
                onFocus={(e) => e.target.select()}
              />
              <Button
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard?.writeText(link);
                  setCopied(true);
                }}
              >
                {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                {copied ? t("copied") : t("copy")}
              </Button>
            </div>
          </div>
        )}
        {(create.isError || revoke.isError) && (
          <p role="alert" className="text-sm text-danger">
            {t("error")}
          </p>
        )}
        <div>
          <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted uppercase">
            {t("list")}
          </h3>
          {shares.data?.length ? (
            <ul className="divide-y divide-border text-sm">
              {shares.data.map((s) => {
                const st = statusOf(s);
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      <span
                        className={
                          st === "active"
                            ? "mr-2 rounded-sm bg-primary/15 px-1.5 py-0.5 text-xs text-primary"
                            : "mr-2 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-muted"
                        }
                      >
                        {t(`status.${st}`)}
                      </span>
                      {t("createdOn", { date: date(s.createdAt) })} ·{" "}
                      {s.expiresAt ? t("expiresOn", { date: date(s.expiresAt) }) : t("noExpiry")}
                    </span>
                    {st === "active" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={revoke.isPending}
                        onClick={() => window.confirm(t("revokeConfirm")) && revoke.mutate(s.id)}
                      >
                        <Link2Off size={15} aria-hidden /> {t("revoke")}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted">{t("none")}</p>
          )}
        </div>
      </div>
    </Card>
  );
}
