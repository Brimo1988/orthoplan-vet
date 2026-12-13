/**
 * Abonnement en mode démonstration : un essai de 30 jours démarre à la première visite et reste
 * dans ce navigateur. Aucun paiement n'est possible sans serveur ; la page Abonnement permet de
 * simuler la fin de l'essai pour voir le mode lecture seule.
 */
import { newTrial, type SubscriptionSnapshot } from "@orthoplan/core";

export const DEMO_SUBSCRIPTION_KEY = "orthoplan.demo.subscription";

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isSnapshot(v: unknown): v is SubscriptionSnapshot {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.status === "string" && typeof o.plan === "string" && typeof o.provider === "string"
  );
}

export function readDemoSubscription(now: Date = new Date()): SubscriptionSnapshot {
  const s = store();
  const raw = s?.getItem(DEMO_SUBSCRIPTION_KEY);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isSnapshot(parsed)) return parsed;
    } catch {
      /* valeur corrompue : on repart d'un essai neuf */
    }
  }
  const trial = newTrial(now);
  s?.setItem(DEMO_SUBSCRIPTION_KEY, JSON.stringify(trial));
  return trial;
}

export function writeDemoSubscription(sub: SubscriptionSnapshot): void {
  store()?.setItem(DEMO_SUBSCRIPTION_KEY, JSON.stringify(sub));
}

/** Simulation (démonstration) : termine l'essai maintenant. */
export function expireDemoTrial(now: Date = new Date()): SubscriptionSnapshot {
  const sub: SubscriptionSnapshot = {
    ...readDemoSubscription(now),
    status: "trialing",
    trialEndsAt: new Date(now.getTime() - 1000).toISOString(),
  };
  writeDemoSubscription(sub);
  return sub;
}

/** Simulation (démonstration) : nouvel essai de 30 jours. */
export function resetDemoTrial(now: Date = new Date()): SubscriptionSnapshot {
  const sub = newTrial(now);
  writeDemoSubscription(sub);
  return sub;
}
