/**
 * Catalogue de DÉMONSTRATION d'implants génériques (30 familles).
 *
 * Toutes les valeurs sont des ordres de grandeur génériques, arrondis, choisis pour illustrer la
 * planification à l'échelle. Elles ne reproduisent le catalogue, les dessins ni les références
 * d'aucun fabricant. Le chirurgien vérifie toujours avec les gabarits de son fournisseur.
 *
 * Source de vérité : ce fichier. `generic-implants.json` (pour iOS) en est généré et vérifié en CI.
 */
import {
  IMPLANT_CATALOG_VERSION,
  ImplantCatalog,
  type ImplantDefinitionInput,
  type ImplantDimensions,
} from "./implants.js";

type Def = ImplantDefinitionInput;
const fmt = (n: number) => String(n).replace(".", ",");

/** Système de plaque générique : largeur, diamètre de trou et entraxe. */
const PLATE_SYSTEMS = {
  "1.5": { width: 4, hole: 1.7, spacing: 4.5 },
  "2.0": { width: 5, hole: 2.2, spacing: 5.5 },
  "2.4": { width: 6.5, hole: 2.6, spacing: 6 },
  "2.7": { width: 8, hole: 3, spacing: 7 },
  "3.5": { width: 11, hole: 4, spacing: 10 },
} as const;
type PlateSystem = keyof typeof PLATE_SYSTEMS;

function straightPlate(
  id: string,
  sys: PlateSystem,
  holes: number[],
  name: { fr: string; en: string },
  opts: { type?: Def["type"]; widthFactor?: number; notes?: string } = {},
): Def {
  const s = PLATE_SYSTEMS[sys];
  const width = Math.round(s.width * (opts.widthFactor ?? 1) * 10) / 10;
  return {
    id,
    name: { fr: `${name.fr} ${fmt(Number(sys))} mm`, en: `${name.en} ${sys} mm` },
    type: opts.type ?? "plate",
    shape: "plate",
    system: `${sys} mm`,
    notes: opts.notes,
    sizes: holes.map((n) => ({
      id: `${n}h`,
      label: `${n} trous`,
      dimensionsMm: {
        lengthMm: Math.round(n * s.spacing + s.spacing * 0.6),
        widthMm: width,
        holes: n,
        holeDiameterMm: s.hole,
        holeSpacingMm: s.spacing,
      },
    })),
  };
}

function headPlate(
  id: string,
  shape: "tPlate" | "tploPlate",
  sys: PlateSystem,
  variants: { label: string; holes: number; headHoles: number }[],
  name: { fr: string; en: string },
  type: Def["type"] = "plate",
): Def {
  const s = PLATE_SYSTEMS[sys];
  return {
    id,
    name: { fr: `${name.fr} ${fmt(Number(sys))} mm`, en: `${name.en} ${sys} mm` },
    type,
    shape,
    system: `${sys} mm`,
    sizes: variants.map((v) => {
      const headLength = Math.round(s.spacing * 1.8 * 10) / 10;
      return {
        id: v.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),

        label: v.label,
        dimensionsMm: {
          lengthMm: Math.round(headLength + v.holes * s.spacing + s.spacing * 0.4),
          widthMm: s.width,
          headWidthMm: Math.round(s.width * 2.1 * 10) / 10,
          headLengthMm: headLength,
          holes: v.holes,
          headHoles: v.headHoles,
          holeDiameterMm: s.hole,
          holeSpacingMm: s.spacing,
        },
      };
    }),
  };
}

function screws(
  id: string,
  diameter: number,
  lengths: number[],
  name: { fr: string; en: string },
  headDiameter: number,
): Def {
  return {
    id,
    name: { fr: `${name.fr} ${fmt(diameter)} mm`, en: `${name.en} ${diameter} mm` },
    type: "screw",
    shape: "screw",
    system: `${diameter} mm`,
    sizes: lengths.map((l) => ({
      id: `${l}mm`,
      label: `${l} mm`,
      dimensionsMm: { lengthMm: l, diameterMm: diameter, headDiameterMm: headDiameter },
    })),
  };
}

function byDiameter(
  id: string,
  base: Omit<Def, "id" | "sizes">,
  diameters: number[],
  dims: (d: number) => ImplantDimensions,
  label: (d: number) => string = (d) => `Ø ${fmt(d)} mm`,
): Def {
  return {
    id,
    ...base,
    sizes: diameters.map((d) => ({
      id: `d${String(d).replace(".", "_")}`,
      label: label(d),
      dimensionsMm: dims(d),
    })),
  };
}

const DEFS: Def[] = [
  // Plaques droites
  straightPlate("gen-plate-1.5", "1.5", [4, 5, 6, 8], {
    fr: "Plaque droite",
    en: "Straight plate",
  }),
  straightPlate("gen-plate-2.0", "2.0", [4, 5, 6, 7, 8, 10], {
    fr: "Plaque droite",
    en: "Straight plate",
  }),
  straightPlate("gen-plate-2.4", "2.4", [4, 6, 8, 10], {
    fr: "Plaque droite",
    en: "Straight plate",
  }),
  straightPlate("gen-plate-2.7", "2.7", [4, 5, 6, 7, 8, 10, 12], {
    fr: "Plaque droite",
    en: "Straight plate",
  }),
  straightPlate("gen-plate-3.5", "3.5", [5, 6, 7, 8, 10, 12, 14], {
    fr: "Plaque droite",
    en: "Straight plate",
  }),
  straightPlate(
    "gen-plate-3.5-broad",
    "3.5",
    [8, 10, 12, 14],
    { fr: "Plaque large", en: "Broad plate" },
    { widthFactor: 1.3 },
  ),
  straightPlate(
    "gen-recon-2.7",
    "2.7",
    [6, 8, 10, 12],
    { fr: "Plaque de reconstruction", en: "Reconstruction plate" },
    { widthFactor: 0.9, notes: "Plaque modelable : le contour réel suit l'os." },
  ),
  straightPlate(
    "gen-recon-3.5",
    "3.5",
    [6, 8, 10, 12, 14],
    { fr: "Plaque de reconstruction", en: "Reconstruction plate" },
    { widthFactor: 0.9, notes: "Plaque modelable : le contour réel suit l'os." },
  ),
  straightPlate(
    "gen-arthrodesis-2.7-3.5",
    "3.5",
    [9, 10, 11],
    { fr: "Plaque d'arthrodèse", en: "Arthrodesis plate" },
    { widthFactor: 0.85 },
  ),
  straightPlate(
    "gen-cblo-2.7",
    "2.7",
    [5, 6],
    { fr: "Plaque CBLO générique", en: "Generic CBLO plate" },
    { type: "tplo_plate" },
  ),
  // Plaques à tête
  headPlate(
    "gen-tplate-2.0",
    "tPlate",
    "2.0",
    [
      { label: "3+3", holes: 3, headHoles: 3 },
      { label: "3+5", holes: 5, headHoles: 3 },
    ],
    { fr: "Plaque en T", en: "T-plate" },
  ),
  headPlate(
    "gen-tplate-2.7",
    "tPlate",
    "2.7",
    [
      { label: "3+4", holes: 4, headHoles: 3 },
      { label: "3+6", holes: 6, headHoles: 3 },
    ],
    { fr: "Plaque en T", en: "T-plate" },
  ),
  headPlate(
    "gen-tplate-3.5",
    "tPlate",
    "3.5",
    [
      { label: "3+4", holes: 4, headHoles: 3 },
      { label: "3+6", holes: 6, headHoles: 3 },
    ],
    { fr: "Plaque en T", en: "T-plate" },
  ),
  headPlate(
    "gen-tplo-2.0",
    "tploPlate",
    "2.0",
    [{ label: "S", holes: 3, headHoles: 3 }],
    { fr: "Plaque TPLO générique", en: "Generic TPLO plate" },
    "tplo_plate",
  ),
  headPlate(
    "gen-tplo-2.7",
    "tploPlate",
    "2.7",
    [
      { label: "S", holes: 3, headHoles: 3 },
      { label: "M", holes: 4, headHoles: 3 },
    ],
    { fr: "Plaque TPLO générique", en: "Generic TPLO plate" },
    "tplo_plate",
  ),
  headPlate(
    "gen-tplo-3.5",
    "tploPlate",
    "3.5",
    [
      { label: "M", holes: 3, headHoles: 3 },
      { label: "L", holes: 5, headHoles: 3 },
    ],
    { fr: "Plaque TPLO générique", en: "Generic TPLO plate" },
    "tplo_plate",
  ),
  // Vis
  screws(
    "gen-cortical-1.5",
    1.5,
    [6, 8, 10, 12, 14, 16],
    { fr: "Vis corticale", en: "Cortical screw" },
    3,
  ),
  screws(
    "gen-cortical-2.0",
    2,
    [8, 10, 12, 14, 16, 18, 20],
    { fr: "Vis corticale", en: "Cortical screw" },
    4,
  ),
  screws(
    "gen-cortical-2.4",
    2.4,
    [10, 12, 14, 16, 18, 20, 22],
    { fr: "Vis corticale", en: "Cortical screw" },
    4.5,
  ),
  screws(
    "gen-cortical-2.7",
    2.7,
    [10, 12, 14, 16, 18, 20, 24, 28],
    { fr: "Vis corticale", en: "Cortical screw" },
    5,
  ),
  screws(
    "gen-cortical-3.5",
    3.5,
    [14, 16, 18, 20, 24, 28, 32, 36, 40],
    { fr: "Vis corticale", en: "Cortical screw" },
    6,
  ),
  screws(
    "gen-locking-2.7",
    2.7,
    [10, 12, 14, 16, 18, 20, 24],
    { fr: "Vis verrouillée", en: "Locking screw" },
    4.5,
  ),
  screws(
    "gen-locking-3.5",
    3.5,
    [14, 16, 18, 20, 24, 28, 32],
    { fr: "Vis verrouillée", en: "Locking screw" },
    5.5,
  ),
  screws(
    "gen-cancellous-4.0",
    4,
    [20, 25, 30, 35, 40, 45],
    { fr: "Vis spongieuse", en: "Cancellous screw" },
    6,
  ),
  // Broches et clous
  byDiameter(
    "gen-kwire",
    { name: { fr: "Broche de Kirschner", en: "Kirschner wire" }, type: "wire", shape: "pin" },
    [0.8, 1, 1.25, 1.6, 2],
    (d) => ({ lengthMm: 100, diameterMm: d }),
  ),
  byDiameter(
    "gen-pin",
    {
      name: { fr: "Broche centromédullaire", en: "Intramedullary pin" },
      type: "pin",
      shape: "pin",
    },
    [2, 2.4, 3.2, 4, 4.8],
    (d) => ({ lengthMm: 150, diameterMm: d }),
  ),
  byDiameter(
    "gen-nail",
    { name: { fr: "Clou verrouillé", en: "Interlocking nail" }, type: "pin", shape: "nail" },
    [4, 6, 8],
    (d) => ({ lengthMm: d * 22, diameterMm: d, holes: 4, holeDiameterMm: d * 0.45 }),
  ),
  // TTA
  byDiameter(
    "gen-tta-cage",
    { name: { fr: "Cage TTA générique", en: "Generic TTA cage" }, type: "cage", shape: "cage" },
    [3, 4.5, 6, 7.5, 9, 10.5, 12, 13.5, 15],
    (d) => ({ lengthMm: 20 + Math.round(d), widthMm: d }),
    (d) => `${fmt(d)} mm`,
  ),
  // PTH
  byDiameter(
    "gen-thr-cup",
    { name: { fr: "Cupule PTH générique", en: "Generic THR cup" }, type: "thr_cup", shape: "cup" },
    [14, 16, 18, 20, 22, 24, 26, 28, 30, 32],
    (d) => ({ diameterMm: d }),
  ),
  {
    id: "gen-thr-stem",
    name: { fr: "Tige fémorale PTH générique", en: "Generic THR femoral stem" },
    type: "thr_stem",
    shape: "stem",
    sizes: [5, 6, 7, 8, 9, 10, 11, 12].map((n) => ({
      id: `s${n}`,
      label: `#${n}`,
      dimensionsMm: { lengthMm: 50 + n * 6, widthMm: 8 + n * 1.5 },
    })),
  },
  byDiameter(
    "gen-thr-head",
    {
      name: { fr: "Tête fémorale PTH générique", en: "Generic THR femoral head" },
      type: "thr_head",
      shape: "head",
    },
    [8, 10, 12, 14, 17],
    (d) => ({ diameterMm: d }),
  ),
];

/** Catalogue validé à l'import du module : une erreur de saisie casse les tests, pas l'app. */
export const GENERIC_IMPLANT_CATALOG: ImplantCatalog = ImplantCatalog.parse({
  catalogVersion: IMPLANT_CATALOG_VERSION,
  implants: DEFS,
});
