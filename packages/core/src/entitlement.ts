/**
 * Droits d'utilisation liés à l'abonnement (phase 8).
 *
 * Même règle que la fonction SQL `private.has_write_entitlement` (migration init) :
 * - essai (`trialing`) : écriture tant que `trialEndsAt` n'est pas passé (30 jours à l'inscription) ;
 * - `active` ou `past_due` : écriture jusqu'à 3 jours après `currentPeriodEnd` (période de grâce) ;
 * - sinon : **lecture seule** (les cas restent consultables et exportables, rien n'est supprimé).
 *
 * La base reste l'autorité (RLS) ; ce module sert à l'affichage et au mode démonstration.
 * Port Swift : apps/ios/Packages/OrthoPlanCore/Sources/OrthoPlanCore/Billing/Entitlement.swift,
 * validé par les mêmes cas (billing-cases/entitlement.json).
 */

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "expired";
export type SubscriptionPlan = "trial" | "monthly" | "annual";
export type BillingProvider = "none" | "stripe" | "app_store";

export interface SubscriptionSnapshot {
  status: SubscriptionStatus;
  plan: SubscriptionPlan;
  provider: BillingProvider;
  /** ISO 8601 */
  trialEndsAt: string | null;
  /** ISO 8601 */
  currentPeriodEnd: string | null;
}

export type EntitlementState = "trial" | "active" | "grace" | "readOnly";

export interface Entitlement {
  state: EntitlementState;
  canWrite: boolean;
  /** Jours entiers restants avant la fin de l'essai, de la période ou de la grâce (0 si lecture seule). */
  daysLeft: number;
  /** Fin de l'accès en écriture (ISO 8601) ou null si inconnue / déjà échue. */
  writeUntil: string | null;
}

export const TRIAL_DAYS = 30;
export const GRACE_DAYS = 3;
const DAY_MS = 86_400_000;

/** Abonnement créé à l'inscription : essai de 30 jours. */
export function newTrial(now: Date): SubscriptionSnapshot {
  return {
    status: "trialing",
    plan: "trial",
    provider: "none",
    trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * DAY_MS).toISOString(),
    currentPeriodEnd: null,
  };
}

function daysUntil(end: number, now: number): number {
  return Math.max(0, Math.ceil((end - now) / DAY_MS));
}

export function entitlement(sub: SubscriptionSnapshot | null, now: Date): Entitlement {
  const t = now.getTime();
  const readOnly: Entitlement = {
    state: "readOnly",
    canWrite: false,
    daysLeft: 0,
    writeUntil: null,
  };
  if (!sub) return readOnly;

  if (sub.status === "trialing") {
    if (!sub.trialEndsAt) return readOnly;
    const end = Date.parse(sub.trialEndsAt);
    if (!(end > t)) return readOnly;
    return {
      state: "trial",
      canWrite: true,
      daysLeft: daysUntil(end, t),
      writeUntil: new Date(end).toISOString(),
    };
  }

  if (sub.status === "active" || sub.status === "past_due") {
    // SQL : coalesce(current_period_end, now()) >= now() - 3 jours
    if (!sub.currentPeriodEnd)
      return { state: "active", canWrite: true, daysLeft: 0, writeUntil: null };
    const periodEnd = Date.parse(sub.currentPeriodEnd);
    const graceEnd = periodEnd + GRACE_DAYS * DAY_MS;
    if (graceEnd < t) return readOnly;
    if (sub.status === "active" && periodEnd >= t) {
      return {
        state: "active",
        canWrite: true,
        daysLeft: daysUntil(periodEnd, t),
        writeUntil: new Date(periodEnd).toISOString(),
      };
    }
    return {
      state: "grace",
      canWrite: true,
      daysLeft: daysUntil(graceEnd, t),
      writeUntil: new Date(graceEnd).toISOString(),
    };
  }

  return readOnly;
}
