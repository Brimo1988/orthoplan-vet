import { describe, expect, it } from "vitest";
import {
  CSV_TEMPLATE,
  DEMO_CATALOG,
  DEMO_MANUFACTURER,
  IMPLANT_TYPES,
  Implant,
  buildImplantObject,
  convexHull,
  convexOverlap,
  filterCatalog,
  findCollisions,
  findSize,
  footprintOf,
  implantShape,
  localToImage,
  manufacturersOf,
  mergeCatalogs,
  normalizeDeg,
  parseCatalogCsv,
  parseCatalogFile,
  parseCatalogJson,
  parseType,
  placeShape,
  rotationToward,
  shapeExtent,
  slug,
  splitCsvLine,
  withSize,
} from "./index.js";

describe("catalogue de démonstration", () => {
  it("contient une trentaine d'implants génériques valides, tous types couverts", () => {
    expect(DEMO_CATALOG.length).toBeGreaterThanOrEqual(30);
    for (const i of DEMO_CATALOG) {
      expect(Implant.safeParse(i).success).toBe(true);
      expect(i.manufacturer).toBe(DEMO_MANUFACTURER);
      expect(i.source).toBe("demo");
    }
    const types = new Set(DEMO_CATALOG.map((i) => i.type));
    for (const t of IMPLANT_TYPES.filter((t) => t !== "other")) expect(types.has(t)).toBe(true);
    const ids = DEMO_CATALOG.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ne contient aucun nom de fabricant connu", () => {
    const text = JSON.stringify(DEMO_CATALOG).toLowerCase();
    for (const brand of [
      "synthes",
      "depuy",
      "kyon",
      "biomedtrix",
      "securos",
      "arthrex",
      "veterinary instrumentation",
      "orthomed",
      "fixin",
    ])
      expect(text).not.toContain(brand);
  });

  it("produit une forme à l'échelle pour chaque taille", () => {
    for (const i of DEMO_CATALOG) {
      for (const s of i.sizes) {
        const shape = implantShape(i.type, s.dimensions);
        expect(shape.outline.length).toBeGreaterThanOrEqual(4);
        const e = shapeExtent(shape);
        if (s.dimensions.lengthMm && i.type !== "screw" && i.type !== "thr_stem")
          expect(e.lengthMm).toBeCloseTo(s.dimensions.lengthMm, 1);
        if (s.dimensions.diameterMm && ["wire", "thr_cup", "thr_head"].includes(i.type))
          expect(e.lengthMm).toBeCloseTo(s.dimensions.diameterMm, 1);
        expect(shape.outline.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
      }
    }
  });
});

describe("formes", () => {
  it("plaque droite : longueur, largeur et trous régulièrement espacés", () => {
    const s = implantShape("plate", { lengthMm: 48, widthMm: 8, holes: 6, holeDiameterMm: 3 });
    expect(shapeExtent(s)).toEqual({
      lengthMm: expect.closeTo(48, 6),
      widthMm: expect.closeTo(8, 6),
    });
    expect(s.holes).toHaveLength(6);
    expect(s.holes[1]!.x - s.holes[0]!.x).toBeCloseTo(8, 6);
    expect(s.holes[0]!.r).toBeCloseTo(1.5, 6);
  });

  it("vis : la tête dépasse le diamètre, filets dessinés", () => {
    const s = implantShape("screw", { lengthMm: 20, diameterMm: 2.7 });
    const e = shapeExtent(s);
    expect(e.widthMm).toBeCloseTo(2.7 * 1.8, 6);
    expect(e.lengthMm).toBeCloseTo(20 + 2.7 * 0.6, 6);
    expect(s.details.length).toBeGreaterThan(5);
  });

  it("plaque de nivellement : tête plus large que le fût, 3 trous de tête", () => {
    const s = implantShape("tplo_plate", { lengthMm: 60, widthMm: 8, headWidthMm: 19, holes: 4 });
    expect(shapeExtent(s).widthMm).toBeCloseTo(19, 6);
    // 4 trous de fût + 3 trous de tête + 1 trou de broche.
    expect(s.holes).toHaveLength(8);
  });

  it("cerclage, cupule, tige, tête et forme libre", () => {
    expect(implantShape("wire", { diameterMm: 20, thicknessMm: 1 }).holes[0]!.r).toBeCloseTo(9, 6);
    expect(shapeExtent(implantShape("thr_cup", { diameterMm: 24 })).widthMm).toBeCloseTo(12, 6);
    expect(implantShape("thr_stem", { lengthMm: 80, widthMm: 16 }).details).toHaveLength(1);
    expect(shapeExtent(implantShape("thr_head", { diameterMm: 17 })).lengthMm).toBeCloseTo(17, 1);
    expect(shapeExtent(implantShape("other", { lengthMm: 30, widthMm: 10 })).lengthMm).toBeCloseTo(
      30,
      6,
    );
    expect(implantShape("cage", { lengthMm: 20, widthMm: 9 }).holes).toHaveLength(3);
    expect(implantShape("pin", { lengthMm: 100, diameterMm: 2 }).outline).toHaveLength(5);
  });
});

describe("placement", () => {
  const pose = { position: { x: 100, y: 200 }, rotationDeg: 90, flipped: false };

  it("convertit mm → pixels avec rotation et miroir", () => {
    const p = localToImage({ x: 10, y: 0 }, pose, 0.1);
    expect(p.x).toBeCloseTo(100, 6);
    expect(p.y).toBeCloseTo(300, 6);
    const q = localToImage({ x: 0, y: 5 }, { ...pose, rotationDeg: 0, flipped: true }, 0.5);
    expect(q).toEqual({ x: 100, y: 190 });
    expect(() => localToImage({ x: 0, y: 0 }, pose, 0)).toThrow();
  });

  it("place une plaque à l'échelle : 48 mm à 0,2 mm/px = 240 px", () => {
    const s = implantShape("plate", { lengthMm: 48, widthMm: 8, holes: 6 });
    const placed = placeShape(s, { ...pose, rotationDeg: 0 }, 0.2);
    const xs = placed.outline.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(240, 4);
    expect(placed.holes[0]!.r).toBeCloseTo((8 * 0.45) / 2 / 0.2, 6);
    expect(placed.details).toEqual([]);
  });

  it("oriente vers une cible et normalise les angles", () => {
    expect(rotationToward({ x: 0, y: 0 }, { x: 0, y: 10 })).toBe(90);
    expect(rotationToward({ x: 0, y: 0 }, { x: -10, y: 0 })).toBe(180);
    expect(normalizeDeg(270)).toBe(-90);
    expect(normalizeDeg(-180)).toBe(-180);
    expect(normalizeDeg(360)).toBe(0);
  });

  it("crée l'objet de plan avec copie figée, puis change de taille", () => {
    const implant = DEMO_CATALOG.find((i) => i.id === "gen-plate-27")!;
    const o = buildImplantObject(implant, implant.sizes[0]!, {
      id: "x",
      layerId: "L",
      now: "2026-12-13T00:00:00.000Z",
      position: { x: 1, y: 2 },
    });
    expect(o.catalogSnapshot).toMatchObject({
      manufacturer: DEMO_MANUFACTURER,
      sizeLabel: "4 trous",
    });
    expect(o.catalogSnapshot.reference).toMatch(/^GEN-/);
    const big = withSize(o, implant, implant.sizes[2]!);
    expect(big.sizeId).toBe(implant.sizes[2]!.id);
    expect(big.label).toContain("6 trous");
    expect(big.position).toEqual(o.position);
    const custom = {
      ...implant,
      sizes: [{ id: "s", label: "S", dimensions: implant.sizes[0]!.dimensions }],
    };
    expect(withSize(o, custom, custom.sizes[0]!).catalogSnapshot.reference).toBeUndefined();
    expect(findSize(implant, "inconnue")).toBeUndefined();
  });
});

describe("collisions", () => {
  const square = (x: number, y: number, s = 10) => [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ];

  it("enveloppe convexe", () => {
    const hull = convexHull([...square(0, 0), { x: 5, y: 5 }]);
    expect(hull).toHaveLength(4);
    expect(convexHull([{ x: 0, y: 0 }])).toHaveLength(1);
  });

  it("détecte chevauchement, ignore le simple contact et l'écart", () => {
    expect(convexOverlap(square(0, 0), square(5, 5))).toBe(true);
    expect(convexOverlap(square(0, 0), square(10, 0))).toBe(false);
    expect(convexOverlap(square(0, 0), square(30, 30))).toBe(false);
    const dup = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 10 },
    ];
    expect(convexOverlap(dup, square(1, 1, 2))).toBe(true);
  });

  it("liste les paires en conflit et calcule l'empreinte d'un implant posé", () => {
    const pairs = findCollisions([
      { id: "a", hull: square(0, 0) },
      { id: "b", hull: square(5, 5) },
      { id: "c", hull: square(50, 50) },
    ]);
    expect(pairs).toEqual([["a", "b"]]);
    const implant = DEMO_CATALOG[0]!;
    const lookup = (id: string) => DEMO_CATALOG.find((i) => i.id === id);
    const o = buildImplantObject(implant, implant.sizes[0]!, {
      id: "x",
      layerId: "L",
      now: "2026-12-13T00:00:00.000Z",
      position: { x: 0, y: 0 },
    });
    expect(footprintOf(o, lookup, 0.1)?.hull.length).toBeGreaterThan(3);
    expect(footprintOf({ ...o, sizeId: "?" }, lookup, 0.1)).toBeNull();
  });
});

describe("import", () => {
  it("lit le modèle CSV (point-virgule, virgule décimale)", () => {
    const r = parseCatalogCsv(CSV_TEMPLATE);
    expect(r.issues).toEqual([]);
    expect(r.implants).toHaveLength(2);
    const plate = r.implants.find((i) => i.type === "plate")!;
    expect(plate.sizes.map((s) => s.label)).toEqual(["6 trous", "8 trous"]);
    expect(plate.sizes[0]!.dimensions.holeDiameterMm).toBe(3);
    expect(plate.source).toBe("custom");
    expect(plate.id).toMatch(/^cus-/);
    expect(r.implants.find((i) => i.type === "screw")!.sizes[0]!.dimensions.diameterMm).toBe(2.7);
  });

  it("accepte la virgule comme séparateur et les en-têtes anglais", () => {
    const csv =
      'manufacturer,name,type,size,length_mm,width_mm\n"Lab, Inc.",Bloc,other,A,"30",10\n';
    const r = parseCatalogCsv(csv);
    expect(r.issues).toEqual([]);
    expect(r.implants[0]!.manufacturer).toBe("Lab, Inc.");
  });

  it("signale les erreurs avec leur numéro de ligne", () => {
    const csv = [
      "fabricant;nom;type;taille;longueur_mm;largeur_mm;trous",
      "X;Plaque;plaque;6 trous;48;8;6",
      "X;Plaque;plaque;8 trous;;8;8",
      "X;Truc;inconnu;A;1;1;",
      "X;Bloc;autre;A;abc;1;",
    ].join("\n");
    const r = parseCatalogCsv(csv);
    expect(r.implants).toHaveLength(0);
    expect(r.issues.map((i) => i.where).sort()).toEqual(["3", "4", "5"]);
    expect(r.issues.find((i) => i.where === "3")!.message).toContain("lengthMm");
  });

  it("refuse un fichier vide ou sans colonnes obligatoires", () => {
    expect(parseCatalogCsv("").issues[0]!.message).toContain("vide");
    expect(parseCatalogCsv("nom;type\nA;vis").issues[0]!.message).toContain("manquantes");
    expect(parseCatalogCsv("a;b\n" + "x;y\n".repeat(5001)).issues[0]!.message).toContain("5000");
  });

  it("lit le JSON (tableau ou { implants }) et rapporte le chemin fautif", () => {
    const good = {
      manufacturer: "Ma clinique",
      name: "Cupule test",
      type: "cupule",
      sizes: [{ label: "Ø 20", dimensions: { diameterMm: 20 } }],
    };
    const bad = {
      ...good,
      name: "Mauvaise",
      sizes: [{ label: "x", dimensions: { lengthMm: -1 } }],
    };
    const r = parseCatalogJson(
      JSON.stringify({ implants: [good, bad, { name: 3 }, { ...good, type: "zz" }, good] }),
    );
    expect(r.implants).toHaveLength(1);
    expect(r.implants[0]!.type).toBe("thr_cup");
    const where = r.issues.map((i) => i.where);
    expect(where.some((w) => w.startsWith("1.sizes.0.dimensions"))).toBe(true);
    expect(where).toContain("3.type");
    expect(r.issues.some((i) => i.message.includes("double"))).toBe(true);
    expect(parseCatalogJson("{").issues[0]!.message).toContain("illisible");
    expect(parseCatalogJson('{"a":1}').issues[0]!.message).toContain("attendu");
    expect(
      parseCatalogJson(JSON.stringify(new Array(5001).fill(good))).issues[0]!.message,
    ).toContain("5000");
    const withRefs = parseCatalogJson(
      JSON.stringify([
        { ...good, system: "S", reference: "R", sizes: [{ ...good.sizes[0], reference: "r1" }] },
      ]),
    );
    expect(withRefs.implants[0]).toMatchObject({ system: "S", reference: "R" });
  });

  it("choisit le lecteur selon le fichier et borne la taille", () => {
    expect(parseCatalogFile("a.json", "[]")).toEqual({ implants: [], issues: [] });
    expect(parseCatalogFile("a.csv", CSV_TEMPLATE).implants).toHaveLength(2);
    expect(parseCatalogFile("a.txt", "x".repeat(2 * 1024 * 1024 + 1)).issues[0]!.message).toContain(
      "volumineux",
    );
  });

  it("outils : types, guillemets, identifiants", () => {
    expect(parseType("Plaque TPLO")).toBe("tplo_plate");
    expect(parseType("screw")).toBe("screw");
    expect(parseType("??")).toBeNull();
    expect(splitCsvLine('a;"b;""c""";d', ";")).toEqual(["a", 'b;"c"', "d"]);
    expect(slug("Tête fémorale Ø 14")).toBe("tete-femorale-14");
  });
});

describe("recherche", () => {
  const custom = parseCatalogCsv(CSV_TEMPLATE).implants;
  const all = mergeCatalogs(DEMO_CATALOG, custom);

  it("filtre par texte (sans accents), type, fabricant et favoris", () => {
    expect(filterCatalog(all, { text: "tete femorale" }).map((i) => i.id)).toEqual(["gen-head"]);
    expect(filterCatalog(all, { type: "screw" }).every((i) => i.type === "screw")).toBe(true);
    expect(filterCatalog(all, { manufacturer: "Ma clinique" })).toHaveLength(2);
    expect(filterCatalog(all, { favoritesOnly: true }, new Set(["gen-cup-cem"]))).toHaveLength(1);
    expect(filterCatalog(all, { text: "2,7 × 20" }).length).toBeGreaterThan(0);
    expect(filterCatalog(all, { type: "all", manufacturer: "all" })).toHaveLength(all.length);
  });

  it("liste les fabricants et fait primer le catalogue personnel", () => {
    expect(manufacturersOf(all)).toEqual([DEMO_MANUFACTURER, "Ma clinique"]);
    const override = { ...DEMO_CATALOG[0]!, name: "Renommée", source: "custom" as const };
    const merged = mergeCatalogs(DEMO_CATALOG, [override]);
    expect(merged).toHaveLength(DEMO_CATALOG.length);
    expect(merged.find((i) => i.id === override.id)!.name).toBe("Renommée");
  });
});
