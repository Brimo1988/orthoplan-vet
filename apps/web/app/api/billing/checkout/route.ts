/** Crée une session Stripe Checkout (mensuel ou annuel) pour l'utilisateur connecté. */
import { NextResponse } from "next/server";
import { checkoutParams, isPaidPlan, stripeConfig, stripePost } from "@/lib/billing/stripe";
import { appOrigin, currentBillingUser, noStore } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const cfg = stripeConfig();
  if (!cfg)
    return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  const user = await currentBillingUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  const body = (await req.json().catch(() => null)) as { plan?: unknown } | null;
  if (!isPaidPlan(body?.plan))
    return NextResponse.json({ error: "bad_plan" }, { status: 400, headers: noStore });
  try {
    const session = await stripePost<{ url: string }>(
      cfg,
      "checkout/sessions",
      checkoutParams({
        price: cfg.prices[body.plan],
        userId: user.id,
        origin: appOrigin(req),
        customerId: user.customerId,
      }),
    );
    return NextResponse.json({ url: session.url }, { headers: noStore });
  } catch {
    return NextResponse.json({ error: "stripe" }, { status: 502, headers: noStore });
  }
}
