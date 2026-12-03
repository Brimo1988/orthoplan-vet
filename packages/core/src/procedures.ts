/**
 * Calculs des assistants chirurgicaux (hors TPLO, voir tplo.ts). Tous déterministes, sans aucune
 * donnée de fabricant : les listes de tailles sont fournies par l'appelant (tailles génériques
 * par défaut côté interface, à remplacer par le catalogue de la clinique).
 *
 * Ces calculs sont des AIDES À LA PLANIFICATION fondées sur des conventions publiées simplifiées.
 * Ils doivent être vérifiés par le chirurgien responsable.
 */
import type { Point } from "@orthoplan/plan-schema";
import { cora, type CoraResult } from "./cora.js";
import { GeometryError } from "./errors.js";
import { angleBetweenLinesDeg } from "./measure.js";
import { tibialPlateauAngleDeg } from "./tplo.js";
import { type FragmentTransform } from "./transform.js";
import { degToRad, direction, distancePx, dot, perp, sub, unit, type Line } from "./vec.js";

/* ---------------------------------------------------------------- CCWO */

export interface CcwoPlan {
  tpaDeg: number;
  targetTpaDeg: number;
  /**
   * Angle du coin à retirer. Convention SIMPLIFIÉE : TPA − TPA cible. Il est publié que cette
   * règle sous-corrige (déplacement de l'axe fonctionnel) : le chirurgien peut majorer l'angle.
   */
  wedgeAngleDeg: number;
  /** Base du coin (mm) pour une hauteur de coupe donnée, si fournie : 2·h·tan(θ/2). */
  wedgeBaseMm: number | null;
}

/** Ostéotomie cunéiforme crâniale de fermeture (CCWO). */
export function planCcwo(input: {
  tibialPlateau: Line;
  mechanicalAxis: Line;
  targetTpaDeg?: number;
  /** Longueur crânio-caudale de la coupe, de l'apex (cortex caudal) à la base (mm). */
  cutLengthMm?: number;
}): CcwoPlan {
  const target = input.targetTpaDeg ?? 5;
  const tpa = tibialPlateauAngleDeg(input.tibialPlateau, input.mechanicalAxis);
  const wedge = Math.max(0, tpa - target);
  const h = input.cutLengthMm;
  if (h !== undefined && !(h > 0)) {
    throw new GeometryError("INVALID_INPUT", "la longueur de coupe doit être strictement positive");
  }
  return {
    tpaDeg: tpa,
    targetTpaDeg: target,
    wedgeAngleDeg: wedge,
    wedgeBaseMm: h === undefined ? null : 2 * h * Math.tan(degToRad(wedge) / 2),
  };
}

/* ---------------------------------------------------------------- TTA */

export interface TtaPlan {
  /** Angle actuel entre le ligament patellaire et le plateau tibial (degrés, [0°, 90°]). */
  tendonPlateauAngleDeg: number;
  /** Avancement nécessaire de la tubérosité (mm) pour rendre le ligament perpendiculaire au plateau. */
  advancementMm: number;
  /** Même avancement en pixels. */
  advancementPx: number;
  /** Direction unitaire d'avancement (perpendiculaire à l'axe tibial, côté de la tubérosité). */
  advanceDirection: Point;
  /** Taille de cage retenue dans la liste fournie (plus petite ≥ avancement), ou null. */
  cageSizeMm: number | null;
  /** Déplacement du fragment de tubérosité correspondant. */
  transform: FragmentTransform;
}

/**
 * Avancement de la tubérosité tibiale (TTA), méthode du plateau tibial : on cherche le
 * déplacement t ≥ 0 de l'insertion du ligament patellaire, perpendiculairement à l'axe tibial,
 * qui rend le ligament (apex de la patella → insertion) perpendiculaire au plateau.
 * L'angle de la radiographie (≈ 135° d'extension) n'est pas vérifié ici.
 */
export function planTta(input: {
  tibialPlateau: Line;
  /** Axe longitudinal du tibia [proximal, distal]. */
  tibialAxis: Line;
  /** Apex (pôle distal) de la patella : origine du ligament patellaire. */
  patella: Point;
  /** Insertion du ligament patellaire sur la tubérosité tibiale. */
  tuberosity: Point;
  mmPerPx: number;
  cageSizesMm?: readonly number[];
}): TtaPlan {
  if (!(input.mmPerPx > 0)) throw new GeometryError("INVALID_INPUT", "calibration requise");
  const v = unit(direction(input.tibialPlateau));
  const axis = unit(direction(input.tibialAxis));
  // Avancer vers le côté de la tubérosité par rapport à l'axe tibial (crânial).
  let n = perp(axis);
  if (dot(n, sub(input.tuberosity, input.tibialAxis[0])) < 0) n = { x: -n.x, y: -n.y };
  const tendon = sub(input.patella, input.tuberosity);
  if (!(Math.hypot(tendon.x, tendon.y) > 0)) {
    throw new GeometryError("DEGENERATE", "patella et tubérosité confondues");
  }
  const angle = angleBetweenLinesDeg(input.tibialPlateau, [input.tuberosity, input.patella]);
  const nv = dot(n, v);
  let t = 0;
  if (Math.abs(nv) > 1e-12) t = Math.max(0, dot(tendon, v) / nv);
  const mm = t * input.mmPerPx;
  const sizes = input.cageSizesMm ?? [];
  const up = [...sizes].sort((a, b) => a - b).find((s) => s >= mm - 1e-9) ?? null;
  return {
    tendonPlateauAngleDeg: angle,
    advancementPx: t,
    advancementMm: mm,
    advanceDirection: n,
    cageSizeMm: sizes.length ? up : null,
    transform: {
      pivot: { x: input.tuberosity.x, y: input.tuberosity.y },
      rotationDeg: 0,
      translation: { x: n.x * t, y: n.y * t },
    },
  };
}

/* ---------------------------------------------------------------- PTH (THR) */

export interface ThrPlan {
  /** Diamètre de la cavité acétabulaire mesuré (mm). */
  acetabulumDiameterMm: number;
  /** Taille de cupule retenue (la plus proche) dans la liste fournie. */
  cupSizeMm: number | null;
  /** Angle d'ouverture latérale de la cupule par rapport à la référence pelvienne (degrés). */
  lateralOpeningDeg: number | null;
  /** Décalage du centre de rotation planifié par rapport au centre natif (mm). */
  centerOffsetMm: number | null;
}

/** Gabarit de prothèse totale de hanche (vue ventro-dorsale). */
export function planThr(input: {
  /** Cercle ajusté sur l'acétabulum (rayon en px). */
  acetabulum: { center: Point; radiusPx: number };
  mmPerPx: number;
  cupSizesMm?: readonly number[];
  /** Face d'ouverture de la cupule [bord crânial, bord caudal] et ligne de référence pelvienne. */
  cupFace?: Line;
  pelvicReference?: Line;
  /** Centre de la tête fémorale native, pour le décalage du centre de rotation. */
  nativeHeadCenter?: Point;
}): ThrPlan {
  if (!(input.mmPerPx > 0)) throw new GeometryError("INVALID_INPUT", "calibration requise");
  const d = 2 * input.acetabulum.radiusPx * input.mmPerPx;
  const sizes = input.cupSizesMm ?? [];
  const cup = sizes.length
    ? sizes.reduce((best, s) => (Math.abs(s - d) < Math.abs(best - d) ? s : best))
    : null;
  return {
    acetabulumDiameterMm: d,
    cupSizeMm: cup,
    lateralOpeningDeg:
      input.cupFace && input.pelvicReference
        ? angleBetweenLinesDeg(input.cupFace, input.pelvicReference)
        : null,
    centerOffsetMm: input.nativeHeadCenter
      ? distancePx(input.nativeHeadCenter, input.acetabulum.center) * input.mmPerPx
      : null,
  };
}

/* ---------------------------------------------------------------- Déformations angulaires */

export interface AngularCorrectionPlan {
  cora: CoraResult;
  /** Rotation du fragment distal autour du CORA (ou de la charnière) qui réaligne les axes. */
  transform: FragmentTransform;
  /** Translation secondaire (px) induite si la charnière n'est pas sur la bissectrice transverse. */
  secondaryTranslationPx: number;
}

/**
 * Correction d'une déformation angulaire : rotation du fragment distal de −angulation autour de la
 * charnière (par défaut le CORA, règle 1 d'ostéotomie de Paley). Renvoie null si les axes sont
 * parallèles (pas d'angulation).
 */
export function planAngularCorrection(input: {
  proximalAxis: Line;
  distalAxis: Line;
  hinge?: Point;
}): AngularCorrectionPlan | null {
  const c = cora(input.proximalAxis, input.distalAxis);
  if (!c) return null;
  const hinge = input.hinge ?? c.point;
  // Écart de la charnière à la bissectrice transverse : composante le long de la bissectrice longitudinale.
  const offset = sub(hinge, c.point);
  const longitudinal = perp(c.transverseBisector);
  const off = Math.abs(dot(offset, longitudinal));
  const translation = 2 * off * Math.sin(degToRad(c.angulationDeg) / 2);
  return {
    cora: c,
    transform: {
      pivot: { x: hinge.x, y: hinge.y },
      rotationDeg: -c.signedAngulationDeg,
      translation: { x: 0, y: 0 },
    },
    secondaryTranslationPx: translation,
  };
}
