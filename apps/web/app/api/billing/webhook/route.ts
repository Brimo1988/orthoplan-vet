/**
 * Webhook Stripe : seule voie d'écriture des abonnements payés sur le Web (clé de service).
 * Signature vérifiée sur le corps brut ; seuls les événements `customer.subscription.*` modifient
 * la base. Aucun contenu d'événement n'est journalisé.
 */
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseConfig } from "@/lib/config";
import {
  stripeConfig,
  subscriptionUpdateFromEvent,
  verifyStripeSignature,
} from "@/lib/billing/stripe";
import { noStore } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const cfg = stripeConfig();
  const sb = supabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg?.webhookSecret || !sb || !serviceKey) {
    return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  }
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), cfg.webhookSecret)) {
    return NextResponse.json({ error: "bad_signature" }, { status: 400, headers: noStore });
  }
  let event: { type: string; data?: { object?: unknown } };
  try {
    event = JSON.parse(payload) as typeof event;
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400, headers: noStore });
  }
  const update = subscriptionUpdateFromEvent(event, cfg.prices);
  if (update) {
    const admin = createClient(sb.url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await admin
      .from("subscriptions")
      .upsert({ user_id: update.userId, ...update.row }, { onConflict: "user_id" });
    // 500 : Stripe renverra l'événement plus tard.
    if (error) return NextResponse.json({ error: "db" }, { status: 500, headers: noStore });
  }
  return NextResponse.json({ received: true }, { headers: noStore });
}
