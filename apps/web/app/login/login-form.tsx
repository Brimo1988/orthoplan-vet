"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import type { Provider } from "@supabase/supabase-js";
import { Logo } from "@/components/logo";
import { Disclaimer } from "@/components/disclaimer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, Field, Input } from "@/components/ui/field";
import { supabaseConfig } from "@/lib/config";
import { browserSupabase } from "@/lib/supabase/browser";

const OAUTH: { provider: Provider; key: "apple" | "google" | "microsoft" }[] = [
  { provider: "apple", key: "apple" },
  { provider: "google", key: "google" },
  { provider: "azure", key: "microsoft" },
];

export function LoginForm({ next, initialError }: { next: string; initialError: boolean }) {
  const t = useTranslations();
  const router = useRouter();
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState(initialError);
  const configured = supabaseConfig() !== null;
  const callback = () =>
    `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;

  async function run(fn: () => Promise<{ error: unknown }>, onOk: () => void) {
    setBusy(true);
    setError(false);
    setInfo(null);
    const { error } = await fn();
    setBusy(false);
    if (error) setError(true);
    else onOk();
  }

  function submitPassword(e: FormEvent) {
    e.preventDefault();
    const sb = browserSupabase();
    if (mode === "signIn") {
      void run(
        () => sb.auth.signInWithPassword({ email, password }),
        () => {
          router.push(next);
          router.refresh();
        },
      );
    } else {
      void run(
        () => sb.auth.signUp({ email, password, options: { emailRedirectTo: callback() } }),
        () => setInfo(t("auth.signUpSent")),
      );
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-12">
      <div className="flex items-center justify-between">
        <Link href="/">
          <Logo size={36} />
        </Link>
        <LocaleSwitcher />
      </div>
      {!configured ? (
        <Card title={t("auth.demoTitle")}>
          <p className="mb-4 text-sm text-muted">{t("auth.demoLead")}</p>
          <Link href="/cases" className={buttonVariants({ size: "lg", className: "w-full" })}>
            {t("auth.demoContinue")}
          </Link>
        </Card>
      ) : (
        <Card title={mode === "signIn" ? t("auth.title") : t("auth.signUp")}>
          <p className="mb-4 text-sm text-muted">{t("auth.lead")}</p>
          <div className="grid gap-2">
            {OAUTH.map(({ provider, key }) => (
              <Button
                key={provider}
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      browserSupabase().auth.signInWithOAuth({
                        provider,
                        options: {
                          redirectTo: callback(),
                          scopes: provider === "azure" ? "email" : undefined,
                        },
                      }),
                    () => {},
                  )
                }
              >
                {t(`auth.${key}`)}
              </Button>
            ))}
          </div>
          <div className="my-4 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-border" />
            {t("auth.or")}
            <span className="h-px flex-1 bg-border" />
          </div>
          <form onSubmit={submitPassword} className="space-y-4">
            <Field label={t("auth.email")} htmlFor="email">
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label={t("auth.password")} htmlFor="password" hint={t("auth.passwordHint")}>
              <Input
                id="password"
                type="password"
                autoComplete={mode === "signIn" ? "current-password" : "new-password"}
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              {mode === "signIn" ? t("auth.signIn") : t("auth.signUp")}
            </Button>
            <Button
              variant="ghost"
              className="w-full"
              disabled={busy || !email}
              onClick={() =>
                void run(
                  () =>
                    browserSupabase().auth.signInWithOtp({
                      email,
                      options: { emailRedirectTo: callback() },
                    }),
                  () => setInfo(t("auth.magicSent")),
                )
              }
            >
              {t("auth.magicLink")}
            </Button>
          </form>
          <button
            type="button"
            className="mt-4 w-full text-center text-sm text-primary hover:underline cursor-pointer"
            onClick={() => setMode(mode === "signIn" ? "signUp" : "signIn")}
          >
            {mode === "signIn" ? t("auth.toSignUp") : t("auth.toSignIn")}
          </button>
          <div aria-live="polite" className="mt-3 text-sm">
            {info && <p className="text-success">{info}</p>}
            {error && <p className="text-danger">{t("auth.error")}</p>}
          </div>
        </Card>
      )}
      <Disclaimer text={t("app.disclaimer")} />
    </main>
  );
}
