"use client";

// Écran de mot de passe du site statique (D66) ; inactif si NEXT_PUBLIC_SITE_LOCK est absent.
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { checkPassword, SITE_LOCK, UNLOCK_KEY } from "@/lib/site-lock/lock";

function readUnlocked(): boolean {
  if (!SITE_LOCK) return true;
  try {
    return localStorage.getItem(UNLOCK_KEY) === SITE_LOCK.hash;
  } catch {
    return false;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function SiteLockGate({ children }: { children: ReactNode }) {
  const t = useTranslations("siteLock");
  // null pendant le rendu statique : rien n'est montré avant la lecture du stockage.
  const stored = useSyncExternalStore<boolean | null>(subscribe, readUnlocked, () =>
    SITE_LOCK ? null : true,
  );
  const [unlockedNow, setUnlockedNow] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!SITE_LOCK || busy) return;
    setBusy(true);
    const ok = await checkPassword(password, SITE_LOCK);
    setBusy(false);
    if (!ok) {
      setError(true);
      return;
    }
    try {
      localStorage.setItem(UNLOCK_KEY, SITE_LOCK.hash);
    } catch {
      // stockage indisponible : l'accès vaut pour cette visite seulement
    }
    setUnlockedNow(true);
  }

  if (stored || unlockedNow) return <>{children}</>;
  if (stored === null) return <div className="min-h-dvh bg-bg" aria-busy="true" />;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-6">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
      >
        <Logo />
        <h1 className="text-lg font-semibold">{t("title")}</h1>
        <label className="block space-y-1 text-sm">
          <span>{t("label")}</span>
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError(false);
            }}
            aria-invalid={error}
            className="h-11 w-full rounded-md border border-border bg-bg px-3 text-base"
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {t("wrong")}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy || !password}>
          {t("submit")}
        </Button>
      </form>
    </main>
  );
}
