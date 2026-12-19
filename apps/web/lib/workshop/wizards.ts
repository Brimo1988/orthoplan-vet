/**
 * Assistants chirurgicaux pas à pas. Chaque assistant décrit :
 *  - les points à saisir sur la radiographie (étapes) et les paramètres numériques ;
 *  - un calcul déterministe (fonctions de @orthoplan/core) ;
 *  - une action « Appliquer » qui crée ou met à jour les objets du plan (ostéotomie, gabarit).
 * L'état de chaque assistant est enregistré dans `plan.wizards` (saisies conservées).
 */
import {
  GeometryError,
  angleBetweenLinesDeg,
  applyToPoint,
  circleFrom3Points,
  distancePx,
  lineSide,
  orientTploLandmarks,
  pickSize,
  planAngularCorrection,
  planCcwo,
  planThr,
  planTploRotation,
  planTta,
  rigidAlign,
  rotationAbout,
  tibialPlateauAngleDeg,
  type FragmentTransform,
  type TploPlan,
} from "@orthoplan/core";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import { addObject, findObject, isShown, replaceObject } from "./plan-ops";
import { buildOsteotomy, isOsteotomy, tploBladeCut, withLimit, type Osteotomy } from "./osteotomy";

export const WIZARD_KINDS = [
  "tplo",
  "cblo",
  "ccwo",
  "tta",
  "thr",
  "angular-deformity",
  "fracture",
] as const;
export type WizardKind = (typeof WIZARD_KINDS)[number];

/** Tailles GÉNÉRIQUES (aucune donnée de fabricant) ; à remplacer par le catalogue de la clinique. */
export const GENERIC_SIZES = {
  ttaCageMm: [3, 4.5, 6, 7.5, 9, 10.5, 12, 13.5, 15],
  thrCupMm: [14, 16, 18, 20, 22, 24, 26, 28, 30, 32],
  tploBladeMm: [12, 15, 18, 21, 24, 27, 30, 33],
} as const;

export interface WizardStep {
  key: string;
  /** Nombre de points ; null = contour libre (au moins 3 points, terminé par Entrée). */
  count: number | null;
}
export interface WizardParam {
  key: string;
  default: number;
  min: number;
  max: number;
  step: number;
  unit: "deg" | "mm";
}
export interface WizardInput {
  points: Record<string, Point[]>;
  params: Record<string, number>;
  /** Ostéotomie créée ou pilotée par l'assistant. */
  objectId?: string;
}
export type ResultUnit = "deg" | "mm" | "px";
export interface WizardRow {
  key: string;
  value: number | null;
  unit: ResultUnit;
}
export interface ApplyContext {
  newId: () => string;
  now: string;
  /** Calques cibles (ostéotomie, implants). */
  osteotomyLayerId: string;
  implantLayerId: string;
}
export interface WizardResult {
  rows: WizardRow[];
  /** Clés d'avertissement (i18n `planning.warnings.*`). */
  warnings: string[];
  /** Action « Appliquer » ; absente si l'assistant n'a rien à créer. */
  apply?: (plan: Plan, ctx: ApplyContext) => { plan: Plan; selectId?: string };
}
export interface WizardDef {
  kind: WizardKind;
  steps: WizardStep[];
  params: WizardParam[];
  needsCalibration: boolean;
  compute: (input: WizardInput, plan: Plan) => WizardResult;
}

const two = (pts: Point[] | undefined) => pts as [Point, Point];

/* -------------------------------------------------------------- lecture / écriture */

type StoredWizard = Plan["wizards"][number];

function storedOf(plan: Plan, kind: WizardKind): StoredWizard | undefined {
  return plan.wizards.find((w) => w.kind === kind);
}

/** Lit l'état saisi d'un assistant (vide s'il n'a jamais été ouvert). */
export function readWizard(plan: Plan, kind: WizardKind): WizardInput {
  const w = storedOf(plan, kind);
  const def = WIZARDS[kind];
  const params = Object.fromEntries(def.params.map((p) => [p.key, p.default]));
  if (!w) return { points: {}, params };
  if (w.kind === "tplo") {
    const points: Record<string, Point[]> = {};
    if (w.tibialPlateau) points.plateau = [...w.tibialPlateau];
    if (w.mechanicalAxis) points.axis = [...w.mechanicalAxis];
    const o = w.osteotomyObjectId ? findObject(plan, w.osteotomyObjectId) : undefined;
    if (isOsteotomy(o) && o.cut.kind === "arc") points.center = [o.cut.center];
    params.targetTpa = w.targetTpaDeg;
    if (w.bladeRadiusMm !== undefined) params.bladeRadius = w.bladeRadiusMm;
    return { points, params, objectId: isOsteotomy(o) ? o.id : undefined };
  }
  const data = w.data as Partial<WizardInput>;
  const objectId = data.objectId && findObject(plan, data.objectId) ? data.objectId : undefined;
  return {
    points: { ...(data.points ?? {}) },
    params: { ...params, ...(data.params ?? {}) },
    objectId,
  };
}

/** Enregistre l'état d'un assistant dans le plan. */
export function writeWizard(plan: Plan, kind: WizardKind, input: WizardInput): Plan {
  let next: StoredWizard;
  if (kind === "tplo") {
    next = {
      kind: "tplo",
      step: 0,
      targetTpaDeg: input.params.targetTpa ?? 5,
      // 0 = lame choisie automatiquement (non enregistrée).
      bladeRadiusMm: input.params.bladeRadius || undefined,
      tibialPlateau: input.points.plateau ? two(input.points.plateau) : undefined,
      mechanicalAxis: input.points.axis ? two(input.points.axis) : undefined,
      osteotomyObjectId: input.objectId,
    };
  } else {
    next = {
      kind,
      step: 0,
      data: { points: input.points, params: input.params, objectId: input.objectId },
    };
  }
  const others = plan.wizards.filter((w) => w.kind !== kind);
  return { ...plan, wizards: [...others, next] };
}

/** Toutes les étapes sont-elles saisies ? */
export function isComplete(def: WizardDef, input: WizardInput): boolean {
  return def.steps.every((s) => {
    const n = input.points[s.key]?.length ?? 0;
    return s.count === null ? n >= 3 : n === s.count;
  });
}

/** Calcul protégé : une géométrie dégénérée devient un avertissement, pas une erreur. */
export function computeWizard(kind: WizardKind, plan: Plan): WizardResult | null {
  const def = WIZARDS[kind];
  const input = readWizard(plan, kind);
  if (!isComplete(def, input)) return null;
  if (def.needsCalibration && !plan.calibration) {
    return { rows: [], warnings: ["calibration"] };
  }
  try {
    return def.compute(input, plan);
  } catch (e) {
    if (e instanceof GeometryError) return { rows: [], warnings: ["degenerate"] };
    throw e;
  }
}

/* -------------------------------------------------------------- ostéotomie pilotée */

/** Crée ou met à jour l'ostéotomie pilotée par un assistant, puis mémorise son id. */
function upsertOsteotomy(
  plan: Plan,
  kind: WizardKind,
  ctx: ApplyContext,
  cut: Osteotomy["cut"],
  transform: FragmentTransform,
  label: string,
  reuse = true,
): { plan: Plan; selectId: string } {
  const input = readWizard(plan, kind);
  const existing = reuse && input.objectId ? findObject(plan, input.objectId) : undefined;
  if (isOsteotomy(existing)) {
    const next: Osteotomy = { ...existing, cut, transform: { ...transform } };
    return { plan: replaceObject(plan, next, true), selectId: existing.id };
  }
  const o = buildOsteotomy(cut, {
    id: ctx.newId(),
    layerId: ctx.osteotomyLayerId,
    now: ctx.now,
    imageW: plan.image.widthPx,
    imageH: plan.image.heightPx,
    label,
    transform,
  });
  const withObj = addObject(plan, o);
  return {
    plan: reuse ? writeWizard(withObj, kind, { ...input, objectId: o.id }) : withObj,
    selectId: o.id,
  };
}

/** Rayon (px) de la coupe TPLO/CBLO : rayon de lame si calibré, sinon estimation sur le plateau. */
/**
 * Lame TPLO effective : la valeur saisie, sinon (0) la plus petite lame générique qui englobe le
 * plateau depuis le centre. Une lame par défaut fixe (24 mm) débordait sur le fémur chez les
 * petits chiens (constaté sur des radiographies réelles).
 */
/**
 * Portée minimale de la lame TPLO depuis le centre (px) : au moins la longueur du plateau, et les
 * deux points du plateau avec 10 % de marge. Une lame plus courte ne coupe qu'une partie de la tête
 * tibiale (le bombement caudal et la partie crâniale restent attachés à la diaphyse).
 */
export const BLADE_REACH_MARGIN = 1.1;
/**
 * Rayon maximal de la coupe, en multiple de la portée du plateau (D69) : la lame ne prend que la
 * tête tibiale. Une lame bien plus grande (calibration fausse, mauvais centre) coupait presque toute
 * la radio, qui tournait alors d'un bloc.
 */
export const BLADE_MAX_REACH = 1.5;

function plateauReachPx(center: Point, plateau: [Point, Point]): number {
  return Math.max(
    Math.max(distancePx(center, plateau[0]), distancePx(center, plateau[1])) * BLADE_REACH_MARGIN,
    distancePx(plateau[0], plateau[1]),
  );
}

/**
 * Lame retenue (mm) : la valeur saisie, sinon la plus petite lame générique qui englobe le plateau
 * depuis le centre (null sans calibration ou si aucune lame générique ne suffit).
 */
export function tploBladeMm(
  plan: Plan,
  center: Point,
  plateau: [Point, Point],
  bladeMm?: number,
): number | null {
  if (!plan.calibration) return null;
  if (bladeMm && bladeMm > 0) return bladeMm;
  const reachMm = plateauReachPx(center, plateau) * plan.calibration.mmPerPx;
  return pickSize(GENERIC_SIZES.tploBladeMm, reachMm, "up");
}

/**
 * Rayon (px) de la coupe : la lame retenue, jamais plus petite que la portée du plateau, pour que
 * la scie coupe toute la tête tibiale (une lame trop courte n'en coupait qu'une partie).
 */
export function arcRadiusPx(plan: Plan, center: Point, plateau: [Point, Point], bladeMm?: number) {
  const reach = plateauReachPx(center, plateau);
  const mm = tploBladeMm(plan, center, plateau, bladeMm);
  if (plan.calibration && mm) {
    return Math.min(Math.max(mm / plan.calibration.mmPerPx, reach), reach * BLADE_MAX_REACH);
  }
  return reach;
}

/** Vrai si la lame retenue dépasse largement la tête tibiale (souvent une calibration fausse). */
function bladeCapped(plan: Plan, center: Point, plateau: [Point, Point], bladeMm?: number) {
  const mm = tploBladeMm(plan, center, plateau, bladeMm);
  if (!plan.calibration || !mm) return false;
  return mm / plan.calibration.mmPerPx > plateauReachPx(center, plateau) * BLADE_MAX_REACH + 1e-6;
}

/** Bornes du rayon de lame réglable à la main (mm). */
export const BLADE_RANGE_MM = { min: 5, max: 40, step: 0.5 } as const;

/** Rayons de lame courants (mm), proposés en un toucher. Valeurs génériques arrondies. */
export const BLADE_PRESETS_MM = [12, 15, 18, 21, 24, 27, 30, 33] as const;

const BLADE_KINDS = ["tplo", "cblo"] as const;
type BladeKind = (typeof BLADE_KINDS)[number];

/**
 * Règle le rayon de lame d'une TPLO/CBLO et redimensionne aussitôt la coupe en arc liée, sans
 * attendre « Appliquer » (le centre et l'ouverture de l'arc sont conservés). `mm = 0` revient à
 * la lame automatique. Sans calibration, seul le paramètre est enregistré.
 */
export function setBladeRadius(plan: Plan, kind: BladeKind, mm: number): Plan {
  const clamped =
    mm > 0 ? Math.min(BLADE_RANGE_MM.max, Math.max(BLADE_RANGE_MM.min, Math.round(mm * 2) / 2)) : 0;
  const cur = readWizard(plan, kind);
  let next = writeWizard(plan, kind, { ...cur, params: { ...cur.params, bladeRadius: clamped } });
  const o = cur.objectId ? findObject(next, cur.objectId) : undefined;
  if (!isOsteotomy(o) || o.cut.kind !== "arc" || !plan.calibration) return next;
  let radiusPx: number;
  const plateau = cur.points.plateau ? two(cur.points.plateau) : null;
  if (clamped > 0) {
    radiusPx = clamped / plan.calibration.mmPerPx;
    // Jamais plus que la tête tibiale (D69), même avec une calibration fausse.
    if (plateau)
      radiusPx = Math.min(radiusPx, plateauReachPx(o.cut.center, plateau) * BLADE_MAX_REACH);
  } else {
    if (!plateau) return next;
    radiusPx = arcRadiusPx(next, o.cut.center, plateau);
  }
  next = replaceObject(next, { ...o, cut: { ...o.cut, radiusPx } });
  return next;
}

/** Fraction maximale de l'axe mécanique du tibia pour le rayon de lame (D70). */
export const BLADE_MAX_AXIS_FRACTION = 0.2;

/**
 * Rayon maximal (px) d'une lame posée en `center`, quel que soit le geste (poignée de rayon,
 * curseur, tailles courantes, « Placer la lame ») : la lame ne doit prendre que la tête tibiale.
 *  - plateau de l'assistant TPLO/CBLO connu : 1,5 × la portée du plateau (D69) ;
 *  - axe connu : au plus 20 % de la longueur du tibia ;
 *  - sinon la plus grande lame réglable (40 mm) si l'image est calibrée, ou un quart de l'image.
 * Une lame sans borne englobait toute la radio, qui tournait alors d'un bloc (D70).
 */
export function maxBladeRadiusPx(plan: Plan, center: Point): number {
  for (const k of BLADE_KINDS) {
    const w = readWizard(plan, k);
    const { plateau, axis } = tploLandmarks({
      ...w,
      points: Object.fromEntries(Object.entries(w.points).filter(([, p]) => p.length === 2)),
    });
    if (plateau) return plateauReachPx(center, plateau) * BLADE_MAX_REACH;
    if (axis) return distancePx(axis[0], axis[1]) * BLADE_MAX_AXIS_FRACTION;
  }
  const quarter = Math.min(plan.image.widthPx, plan.image.heightPx) / 4;
  return plan.calibration
    ? Math.min(BLADE_RANGE_MM.max / plan.calibration.mmPerPx, quarter)
    : quarter;
}

/**
 * Après un glisser de la poignée de rayon (ou un réglage de taille) : borne le rayon à la tête
 * tibiale (D70), puis reporte le nouveau rayon (arrondi au demi-millimètre) dans l'assistant qui
 * pilote cette ostéotomie, pour que « Appliquer » le garde.
 */
export function syncBladeFromCut(plan: Plan, objectId: string): Plan {
  let o = findObject(plan, objectId);
  if (!isOsteotomy(o) || o.cut.kind !== "arc") return plan;
  const max = maxBladeRadiusPx(plan, o.cut.center);
  if (o.cut.radiusPx > max) {
    o = { ...o, cut: withLimit(o.cut, { ...o.cut, radiusPx: max }) };
    plan = replaceObject(plan, o);
  }
  if (!plan.calibration || o.cut.kind !== "arc") return plan;
  const kind = BLADE_KINDS.find((k) => readWizard(plan, k).objectId === objectId);
  if (!kind) return plan;
  return setBladeRadius(plan, kind, o.cut.radiusPx * plan.calibration.mmPerPx);
}

/** Plateau et axe TPLO remis dans l'ordre [crânial, caudal] / [proximal, distal]. */
export function tploLandmarks(input: WizardInput) {
  const plateau = input.points.plateau ? two(input.points.plateau) : null;
  const axis = input.points.axis ? two(input.points.axis) : null;
  if (!plateau || !axis) return { plateau, axis };
  const o = orientTploLandmarks(plateau, axis);
  return { plateau: o.tibialPlateau, axis: o.mechanicalAxis };
}

/** Point de départ de la coupe TPLO : place l'ostéotomie dès la saisie du centre. */
export function placeTploCenter(plan: Plan, center: Point, ctx: ApplyContext): Plan {
  const input = readWizard(plan, "tplo");
  const { plateau, axis } = tploLandmarks(input);
  const r = plateau
    ? arcRadiusPx(plan, center, plateau, input.params.bladeRadius)
    : Math.min(plan.image.widthPx, plan.image.heightPx) / 8;
  const cut = tploBladeCut(center, r, plateau, axis);
  const existing = input.objectId ? findObject(plan, input.objectId) : undefined;
  const transform = isOsteotomy(existing)
    ? { ...existing.transform, pivot: center }
    : { pivot: center, rotationDeg: 0, translation: { x: 0, y: 0 } };
  return upsertOsteotomy(plan, "tplo", ctx, cut, transform, "TPLO").plan;
}

/* ------------------------------------------------- rotation de la lame (D71) */

type Seg = [Point, Point];

/**
 * Plateau tibial et axe fonctionnel servant à viser le TPA d'une lame posée à la main : ceux de
 * l'assistant TPLO s'ils sont saisis, sinon les deux lignes tracées (mesure « TPA » ou deux
 * segments presque perpendiculaires) dont le croisement est le plus proche du centre de la lame.
 * La plus courte des deux lignes est le plateau.
 */
export function bladeLandmarks(plan: Plan, center: Point): { plateau: Seg; axis: Seg } | null {
  const w = readWizard(plan, "tplo");
  const { plateau, axis } = tploLandmarks({
    ...w,
    points: Object.fromEntries(Object.entries(w.points).filter(([, p]) => p.length === 2)),
  });
  if (plateau && axis) return { plateau, axis };
  const lines: Seg[] = [];
  const pairs: [Seg, Seg][] = [];
  for (const o of plan.objects) {
    if (!isShown(plan, o)) continue;
    if (o.type === "distance" || o.type === "referenceLine") lines.push([o.a, o.b]);
    else if (o.type === "angle2Lines") pairs.push([[...o.line1], [...o.line2]] as [Seg, Seg]);
  }
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) pairs.push([lines[i]!, lines[j]!]);
  let best: { plateau: Seg; axis: Seg; d: number } | null = null;
  for (const [a, b] of pairs) {
    const la = distancePx(a[0], a[1]);
    const lb = distancePx(b[0], b[1]);
    if (la < 1 || lb < 1) continue;
    if (angleBetweenLinesDeg(a, b) < 45) continue;
    const x = crossing(a, b);
    if (!x) continue;
    const d = distancePx(x, center);
    // Le croisement doit être sur la tête tibiale, pas à l'autre bout de l'image.
    if (d > Math.max(la, lb)) continue;
    const [p, q] = la <= lb ? [a, b] : [b, a];
    if (!best || d < best.d) best = { plateau: p, axis: q, d };
  }
  if (!best) return null;
  const o = orientTploLandmarks(best.plateau, best.axis);
  return { plateau: o.tibialPlateau, axis: o.mechanicalAxis };
}

function crossing(a: Seg, b: Seg): Point | null {
  const r = { x: a[1].x - a[0].x, y: a[1].y - a[0].y };
  const s = { x: b[1].x - b[0].x, y: b[1].y - b[0].y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b[0].x - a[0].x) * s.y - (b[0].y - a[0].y) * s.x) / den;
  return { x: a[0].x + t * r.x, y: a[0].y + t * r.y };
}

/**
 * Rotation d'une lame posée à la main pour amener le plateau tibial au TPA cible (celui de
 * l'assistant, 5° par défaut), autour du centre de la lame, en tenant compte de l'éminence qui
 * tourne avec le fragment. Null si aucun plateau ni axe n'est tracé.
 */
export function bladeTpaPlan(plan: Plan, o: Osteotomy): TploPlan | null {
  if (o.cut.kind !== "arc") return null;
  const lm = bladeLandmarks(plan, o.cut.center);
  if (!lm) return null;
  const target = readWizard(plan, "tplo").params.targetTpa ?? 5;
  try {
    return planTploRotation({
      tibialPlateau: lm.plateau,
      mechanicalAxis: lm.axis,
      osteotomyCenter: o.cut.center,
      targetTpaDeg: target,
      compensateEminence: true,
    });
  } catch {
    return null;
  }
}

/** TPA prédit après une rotation donnée de la lame (éminence tournée avec le fragment). */
export function bladeTpaAfter(plan: Plan, o: Osteotomy, rotationDeg: number): number | null {
  if (o.cut.kind !== "arc") return null;
  const lm = bladeLandmarks(plan, o.cut.center);
  if (!lm) return null;
  const m = rotationAbout(o.cut.center, rotationDeg);
  try {
    return tibialPlateauAngleDeg(
      [applyToPoint(m, lm.plateau[0]), applyToPoint(m, lm.plateau[1])],
      [applyToPoint(m, lm.axis[0]), lm.axis[1]],
    );
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------- définitions */

function tploLike(kind: "tplo" | "cblo"): WizardDef {
  return {
    kind,
    steps: [
      { key: "plateau", count: 2 },
      { key: "axis", count: 2 },
      { key: "center", count: 1 },
    ],
    params: [
      { key: "targetTpa", default: 5, min: 0, max: 30, step: 0.5, unit: "deg" },
      { key: "bladeRadius", default: 0, min: 0, max: 40, step: 0.5, unit: "mm" },
    ],
    needsCalibration: false,
    compute(input, plan) {
      const center = input.points.center![0]!;
      const oriented = orientTploLandmarks(two(input.points.plateau), two(input.points.axis));
      const plateau = oriented.tibialPlateau;
      const axis = oriented.mechanicalAxis;
      const radiusPx = arcRadiusPx(plan, center, plateau, input.params.bladeRadius);
      const blade = plan.calibration ? radiusPx * plan.calibration.mmPerPx : null;
      const r = planTploRotation({
        tibialPlateau: plateau,
        mechanicalAxis: axis,
        osteotomyCenter: center,
        targetTpaDeg: input.params.targetTpa,
        bladeRadiusMm: blade ?? undefined,
        compensateEminence: true,
      });
      const warnings: string[] = [];
      if (!plan.calibration) warnings.push("noCalibrationChord");
      if (Math.abs(r.predictedTpaDeg - r.targetTpaDeg) > 0.5) warnings.push("tploOffCenter");
      if (r.tpaDeg < r.targetTpaDeg) warnings.push("tpaBelowTarget");
      const manual = input.params.bladeRadius;
      if (
        plan.calibration &&
        manual &&
        manual > 0 &&
        manual / plan.calibration.mmPerPx < radiusPx - 1e-6
      )
        warnings.push("bladeEnlarged");
      if (bladeCapped(plan, center, plateau, input.params.bladeRadius))
        warnings.push("bladeCapped");
      return {
        rows: [
          { key: "tpa", value: r.tpaDeg, unit: "deg" },
          { key: "targetTpa", value: r.targetTpaDeg, unit: "deg" },
          { key: "rotation", value: Math.abs(r.rotationDeg), unit: "deg" },
          { key: "chord", value: r.chordMm, unit: "mm" },
          { key: "arc", value: r.arcMm, unit: "mm" },
          { key: "predictedTpa", value: r.predictedTpaDeg, unit: "deg" },
          {
            key: "suggestedBlade",
            value: tploBladeMm(plan, center, plateau),
            unit: "mm",
          },
        ],
        warnings,
        apply(p, ctx) {
          const cut = tploBladeCut(
            center,
            arcRadiusPx(p, center, plateau, input.params.bladeRadius),
            plateau,
            axis,
          );
          return upsertOsteotomy(p, kind, ctx, cut, r.transform, kind.toUpperCase());
        },
      };
    },
  };
}

const ccwo: WizardDef = {
  kind: "ccwo",
  steps: [
    { key: "plateau", count: 2 },
    { key: "axis", count: 2 },
  ],
  params: [
    { key: "targetTpa", default: 5, min: 0, max: 30, step: 0.5, unit: "deg" },
    { key: "cutLength", default: 0, min: 0, max: 80, step: 0.5, unit: "mm" },
  ],
  needsCalibration: false,
  compute(input) {
    const { tibialPlateau, mechanicalAxis } = orientTploLandmarks(
      two(input.points.plateau),
      two(input.points.axis),
    );
    const r = planCcwo({
      tibialPlateau,
      mechanicalAxis,
      targetTpaDeg: input.params.targetTpa,
      cutLengthMm: input.params.cutLength ? input.params.cutLength : undefined,
    });
    return {
      rows: [
        { key: "tpa", value: r.tpaDeg, unit: "deg" },
        { key: "targetTpa", value: r.targetTpaDeg, unit: "deg" },
        { key: "wedge", value: r.wedgeAngleDeg, unit: "deg" },
        { key: "wedgeBase", value: r.wedgeBaseMm, unit: "mm" },
      ],
      warnings: ["ccwoSimplified"],
    };
  },
};

const tta: WizardDef = {
  kind: "tta",
  steps: [
    { key: "plateau", count: 2 },
    { key: "tibialAxis", count: 2 },
    { key: "patella", count: 1 },
    { key: "tuberosity", count: 1 },
    { key: "fragment", count: null },
  ],
  params: [],
  needsCalibration: true,
  compute(input, plan) {
    const r = planTta({
      tibialPlateau: two(input.points.plateau),
      tibialAxis: two(input.points.tibialAxis),
      patella: input.points.patella![0]!,
      tuberosity: input.points.tuberosity![0]!,
      mmPerPx: plan.calibration!.mmPerPx,
      cageSizesMm: GENERIC_SIZES.ttaCageMm,
    });
    const warnings = ["ttaExtension"];
    if (r.advancementMm > 0 && r.cageSizeMm === null) warnings.push("noSize");
    return {
      rows: [
        { key: "tendonAngle", value: r.tendonPlateauAngleDeg, unit: "deg" },
        { key: "advancement", value: r.advancementMm, unit: "mm" },
        { key: "cage", value: r.cageSizeMm, unit: "mm" },
      ],
      warnings,
      apply(p, ctx) {
        // Le fragment de tubérosité avance de la taille de cage retenue (ou du calcul brut).
        const mm = r.cageSizeMm ?? r.advancementMm;
        const px = mm / p.calibration!.mmPerPx;
        const transform: FragmentTransform = {
          ...r.transform,
          translation: { x: r.advanceDirection.x * px, y: r.advanceDirection.y * px },
        };
        return upsertOsteotomy(
          p,
          "tta",
          ctx,
          { kind: "polygon", points: [...input.points.fragment!] },
          transform,
          "TTA",
        );
      },
    };
  },
};

const thr: WizardDef = {
  kind: "thr",
  steps: [
    { key: "acetabulum", count: 3 },
    { key: "nativeHead", count: 1 },
    { key: "pelvicReference", count: 2 },
    { key: "cupFace", count: 2 },
    { key: "canal", count: 2 },
  ],
  params: [{ key: "cupSize", default: 0, min: 0, max: 40, step: 1, unit: "mm" }],
  needsCalibration: true,
  compute(input, plan) {
    const [a, b, c] = input.points.acetabulum as [Point, Point, Point];
    const circle = circleFrom3Points(a, b, c);
    const mmPerPx = plan.calibration!.mmPerPx;
    const r = planThr({
      acetabulum: circle,
      mmPerPx,
      cupSizesMm: GENERIC_SIZES.thrCupMm,
      cupFace: two(input.points.cupFace),
      pelvicReference: two(input.points.pelvicReference),
      nativeHeadCenter: input.points.nativeHead![0],
    });
    const forced = input.params.cupSize ?? 0;
    const cupMm = forced > 0 ? forced : r.cupSizeMm;
    const canal = two(input.points.canal);
    return {
      rows: [
        { key: "acetabulumDiameter", value: r.acetabulumDiameterMm, unit: "mm" },
        { key: "cup", value: cupMm, unit: "mm" },
        { key: "lateralOpening", value: r.lateralOpeningDeg, unit: "deg" },
        { key: "centerOffset", value: r.centerOffsetMm, unit: "mm" },
        { key: "canalWidth", value: distancePx(canal[0], canal[1]) * mmPerPx, unit: "mm" },
      ],
      warnings: ["thrGeneric"],
      apply(p, ctx) {
        if (!cupMm) return { plan: p };
        const id = ctx.newId();
        const cup: PlanObject = {
          id,
          layerId: ctx.implantLayerId,
          type: "circle",
          label: `Cupule ${cupMm} mm`,
          locked: false,
          visible: true,
          style: { color: "#7BD389", strokeWidth: 2, labelVisible: true },
          createdAt: ctx.now,
          center: circle.center,
          radiusPx: cupMm / 2 / p.calibration!.mmPerPx,
        };
        return { plan: addObject(p, cup), selectId: id };
      },
    };
  },
};

const angular: WizardDef = {
  kind: "angular-deformity",
  steps: [
    { key: "proximalAxis", count: 2 },
    { key: "distalAxis", count: 2 },
  ],
  params: [],
  needsCalibration: false,
  compute(input) {
    const proximal = two(input.points.proximalAxis);
    const distal = two(input.points.distalAxis);
    const r = planAngularCorrection({ proximalAxis: proximal, distalAxis: distal });
    if (!r) return { rows: [{ key: "angulation", value: 0, unit: "deg" }], warnings: ["parallel"] };
    return {
      rows: [
        { key: "angulation", value: r.cora.angulationDeg, unit: "deg" },
        { key: "correction", value: Math.abs(r.transform.rotationDeg), unit: "deg" },
      ],
      warnings: [],
      apply(p, ctx) {
        // Coupe linéaire passant par le CORA, le long de la bissectrice transverse ; on conserve
        // le côté du segment distal, qui pivote autour du CORA.
        const L = Math.max(p.image.widthPx, p.image.heightPx);
        const d = r.cora.transverseBisector;
        const a = { x: r.cora.point.x - d.x * L, y: r.cora.point.y - d.y * L };
        const b = { x: r.cora.point.x + d.x * L, y: r.cora.point.y + d.y * L };
        const side = lineSide(a, b, distal[1]);
        return upsertOsteotomy(
          p,
          "angular-deformity",
          ctx,
          { kind: "line", a, b, keepSide: side === "left" ? "left" : "right" },
          r.transform,
          "CORA",
        );
      },
    };
  },
};

const fracture: WizardDef = {
  kind: "fracture",
  steps: [
    { key: "fragment", count: null },
    { key: "source", count: 2 },
    { key: "target", count: 2 },
  ],
  params: [],
  needsCalibration: false,
  compute(input, plan) {
    const t = rigidAlign(two(input.points.source), two(input.points.target));
    const mm = plan.calibration?.mmPerPx;
    const len = Math.hypot(t.translation.x, t.translation.y);
    return {
      rows: [
        { key: "rotation", value: Math.abs(t.rotationDeg), unit: "deg" },
        { key: "translation", value: mm ? len * mm : len, unit: mm ? "mm" : "px" },
      ],
      warnings: [],
      apply(p, ctx) {
        // Chaque application ajoute un nouveau fragment réduit (fractures multifragmentaires).
        return upsertOsteotomy(
          p,
          "fracture",
          ctx,
          { kind: "polygon", points: [...input.points.fragment!] },
          t,
          "Fragment",
          false,
        );
      },
    };
  },
};

export const WIZARDS: Record<WizardKind, WizardDef> = {
  tplo: tploLike("tplo"),
  cblo: tploLike("cblo"),
  ccwo,
  tta,
  thr,
  "angular-deformity": angular,
  fracture,
};
