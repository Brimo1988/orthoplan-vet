/** Portail client Stripe : changer de formule, moyen de paiement, factures, résiliation. */
import { NextResponse } from "next/server";
import { stripeConfig, stripePost } from "@/lib/billing/stripe";
import { appOrigin, currentBillingUser, noStore } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const cfg = stripeConfig();
  if (!cfg)
    return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  const user = await currentBillingUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  if (!user.customerId)
    return NextResponse.json({ error: "no_customer" }, { status: 404, headers: noStore });
  try {
    const session = await stripePost<{ url: string }>(cfg, "billing_portal/sessions", {
      customer: user.customerId,
      return_url: `${appOrigin(req)}/account/subscription`,
    });
    return NextResponse.json({ url: session.url }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "stripe" }, { status: 502, headers: noStore });
  }
}
