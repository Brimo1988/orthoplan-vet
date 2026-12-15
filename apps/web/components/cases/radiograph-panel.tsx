"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRef, useState, type DragEvent } from "react";
import { PenTool, Trash2, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { qk, useRepository } from "@/lib/data/repository-context";
import { SIDES, VIEWS, type RadiographRecord } from "@/lib/domain/case";
import { ImportError, prepareRadiograph } from "@/lib/imaging/prepare";
import { cn } from "@/lib/utils";
import { workshopHref } from "@/lib/routes";

export function RadiographPanel({ caseId }: { caseId: string }) {
  const t = useTranslations();
  const repo = useRepository();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const { data: radios, isLoading } = useQuery({
    queryKey: qk.radiographs(caseId),
    queryFn: () => repo.listRadiographs(caseId),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.radiographs(caseId) });
    void qc.invalidateQueries({ queryKey: qk.allCases });
    void qc.invalidateQueries({ queryKey: qk.case(caseId) });
  };

  async function importFiles(files: FileList | File[]) {
    const errs: string[] = [];
    for (const file of Array.from(files)) {
      setProgress(t("radiographs.processing", { name: file.name }));
      try {
        await repo.addRadiograph(caseId, await prepareRadiograph(file));
      } catch (e) {
        const code = e instanceof ImportError ? e.code : "upload";
        errs.push(t(`radiographs.errors.${code}`, { name: file.name }));
      }
    }
    setProgress(null);
    setErrors(errs);
    refresh();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    if (e.dataTransfer.files.length) void importFiles(e.dataTransfer.files);
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={cn(
          "rounded-md border-2 border-dashed border-border p-5 text-center text-sm",
          drag && "border-primary bg-surface-2",
        )}
      >
        <Upload size={22} aria-hidden className="mx-auto mb-2 text-muted" />
        <p>
          {t("radiographs.drop")}{" "}
          <button
            type="button"
            className="font-medium text-primary hover:underline cursor-pointer"
            onClick={() => input.current?.click()}
            disabled={progress !== null}
          >
            {t("radiographs.browse")}
          </button>
        </p>
        <p className="mt-1 text-xs text-muted">{t("radiographs.formats")}</p>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="image/jpeg,image/png,application/dicom,.dcm"
          aria-label={t("radiographs.import")}
          onChange={(e) => {
            if (e.target.files?.length) void importFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <div aria-live="polite" className="space-y-1 text-sm">
        {progress && <p className="text-muted">{progress}</p>}
        {errors.map((m) => (
          <p key={m} className="text-danger">
            {m}
          </p>
        ))}
      </div>
      {isLoading ? (
        <p className="text-sm text-muted">{t("actions.loading")}</p>
      ) : radios?.length === 0 ? (
        <p className="text-sm text-muted">{t("radiographs.empty")}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
          {radios?.map((r) => (
            <RadiographCard key={r.id} r={r} onChange={refresh} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RadiographCard({ r, onChange }: { r: RadiographRecord; onChange: () => void }) {
  const t = useTranslations();
  const repo = useRepository();
  const { data: thumb } = useQuery({
    queryKey: ["thumb", r.id],
    queryFn: () => repo.radiographUrl(r, "thumbnail"),
    staleTime: 240_000,
  });
  const update = useMutation({
    mutationFn: (p: Parameters<typeof repo.updateRadiograph>[1]) => repo.updateRadiograph(r.id, p),
    onSuccess: onChange,
  });
  const remove = useMutation({
    mutationFn: () => repo.deleteRadiograph(r.id),
    onSuccess: onChange,
  });
  return (
    <li className="overflow-hidden rounded-md border border-border bg-surface">
      <div className="flex aspect-[4/3] items-center justify-center bg-canvas">
        {thumb && (
          <img src={thumb} alt={r.fileName} className="max-h-full max-w-full object-contain" />
        )}
      </div>
      <div className="space-y-2 p-3 text-sm">
        <p className="truncate text-xs text-muted" title={r.fileName}>
          {r.fileName} · {r.widthPx}×{r.heightPx}
          {r.mimeType === "application/dicom" ? " · DICOM" : ""}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Select
            aria-label={t("radiographs.view")}
            value={r.view}
            onChange={(e) => update.mutate({ view: e.target.value as RadiographRecord["view"] })}
          >
            {VIEWS.map((v) => (
              <option key={v} value={v}>
                {t(`views.${v}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("radiographs.laterality")}
            value={r.laterality}
            onChange={(e) =>
              update.mutate({ laterality: e.target.value as RadiographRecord["laterality"] })
            }
          >
            {SIDES.map((s) => (
              <option key={s} value={s}>
                {t(`sides.${s}`)}
              </option>
            ))}
          </Select>
        </div>
        <Input
          type="date"
          aria-label={t("radiographs.takenOn")}
          defaultValue={r.takenOn ?? ""}
          onBlur={(e) =>
            (e.target.value || null) !== r.takenOn &&
            update.mutate({ takenOn: e.target.value || null })
          }
        />
        <div className="flex gap-2">
          <Link
            href={workshopHref(r.caseId, r.id)}
            className={buttonVariants({ size: "sm", className: "flex-1" })}
          >
            <PenTool size={15} aria-hidden />
            {t("radiographs.openWorkshop")}
          </Link>
          <Button
            variant="ghost"
            size="sm"
            title={t("actions.delete")}
            disabled={remove.isPending}
            onClick={() => window.confirm(t("radiographs.deleteConfirm")) && remove.mutate()}
          >
            <Trash2 size={15} aria-hidden />
            <span className="sr-only">{t("actions.delete")}</span>
          </Button>
        </div>
      </div>
    </li>
  );
}
