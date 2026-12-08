/**
 * Synthèse d'un plan pour la fiche récapitulative, le PDF et la vue partagée. Fonction pure :
 * réutilise les calculs de l'atelier (mesures, assistants, collisions) sans les dupliquer, donc
 * les valeurs imprimées sont exactement celles affichées à l'écran.
 */
import type { Plan, PlanObject } from "@orthoplan/plan-schema";
import { findCollisions, isImplant } from "@/lib/implants/library";
import { isShown } from "@/lib/workshop/plan-ops";
import { measuresOf, type Measure } from "@/lib/workshop/measurements";
import { computeWizard, type WizardKind, type WizardRow } from "@/lib/workshop/wizards";
import { isOsteotomy } from "@/lib/workshop/osteotomy";

export interface SummaryMeasurement {
  id: string;
  type: PlanObject["type"];
  label: string | null;
  measures: Measure[];
}

export interface SummaryImplant {
  id: string;
  manufacturer: string;
  name: string;
  sizeLabel: string;
  reference: string | null;
  /** Libellés (ou identifiants) des implants dont l'enveloppe chevauche celui-ci. */
  collidesWith: string[];
}

export interface SummaryWizard {
  kind: WizardKind;
  rows: WizardRow[];
  warnings: string[];
}

export interface SummaryOsteotomy {
  id: string;
  label: string | null;
  rotationDeg: number;
  /** Translation du fragment en mm ; null si le plan n'est pas calibré. */
  translationMm: number | null;
}

export interface PlanSummary {
  calibrated: boolean;
  mmPerPx: number | null;
  calibrationKnownMm: number | null;
  measurements: SummaryMeasurement[];
  implants: SummaryImplant[];
  wizards: SummaryWizard[];
  osteotomies: SummaryOsteotomy[];
  /** Nombre de paires d'implants qui se chevauchent. */
  collisionPairs: number;
}

export function buildPlanSummary(plan: Plan): PlanSummary {
  const shown = plan.objects.filter((o) => isShown(plan, o));
  const mmPerPx = plan.calibration?.mmPerPx ?? null;

  const measurements = shown.flatMap((o) => {
    const measures = measuresOf(o, plan.calibration);
    return measures.length ? [{ id: o.id, type: o.type, label: o.label ?? null, measures }] : [];
  });

  const collisions = findCollisions(plan, (o) => isShown(plan, o));
  const implantObjects = shown.filter(isImplant);
  const name = (id: string) => {
    const o = implantObjects.find((i) => i.id === id);
    return o ? `${o.catalogSnapshot.name} ${o.catalogSnapshot.sizeLabel}` : id;
  };
  const implants = implantObjects.map((o) => ({
    id: o.id,
    manufacturer: o.catalogSnapshot.manufacturer,
    name: o.catalogSnapshot.name,
    sizeLabel: o.catalogSnapshot.sizeLabel,
    reference: o.catalogSnapshot.reference ?? null,
    collidesWith: (collisions.get(o.id) ?? []).map(name),
  }));
  let doubled = 0;
  for (const list of collisions.values()) doubled += list.length;

  const wizards = plan.wizards.flatMap((w) => {
    const r = computeWizard(w.kind, plan);
    return r && (r.rows.length || r.warnings.length)
      ? [{ kind: w.kind, rows: r.rows, warnings: r.warnings }]
      : [];
  });

  const osteotomies = shown.filter(isOsteotomy).map((o) => {
    const t = o.transform.translation;
    return {
      id: o.id,
      label: o.label ?? null,
      rotationDeg: o.transform.rotationDeg,
      translationMm: mmPerPx ? Math.hypot(t.x, t.y) * mmPerPx : null,
    };
  });

  return {
    calibrated: mmPerPx !== null,
    mmPerPx,
    calibrationKnownMm: plan.calibration?.knownLengthMm ?? null,
    measurements,
    implants,
    wizards,
    osteotomies,
    // chaque paire figure deux fois dans la table (a→b et b→a)
    collisionPairs: doubled / 2,
  };
}
