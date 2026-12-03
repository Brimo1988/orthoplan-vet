"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { qk, useRepository } from "@/lib/data/repository-context";
import { ContactInput, type ContactFields, type ContactKind } from "@/lib/domain/case";

const empty = (kind: ContactKind): ContactFields => ({
  kind,
  name: null,
  email: null,
  phone: null,
  clinic: null,
  consent: false,
});

export function ContactsSection({ caseId }: { caseId: string }) {
  const t = useTranslations();
  const repo = useRepository();
  const { data, isLoading, isError } = useQuery({
    queryKey: qk.contacts(caseId),
    queryFn: () => repo.getContacts(caseId),
  });
  if (isLoading) return <p className="text-sm text-muted">{t("actions.loading")}</p>;
  if (isError) return <p className="text-sm text-muted">{t("contacts.unavailable")}</p>;
  return (
    <div className="space-y-6">
      <p className="flex items-start gap-2 text-xs text-muted">
        <Lock size={14} aria-hidden className="mt-0.5 shrink-0" />
        {t("contacts.note")}
      </p>
      <div className="grid gap-6 xl:grid-cols-2">
        {(["owner", "referrer"] as const).map((k) => (
          <ContactForm key={k} caseId={caseId} initial={data?.[k] ?? empty(k)} />
        ))}
      </div>
    </div>
  );
}

function ContactForm({ caseId, initial }: { caseId: string; initial: ContactFields }) {
  const t = useTranslations();
  const repo = useRepository();
  const qc = useQueryClient();
  const [c, setC] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const save = useMutation({
    mutationFn: (v: ContactFields) => repo.saveContact(caseId, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.contacts(caseId) }),
  });
  const id = (f: string) => `${c.kind}-${f}`;
  const set = (k: keyof ContactFields, v: string | boolean) => {
    save.reset();
    setC((p) => ({ ...p, [k]: v }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = ContactInput.safeParse({ ...c, email: c.email ?? "" });
    setInvalid(!parsed.success);
    if (parsed.success) save.mutate(parsed.data);
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-md border border-border p-4">
      <h3 className="text-sm font-semibold">{t(`contacts.${c.kind}`)}</h3>
      <Field label={t("contacts.name")} htmlFor={id("name")}>
        <Input
          id={id("name")}
          autoComplete="off"
          value={c.name ?? ""}
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>
      {c.kind === "referrer" && (
        <Field label={t("contacts.clinic")} htmlFor={id("clinic")}>
          <Input
            id={id("clinic")}
            value={c.clinic ?? ""}
            onChange={(e) => set("clinic", e.target.value)}
          />
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label={t("contacts.email")}
          htmlFor={id("email")}
          error={invalid ? t("case.invalid") : undefined}
        >
          <Input
            id={id("email")}
            type="email"
            autoComplete="off"
            value={c.email ?? ""}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={invalid}
          />
        </Field>
        <Field label={t("contacts.phone")} htmlFor={id("phone")}>
          <Input
            id={id("phone")}
            type="tel"
            autoComplete="off"
            value={c.phone ?? ""}
            onChange={(e) => set("phone", e.target.value)}
          />
        </Field>
      </div>
      {c.kind === "owner" && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={c.consent}
            onChange={(e) => set("consent", e.target.checked)}
          />
          {t("contacts.consent")}
        </label>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? t("actions.saving") : t("actions.save")}
        </Button>
        <span aria-live="polite" className="text-sm">
          {save.isSuccess && <span className="text-success">{t("actions.saved")}</span>}
          {save.isError && <span className="text-danger">{t("contacts.unavailable")}</span>}
        </span>
      </div>
    </form>
  );
}
