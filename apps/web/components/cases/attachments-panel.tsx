"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Download, FileText, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { qk, useRepository } from "@/lib/data/repository-context";
import { MAX_ATTACHMENT_BYTES } from "@/lib/data/repository";
import type { AttachmentRecord } from "@/lib/domain/case";

export function AttachmentsPanel({ caseId }: { caseId: string }) {
  const t = useTranslations();
  const format = useFormatter();
  const repo = useRepository();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const { data } = useQuery({
    queryKey: qk.attachments(caseId),
    queryFn: () => repo.listAttachments(caseId),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: qk.attachments(caseId) });
  const add = useMutation({
    mutationFn: async (files: File[]) => {
      const errs: string[] = [];
      for (const f of files) {
        if (f.size > MAX_ATTACHMENT_BYTES) errs.push(t("attachments.tooBig", { name: f.name }));
        else await repo.addAttachment(caseId, f);
      }
      setErrors(errs);
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => repo.deleteAttachment(id),
    onSettled: refresh,
  });
  const open = async (a: AttachmentRecord) => {
    const url = await repo.attachmentUrl(a);
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const size = (b: number) =>
    b < 1024 * 1024
      ? `${format.number(b / 1024, { maximumFractionDigits: 0 })} Ko`
      : `${format.number(b / 1024 / 1024, { maximumFractionDigits: 1 })} Mo`;

  return (
    <div className="space-y-3">
      <Button
        variant="secondary"
        size="sm"
        disabled={add.isPending}
        onClick={() => input.current?.click()}
      >
        <Paperclip size={15} aria-hidden />
        {add.isPending ? t("actions.saving") : t("attachments.add")}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label={t("attachments.add")}
        onChange={(e) => {
          if (e.target.files?.length) add.mutate(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
      {errors.map((m) => (
        <p key={m} className="text-sm text-danger">
          {m}
        </p>
      ))}
      {data?.length === 0 ? (
        <p className="text-sm text-muted">{t("attachments.empty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-md border border-border">
          {data?.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText size={16} aria-hidden className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{a.fileName}</span>
              <span className="tabular text-xs text-muted">{size(a.sizeBytes)}</span>
              <Button
                variant="ghost"
                size="sm"
                title={t("actions.download")}
                onClick={() => void open(a)}
              >
                <Download size={15} aria-hidden />
                <span className="sr-only">{t("actions.download")}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                title={t("actions.delete")}
                onClick={() =>
                  window.confirm(t("attachments.deleteConfirm")) && remove.mutate(a.id)
                }
              >
                <Trash2 size={15} aria-hidden />
                <span className="sr-only">{t("actions.delete")}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
