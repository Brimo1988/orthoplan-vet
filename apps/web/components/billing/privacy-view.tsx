"use client";
/** Loi 25 : transparence, portabilité (export JSON) et effacement des données. */
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Input } from "@/components/ui/field";
import { eraseUserData, exportUserData } from "@/lib/billing/data-export";
import { useRepository } from "@/lib/data/repository-context";

export function PrivacyView() {
  const t = useTranslations("privacy");
  const repo = useRepository();
  const qc = useQueryClient();
  const confirmId = useId();
  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const doExport = async () => {
    setBusy("export");
    setMessage(null);
    try {
      const data = await exportUserData(repo);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `orthoplan-vet-donnees-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage({ kind: "error", text: t("error") });
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async () => {
    setBusy("delete");
    setMessage(null);
    try {
      await eraseUserData(repo);
      await qc.invalidateQueries();
      setConfirm("");
      setMessage({ kind: "ok", text: t("deleted") });
    } catch {
      setMessage({ kind: "error", text: t("error") });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted">{t("intro")}</p>

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className="rounded-md border border-border bg-surface-2 p-3 text-sm"
        >
          {message.text}
        </p>
      )}

      <Card>
        <h2 className="text-base font-semibold">{t("collectedTitle")}</h2>
        <p className="mt-1 text-sm">{t("collected")}</p>
        <h2 className="mt-4 text-base font-semibold">{t("notCollectedTitle")}</h2>
        <p className="mt-1 text-sm">{t("notCollected")}</p>
        <h2 className="mt-4 text-base font-semibold">{t("officerTitle")}</h2>
        <p className="mt-1 text-sm">{t("officer")}</p>
      </Card>

      <Card>
        <h2 className="text-base font-semibold">{t("exportTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("exportText")}</p>
        <Button className="mt-4" variant="secondary" disabled={busy !== null} onClick={doExport}>
          <Download size={16} aria-hidden />
          {busy === "export" ? t("exporting") : t("export")}
        </Button>
      </Card>

      <Card>
        <h2 className="text-base font-semibold">{t("deleteTitle")}</h2>
        <p className="mt-1 text-sm text-muted">{t("deleteText")}</p>
        <label htmlFor={confirmId} className="mt-4 block text-sm font-medium">
          {t("deleteConfirmLabel")}
        </label>
        <Input
          id={confirmId}
          className="mt-1.5 h-9 max-w-xs"
          value={confirm}
          autoComplete="off"
          onChange={(e) => setConfirm(e.target.value)}
        />
        <Button
          className="mt-3"
          variant="danger"
          disabled={busy !== null || confirm.trim() !== t("deleteWord")}
          onClick={doDelete}
        >
          <Trash2 size={16} aria-hidden />
          {busy === "delete" ? t("deleting") : t("delete")}
        </Button>
        <p className="mt-3 text-xs text-muted">{t("deleteAccount")}</p>
      </Card>
    </>
  );
}
