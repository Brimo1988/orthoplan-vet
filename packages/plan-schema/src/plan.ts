/**
 * Format de plan OrthoPlan Vet — SOURCE DE VÉRITÉ.
 *
 * Conventions (voir SCHEMA_PLAN.md) :
 *  - Coordonnées en pixels de l'image ORIGINALE (origine en haut à gauche, x → droite, y → bas),
 *    indépendantes des réglages d'affichage (rotation, miroir, zoom).
 *  - Angles en degrés, sens horaire positif dans le repère image (y vers le bas).
 *  - Longueurs réelles en millimètres, dérivées de la calibration.
 *  - Toute modification incompatible du format incrémente la version MAJEURE de `schemaVersion`.
 */
import { z } from "zod";
import { ImplantDimensions, ImplantShape } from "./implants.js";

export const PLAN_SCHEMA_VERSION = "1.0.0" as const;

const id = z.string().min(1).max(64).describe("Identifiant stable (UUID v4 recommandé)");
const finite = z.number().refine(Number.isFinite, "nombre fini attendu");

export const Point = z
  .object({ x: finite, y: finite })
  .strict()
  .describe("Point en pixels de l'image originale");
export type Point = z.infer<typeof Point>;

export const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "couleur #RRGGBB attendue");

export const Style = z
  .object({
    color: HexColor,
    strokeWidth: z.number().positive().max(50).default(2),
    labelVisible: z.boolean().default(true),
  })
  .strict();

const base = {
  id,
  layerId: id,
  label: z.string().max(120).optional(),
  locked: z.boolean().default(false),
  visible: z.boolean().default(true),
  style: Style,
  createdAt: z.iso.datetime(),
};

export const DistanceObject = z
  .object({ ...base, type: z.literal("distance"), a: Point, b: Point })
  .strict();
export const ReferenceLineObject = z
  .object({ ...base, type: z.literal("referenceLine"), a: Point, b: Point })
  .strict();
export const Angle3Object = z
  .object({ ...base, type: z.literal("angle3"), a: Point, vertex: Point, c: Point })
  .strict()
  .describe("Angle à 3 points ; le sommet est `vertex`");
export const Angle2LinesObject = z
  .object({
    ...base,
    type: z.literal("angle2Lines"),
    line1: z.tuple([Point, Point]),
    line2: z.tuple([Point, Point]),
  })
  .strict();
export const CircleObject = z
  .object({ ...base, type: z.literal("circle"), center: Point, radiusPx: z.number().positive() })
  .strict();
export const AreaObject = z
  .object({ ...base, type: z.literal("area"), points: z.array(Point).min(3).max(2000) })
  .strict();
export const TextObject = z
  .object({ ...base, type: z.literal("text"), at: Point, text: z.string().max(500) })
  .strict();

export const FragmentTransform = z
  .object({
    pivot: Point.describe("Centre de rotation"),
    rotationDeg: finite,
    translation: Point.describe("Translation en pixels appliquée après la rotation"),
  })
  .strict();
export type FragmentTransform = z.infer<typeof FragmentTransform>;

export const OsteotomyObject = z
  .object({
    ...base,
    type: z.literal("osteotomy"),
    cut: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("polygon"), points: z.array(Point).min(3).max(2000) }).strict(),
      z
        .object({
          kind: z.literal("line"),
          a: Point,
          b: Point,
          keepSide: z.enum(["left", "right"]),
        })
        .strict(),
      z
        .object({
          kind: z.literal("arc"),
          center: Point,
          radiusPx: z.number().positive(),
          startDeg: finite,
          endDeg: finite,
        })
        .strict(),
    ]),
    transform: FragmentTransform,
  })
  .strict();

export const ImplantObject = z
  .object({
    ...base,
    type: z.literal("implant"),
    implantId: id.describe("Référence vers la table implants"),
    sizeId: id.describe("Référence vers la table implant_sizes"),
    catalogSnapshot: z
      .object({
        manufacturer: z.string().max(120),
        name: z.string().max(200),
        sizeLabel: z.string().max(60),
        reference: z.string().max(80).optional(),
        shape: ImplantShape.optional().describe("Forme paramétrique dessinée (phase 5)"),
        dimensionsMm: ImplantDimensions.optional().describe(
          "Dimensions figées : le plan se redessine même si l'implant est supprimé du catalogue",
        ),
      })
      .strict()
      .describe("Copie figée pour l'export PDF, même si le catalogue change"),
    position: Point.describe("Point d'ancrage (centre de l'implant)"),
    rotationDeg: finite.describe("Rotation ; 0 = axe principal vertical, vers le bas"),
    flipped: z
      .boolean()
      .default(false)
      .describe("Miroir gauche/droite dans le repère de l'implant"),
  })
  .strict();

export const PlanObject = z.discriminatedUnion("type", [
  DistanceObject,
  ReferenceLineObject,
  Angle3Object,
  Angle2LinesObject,
  CircleObject,
  AreaObject,
  TextObject,
  OsteotomyObject,
  ImplantObject,
]);
export type PlanObject = z.infer<typeof PlanObject>;

export const Layer = z
  .object({
    id,
    name: z.string().min(1).max(80),
    visible: z.boolean().default(true),
    locked: z.boolean().default(false),
    order: z.number().int().min(0),
  })
  .strict();

export const Calibration = z
  .object({
    a: Point,
    b: Point,
    knownLengthMm: z.number().positive().max(2000),
    mmPerPx: z.number().positive(),
    method: z.enum(["line", "sphere"]).default("line"),
  })
  .strict();
export type Calibration = z.infer<typeof Calibration>;

export const ImageSettings = z
  .object({
    widthPx: z.number().int().positive(),
    heightPx: z.number().int().positive(),
    brightness: z.number().min(-1).max(1).default(0),
    contrast: z.number().min(-1).max(1).default(0),
    invert: z.boolean().default(false),
    rotationDeg: z.number().min(-360).max(360).default(0),
    flipHorizontal: z.boolean().default(false),
    flipVertical: z.boolean().default(false),
  })
  .strict();

export const Orientation = z
  .object({
    laterality: z.enum(["left", "right", "bilateral", "unknown"]),
    view: z.enum(["ML", "LM", "CrCd", "CdCr", "VD", "DV", "other"]),
  })
  .strict();

export const TploWizard = z
  .object({
    kind: z.literal("tplo"),
    step: z.number().int().min(0),
    targetTpaDeg: z.number().min(0).max(30).default(5),
    tibialPlateau: z
      .tuple([Point, Point])
      .describe("Plateau tibial médial : [point crânial, point caudal]")
      .optional(),
    mechanicalAxis: z
      .tuple([Point, Point])
      .describe("Axe fonctionnel : [éminence intercondylienne, centre du talus]")
      .optional(),
    bladeRadiusMm: z.number().positive().optional(),
    osteotomyObjectId: id.optional(),
  })
  .strict();

export const GenericWizard = z
  .object({
    kind: z.enum(["cblo", "ccwo", "tta", "thr", "angular-deformity", "fracture"]),
    step: z.number().int().min(0),
    data: z.record(z.string(), z.unknown()),
  })
  .strict();

export const Plan = z
  .object({
    $schema: z.string().optional(),
    schemaVersion: z.literal(PLAN_SCHEMA_VERSION),
    id,
    caseId: id,
    radiographId: id,
    revision: z
      .number()
      .int()
      .min(0)
      .describe("Incrémenté à chaque enregistrement (historique des versions)"),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    image: ImageSettings,
    orientation: Orientation,
    calibration: Calibration.nullable(),
    layers: z.array(Layer).min(1).max(100),
    objects: z.array(PlanObject).max(5000),
    wizards: z
      .array(z.discriminatedUnion("kind", [TploWizard, GenericWizard]))
      .max(50)
      .default([]),
    client: z.object({ platform: z.enum(["web", "ios"]), appVersion: z.string().max(40) }).strict(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const layerIds = new Set(plan.layers.map((l) => l.id));
    const objectIds = new Set<string>();
    plan.objects.forEach((o, i) => {
      if (!layerIds.has(o.layerId)) {
        ctx.addIssue({
          code: "custom",
          path: ["objects", i, "layerId"],
          message: `calque inconnu : ${o.layerId}`,
        });
      }
      if (objectIds.has(o.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["objects", i, "id"],
          message: `identifiant en double : ${o.id}`,
        });
      }
      objectIds.add(o.id);
    });
  });

export type Plan = z.infer<typeof Plan>;
export type PlanInput = z.input<typeof Plan>;
