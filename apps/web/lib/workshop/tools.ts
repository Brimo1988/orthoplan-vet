/**
 * Outils de l'atelier : combien de clics chaque outil attend, et comment les points saisis
 * deviennent un objet du plan.
 */
import { GeometryError, calibrateLine, circleFrom3Points, distancePx } from "@orthoplan/core";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";

export const DRAW_TOOLS = [
  "distance",
  "angle3",
  "angle2Lines",
  "circle",
  "area",
  "referenceLine",
  "text",
] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];
/** `pick` : saisie de points demandée par un assistant (phase 4). */
export type Tool = "select" | "pan" | "calibrate" | "pick" | DrawTool;

/** Raccourcis clavier (une lettre, sans modificateur). */
export const TOOL_SHORTCUTS: Record<string, Tool> = {
  v: "select",
  h: "pan",
  k: "calibrate",
  d: "distance",
  a: "angle3",
  l: "angle2Lines",
  o: "circle",
  p: "area",
  r: "referenceLine",
  t: "text",
};

/**
 * Nombre de points attendus ; `null` = nombre libre (polygone), terminé par Entrée, double-clic
 * ou clic sur le premier sommet.
 */
export function pointsNeeded(tool: Tool): number | null {
  switch (tool) {
    case "calibrate":
    case "distance":
    case "referenceLine":
      return 2;
    case "angle3":
    case "circle":
      return 3;
    case "angle2Lines":
      return 4;
    case "text":
      return 1;
    case "area":
    case "pick":
      return null;
    default:
      return 0;
  }
}

/** Distance (pixels écran) sous laquelle un clic « ferme » le polygone sur son premier sommet. */
export const CLOSE_POLYGON_SCREEN_PX = 12;

export interface BuildContext {
  id: string;
  layerId: string;
  color: string;
  now: string;
  text?: string;
}

const MIN_SEGMENT_PX = 0.5;

function assertDistinct(a: Point, b: Point) {
  if (distancePx(a, b) < MIN_SEGMENT_PX) {
    throw new GeometryError("DEGENERATE", "points confondus");
  }
}

/**
 * Construit l'objet d'un outil de dessin à partir des points saisis (pixels image).
 * Lève GeometryError si la géométrie est dégénérée (l'interface affiche alors un message).
 */
export function buildObject(tool: DrawTool, pts: readonly Point[], ctx: BuildContext): PlanObject {
  const base = {
    id: ctx.id,
    layerId: ctx.layerId,
    locked: false,
    visible: true,
    style: { color: ctx.color, strokeWidth: 2, labelVisible: true },
    createdAt: ctx.now,
  };
  const p = (i: number): Point => {
    const v = pts[i];
    if (!v) throw new GeometryError("INVALID_INPUT", "point manquant");
    return v;
  };
  switch (tool) {
    case "distance":
    case "referenceLine":
      assertDistinct(p(0), p(1));
      return { ...base, type: tool, a: p(0), b: p(1) };
    case "angle3":
      assertDistinct(p(0), p(1));
      assertDistinct(p(2), p(1));
      return { ...base, type: "angle3", a: p(0), vertex: p(1), c: p(2) };
    case "angle2Lines":
      assertDistinct(p(0), p(1));
      assertDistinct(p(2), p(3));
      return { ...base, type: "angle2Lines", line1: [p(0), p(1)], line2: [p(2), p(3)] };
    case "circle": {
      const c = circleFrom3Points(p(0), p(1), p(2));
      return { ...base, type: "circle", center: c.center, radiusPx: c.radiusPx };
    }
    case "area": {
      if (pts.length < 3) throw new GeometryError("INVALID_INPUT", "au moins 3 sommets requis");
      return { ...base, type: "area", points: [...pts] };
    }
    case "text":
      return { ...base, type: "text", at: p(0), text: (ctx.text ?? "").slice(0, 500) };
  }
}

/** Calibration par segment ; renvoie la valeur stockée dans le plan. */
export function buildCalibration(
  a: Point,
  b: Point,
  knownLengthMm: number,
): NonNullable<Plan["calibration"]> {
  return calibrateLine(a, b, knownLengthMm);
}

/** Longueurs usuelles proposées (bille de calibration, marqueurs). */
export const CALIBRATION_PRESETS_MM = [25, 30, 50, 100] as const;

/** Couleurs proposées pour les annotations (lisibles sur une radiographie, claire ou sombre). */
// Mêmes valeurs que les jetons --op-annot-* (packages/design-tokens).
export const ANNOTATION_COLORS = ["#2EC4D6", "#F2C14E", "#E05AB8", "#8BD346", "#F2894E", "#FFFFFF"];
