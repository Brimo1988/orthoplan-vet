import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  checkoutParams,
  formEncode,
  mapStripeStatus,
  stripeConfig,
  subscriptionUpdateFromEvent,
  verifyStripeSignature,
} from "./stripe";

const SECRET = "whsec_test";
const sign = (payload: string, t: number, secret = SECRET) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;

describe("stripeConfig", () => {
  it("désactivé sans les trois variables", () => {
    expect(stripeConfig({ STRIPE_SECRET_KEY: "sk" })).toBeNull();
  });
  it("actif avec clé et prix", () => {
    const c = stripeConfig({
      STRIPE_SECRET_KEY: "sk",
      STRIPE_PRICE_MONTHLY: "price_m",
      STRIPE_PRICE_ANNUAL: "price_a",
    });
    expect(c?.prices).toEqual({ monthly: "price_m", annual: "price_a" });
    expect(c?.webhookSecret).toBeNull();
  });
});

describe("verifyStripeSignature", () => {
  const body = '{"id":"evt_1"}';
  const now = 1_800_000_000;
  it("accepte une signature valide", () => {
    expect(verifyStripeSignature(body, sign(body, now), SECRET, now)).toBe(true);
  });
  it("refuse un corps modifié", () => {
    expect(verifyStripeSignature(body + " ", sign(body, now), SECRET, now)).toBe(false);
  });
  it("refuse un mauvais secret", () => {
    expect(verifyStripeSignature(body, sign(body, now, "autre"), SECRET, now)).toBe(false);
  });
  it("refuse un horodatage trop ancien (rejeu)", () => {
    expect(verifyStripeSignature(body, sign(body, now - 301), SECRET, now)).toBe(false);
  });
  it("refuse un en-tête absent ou mal formé", () => {
    expect(verifyStripeSignature(body, null, SECRET, now)).toBe(false);
    expect(verifyStripeSignature(body, "t=abc,v1=zz", SECRET, now)).toBe(false);
  });
});

describe("checkoutParams / formEncode", () => {
  it("relie la session à l'utilisateur sans données personnelles", () => {
    const p = checkoutParams({
      price: "price_m",
      userId: "u1",
      origin: "https://x.test",
      customerId: null,
    });
    expect(p["subscription_data[metadata][user_id]"]).toBe("u1");
    expect(p.customer).toBeUndefined();
    const encoded = formEncode(p);
    expect(encoded).toContain("line_items%5B0%5D%5Bprice%5D=price_m");
    expect(encoded).not.toContain("customer=");
    expect(encoded).not.toContain("email");
  });
});

describe("subscriptionUpdateFromEvent", () => {
  const prices = { monthly: "price_m", annual: "price_a" };
  const uid = "11111111-2222-3333-4444-555555555555";
  const sub = (over: Record<string, unknown> = {}) => ({
    id: "sub_1",
    status: "active",
    customer: "cus_1",
    metadata: { user_id: uid },
    items: { data: [{ current_period_end: 1_800_000_000, price: { id: "price_a" } }] },
    ...over,
  });

  it("abonnement annuel actif", () => {
    const u = subscriptionUpdateFromEvent(
      { type: "customer.subscription.updated", data: { object: sub() } },
      prices,
    );
    expect(u).toEqual({
      userId: uid,
      row: {
        status: "active",
        plan: "annual",
        provider: "stripe",
        provider_customer_id: "cus_1",
        provider_subscription_id: "sub_1",
        current_period_end: new Date(1_800_000_000_000).toISOString(),
      },
    });
  });

  it("suppression → annulé", () => {
    const u = subscriptionUpdateFromEvent(
      { type: "customer.subscription.deleted", data: { object: sub() } },
      prices,
    );
    expect(u?.row.status).toBe("canceled");
  });

  it("ignore les événements sans utilisateur valide ou d'un autre type", () => {
    expect(
      subscriptionUpdateFromEvent(
        { type: "customer.subscription.updated", data: { object: sub({ metadata: {} }) } },
        prices,
      ),
    ).toBeNull();
    expect(
      subscriptionUpdateFromEvent({ type: "invoice.paid", data: { object: sub() } }, prices),
    ).toBeNull();
  });

  it("statuts Stripe", () => {
    expect(mapStripeStatus("past_due")).toBe("past_due");
    expect(mapStripeStatus("unpaid")).toBe("canceled");
    expect(mapStripeStatus("incomplete_expired")).toBe("expired");
  });
});
