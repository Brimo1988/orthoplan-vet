/**
 * Valeurs affichées pour chaque objet. Toutes les formules viennent de @orthoplan/core :
 * l'interface ne fait aucun calcul géométrique elle-même.
 */
import {
  angle3Deg,
  angleBetweenLinesDeg,
  distancePx,
  polygonAreaPx2,
  polygonPerimeterPx,
  signedAngleDeg,
} from "@orthoplan/core";
import type { Plan, PlanObject } from "@orthoplan/plan-schema";
import { TPA_LABEL, isTpa, tpaDeg } from "./angle-at";

export type Unit = "mm" | "px" | "deg" | "mm2" | "px2";

export interface Measure {
  /** Clé de traduction du libellé (workshop.values.*). */
  key: "length" | "angle" | "diameter" | "radius" | "area" | "perimeter" | "orientation" | "tpa";
  value: number;
  unit: Unit;
}

/** Longueur réelle si calibré, sinon en pixels (l'interface signale « non calibré »). */
function length(px: number, mmPerPx: number | null): Pick<Measure, "value" | "unit"> {
  return mmPerPx ? { value: px * mmPerPx, unit: "mm" } : { value: px, unit: "px" };
}

/** Orientation d'une ligne par rapport à l'horizontale de l'image, dans ]-90 ; 90]. */
function lineOrientationDeg(a: { x: number; y: number }, b: { x: number; y: number }): number {
  let d = signedAngleDeg({ x: 1, y: 0 }, { x: b.x - a.x, y: b.y - a.y });
  if (d > 90) d -= 180;
  if (d <= -90) d += 180;
  return d;
}

/** Mesures d'un objet. Une géométrie dégénérée (points confondus) donne une liste vide. */
export function measuresOf(o: PlanObject, calibration: Plan["calibration"]): Measure[] {
  const k = calibration?.mmPerPx ?? null;
  try {
    switch (o.type) {
      case "distance":
        return [{ key: "length", ...length(distancePx(o.a, o.b), k) }];
      case "referenceLine":
        return [
          { key: "length", ...length(distancePx(o.a, o.b), k) },
          { key: "orientation", value: lineOrientationDeg(o.a, o.b), unit: "deg" },
        ];
      case "angle3":
        return [{ key: "angle", value: angle3Deg(o.a, o.vertex, o.c), unit: "deg" }];
      case "angle2Lines":
        // Angle créé au croisement plateau / axe : pente du plateau tibial (D65).
        if (isTpa(o)) return [{ key: "tpa", value: tpaDeg(o.line1, o.line2), unit: "deg" }];
        return [{ key: "angle", value: angleBetweenLinesDeg(o.line1, o.line2), unit: "deg" }];
      case "circle":
        return [
          { key: "diameter", ...length(2 * o.radiusPx, k) },
          { key: "radius", ...length(o.radiusPx, k) },
        ];
      case "area": {
        const a = polygonAreaPx2(o.points);
        const p = polygonPerimeterPx(o.points);
        return [
          k
            ? { key: "area", value: a * k * k, unit: "mm2" }
            : { key: "area", value: a, unit: "px2" },
          { key: "perimeter", ...length(p, k) },
        ];
      }
      default:
        return [];
    }
  } catch {
    return [];
  }
}

/** Précision d'affichage : dixième de mm et de degré (exigence §6). */
export function formatMeasure(m: Pick<Measure, "value" | "unit">, locale: string): string {
  const digits = m.unit === "px" || m.unit === "px2" ? 0 : 1;
  const n = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(m.value);
  const suffix = { mm: " mm", px: " px", deg: "°", mm2: " mm²", px2: " px²" }[m.unit];
  return `${n}${suffix}`;
}

/**
 * Étiquette d'un objet sur l'image : « TPA 20,0° » pour une pente du plateau tibial, sinon
 * « libellé · mesures ». `null` s'il n'y a rien à afficher.
 */
export function measureText(
  o: PlanObject,
  calibration: Plan["calibration"],
  locale: string,
): string | null {
  const ms = measuresOf(o, calibration);
  if (ms.length === 0) return o.label || null;
  const values = ms.map((m) => formatMeasure(m, locale)).join(" · ");
  if (isTpa(o)) return `${TPA_LABEL} ${values}`;
  return (o.label ? `${o.label} · ` : "") + values;
}
