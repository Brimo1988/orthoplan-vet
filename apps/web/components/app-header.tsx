"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CreditCard, LogOut, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/logo";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { supabaseConfig } from "@/lib/config";
import { STATIC_EXPORT } from "@/lib/routes";
import { browserSupabase } from "@/lib/supabase/browser";

export function AppHeader() {
  const t = useTranslations();
  const router = useRouter();
  const signedMode = supabaseConfig() !== null;
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 sm:gap-3 border-b border-border bg-surface px-3 sm:px-4">
      <Link href="/cases" aria-label={t("dashboard.title")} className="shrink-0">
        <Logo size={28} />
      </Link>
      {!signedMode && (
        <span className="hidden rounded-sm bg-surface-2 px-2 py-0.5 text-xs text-muted md:inline">
          {t("auth.demoTitle")}
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Link
          href="/account/subscription"
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"
        >
          <CreditCard size={16} aria-hidden />
          <span className="sr-only md:not-sr-only">{t("billing.nav")}</span>
        </Link>
        <Link
          href="/account/privacy"
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-surface-2 hover:text-fg"
        >
          <ShieldCheck size={16} aria-hidden />
          <span className="sr-only md:not-sr-only">{t("privacy.nav")}</span>
        </Link>
        {/* Site statique : la langue suit la valeur par défaut (pas de cookie lu au rendu). */}
        {!STATIC_EXPORT && <LocaleSwitcher />}
        {/* Sur téléphone, le thème suit celui de l'appareil : la barre tient dans 360 px. */}
        <div className="hidden sm:block">
          <ThemeToggle
            labels={{
              light: t("design.themeLight"),
              dark: t("design.themeDark"),
              system: t("design.themeSystem"),
              group: t("design.theme"),
            }}
          />
        </div>
        {signedMode && (
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await browserSupabase().auth.signOut();
              router.push("/login");
              router.refresh();
            }}
          >
            <LogOut size={16} aria-hidden />
            <span className="sr-only sm:not-sr-only">{t("actions.signOut")}</span>
          </Button>
        )}
      </div>
    </header>
  );
}
