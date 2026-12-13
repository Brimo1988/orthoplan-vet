/**
 * Phase 6 — export PDF de la fiche (A4 portrait), généré dans le navigateur avec pdf-lib :
 * aucune image ni donnée ne quitte l'appareil. En-tête de clinique (logo facultatif), signalement,
 * radiographies annotées, tableaux des mesures/implants/assistants, avertissement clinique et
 * numéro de page sur chaque page.
 */
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { ReportRow, ReportSection } from "./report";

export interface ReportImage {
  bytes: Uint8Array;
  kind: "png" | "jpg";
}

export interface ClinicHeader {
  name: string;
  lines: string[];
  logo?: ReportImage | null;
}

export interface ReportDocument {
  clinic: ClinicHeader;
  title: string;
  subtitle: string;
  generatedAt: string;
  patientTitle: string;
  patient: ReportRow[];
  radiographs: { title: string; image: ReportImage | null; sections: ReportSection[] }[];
  disclaimer: string;
  pageLabel: (page: number, total: number) => string;
}

const A4 = { w: 595.28, h: 841.89 };
const M = 42;
const INK = rgb(0.11, 0.13, 0.16);
const MUTED = rgb(0.38, 0.42, 0.47);
const ACCENT = rgb(0.06, 0.42, 0.45);
const WARN = rgb(0.72, 0.18, 0.15);
const RULE = rgb(0.85, 0.87, 0.9);

/** Remplace ce que les polices standard (WinAnsi) ne savent pas coder. */
const SUBSTITUTES: Record<string, string> = {
  "≈": "~",
  "→": "->",
  "←": "<-",
  "≤": "<=",
  "≥": ">=",
  "−": "-",
  " ": " ",
  " ": " ",
  "’": "'",
};

export function pdfSafe(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    const c = SUBSTITUTES[ch] ?? ch;
    try {
      font.encodeText(c);
      out += c;
    } catch {
      out += "?";
    }
  }
  return out;
}

/** Découpe un texte en lignes tenant dans `width` points. */
export function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of pdfSafe(font, text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function buildReportPdf(doc: ReportDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(doc.title);
  pdf.setProducer("OrthoPlan Vet");
  pdf.setCreator("OrthoPlan Vet");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const embed = async (img: ReportImage): Promise<PDFImage | null> => {
    try {
      return img.kind === "png" ? await pdf.embedPng(img.bytes) : await pdf.embedJpg(img.bytes);
    } catch {
      return null;
    }
  };
  const logo = doc.clinic.logo ? await embed(doc.clinic.logo) : null;

  const contentW = A4.w - 2 * M;
  const disclaimerLines = wrap(regular, doc.disclaimer, 7.5, contentW - 60);
  const footerH = disclaimerLines.length * 9.5 + 16;
  let page!: PDFPage;
  let y = 0;

  const header = (p: PDFPage) => {
    let x = M;
    const top = A4.h - M;
    if (logo) {
      const s = Math.min(44 / logo.height, 120 / logo.width);
      p.drawImage(logo, {
        x,
        y: top - logo.height * s,
        width: logo.width * s,
        height: logo.height * s,
      });
      x += logo.width * s + 12;
    }
    p.drawText(pdfSafe(bold, doc.clinic.name), {
      x,
      y: top - 13,
      size: 12,
      font: bold,
      color: INK,
    });
    doc.clinic.lines.slice(0, 3).forEach((l, i) =>
      p.drawText(pdfSafe(regular, l), {
        x,
        y: top - 27 - i * 11,
        size: 8.5,
        font: regular,
        color: MUTED,
      }),
    );
    const date = pdfSafe(regular, doc.generatedAt);
    p.drawText(date, {
      x: A4.w - M - regular.widthOfTextAtSize(date, 8.5),
      y: top - 13,
      size: 8.5,
      font: regular,
      color: MUTED,
    });
    p.drawLine({
      start: { x: M, y: top - 56 },
      end: { x: A4.w - M, y: top - 56 },
      color: RULE,
      thickness: 1,
    });
    return top - 72;
  };

  const newPage = () => {
    page = pdf.addPage([A4.w, A4.h]);
    y = header(page);
  };
  const ensure = (h: number) => {
    if (y - h < M + footerH) newPage();
  };

  const text = (s: string, size: number, font: PDFFont, color = INK, x = M) => {
    page.drawText(pdfSafe(font, s), { x, y, size, font, color });
  };

  const table = (rows: ReportRow[]) => {
    const labelW = contentW * 0.42;
    const valueW = contentW - labelW - 8;
    for (const r of rows) {
      const ll = wrap(regular, r.label, 9, labelW);
      const vl = wrap(r.warning ? bold : regular, r.value, 9, valueW);
      const h = Math.max(ll.length, vl.length) * 11.5 + 5;
      ensure(h);
      ll.forEach((l, i) =>
        page.drawText(l, { x: M, y: y - 9 - i * 11.5, size: 9, font: regular, color: MUTED }),
      );
      vl.forEach((l, i) =>
        page.drawText(l, {
          x: M + labelW + 8,
          y: y - 9 - i * 11.5,
          size: 9,
          font: r.warning ? bold : regular,
          color: r.warning ? WARN : INK,
        }),
      );
      y -= h;
      page.drawLine({
        start: { x: M, y: y + 1 },
        end: { x: A4.w - M, y: y + 1 },
        color: RULE,
        thickness: 0.5,
      });
    }
  };

  const heading = (s: string, size = 11, color = ACCENT) => {
    ensure(size + 26);
    y -= size + 6;
    text(s, size, bold, color);
    y -= 8;
  };

  newPage();
  y -= 8;
  text(doc.title, 17, bold);
  y -= 16;
  text(doc.subtitle, 9.5, regular, MUTED);
  y -= 10;

  heading(doc.patientTitle);
  table(doc.patient);

  for (const r of doc.radiographs) {
    y -= 6;
    heading(r.title, 12, INK);
    const img = r.image ? await embed(r.image) : null;
    if (img) {
      const maxH = 360;
      const s = Math.min(contentW / img.width, maxH / img.height);
      const w = img.width * s;
      const h = img.height * s;
      ensure(h + 8);
      page.drawImage(img, { x: M + (contentW - w) / 2, y: y - h, width: w, height: h });
      y -= h + 10;
    }
    for (const sec of r.sections) {
      heading(sec.title, 10);
      table(sec.rows);
    }
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    disclaimerLines.forEach((l, j) =>
      p.drawText(l, {
        x: M,
        y: M + (disclaimerLines.length - 1 - j) * 9.5,
        size: 7.5,
        font: regular,
        color: MUTED,
      }),
    );
    const label = pdfSafe(regular, doc.pageLabel(i + 1, pages.length));
    p.drawText(label, {
      x: A4.w - M - regular.widthOfTextAtSize(label, 8),
      y: M,
      size: 8,
      font: regular,
      color: MUTED,
    });
    p.drawLine({
      start: { x: M, y: M + disclaimerLines.length * 9.5 + 4 },
      end: { x: A4.w - M, y: M + disclaimerLines.length * 9.5 + 4 },
      color: RULE,
      thickness: 0.5,
    });
  });
  return pdf.save();
}
