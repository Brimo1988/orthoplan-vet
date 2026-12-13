"use client";
/**
 * Droit d'écriture courant (essai, abonnement, lecture seule), partagé par tous les écrans.
 * Recalculé à chaque minute pour qu'un essai qui se termine pendant la session passe en lecture seule.
 */
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { entitlement, type Entitlement, type SubscriptionSnapshot } from "@orthoplan/core";
import type { CaseRepository } from "@/lib/data/repository";

export interface EntitlementValue extends Entitlement {
  subscription: SubscriptionSnapshot | null;
  loading: boolean;
  refresh: () => Promise<unknown>;
}

const EntitlementContext = createContext<EntitlementValue | null>(null);

export const subscriptionKey = ["subscription"] as const;

export function EntitlementProvider({
  repo,
  onChange,
  children,
}: {
  repo: CaseRepository;
  onChange: (canWrite: boolean) => void;
  children: ReactNode;
}) {
  const q = useQuery({
    queryKey: subscriptionKey,
    queryFn: () => repo.getSubscription(),
    staleTime: 60_000,
  });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const sub = q.data ?? null;
  // Pendant le chargement ou en cas d'erreur réseau, on ne bloque pas : la base reste l'autorité.
  const e =
    q.isPending || q.isError
      ? { state: "trial" as const, canWrite: true, daysLeft: 0, writeUntil: null }
      : // Horloge au moins aussi récente que la dernière lecture : un changement d'abonnement
        // (ex. fin d'essai) s'applique tout de suite, sans attendre le prochain tic.
        entitlement(sub, new Date(Math.max(now.getTime(), q.dataUpdatedAt)));
  useEffect(() => onChange(e.canWrite), [e.canWrite, onChange]);
  const value: EntitlementValue = {
    ...e,
    subscription: sub,
    loading: q.isPending,
    refresh: q.refetch,
  };
  return <EntitlementContext.Provider value={value}>{children}</EntitlementContext.Provider>;
}

export function useEntitlement(): EntitlementValue {
  const v = useContext(EntitlementContext);
  if (!v) throw new Error("useEntitlement hors de DataProviders");
  return v;
}
