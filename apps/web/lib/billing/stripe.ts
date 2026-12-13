/**
 * Paiement web par Stripe, sans SDK : appels REST (`fetch`) et vérification de signature des
 * webhooks (HMAC-SHA256). Tout est désactivé tant que les clés ne sont pas fournies
 * (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_MONTHLY, STRIPE_PRICE_ANNUAL).
 * Code serveur uniquement. Rien n'est journalisé.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SubscriptionPlan, SubscriptionStatus } from "@orthoplan/core";

export type PaidPlan = Exclude<SubscriptionPlan, "trial">;

export interface StripeConfig {
  secretKey: string;
  webhookSecret: string | null;
  prices: Record<PaidPlan, string>;
}

export function stripeConfig(
  env: Record<string, string | undefined> = process.env,
): StripeConfig | null {
  const secretKey = env.STRIPE_SECRET_KEY;
  const monthly = env.STRIPE_PRICE_MONTHLY;
  const annual = env.STRIPE_PRICE_ANNUAL;
  if (!secretKey || !monthly || !annual) return null;
  return {
    secretKey,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET ?? null,
    prices: { monthly, annual },
  };
}

export const isPaidPlan = (v: unknown): v is PaidPlan => v === "monthly" || v === "annual";

/** Encodage `application/x-www-form-urlencoded` à clés imbriquées, comme l'attend l'API Stripe. */
export function formEncode(params: Record<string, string | number | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.append(k, String(v));
  return u.toString();
}

export async function stripePost<T>(
  cfg: StripeConfig,
  path: string,
  params: Record<string, string | number | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${cfg.secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: formEncode(params),
  });
  if (!res.ok) throw new Error(`stripe_${res.status}`);
  return (await res.json()) as T;
}

/** Paramètres d'une session Checkout d'abonnement (l'essai gratuit est géré par l'app, pas par Stripe). */
export function checkoutParams(opts: {
  price: string;
  userId: string;
  origin: string;
  customerId: string | null;
}): Record<string, string | number | undefined> {
  return {
    mode: "subscription",
    "line_items[0][price]": opts.price,
    "line_items[0][quantity]": 1,
    client_reference_id: opts.userId,
    "metadata[user_id]": opts.userId,
    "subscription_data[metadata][user_id]": opts.userId,
    customer: opts.customerId ?? undefined,
    allow_promotion_codes: "true",
    success_url: `${opts.origin}/account/subscription?checkout=success`,
    cancel_url: `${opts.origin}/account/subscription?checkout=cancel`,
  };
}

/**
 * Vérifie l'en-tête `Stripe-Signature` (t=…,v1=…) : HMAC-SHA256 de `${t}.${corps brut}`,
 * comparaison à temps constant, horodatage à ± `toleranceS` secondes.
 */
export function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
  toleranceS = 300,
): boolean {
  if (!header) return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k === "t" && v && /^\d+$/.test(v)) t = Number(v);
    else if (k === "v1" && v) sigs.push(v);
  }
  if (t === null || sigs.length === 0 || Math.abs(nowS - t) > toleranceS) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest();
  return sigs.some((s) => {
    if (!/^[0-9a-f]{64}$/.test(s)) return false;
    return timingSafeEqual(Buffer.from(s, "hex"), expected);
  });
}

/** Correspondance des statuts Stripe vers ceux de la base. */
export function mapStripeStatus(s: string): SubscriptionStatus {
  switch (s) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
      return "past_due";
    case "canceled":
    case "unpaid":
      return "canceled";
    default:
      // incomplete, incomplete_expired, paused
      return "expired";
  }
}

interface StripeSubscription {
  id: string;
  status: string;
  customer: string | { id: string };
  current_period_end?: number;
  metadata?: Record<string, string>;
  items?: { data?: { current_period_end?: number; price?: { id?: string } }[] };
}

export interface SubscriptionUpdate {
  userId: string;
  row: {
    status: SubscriptionStatus;
    plan: SubscriptionPlan;
    provider: "stripe";
    provider_customer_id: string;
    provider_subscription_id: string;
    current_period_end: string | null;
  };
}

/** Ligne `subscriptions` à écrire pour un événement `customer.subscription.*`, ou null s'il ne nous concerne pas. */
export function subscriptionUpdateFromEvent(
  event: { type: string; data?: { object?: unknown } },
  prices: Record<PaidPlan, string>,
): SubscriptionUpdate | null {
  if (!event.type.startsWith("customer.subscription.")) return null;
  const sub = event.data?.object as StripeSubscription | undefined;
  const userId = sub?.metadata?.user_id;
  if (!sub || !userId || !/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const item = sub.items?.data?.[0];
  const priceId = item?.price?.id;
  const plan: SubscriptionPlan = priceId === prices.annual ? "annual" : "monthly";
  // Versions récentes de l'API : la fin de période est portée par l'élément d'abonnement.
  const periodEnd = item?.current_period_end ?? sub.current_period_end;
  const status =
    event.type === "customer.subscription.deleted" ? "canceled" : mapStripeStatus(sub.status);
  return {
    userId,
    row: {
      status,
      plan,
      provider: "stripe",
      provider_customer_id: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
      provider_subscription_id: sub.id,
      current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    },
  };
}
