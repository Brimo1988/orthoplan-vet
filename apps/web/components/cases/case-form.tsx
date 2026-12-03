"use client";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import {
  CaseInput,
  SEXES,
  SIDES,
  SPECIES,
  STATUSES,
  type CaseFields,
  type CaseRecord,
} from "@/lib/domain/case";

type Draft = Record<
  "title" | "breed" | "ageMonths" | "weightKg" | "clinicalNotes" | "history" | "workup",
  string
> &
  Pick<CaseFields, "species" | "sex" | "affectedSide" | "status">;

function toDraft(c?: CaseRecord): Draft {
  return {
    title: c?.title ?? "",
    species: c?.species ?? "dog",
    breed: c?.breed ?? "",
    ageMonths: c?.ageMonths?.toString() ?? "",
    sex: c?.sex ?? "unknown",
    weightKg: c?.weightKg?.toString() ?? "",
    affectedSide: c?.affectedSide ?? "not_applicable",
    status: c?.status ?? "draft",
    clinicalNotes: c?.clinicalNotes ?? "",
    history: c?.history ?? "",
    workup: c?.workup ?? "",
  };
}

const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

/** Formulaire de signalement et de notes. Validation par le même schéma Zod que le serveur. */
export function CaseForm({
  initial,
  submitLabel,
  onSubmit,
  disabled,
}: {
  initial?: CaseRecord;
  submitLabel: string;
  onSubmit: (fields: CaseFields) => Promise<unknown>;
  disabled?: boolean;
}) {
  const t = useTranslations();
  const [d, setD] = useState<Draft>(() => toDraft(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setSaved(false);
    setD((p) => ({ ...p, [k]: v }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = CaseInput.safeParse({
      ...d,
      ageMonths: num(d.ageMonths),
      weightKg: num(d.weightKg),
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), t("case.invalid")])),
      );
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await onSubmit(parsed.data);
      setSaved(true);
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) =>
    errors[k] ? { "aria-invalid": true as const, "aria-describedby": `${k}-error` } : {};

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <fieldset disabled={disabled || busy} className="space-y-5">
        <Field
          label={t("case.fields.title")}
          htmlFor="title"
          hint={t("case.fields.titleHint")}
          error={errors.title}
        >
          <Input
            id="title"
            value={d.title}
            maxLength={200}
            onChange={(e) => set("title", e.target.value)}
            {...err("title")}
          />
        </Field>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field label={t("case.fields.species")} htmlFor="species">
            <Select
              id="species"
              value={d.species}
              onChange={(e) => set("species", e.target.value as Draft["species"])}
            >
              {SPECIES.map((s) => (
                <option key={s} value={s}>
                  {t(`species.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("case.fields.breed")} htmlFor="breed" error={errors.breed}>
            <Input
              id="breed"
              value={d.breed}
              maxLength={120}
              onChange={(e) => set("breed", e.target.value)}
              {...err("breed")}
            />
          </Field>
          <Field label={t("case.fields.sex")} htmlFor="sex">
            <Select
              id="sex"
              value={d.sex}
              onChange={(e) => set("sex", e.target.value as Draft["sex"])}
            >
              {SEXES.map((s) => (
                <option key={s} value={s}>
                  {t(`sexes.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("case.fields.ageMonths")} htmlFor="ageMonths" error={errors.ageMonths}>
            <Input
              id="ageMonths"
              inputMode="numeric"
              value={d.ageMonths}
              onChange={(e) => set("ageMonths", e.target.value)}
              {...err("ageMonths")}
            />
          </Field>
          <Field label={t("case.fields.weightKg")} htmlFor="weightKg" error={errors.weightKg}>
            <Input
              id="weightKg"
              inputMode="decimal"
              value={d.weightKg}
              onChange={(e) => set("weightKg", e.target.value)}
              {...err("weightKg")}
            />
          </Field>
          <Field label={t("case.fields.affectedSide")} htmlFor="affectedSide">
            <Select
              id="affectedSide"
              value={d.affectedSide}
              onChange={(e) => set("affectedSide", e.target.value as Draft["affectedSide"])}
            >
              {SIDES.map((s) => (
                <option key={s} value={s}>
                  {t(`sides.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("case.fields.status")} htmlFor="status">
            <Select
              id="status"
              value={d.status}
              onChange={(e) => set("status", e.target.value as Draft["status"])}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`statuses.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t("case.fields.clinicalNotes")} htmlFor="clinicalNotes">
          <Textarea
            id="clinicalNotes"
            rows={4}
            maxLength={20000}
            value={d.clinicalNotes}
            onChange={(e) => set("clinicalNotes", e.target.value)}
          />
        </Field>
        <Field label={t("case.fields.history")} htmlFor="history">
          <Textarea
            id="history"
            rows={3}
            maxLength={20000}
            value={d.history}
            onChange={(e) => set("history", e.target.value)}
          />
        </Field>
        <Field label={t("case.fields.workup")} htmlFor="workup">
          <Textarea
            id="workup"
            rows={3}
            maxLength={20000}
            value={d.workup}
            onChange={(e) => set("workup", e.target.value)}
          />
        </Field>
      </fieldset>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={disabled || busy}>
          {busy ? t("actions.saving") : submitLabel}
        </Button>
        <span aria-live="polite" className="text-sm text-success">
          {saved ? t("actions.saved") : ""}
        </span>
      </div>
    </form>
  );
}
