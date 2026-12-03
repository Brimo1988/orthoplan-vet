"use client";
/**
 * Prépare une radiographie importée : rendu affichable, miniature JPEG (≤ 320 px) et dimensions.
 * Tout est fait dans le navigateur (voir ARCHITECTURE.md D21) : le fichier d'origine n'est jamais
 * modifié et reste conservé tel quel.
 */
import { MAX_RADIOGRAPH_BYTES, type NewRadiograph } from "@/lib/data/repository";
import { DicomError, decodeDicom, looksLikeDicom } from "./dicom";

export const THUMBNAIL_MAX_PX = 320;

export class ImportError extends Error {
  constructor(
    readonly code: "too_big" | "unsupported" | "dicom_compressed" | "unreadable",
    readonly fileName: string,
  ) {
    super(`${code}: ${fileName}`);
  }
}

/** Taille de la miniature en conservant le rapport largeur/hauteur. */
export function thumbnailSize(w: number, h: number, max = THUMBNAIL_MAX_PX): [number, number] {
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

export function classifyFile(name: string, type: string, head: Uint8Array) {
  if (looksLikeDicom(head) || type === "application/dicom" || /\.dcm$/i.test(name)) return "dicom";
  if (type === "image/jpeg" || /\.jpe?g$/i.test(name)) return "jpeg";
  if (type === "image/png" || /\.png$/i.test(name)) return "png";
  return null;
}

function canvasToBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((ok, ko) =>
    c.toBlob((b) => (b ? ok(b) : ko(new Error("toBlob"))), type, quality),
  );
}

async function makeThumbnail(source: CanvasImageSource, w: number, h: number): Promise<Blob> {
  const [tw, th] = thumbnailSize(w, h);
  const c = document.createElement("canvas");
  c.width = tw;
  c.height = th;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, tw, th);
  return canvasToBlob(c, "image/jpeg", 0.85);
}

export async function prepareRadiograph(file: File): Promise<NewRadiograph> {
  if (file.size > MAX_RADIOGRAPH_BYTES) throw new ImportError("too_big", file.name);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = classifyFile(file.name, file.type, bytes.subarray(0, 132));
  if (!kind) throw new ImportError("unsupported", file.name);

  if (kind === "dicom") {
    let d;
    try {
      d = decodeDicom(bytes);
    } catch (e) {
      const compressed = e instanceof DicomError && e.code === "compressed";
      throw new ImportError(compressed ? "dicom_compressed" : "unreadable", file.name);
    }
    const c = document.createElement("canvas");
    c.width = d.width;
    c.height = d.height;
    c.getContext("2d")!.putImageData(
      new ImageData(new Uint8ClampedArray(d.rgba), d.width, d.height),
      0,
      0,
    );
    return {
      fileName: file.name,
      mimeType: "application/dicom",
      widthPx: d.width,
      heightPx: d.height,
      original: new Blob([bytes], { type: "application/dicom" }),
      display: await canvasToBlob(c, "image/png"),
      thumbnail: await makeThumbnail(c, d.width, d.height),
    };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new ImportError("unreadable", file.name);
  }
  const mimeType = kind === "jpeg" ? "image/jpeg" : "image/png";
  const typed = file.type === mimeType ? file : new Blob([bytes], { type: mimeType });
  try {
    return {
      fileName: file.name,
      mimeType,
      widthPx: bitmap.width,
      heightPx: bitmap.height,
      original: typed,
      display: typed,
      thumbnail: await makeThumbnail(bitmap, bitmap.width, bitmap.height),
    };
  } finally {
    bitmap.close();
  }
}
