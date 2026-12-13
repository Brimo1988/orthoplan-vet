import { DEMO_CATALOG, buildImplantObject } from "@orthoplan/implants";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { addObject, createPlan, setCalibration } from "@/lib/workshop/plan-ops";
import { buildCalibration, buildObject } from "@/lib/workshop/tools";
import { EMPTY_CLINIC, clinicLines, logoBytes, parseClinic } from "./clinic";
import { effectivePlan, fileSlug, patientRows } from "./export";
import { buildReportPdf, pdfSafe } from "./pdf";
import { outputFrame } from "./render";
import { buildReport, type Translate } from "./report";

const NOW = "2026-12-13T12:00:00.000Z";
let n = 0;
const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
/** Traduction factice : renvoie la clé et ses valeurs, pour vérifier ce qui est demandé. */
const tr: Translate = (key, values) =>
  values
    ? `${key}(${Object.entries(values)
        .map(([k, v]) => `${k}=${v}`)
        .join(",")})`
    : key;
const byId = (id: string) => DEMO_CATALOG.find((i) => i.id === id);

function plan(calibrated = true) {
  n = 0;
  const p = createPlan(
    { id: "r1", caseId: "c1", widthPx: 2000, heightPx: 1000, view: "ML", laterality: "left" },
    { appVersion: "test", layerNames: ["m", "o", "i"], now: NOW, newId },
  );
  return calibrated ? setCalibration(p, buildCalibration({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)) : p;
}

describe("cadre de sortie", () => {
  it("réduit sans agrandir et garde les proportions", () => {
    const f = outputFrame({ ...plan().image }, 1000);
    expect(f.width).toBe(1000);
    expect(f.height).toBe(500);
    expect(f.scale).toBeCloseTo(0.5);
    expect(outputFrame({ ...plan().image }, 5000).scale).toBe(1);
  });

  it("inverse largeur et hauteur pour une image tournée de 90°", () => {
    const f = outputFrame({ ...plan().image, rotationDeg: 90 }, 1000);
    expect(f.width).toBe(500);
    expect(f.height).toBe(1000);
  });
});

describe("fiche récapitulative", () => {
  it("liste calibration, mesures et implants avec les valeurs de l'atelier", () => {
    let p = plan();
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 300, y: 400 },
        ],
        {
          id: newId(),
          layerId: p.layers[0]!.id,
          color: "#fff",
          now: NOW,
        },
      ),
    );
    const plate = DEMO_CATALOG.find((i) => i.type === "plate")!;
    p = addObject(
      p,
      buildImplantObject(plate, plate.sizes[0]!, {
        id: newId(),
        layerId: p.layers[2]!.id,
        now: NOW,
        position: { x: 1000, y: 500 },
        rotationDeg: 0,
      }),
    );
    const sections = buildReport(p, tr, "fr-CA", byId);
    expect(sections.map((s) => s.key)).toEqual(["calibration", "measures", "implants"]);
    expect(sections[0]!.rows[0]!.value).toBe("10,0 mm");
    // 500 px × 0,1 mm/px = 50 mm.
    expect(sections[1]!.rows[0]!.value).toContain("50");
    expect(sections[1]!.rows[0]!.value).toContain("mm");
    expect(sections[2]!.rows[0]!.label).toContain(plate.name);
    expect(sections[2]!.rows[0]!.warning).toBe(false);
  });

  it("signale l'absence de calibration", () => {
    const [cal] = buildReport(plan(false), tr, "fr-CA", byId);
    expect(cal!.rows[0]).toMatchObject({ label: "results.calibration.none", warning: true });
  });

  it("affiche une radiographie sans plan comme une image seule", () => {
    const p = effectivePlan({
      id: "r9",
      caseId: "c9",
      view: "CrCd",
      laterality: "right",
      widthPx: 800,
      heightPx: 600,
      imageUrl: null,
      plan: null,
    });
    expect(p.objects).toHaveLength(0);
    expect(p.image).toMatchObject({ widthPx: 800, heightPx: 600 });
    expect(buildReport(p, tr, "en", byId).map((s) => s.key)).toEqual(["calibration"]);
  });

  it("donne le signalement sans champ vide", () => {
    const rows = patientRows(
      {
        title: "Max",
        species: "dog",
        breed: null,
        ageMonths: 30,
        sex: "male",
        weightKg: 32.5,
        affectedSide: "left",
      },
      tr,
      "fr-CA",
    );
    expect(rows.map((r) => r.label)).not.toContain("case.fields.breed");
    expect(rows.find((r) => r.label === "case.fields.weightKg")?.value).toBe("32,5");
  });
});

describe("export PDF", () => {
  it("produit un PDF valide, paginé, avec l'avertissement sur chaque page", async () => {
    const longRows = Array.from({ length: 60 }, (_, i) => ({
      label: `Mesure ${i}`,
      value: "1 mm",
    }));
    const bytes = await buildReportPdf({
      clinic: { name: "Clinique test ≈ démo", lines: ["Montréal"] },
      title: "Fiche",
      subtitle: "Max",
      generatedAt: "13 décembre 2026",
      patientTitle: "Patient",
      patient: [{ label: "Espèce", value: "Chien" }],
      radiographs: [
        {
          title: "Radio 1",
          image: null,
          sections: [{ key: "measures", title: "M", rows: longRows }],
        },
      ],
      disclaimer: "Outil d'aide à la planification.",
      pageLabel: (p, t) => `Page ${p}/${t}`,
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(doc.getTitle()).toBe("Fiche");
  });

  it("remplace les caractères que la police standard ne sait pas coder", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont("Helvetica");
    expect(pdfSafe(font, "a ≈ b → c")).toBe("a ~ b -> c");
    expect(pdfSafe(font, "Ostéotomie 12,5°")).toBe("Ostéotomie 12,5°");
    expect(pdfSafe(font, "犬")).toBe("?");
  });
});

describe("en-tête de clinique", () => {
  it("ignore un stockage altéré et un logo qui n'est pas une image", () => {
    expect(parseClinic(null)).toEqual(EMPTY_CLINIC);
    expect(parseClinic("{pas du json")).toEqual(EMPTY_CLINIC);
    expect(parseClinic(JSON.stringify({ name: "A", logo: "data:text/html;base64,AAAA" }))).toEqual(
      EMPTY_CLINIC,
    );
  });

  it("décode le logo et compose les lignes", () => {
    const c = parseClinic(
      JSON.stringify({
        name: "A",
        phone: "514",
        email: "a@b.c",
        logo: "data:image/png;base64,iVBO",
      }),
    );
    expect(clinicLines(c)).toEqual(["514 · a@b.c"]);
    expect(logoBytes(c)?.kind).toBe("png");
    expect(logoBytes(EMPTY_CLINIC)).toBeNull();
  });

  it("produit un nom de fichier sûr", () => {
    expect(fileSlug("Rupture LCCr gauche — Max!")).toBe("rupture-lccr-gauche-max");
    expect(fileSlug("犬")).toBe("cas");
  });
});
