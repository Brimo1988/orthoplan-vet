/**
 * CORA — centre de rotation de l'angulation (méthode de Paley), pour les déformations angulaires.
 *
 * Le CORA est l'intersection de l'axe du segment proximal et de l'axe du segment distal. Les deux
 * axes doivent être tracés dans le sens PROXIMAL → DISTAL : l'angulation est alors l'angle entre
 * leurs directions (0° = pas de déformation angulaire).
 */
import type { Point } from "@orthoplan/plan-schema";
import { lineIntersection } from "./intersection.js";
import { angleBetweenVectorsDeg, signedAngleDeg } from "./measure.js";
import { add, direction, perp, unit, type Line } from "./vec.js";

export interface CoraResult {
  /** Point d'intersection des deux axes (px). */
  point: Point;
  /** Amplitude de l'angulation, dans [0°, 180°[. */
  angulationDeg: number;
  /** Angulation orientée de l'axe proximal vers l'axe distal ; positive = horaire à l'écran. */
  signedAngulationDeg: number;
  /**
   * Direction unitaire de la bissectrice transverse (tBL) passant par le CORA : lieu des points
   * où une correction par charnière (ACA) n'entraîne pas de translation secondaire.
   */
  transverseBisector: Point;
}

/**
 * Calcule le CORA. Renvoie null si les axes sont parallèles : il n'y a alors pas d'angulation
 * mais, éventuellement, une translation pure.
 */
export function cora(proximalAxis: Line, distalAxis: Line): CoraResult | null {
  const u = direction(proximalAxis);
  const v = direction(distalAxis);
  const hit = lineIntersection(proximalAxis, distalAxis);
  if (!hit) return null;
  return {
    point: hit.point,
    angulationDeg: angleBetweenVectorsDeg(u, v),
    signedAngulationDeg: signedAngleDeg(u, v),
    // La bissectrice longitudinale suit u + v ; la bissectrice transverse lui est perpendiculaire.
    transverseBisector: unit(perp(add(unit(u), unit(v)))),
  };
}
