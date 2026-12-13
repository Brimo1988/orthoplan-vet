"use client";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/field";
import { expireDemoTrial, resetDemoTrial } from "@/lib/billing/demo-subscription";
import { subscriptionKey, useEntitlement } from "@/lib/billing/entitlement-context";
import { useRepository } from "@/lib/data/repository-context";
import type { PaidPlan } from "@/lib/billing/stripe";

const PLANS: PaidPlan[] = ["monthly", "annual"];

async function redirectTo(path: string, body?: unknown): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(String(res.status));
  const { url } = (await res.json()) as { url?: string };
  if (!url || !url.startsWith("https://")) throw new Error("bad_url");
  window.location.assign(url);
}

export function SubscriptionView({ paymentsEnabled }: { paymentsEnabled: boolean }) {
  const t = useTranslations("billing");
  const format = useFormatter();
  const e = useEntitlement();
  const repo = useRepository();
  const qc = useQueryClient();
  const params = useSearchParams();
  const checkout = params.get("checkout");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const demo = repo.mode === "demo";
  const sub = e.subscription;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(false);
    try {
      await fn();
    } catch {
      setError(true);
      setBusy(null);
    }
  };
  const simulate = async (fn: () => unknown) => {
    fn();
    await qc.invalidateQueries({ queryKey: subscriptionKey });
  };

  return (
    <>
      <h1 className="text-xl font-semibold">{t("title")}</h1>

      {checkout === "success" && (
        <p role="status" className="rounded-md border border-border bg-surface-2 p-3 text-sm">
          {t("checkoutSuccess")}
        </p>
      )}
      {checkout === "cancel" && (
        <p role="status" className="rounded-md border border-border bg-surface-2 p-3 text-sm">
          {t("checkoutCancel")}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-danger/40 p-3 text-sm text-danger">
          {t("error")}
        </p>
      )}

      <Card>
        <h2 className="text-sm font-medium text-muted">{t("status")}</h2>
        <p className="mt-1 text-lg font-semibold" data-testid="entitlement-state">
          {t(`states.${e.state}`)}
          {sub && sub.plan !== "trial" && e.state !== "readOnly"
            ? ` · ${t(`plans.${sub.plan}`)}`
            : ""}
        </p>
        {e.canWrite && (
          <p className="mt-1 text-sm text-muted">
            {e.writeUntil
              ? t("until", { date: format.dateTime(new Date(e.writeUntil), { dateStyle: "long" }) })
              : t("noEnd")}
          </p>
        )}
        <p className="mt-3 text-sm text-muted">
          {e.state === "trial" ? t("trialRules") : t("readOnlyRules")}
        </p>
        {sub?.provider === "app_store" && <p className="mt-3 text-sm">{t("appStore")}</p>}
        {sub?.provider === "stripe" && paymentsEnabled && (
          <Button
            className="mt-4"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => run("portal", () => redirectTo("/api/billing/portal"))}
          >
            {t("manage")}
          </Button>
        )}
      </Card>

      <section aria-labelledby="plans-title" className="space-y-3">
        <h2 id="plans-title" className="sr-only">
          {t("seePlans")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {PLANS.map((plan) => {
            const current = sub?.plan === plan && e.state !== "readOnly";
            return (
              <Card key={plan}>
                <h3 className="text-base font-semibold">{t(`plans.${plan}`)}</h3>
                <p className="mt-1 text-sm text-muted">
                  {t(plan === "monthly" ? "monthlyDesc" : "annualDesc")}
                </p>
                {current ? (
                  <p className="mt-4 inline-flex items-center gap-1 text-sm font-medium">
                    <Check size={16} aria-hidden /> {t(`states.active`)}
                  </p>
                ) : (
                  <Button
                    className="mt-4"
                    disabled={!paymentsEnabled || demo || busy !== null}
                    onClick={() => run(plan, () => redirectTo("/api/billing/checkout", { plan }))}
                  >
                    {t("choose")}
                  </Button>
                )}
              </Card>
            );
          })}
        </div>
        <p className="text-xs text-muted">
          {paymentsEnabled ? t("priceAtCheckout") : t("notConfigured")}
        </p>
      </section>

      {demo && (
        <Card>
          <h2 className="text-base font-semibold">{t("demoTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("demoText")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => simulate(() => expireDemoTrial())}>
              {t("demoExpire")}
            </Button>
            <Button variant="ghost" onClick={() => simulate(() => resetDemoTrial())}>
              {t("demoReset")}
            </Button>
          </div>
        </Card>
      )}
    </>
  );
}
