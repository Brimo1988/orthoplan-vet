/**
 * TPA (angle du plateau tibial) et planification de la rotation TPLO.
 *
 * Définitions (radiographie médio-latérale du tibia, méthode de Slocum) :
 *  - Plateau tibial : droite passant par le point CRÂNIAL et le point CAUDAL du plateau tibial
 *    médial. Ordre attendu : [crânial, caudal].
 *  - Axe fonctionnel (mécanique) : du centre des tubercules intercondyliens (éminence) au centre
 *    du talus. Ordre attendu : [proximal, distal].
 *  - TPA : angle entre la droite du plateau et la perpendiculaire à l'axe fonctionnel. Il est
 *    positif quand le point caudal est plus distal que le point crânial (pente caudo-distale,
 *    situation habituelle), négatif dans le cas contraire.
 *
 * Le calcul ne dépend ni du côté (gauche/droit) ni de l'orientation de l'image : il n'utilise que
 * l'ordre des points.
 *
 * Rotation TPLO : le fragment proximal tourne autour du centre de l'ostéotomie circulaire d'un
 * angle Δ = TPA − TPA cible (méthode classique). La distance de rotation à reporter sur l'os est la
 * CORDE de l'arc de rayon R (rayon de la lame) : corde = 2·R·sin(Δ/2). La longueur d'arc R·Δ est
 * aussi fournie. Les abaques publiés par les fabricants peuvent retenir des conventions
 * différentes (rayon mesuré sur la lame ou sur la corticale) : le chirurgien doit vérifier.
 */
import type { Point } from "@orthoplan/plan-schema";
import { GeometryError } from "./errors.js";
import { type FragmentTransform, applyToPoint, rotationAbout } from "./transform.js";
import {
  cross,
  degToRad,
  direction,
  distancePx,
  dot,
  midpoint,
  radToDeg,
  sub,
  unit,
  type Line,
} from "./vec.js";

/**
 * TPA signé, en degrés dans [-90°, 90°].
 * @param tibialPlateau [point crânial, point caudal]
 * @param mechanicalAxis [proximal (éminence intercondylienne), distal (centre du talus)]
 */
export function tibialPlateauAngleDeg(tibialPlateau: Line, mechanicalAxis: Line): number {
  const d = unit(direction(mechanicalAxis));
  const v = direction(tibialPlateau);
  const along = dot(v, d); // > 0 : le point caudal est plus distal
  const across = Math.abs(cross(v, d));
  return radToDeg(Math.atan2(along, across));
}

/**
 * Remet dans l'ordre attendu les repères posés à l'écran, quel que soit l'ordre des touchers :
 *  - axe : [proximal, distal], le bout proximal étant le plus proche du plateau ;
 *  - plateau : [crânial, caudal], le point caudal étant le plus distal le long de l'axe.
 * Sans cela, un plateau posé « caudal puis crânial » ou un axe posé « talus puis éminence » donnait
 * un TPA négatif et une rotation fausse (sur-correction ou fragment basculé vers le haut).
 * Un plateau à pente crâniale (TPA négatif) n'existe pas en TPLO : le TPA ainsi obtenu est ≥ 0.
 */
export function orientTploLandmarks(
  tibialPlateau: Line,
  mechanicalAxis: Line,
): { tibialPlateau: [Point, Point]; mechanicalAxis: [Point, Point] } {
  const mid = midpoint(tibialPlateau[0], tibialPlateau[1]);
  const [a, b] = mechanicalAxis;
  const axis: [Point, Point] = distancePx(a, mid) <= distancePx(b, mid) ? [a, b] : [b, a];
  const along = dot(sub(tibialPlateau[1], tibialPlateau[0]), direction(axis));
  const plateau: [Point, Point] =
    along >= 0 ? [tibialPlateau[0], tibialPlateau[1]] : [tibialPlateau[1], tibialPlateau[0]];
  return { tibialPlateau: plateau, mechanicalAxis: axis };
}

/** Corde (mm) correspondant à une rotation de `rotationDeg` sur un cercle de rayon `radiusMm`. */
export function rotationChordMm(rotationDeg: number, radiusMm: number): number {
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    throw new GeometryError("INVALID_INPUT", "le rayon de lame doit être strictement positif");
  }
  return 2 * radiusMm * Math.sin(degToRad(Math.abs(rotationDeg)) / 2);
}

/** Longueur d'arc (mm) correspondant à une rotation de `rotationDeg` sur un rayon `radiusMm`. */
export function rotationArcMm(rotationDeg: number, radiusMm: number): number {
  if (!Number.isFinite(radiusMm) || radiusMm <= 0) {
    throw new GeometryError("INVALID_INPUT", "le rayon de lame doit être strictement positif");
  }
  return radiusMm * degToRad(Math.abs(rotationDeg));
}

export interface TploPlanInput {
  /** [point crânial, point caudal] du plateau tibial médial. */
  tibialPlateau: Line;
  /** [éminence intercondylienne, centre du talus]. */
  mechanicalAxis: Line;
  /** Centre de l'ostéotomie circulaire (px). */
  osteotomyCenter: Point;
  /** TPA visé après rotation (défaut 5°). */
  targetTpaDeg?: number;
  /** Rayon de la lame (mm), pour la corde et l'arc. */
  bladeRadiusMm?: number;
  /**
   * Compense le déplacement de l'éminence (défaut : non, méthode classique Δ = TPA − cible).
   * Avec `true`, la rotation est résolue pour que le TPA mesuré sur l'axe POSTOPÉRATOIRE
   * (éminence tournée → talus) soit exactement la cible, même si le centre n'est pas sur
   * l'éminence.
   */
  compensateEminence?: boolean;
}

export interface TploPlan {
  /** TPA préopératoire. */
  tpaDeg: number;
  targetTpaDeg: number;
  /** Amplitude de la correction : TPA − TPA cible (peut être négative si TPA < cible). */
  correctionDeg: number;
  /** Rotation à appliquer au fragment proximal, signée (positive = horaire à l'écran). */
  rotationDeg: number;
  /** Déplacement du fragment proximal, prêt à être stocké dans `osteotomy.transform`. */
  transform: FragmentTransform;
  /** Plateau après rotation. */
  rotatedPlateau: [Point, Point];
  /** TPA du plateau tourné, mesuré sur l'axe préopératoire (= cible en méthode classique). */
  resultingTpaDeg: number;
  /** Rotation de la méthode classique (Δ = TPA − cible), signée. */
  classicRotationDeg: number;
  /** Vrai si la rotation a été résolue en compensant le déplacement de l'éminence. */
  eminenceCompensated: boolean;
  /**
   * TPA prédit en tenant compte du déplacement de l'éminence, qui appartient au fragment
   * proximal : l'axe fonctionnel postopératoire va de l'éminence TOURNÉE au talus. L'écart avec
   * la cible est d'autant plus grand que l'ostéotomie est décentrée par rapport à l'éminence.
   */
  predictedTpaDeg: number;
  /** Corde (mm) à reporter sur l'os, si `bladeRadiusMm` est fourni. */
  chordMm: number | null;
  /** Longueur d'arc (mm), si `bladeRadiusMm` est fourni. */
  arcMm: number | null;
}

/** Planifie la rotation TPLO pour atteindre le TPA cible. */
export function planTploRotation(input: TploPlanInput): TploPlan {
  const target = input.targetTpaDeg ?? 5;
  if (!Number.isFinite(target) || target <= -90 || target >= 90) {
    throw new GeometryError("INVALID_INPUT", "TPA cible hors de ]-90°, 90°[");
  }
  const [cranial, caudal] = input.tibialPlateau;
  const [eminence, talus] = input.mechanicalAxis;
  const tpa = tibialPlateauAngleDeg(input.tibialPlateau, input.mechanicalAxis);

  // Sens dans lequel une rotation horaire AUGMENTE le TPA : signe de v × d.
  const s = Math.sign(cross(direction(input.tibialPlateau), direction(input.mechanicalAxis)));
  if (s === 0) {
    throw new GeometryError("DEGENERATE", "plateau tibial parallèle à l'axe fonctionnel");
  }
  const correction = tpa - target;
  const classic = correction === 0 ? 0 : -s * correction;

  const predictedAt = (deg: number) => {
    const m = rotationAbout(input.osteotomyCenter, deg);
    return tibialPlateauAngleDeg(
      [applyToPoint(m, cranial), applyToPoint(m, caudal)],
      [applyToPoint(m, eminence), talus],
    );
  };
  let rotationDeg = classic;
  let compensated = false;
  if (input.compensateEminence && correction !== 0) {
    const solved = solveRotation(predictedAt, target, classic);
    if (solved !== null) {
      rotationDeg = solved;
      compensated = true;
    }
  }

  const m = rotationAbout(input.osteotomyCenter, rotationDeg);
  const rotatedPlateau: [Point, Point] = [applyToPoint(m, cranial), applyToPoint(m, caudal)];
  const rotatedEminence = applyToPoint(m, eminence);

  const r = input.bladeRadiusMm;
  return {
    tpaDeg: tpa,
    targetTpaDeg: target,
    correctionDeg: correction,
    rotationDeg,
    transform: { pivot: input.osteotomyCenter, rotationDeg, translation: { x: 0, y: 0 } },
    rotatedPlateau,
    resultingTpaDeg: tibialPlateauAngleDeg(rotatedPlateau, input.mechanicalAxis),
    classicRotationDeg: classic,
    eminenceCompensated: compensated,
    predictedTpaDeg: tibialPlateauAngleDeg(rotatedPlateau, [rotatedEminence, talus]),
    chordMm: r === undefined ? null : rotationChordMm(rotationDeg, r),
    arcMm: r === undefined ? null : rotationArcMm(rotationDeg, r),
  };
}

/**
 * Résout f(θ) = cible par la sécante, en partant de la rotation classique. Renvoie null si la
 * solution n'est pas trouvée ou s'éloigne de plus de 30° de la rotation classique (géométrie
 * aberrante : on garde alors la méthode classique).
 */
function solveRotation(f: (deg: number) => number, target: number, start: number): number | null {
  let x0 = start;
  let f0 = f(x0) - target;
  if (Math.abs(f0) < 1e-10) return x0;
  let x1 = start + (start >= 0 ? 1 : -1);
  let f1 = f(x1) - target;
  for (let k = 0; k < 40; k++) {
    if (Math.abs(f1) < 1e-10) break;
    const den = f1 - f0;
    if (Math.abs(den) < 1e-14) return null;
    const x2 = x1 - (f1 * (x1 - x0)) / den;
    x0 = x1;
    f0 = f1;
    x1 = x2;
    f1 = f(x1) - target;
  }
  if (!Number.isFinite(x1) || Math.abs(f1) > 1e-6 || Math.abs(x1 - start) > 30) return null;
  return x1;
}
