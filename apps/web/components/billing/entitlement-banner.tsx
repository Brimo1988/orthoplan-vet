"use client";
/** Bandeau d'état de l'abonnement : jours d'essai restants, période de grâce ou lecture seule. */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Lock, Clock } from "lucide-react";
import { useEntitlement } from "@/lib/billing/entitlement-context";
import { cn } from "@/lib/utils";

export function EntitlementBanner() {
  const t = useTranslations("billing");
  const e = useEntitlement();
  if (e.loading || e.state === "active") return null;
  // L'essai n'est signalé qu'à partir de 7 jours restants, pour ne pas encombrer l'écran.
  if (e.state === "trial" && e.daysLeft > 7) return null;
  const readOnly = e.state === "readOnly";
  const text =
    e.state === "trial"
      ? t("trialBanner", { days: e.daysLeft })
      : e.state === "grace"
        ? t("graceBanner", { days: e.daysLeft })
        : t("readOnlyBanner");
  const Icon = readOnly ? Lock : Clock;
  return (
    <div
      role={readOnly ? "alert" : "status"}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2 text-sm sm:px-4",
        readOnly ? "border-warning/40 bg-warning/10" : "border-border bg-surface-2",
      )}
    >
      <Icon size={16} aria-hidden className="shrink-0" />
      <span>{text}</span>
      <Link
        href="/account/subscription"
        className="font-medium text-primary underline-offset-2 hover:underline"
      >
        {t("seePlans")}
      </Link>
    </div>
  );
}
