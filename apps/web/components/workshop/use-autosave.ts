"use client";
/**
 * Enregistrement automatique : chaque état stable (hors geste en cours) est enregistré comme une
 * nouvelle version après un court délai. Le numéro de version suit la dernière version ENREGISTRÉE,
 * indépendamment de l'annulation. En cas de conflit (autre appareil), on repart de la dernière
 * version distante et on enregistre par-dessus : « dernière écriture gagne », l'autre version
 * reste dans l'historique.
 */
import type { Plan } from "@orthoplan/plan-schema";
import { useCallback, useEffect, useRef, useState, useLayoutEffect } from "react";
import { PlanConflictError, type CaseRepository } from "@/lib/data/repository";
import { prepareForSave } from "@/lib/workshop/plan-ops";

export type SaveStatus = "saved" | "dirty" | "saving" | "error";
const DELAY_MS = 1200;

export function useAutosave(
  repo: CaseRepository,
  plan: Plan,
  stable: boolean,
  initialRevision: number,
  initiallySaved: boolean,
) {
  const [status, setStatus] = useState<SaveStatus>(initiallySaved ? "saved" : "dirty");
  const savedRef = useRef<Plan | null>(initiallySaved ? plan : null);
  const revisionRef = useRef(initialRevision);
  const busy = useRef(false);
  const latest = useRef(plan);
  useLayoutEffect(() => {
    latest.current = plan;
  }, [plan]);

  const saveNow = useCallback(async () => {
    if (busy.current) return;
    const current = latest.current;
    if (current === savedRef.current) return;
    busy.current = true;
    setStatus("saving");
    try {
      let toSave = prepareForSave({ ...current, revision: revisionRef.current });
      try {
        await repo.savePlan(toSave);
      } catch (e) {
        if (!(e instanceof PlanConflictError)) throw e;
        const remote = await repo.getLatestPlan(current.radiographId);
        toSave = prepareForSave({ ...current, revision: remote?.revision ?? revisionRef.current });
        await repo.savePlan(toSave);
      }
      revisionRef.current = toSave.revision;
      savedRef.current = current;
      setStatus(latest.current === current ? "saved" : "dirty");
    } catch {
      setStatus("error");
    } finally {
      busy.current = false;
    }
  }, [repo]);

  useEffect(() => {
    if (!stable || plan === savedRef.current) return;
    setStatus((s) => (s === "saving" ? s : "dirty"));
    const t = setTimeout(() => void saveNow(), DELAY_MS);
    return () => clearTimeout(t);
  }, [plan, stable, saveNow]);

  // Dernière chance à la fermeture de l'onglet.
  useEffect(() => {
    const onHide = () => {
      if (latest.current !== savedRef.current) void saveNow();
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [saveNow]);

  return { status, saveNow, revision: revisionRef };
}
