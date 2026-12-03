/**
 * Décodage DICOM côté navigateur (fonction pure, testable sans DOM).
 * Pris en charge : syntaxes de transfert non compressées (implicite/explicite, petit/grand-boutiste),
 * 8 ou 16 bits, signé ou non, MONOCHROME1/2 et RGB 8 bits ; première image d'un multi-trame.
 * Les syntaxes compressées (JPEG, JPEG 2000, RLE) sont refusées avec un message clair : il faut
 * alors exporter la radio en non compressé ou en PNG depuis la console d'imagerie.
 */
import dicomParser from "dicom-parser";

export class DicomError extends Error {
  constructor(
    readonly code: "not_dicom" | "compressed" | "unsupported" | "no_pixels",
    message: string,
  ) {
    super(message);
  }
}

const UNCOMPRESSED = new Set([
  "1.2.840.10008.1.2", // implicite petit-boutiste
  "1.2.840.10008.1.2.1", // explicite petit-boutiste
  "1.2.840.10008.1.2.2", // explicite grand-boutiste (retiré, encore rencontré)
]);

export interface DecodedDicom {
  width: number;
  height: number;
  /** Pixels RGBA 8 bits, prêts pour `new ImageData(...)`. */
  rgba: Uint8ClampedArray;
  /** Espacement des pixels au détecteur (mm/px), [ligne, colonne], si présent. Indicatif. */
  pixelSpacingMm: [number, number] | null;
}

/** Vrai si les octets commencent par l'en-tête DICOM Part 10 (« DICM » à l'offset 128). */
export function looksLikeDicom(bytes: Uint8Array): boolean {
  return (
    bytes.length > 132 &&
    bytes[128] === 0x44 &&
    bytes[129] === 0x49 &&
    bytes[130] === 0x43 &&
    bytes[131] === 0x4d
  );
}

export function decodeDicom(bytes: Uint8Array): DecodedDicom {
  if (!looksLikeDicom(bytes)) throw new DicomError("not_dicom", "fichier DICOM non reconnu");
  let ds: dicomParser.DataSet;
  try {
    ds = dicomParser.parseDicom(bytes);
  } catch {
    throw new DicomError("not_dicom", "fichier DICOM illisible");
  }
  const syntax = (ds.string("x00020010") ?? "1.2.840.10008.1.2").replace(/\0/g, "").trim();
  if (!UNCOMPRESSED.has(syntax)) {
    throw new DicomError("compressed", `syntaxe de transfert compressée (${syntax})`);
  }
  const littleEndian = syntax !== "1.2.840.10008.1.2.2";
  const rows = ds.uint16("x00280010");
  const cols = ds.uint16("x00280011");
  const pixel = ds.elements.x7fe00010;
  if (!rows || !cols || !pixel) throw new DicomError("no_pixels", "pas de données d'image");

  const bitsAllocated = ds.uint16("x00280100") ?? 16;
  const bitsStored = ds.uint16("x00280101") ?? bitsAllocated;
  const signed = ds.uint16("x00280103") === 1;
  const samples = ds.uint16("x00280002") ?? 1;
  const photometric = (ds.string("x00280004") ?? "MONOCHROME2").trim();
  const n = rows * cols;
  const view = new DataView(bytes.buffer, bytes.byteOffset + pixel.dataOffset, pixel.length);
  const rgba = new Uint8ClampedArray(n * 4);

  if (samples === 3) {
    if (bitsAllocated !== 8 || photometric !== "RGB") {
      throw new DicomError("unsupported", `couleur non prise en charge (${photometric})`);
    }
    const planar = ds.uint16("x00280006") === 1;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        rgba[i * 4 + c] = view.getUint8(planar ? c * n + i : i * 3 + c);
      }
      rgba[i * 4 + 3] = 255;
    }
    return { width: cols, height: rows, rgba, pixelSpacingMm: spacing(ds) };
  }
  if (samples !== 1 || (bitsAllocated !== 8 && bitsAllocated !== 16)) {
    throw new DicomError(
      "unsupported",
      `format de pixel non pris en charge (${bitsAllocated} bits)`,
    );
  }
  if (pixel.length < n * (bitsAllocated / 8)) {
    throw new DicomError("no_pixels", "données d'image tronquées");
  }

  // Valeurs stockées → valeurs de modalité (pente/ordonnée), puis fenêtrage → niveaux de gris 8 bits.
  const slope = ds.floatString("x00281053") ?? 1;
  const intercept = ds.floatString("x00281052") ?? 0;
  const mask = bitsStored >= 32 ? 0xffffffff : (1 << bitsStored) - 1;
  const values = new Float64Array(n);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    let raw = bitsAllocated === 8 ? view.getUint8(i) : view.getUint16(i * 2, littleEndian);
    raw &= mask;
    if (signed && raw & (1 << (bitsStored - 1))) raw -= 1 << bitsStored;
    const v = raw * slope + intercept;
    values[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const wc = ds.floatString("x00281050");
  const ww = ds.floatString("x00281051");
  const [lo, hi] =
    wc !== undefined && ww !== undefined && ww > 1
      ? [wc - 0.5 - (ww - 1) / 2, wc - 0.5 + (ww - 1) / 2]
      : [min, max];
  const range = hi - lo || 1;
  const invert = photometric === "MONOCHROME1";
  for (let i = 0; i < n; i++) {
    let g = Math.round(((values[i]! - lo) / range) * 255);
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    if (invert) g = 255 - g;
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = g;
    rgba[i * 4 + 3] = 255;
  }
  return { width: cols, height: rows, rgba, pixelSpacingMm: spacing(ds) };
}

function spacing(ds: dicomParser.DataSet): [number, number] | null {
  for (const tag of ["x00280030", "x00181164"]) {
    const r = ds.floatString(tag, 0);
    const c = ds.floatString(tag, 1);
    if (r && c && r > 0 && c > 0) return [r, c];
  }
  return null;
}
