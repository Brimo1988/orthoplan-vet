import { GENERIC_IMPLANT_CATALOG } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import {
  CSV_TEMPLATE,
  parseCsvRows,
  parseImplantCsv,
  parseImplantFile,
  parseImplantJson,
} from "./import";

describe("parseCsvRows", () => {
  it("gère guillemets, guillemets doublés et retours à la ligne", () => {
    expect(parseCsvRows('a,"b,c","d""e"\r\n"x\ny",2\n', ",")).toEqual([
      ["a", "b,c", 'd"e'],
      ["x\ny", "2"],
    ]);
  });
});

describe("parseImplantCsv", () => {
  it("lit le modèle proposé : une famille, deux tailles", () => {
    const r = parseImplantCsv(CSV_TEMPLATE);
    expect(r.issues).toEqual([]);
    expect(r.implants).toHaveLength(1);
    const imp = r.implants[0]!;
    expect(imp.name.fr).toBe("Ma plaque 3,5 mm");
    expect(imp.manufacturer).toBe("Générique");
    expect(imp.sizes.map((s) => s.dimensionsMm.lengthMm)).toEqual([74, 98]);
    expect(imp.sizes[0]!.dimensionsMm.holes).toBe(6);
  });

  it("accepte le point-virgule et la virgule décimale", () => {
    const csv = [
      "implant_id;name;type;shape;size_label;length_mm;diameter_mm",
      "ma-vis;Ma vis;screw;screw;20 mm;20;3,5",
    ].join("\n");
    const r = parseImplantCsv(csv);
    expect(r.issues).toEqual([]);
    expect(r.implants[0]!.sizes[0]!.dimensionsMm).toEqual({ lengthMm: 20, diameterMm: 3.5 });
  });

  it("signale les erreurs par ligne et garde les implants valides", () => {
    const csv = [
      "implant_id,name,type,shape,size_label,length_mm,width_mm",
      "ok,Plaque,plate,plate,6,60,8",
      "ko,Plaque sans largeur,plate,plate,6,60,",
      "nb,Nombre faux,plate,plate,6,soixante,8",
    ].join("\n");
    const r = parseImplantCsv(csv);
    expect(r.implants.map((i) => i.id)).toEqual(["ok"]);
    expect(r.issues.some((i) => i.where.includes("ko") && i.message.includes("widthMm"))).toBe(
      true,
    );
    expect(r.issues.some((i) => i.where === "ligne 4 › length_mm")).toBe(true);
  });

  it("refuse un fichier sans colonne requise", () => {
    const r = parseImplantCsv("implant_id,name\nx,y");
    expect(r.implants).toEqual([]);
    expect(r.issues[0]!.message).toContain("type");
  });
});

describe("parseImplantJson", () => {
  it("relit le catalogue générique exporté", () => {
    const r = parseImplantJson(JSON.stringify(GENERIC_IMPLANT_CATALOG));
    expect(r.issues).toEqual([]);
    expect(r.implants).toHaveLength(GENERIC_IMPLANT_CATALOG.implants.length);
  });

  it("accepte un simple tableau et signale les doublons", () => {
    const imp = GENERIC_IMPLANT_CATALOG.implants[0]!;
    const r = parseImplantJson(JSON.stringify([imp, imp]));
    expect(r.implants).toHaveLength(1);
    expect(r.issues[0]!.message).toContain("double");
  });

  it("refuse un JSON invalide ou une version inconnue", () => {
    expect(parseImplantJson("{").issues[0]!.message).toBe("JSON invalide");
    expect(parseImplantJson('{"catalogVersion":9,"implants":[]}').issues.length).toBeGreaterThan(0);
  });
});

describe("parseImplantFile", () => {
  it("détecte le format par l'extension ou le contenu", () => {
    expect(parseImplantFile("x.txt", "[]").issues).toEqual([]);
    expect(parseImplantFile("x.csv", CSV_TEMPLATE).implants).toHaveLength(1);
  });
});
