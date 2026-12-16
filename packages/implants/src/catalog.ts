/**
 * Catalogue de DÉMONSTRATION : implants génériques, dimensions plausibles et arrondies, sans nom,
 * référence ni dessin de fabricant (ARCHITECTURE.md D32). À remplacer ou compléter par
 * l'utilisateur via l'import CSV/JSON. Ne pas utiliser comme référence de commande.
 */
import { Implant, type Dimensions, type ImplantSize, type ImplantType } from "./model.js";

export const DEMO_MANUFACTURER = "Générique OrthoPlan";

const fr = (n: number) => String(n).replace(".", ",");
const range = (from: number, to: number, step: number) =>
  Array.from(
    { length: Math.floor((to - from) / step + 1e-9) + 1 },
    (_, i) => +(from + i * step).toFixed(2),
  );

function implant(
  key: string,
  name: string,
  type: ImplantType,
  system: string | undefined,
  sizes: [label: string, dims: Dimensions][],
): Implant {
  const id = `gen-${key}`;
  const out: ImplantSize[] = sizes.map(([label, dimensions], i) => ({
    id: `${id}-${i + 1}`,
    label,
    reference: `GEN-${key.toUpperCase().replace(/[^A-Z0-9]/g, "")}-${String(i + 1).padStart(2, "0")}`,
    dimensions,
  }));
  return Implant.parse({
    id,
    manufacturer: DEMO_MANUFACTURER,
    name,
    type,
    ...(system ? { system } : {}),
    source: "demo",
    sizes: out,
  });
}

function straightPlate(
  key: string,
  name: string,
  sys: number,
  w: number,
  pitch: number,
  holeD: number,
  holes: number[],
) {
  return implant(
    key,
    name,
    "plate",
    `${fr(sys)} mm`,
    holes.map((n) => [
      `${n} trous`,
      {
        lengthMm: +(n * pitch).toFixed(1),
        widthMm: w,
        holes: n,
        holeDiameterMm: holeD,
        thicknessMm: +(w * 0.3).toFixed(1),
      },
    ]),
  );
}

function levelingPlate(
  key: string,
  sys: number,
  w: number,
  wh: number,
  pitch: number,
  holes: number[],
  variant = "",
) {
  const lh = +(wh * 0.95).toFixed(1);
  return implant(
    key,
    `Plaque de nivellement tibial ${variant ? `${variant} ` : ""}${fr(sys)}`,
    "tplo_plate",
    `${fr(sys)} mm`,
    holes.map((n) => [
      `Tête ${fr(wh)} mm, ${n} trous fût`,
      {
        lengthMm: +(lh + n * pitch + pitch * 0.4).toFixed(1),
        widthMm: w,
        headWidthMm: wh,
        headLengthMm: lh,
        holes: n,
        holeDiameterMm: +(sys * 1.1).toFixed(1),
      },
    ]),
  );
}

function screws(key: string, name: string, d: number, lengths: number[], headWidth?: number) {
  return implant(
    key,
    name,
    "screw",
    `${fr(d)} mm`,
    lengths.map((l) => [
      `${fr(d)} × ${l} mm`,
      { lengthMm: l, diameterMm: d, ...(headWidth ? { headWidthMm: headWidth } : {}) },
    ]),
  );
}

function pins(key: string, name: string, d: number, lengths: number[]) {
  return implant(
    key,
    name,
    "pin",
    `${fr(d)} mm`,
    lengths.map((l) => [`${fr(d)} × ${l} mm`, { lengthMm: l, diameterMm: d }]),
  );
}

function wires(key: string, d: number) {
  return implant(
    key,
    `Cerclage ${fr(d)} mm`,
    "wire",
    `${fr(d)} mm`,
    range(10, 40, 5).map((loop) => [`Boucle Ø ${loop} mm`, { diameterMm: loop, thicknessMm: d }]),
  );
}

function cages(key: string, name: string, length: number) {
  return implant(
    key,
    name,
    "cage",
    undefined,
    range(3, 15, 1.5).map((w) => [`${fr(w)} mm`, { widthMm: w, lengthMm: length }]),
  );
}

export const DEMO_CATALOG: readonly Implant[] = Object.freeze([
  straightPlate("plate-15", "Plaque droite 1,5", 1.5, 4, 4.5, 1.7, [4, 5, 6, 7, 8, 10, 12, 14, 16]),
  straightPlate("plate-20", "Plaque droite 2,0", 2, 5.5, 6, 2.2, [4, 5, 6, 7, 8, 10, 12, 14, 16]),
  straightPlate("plate-24", "Plaque droite 2,4", 2.4, 6.5, 7, 2.6, [4, 5, 6, 7, 8, 10, 12, 14, 16]),
  straightPlate("plate-27", "Plaque droite 2,7", 2.7, 8, 8, 3, [4, 5, 6, 7, 8, 10, 12, 14, 16]),
  straightPlate("plate-35", "Plaque droite 3,5", 3.5, 10, 10, 3.8, [5, 6, 7, 8, 9, 10, 12, 14, 16]),
  straightPlate(
    "plate-35l",
    "Plaque droite large 3,5",
    3.5,
    12,
    11,
    3.8,
    [6, 7, 8, 10, 12, 14, 16],
  ),
  straightPlate("plate-45", "Plaque droite 4,5", 4.5, 13.5, 13, 4.8, [6, 7, 8, 10, 12, 14]),
  straightPlate("lplate-20", "Plaque verrouillée 2,0", 2, 6, 6.5, 2.2, [4, 5, 6, 8, 10, 12]),
  straightPlate("lplate-24", "Plaque verrouillée 2,4", 2.4, 7, 7.5, 2.6, [4, 5, 6, 8, 10, 12]),
  straightPlate("lplate-27", "Plaque verrouillée 2,7", 2.7, 8.5, 8.5, 3, [5, 6, 8, 10, 12, 14]),
  straightPlate("lplate-35", "Plaque verrouillée 3,5", 3.5, 11, 10.5, 3.8, [6, 7, 8, 10, 12, 14]),
  straightPlate("cut-15", "Plaque sécable 1,5/2,0", 2, 5, 4, 1.7, [20, 30]),
  straightPlate("cut-20", "Plaque sécable 2,0/2,7", 2.7, 7, 5.5, 2.6, [20, 30]),
  straightPlate("recon-27", "Plaque de reconstruction 2,7", 2.7, 8, 8, 3, [6, 8, 10, 12, 14]),
  straightPlate("recon-35", "Plaque de reconstruction 3,5", 3.5, 10, 10, 3.8, [6, 8, 10, 12, 14]),
  levelingPlate("tplo-20", 2, 5.5, 13, 6, [2, 3, 4]),
  levelingPlate("tplo-24", 2.4, 6.5, 16, 7, [3, 4, 5]),
  levelingPlate("tplo-27", 2.7, 8, 19, 8, [3, 4, 5, 6]),
  levelingPlate("tplo-35s", 3.5, 9, 21, 9.5, [3, 4, 5], "petite"),
  levelingPlate("tplo-35", 3.5, 10, 24, 10, [3, 4, 5, 6]),
  levelingPlate("tplo-35b", 3.5, 12, 28, 11, [4, 5, 6], "large"),
  levelingPlate("tplo-l-24", 2.4, 7, 17, 7.5, [3, 4, 5], "verrouillée"),
  levelingPlate("tplo-l-27", 2.7, 8.5, 20, 8.5, [3, 4, 5, 6], "verrouillée"),
  levelingPlate("tplo-l-35", 3.5, 11, 26, 10.5, [3, 4, 5, 6], "verrouillée"),
  screws("cort-15", "Vis corticale 1,5", 1.5, range(6, 20, 2)),
  screws("cort-20", "Vis corticale 2,0", 2, range(6, 26, 2)),
  screws("cort-24", "Vis corticale 2,4", 2.4, range(8, 30, 2)),
  screws("cort-27", "Vis corticale 2,7", 2.7, range(10, 40, 2)),
  screws("cort-35", "Vis corticale 3,5", 3.5, range(12, 70, 2)),
  screws("cort-45", "Vis corticale 4,5", 4.5, range(20, 80, 2)),
  screws("spon-40", "Vis spongieuse 4,0", 4, range(16, 50, 2), 7),
  screws("spon-65", "Vis spongieuse 6,5", 6.5, range(30, 80, 5), 8),
  screws("lock-s-20", "Vis à tête verrouillable 2,0", 2, range(6, 26, 2), 3.2),
  screws("lock-s-24", "Vis à tête verrouillable 2,4", 2.4, range(8, 30, 2), 3.8),
  screws("lock-27", "Vis à tête verrouillable 2,7", 2.7, range(10, 40, 2), 4.4),
  screws("lock-s-35", "Vis à tête verrouillable 3,5", 3.5, range(12, 60, 2), 5.5),
  pins("jig-24", "Broche de guide TPLO 2,4", 2.4, [100, 150]),
  pins("jig-32", "Broche de guide TPLO 3,2", 3.2, [150, 200]),
  pins("kw-09", "Broche de Kirschner 0,9", 0.9, [70, 100]),
  pins("kw-11", "Broche de Kirschner 1,1", 1.1, [70, 100]),
  pins("kw-14", "Broche de Kirschner 1,4", 1.4, [100, 150]),
  pins("pin-10", "Broche lisse 1,0", 1, [70, 100]),
  pins("pin-16", "Broche lisse 1,6", 1.6, [70, 100, 150]),
  pins("pin-20", "Broche lisse 2,0", 2, [100, 150]),
  pins("imp-32", "Broche centromédullaire 3,2", 3.2, [150, 200, 230]),
  pins("imp-40", "Broche centromédullaire 4,0", 4, [150, 200, 230, 300]),
  wires("wire-08", 0.8),
  wires("wire-10", 1),
  wires("wire-125", 1.25),
  cages("cage-std", "Cage d'avancement tibial", 20),
  cages("cage-long", "Cage d'avancement tibial longue", 27),
  implant(
    "cup-cem",
    "Cupule cimentée",
    "thr_cup",
    undefined,
    range(18, 32, 2).map((d) => [`Ø ${d} mm`, { diameterMm: d }]),
  ),
  implant(
    "cup-press",
    "Cupule sans ciment",
    "thr_cup",
    undefined,
    range(20, 34, 2).map((d) => [`Ø ${d} mm`, { diameterMm: d }]),
  ),
  implant(
    "stem-cem",
    "Tige fémorale cimentée",
    "thr_stem",
    undefined,
    range(5, 10, 1).map((n) => [
      `Taille ${n}`,
      {
        lengthMm: 45 + n * 7,
        widthMm: +(9 + n * 1.6).toFixed(1),
        distalWidthMm: +(3 + n * 0.5).toFixed(1),
      },
    ]),
  ),
  implant(
    "stem-press",
    "Tige fémorale sans ciment",
    "thr_stem",
    undefined,
    range(6, 12, 1).map((n) => [
      `Taille ${n}`,
      {
        lengthMm: 50 + n * 7,
        widthMm: +(10 + n * 1.7).toFixed(1),
        distalWidthMm: +(4 + n * 0.6).toFixed(1),
      },
    ]),
  ),
  implant(
    "head",
    "Tête fémorale",
    "thr_head",
    undefined,
    [14, 17, 22].flatMap((d) =>
      (["court", "moyen", "long"] as const).map((neck, i): [string, Dimensions] => [
        `Ø ${d} mm, col ${neck}`,
        { diameterMm: d, neckLengthMm: +(d * 0.35 + i * 3).toFixed(1) },
      ]),
    ),
  ),
]);
