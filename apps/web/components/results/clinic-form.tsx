"use client";
/** En-tête de clinique des PDF, conservé dans ce navigateur (localStorage). */
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Check, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Field, Input } from "@/components/ui/field";
import {
  CLINIC_KEY,
  ClinicProfile,
  EMPTY_CLINIC,
  MAX_LOGO_BYTES,
  parseClinic,
} from "@/lib/results/clinic";

export function useClinicProfile(): [ClinicProfile, (c: ClinicProfile) => void] {
  const [clinic, setClinic] = useState<ClinicProfile>(EMPTY_CLINIC);
  useEffect(() => {
    // Lecture après le montage : localStorage n'existe pas pendant le rendu serveur.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronisation avec le stockage
    setClinic(parseClinic(localStorage.getItem(CLINIC_KEY)));
  }, []);
  const save = (c: ClinicProfile) => {
    setClinic(c);
    localStorage.setItem(CLINIC_KEY, JSON.stringify(c));
  };
  return [clinic, save];
}

const TEXT_FIELDS = ["name", "surgeon", "address", "phone", "email"] as const;

export function ClinicForm({
  clinic,
  onSave,
}: {
  clinic: ClinicProfile;
  onSave: (c: ClinicProfile) => void;
}) {
  const t = useTranslations("results.clinic");
  const tAll = useTranslations();
  const [draft, setDraft] = useState(clinic);
  const [saved, setSaved] = useState(false);
  const [logoError, setLogoError] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- profil chargé après le montage
    setDraft(clinic);
  }, [clinic]);

  const pickLogo = (file: File | undefined) => {
    setLogoError(false);
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > MAX_LOGO_BYTES) {
      setLogoError(true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setDraft((d) => ({ ...d, logo: String(reader.result) }));
    reader.readAsDataURL(file);
  };

  return (
    <Card title={t("title")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = ClinicProfile.safeParse(draft);
          if (!parsed.success) return;
          onSave(parsed.data);
          setSaved(true);
          setTimeout(() => setSaved(false), 2000);
        }}
      >
        <p className="text-sm text-muted">{t("hint")}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {TEXT_FIELDS.map((f) => (
            <Field key={f} label={t(f)} htmlFor={`clinic-${f}`}>
              <Input
                id={`clinic-${f}`}
                type={f === "email" ? "email" : f === "phone" ? "tel" : "text"}
                value={draft[f]}
                maxLength={f === "address" ? 200 : 120}
                onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
              />
            </Field>
          ))}
          <Field
            label={t("logo")}
            htmlFor="clinic-logo"
            hint={t("logoHint")}
            error={logoError ? t("logoTooBig") : undefined}
          >
            <div className="flex items-center gap-3">
              {draft.logo && (
                <img src={draft.logo} alt="" className="h-10 max-w-28 rounded-sm object-contain" />
              )}
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-2 px-3 text-sm hover:bg-border">
                <ImagePlus size={15} aria-hidden />
                {t("logo")}
                <input
                  id="clinic-logo"
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  onChange={(e) => pickLogo(e.target.files?.[0])}
                />
              </label>
              {draft.logo && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDraft((d) => ({ ...d, logo: null }))}
                >
                  <X size={15} aria-hidden /> {t("removeLogo")}
                </Button>
              )}
            </div>
          </Field>
        </div>
        <Button type="submit" size="sm">
          {saved ? <Check size={15} aria-hidden /> : null}
          {saved ? t("saved") : tAll("actions.save")}
        </Button>
      </form>
    </Card>
  );
}
