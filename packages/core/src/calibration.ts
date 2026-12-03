/**
 * Calibration : conversion pixels → millimètres.
 *
 * Deux méthodes, comme dans le format de plan (`calibration.method`) :
 *  - `line`   : un segment tracé sur un objet de longueur connue (règle, marqueur radio-opaque).
 *  - `sphere` : une bille de calibration de diamètre connu, dont on pointe ≥ 3 points du contour ;
 *               le cercle est ajusté par moindres carrés (voir circle.ts).
 *
 * Rappel clinique : la calibration n'est exacte qu'au plan de l'objet de référence. La bille ou le
 * marqueur doit être placé à hauteur de l'os d'intérêt pour limiter l'erreur d'agrandissement.
 */
import type { Calibration, Point } from "@orthoplan/plan-schema";
import { fitCircle } from "./circle.js";
import { GeometryError } from "./errors.js";
import { distancePx } from "./vec.js";

/** Vérifie qu'un facteur mm/px est utilisable (fini et strictement positif). */
export function assertMmPerPx(mmPerPx: number): void {
  if (!Number.isFinite(mmPerPx) || mmPerPx <= 0) {
    throw new GeometryError(
      "INVALID_INPUT",
      "mmPerPx doit être un nombre fini strictement positif",
    );
  }
}

function assertKnownLength(mm: number): void {
  if (!Number.isFinite(mm) || mm <= 0) {
    throw new GeometryError("INVALID_INPUT", "la longueur connue doit être strictement positive");
  }
}

/** Calibration par segment de longueur connue. */
export function calibrateLine(a: Point, b: Point, knownLengthMm: number): Calibration {
  assertKnownLength(knownLengthMm);
  const px = distancePx(a, b);
  if (!(px > 0)) throw new GeometryError("DEGENERATE", "segment de calibration de longueur nulle");
  return { a, b, knownLengthMm, mmPerPx: knownLengthMm / px, method: "line" };
}

export interface SphereCalibration extends Calibration {
  center: Point;
  radiusPx: number;
  rmsResidualPx: number;
}

/**
 * Calibration par bille de diamètre connu, à partir de ≥ 3 points pointés sur son contour.
 * Les champs `a` et `b` (exigés par le format de plan) reçoivent les extrémités du diamètre
 * horizontal du cercle ajusté, de sorte que `distance(a, b) × mmPerPx = diamètre`.
 */
export function calibrateSphere(
  edgePoints: readonly Point[],
  diameterMm: number,
): SphereCalibration {
  assertKnownLength(diameterMm);
  const fit = fitCircle(edgePoints);
  const { center, radiusPx } = fit;
  return {
    a: { x: center.x - radiusPx, y: center.y },
    b: { x: center.x + radiusPx, y: center.y },
    knownLengthMm: diameterMm,
    mmPerPx: diameterMm / (2 * radiusPx),
    method: "sphere",
    center,
    radiusPx,
    rmsResidualPx: fit.rmsResidualPx,
  };
}

/** Pixels → millimètres. */
export function pxToMm(px: number, mmPerPx: number): number {
  assertMmPerPx(mmPerPx);
  return px * mmPerPx;
}

/** Millimètres → pixels (pour dessiner un implant ou une lame de rayon connu, par exemple). */
export function mmToPx(mm: number, mmPerPx: number): number {
  assertMmPerPx(mmPerPx);
  return mm / mmPerPx;
}
