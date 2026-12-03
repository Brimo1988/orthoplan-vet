import { describe, expect, it } from "vitest";
import { DicomError, decodeDicom, looksLikeDicom } from "./dicom";

/** Construit un DICOM Part 10 minimal en VR explicite petit-boutiste. */
function buildDicom(opts: {
  rows: number;
  cols: number;
  bits: 8 | 16;
  pixels: number[];
  photometric?: string;
  window?: [number, number];
  syntax?: string;
  signed?: boolean;
  spacing?: string;
}): Uint8Array {
  const parts: number[] = [];
  const u16 = (v: number) => parts.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (v: number) => {
    u16(v & 0xffff);
    u16((v >>> 16) & 0xffff);
  };
  const pad = (s: string) => (s.length % 2 ? s + " " : s);
  const el = (group: number, elem: number, vr: string, value: number[] | string) => {
    const data = typeof value === "string" ? [...pad(value)].map((c) => c.charCodeAt(0)) : value;
    u16(group);
    u16(elem);
    parts.push(vr.charCodeAt(0), vr.charCodeAt(1));
    if (["OB", "OW", "UN", "SQ", "UT"].includes(vr)) {
      u16(0);
      u32(data.length);
    } else u16(data.length);
    parts.push(...data);
  };
  const us = (v: number) => [v & 0xff, v >> 8];
  for (let i = 0; i < 128; i++) parts.push(0);
  parts.push(0x44, 0x49, 0x43, 0x4d);
  const syntax = opts.syntax ?? "1.2.840.10008.1.2.1";
  const synBytes = [...(syntax.length % 2 ? syntax + "\0" : syntax)].map((c) => c.charCodeAt(0));
  el(0x0002, 0x0000, "UL", [8 + synBytes.length, 0, 0, 0]);
  el(0x0002, 0x0010, "UI", synBytes);
  el(0x0028, 0x0002, "US", us(1));
  el(0x0028, 0x0004, "CS", opts.photometric ?? "MONOCHROME2");
  el(0x0028, 0x0010, "US", us(opts.rows));
  el(0x0028, 0x0011, "US", us(opts.cols));
  if (opts.spacing) el(0x0028, 0x0030, "DS", opts.spacing);
  el(0x0028, 0x0100, "US", us(opts.bits));
  el(0x0028, 0x0101, "US", us(opts.bits));
  el(0x0028, 0x0103, "US", us(opts.signed ? 1 : 0));
  if (opts.window) {
    el(0x0028, 0x1050, "DS", String(opts.window[0]));
    el(0x0028, 0x1051, "DS", String(opts.window[1]));
  }
  const px: number[] = [];
  for (const p of opts.pixels) {
    if (opts.bits === 8) px.push(p & 0xff);
    else px.push(p & 0xff, (p >> 8) & 0xff);
  }
  el(0x7fe0, 0x0010, opts.bits === 8 ? "OB" : "OW", px);
  return new Uint8Array(parts);
}

const gray = (d: { rgba: Uint8ClampedArray }) =>
  Array.from({ length: d.rgba.length / 4 }, (_, i) => d.rgba[i * 4]);

describe("décodage DICOM", () => {
  it("reconnaît l'en-tête DICM", () => {
    expect(looksLikeDicom(buildDicom({ rows: 1, cols: 1, bits: 8, pixels: [0] }))).toBe(true);
    expect(looksLikeDicom(new Uint8Array(200))).toBe(false);
  });

  it("étire un 16 bits sans fenêtre sur 0–255", () => {
    const d = decodeDicom(
      buildDicom({ rows: 2, cols: 2, bits: 16, pixels: [100, 200, 300, 1100] }),
    );
    expect([d.width, d.height]).toEqual([2, 2]);
    expect(gray(d)).toEqual([0, 26, 51, 255]);
    expect(d.rgba[3]).toBe(255);
  });

  it("applique la fenêtre (centre/largeur) et sature hors fenêtre", () => {
    const d = decodeDicom(
      buildDicom({ rows: 1, cols: 3, bits: 16, pixels: [0, 1000, 4000], window: [1000, 1001] }),
    );
    expect(gray(d)).toEqual([0, 128, 255]);
  });

  it("inverse MONOCHROME1", () => {
    const d = decodeDicom(
      buildDicom({ rows: 1, cols: 2, bits: 8, pixels: [0, 255], photometric: "MONOCHROME1" }),
    );
    expect(gray(d)).toEqual([255, 0]);
  });

  it("gère les valeurs signées", () => {
    const d = decodeDicom(
      buildDicom({ rows: 1, cols: 3, bits: 16, pixels: [0xffff /* -1 */, 0, 1], signed: true }),
    );
    expect(gray(d)).toEqual([0, 128, 255]);
  });

  it("lit l'espacement des pixels", () => {
    const d = decodeDicom(
      buildDicom({ rows: 1, cols: 1, bits: 8, pixels: [1], spacing: "0.143\\0.143" }),
    );
    expect(d.pixelSpacingMm).toEqual([0.143, 0.143]);
  });

  it("refuse une syntaxe compressée avec un code explicite", () => {
    const bytes = buildDicom({
      rows: 1,
      cols: 1,
      bits: 8,
      pixels: [1],
      syntax: "1.2.840.10008.1.2.4.50",
    });
    expect(() => decodeDicom(bytes)).toThrow(DicomError);
    try {
      decodeDicom(bytes);
    } catch (e) {
      expect((e as DicomError).code).toBe("compressed");
    }
  });

  it("refuse un fichier qui n'est pas DICOM", () => {
    expect(() => decodeDicom(new Uint8Array(10))).toThrow(DicomError);
  });
});
