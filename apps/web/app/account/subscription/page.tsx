import { Suspense } from "react";
import { stripeConfig } from "@/lib/billing/stripe";
import { SubscriptionView } from "@/components/billing/subscription-view";

export const dynamic = "force-dynamic";

export default function SubscriptionPage() {
  // Seul le fait que le paiement soit configuré est transmis au navigateur, jamais les clés.
  return (
    <Suspense fallback={null}>
      <SubscriptionView paymentsEnabled={stripeConfig() !== null} />
    </Suspense>
  );
}
