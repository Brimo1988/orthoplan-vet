import { Plan } from "@orthoplan/plan-schema";
import { describe, expect, it } from "vitest";
import { handlesOf, setHandle, translateObject } from "./geometry-handles";
import { canRedo, canUndo, commitFrom, createHistory, push, redo, replace, undo } from "./history";
import { formatMeasure, measuresOf } from "./measurements";
import {
  addObject,
  createPlan,
  isShown,
  objectsInDrawOrder,
  patchLayer,
  patchObject,
  prepareForSave,
  removeLayer,
  removeObjects,
  rotateImage,
  setCalibration,
} from "./plan-ops";
import { buildCalibration, buildObject, pointsNeeded, TOOL_SHORTCUTS } from "./tools";
import { fitToView, imageToScreen, konvaProps, screenToImage, zoomAt } from "./viewport";

let n = 0;
const newId = () => `id-${++n}`;
const NOW = "2026-12-03T12:00:00.000Z";

function freshPlan() {
  n = 0;
  return createPlan(
    { id: "r1", caseId: "c1", widthPx: 1000, heightPx: 800, view: "ML", laterality: "left" },
    { appVersion: "test", layerNames: ["Mesures", "Ostéotomie"], now: NOW, newId },
  );
}

const ctx = (id: string, layerId = "id-2") => ({ id, layerId, color: "#F5C451", now: NOW });

describe("historique", () => {
  it("annule et rétablit sans limite", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 500; i++) h = push(h, i);
    expect(h.past).toHaveLength(500);
    for (let i = 0; i < 500; i++) h = undo(h);
    expect(h.present).toBe(0);
    expect(canUndo(h)).toBe(false);
    h = redo(redo(h));
    expect(h.present).toBe(2);
    expect(canRedo(h)).toBe(true);
  });

  it("une nouvelle action efface le futur", () => {
    const h = push(undo(push(push(createHistory("a"), "b"), "c")), "d");
    expect(h.present).toBe("d");
    expect(canRedo(h)).toBe(false);
    expect(h.past).toEqual(["a", "b"]);
  });

  it("un geste (glisser) ne crée qu'une seule entrée", () => {
    const base = { x: 0 };
    let h = createHistory(base);
    for (let i = 1; i <= 30; i++) h = replace(h, { x: i });
    h = commitFrom(h, base);
    expect(h.past).toEqual([base]);
    expect(undo(h).present).toBe(base);
  });

  it("ignore un état identique", () => {
    const h = createHistory({});
    expect(push(h, h.present)).toBe(h);
    expect(commitFrom(h, h.present)).toBe(h);
  });
});

describe("plan", () => {
  it("un plan neuf respecte le format", () => {
    const p = freshPlan();
    expect(Plan.safeParse(p).success).toBe(true);
    expect(p.layers.map((l) => l.name)).toEqual(["Mesures", "Ostéotomie"]);
    expect(p.orientation).toEqual({ laterality: "left", view: "ML" });
  });

  it("« sans objet » devient latéralité inconnue", () => {
    const p = createPlan(
      { id: "r", caseId: "c", widthPx: 10, heightPx: 10, view: "VD", laterality: "not_applicable" },
      { appVersion: "t", layerNames: ["L"] },
    );
    expect(p.orientation.laterality).toBe("unknown");
  });

  it("le verrou protège un objet ; la visibilité reste modifiable", () => {
    let p = freshPlan();
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        ctx("o1"),
      ),
    );
    p = patchObject(p, "o1", { locked: true });
    const moved = patchObject(p, "o1", { label: "x" });
    expect(moved).toBe(p);
    expect(removeObjects(p, ["o1"])).toBe(p);
    p = patchObject(p, "o1", { visible: false });
    expect(p.objects[0]?.visible).toBe(false);
  });

  it("un calque verrouillé ou masqué s'applique à ses objets", () => {
    let p = freshPlan();
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        ctx("o1"),
      ),
    );
    p = patchLayer(p, "id-2", { locked: true, visible: false });
    expect(removeObjects(p, ["o1"]).objects).toHaveLength(1);
    expect(isShown(p, p.objects[0]!)).toBe(false);
  });

  it("supprimer un calque supprime ses objets, jamais le dernier calque", () => {
    let p = freshPlan();
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
        ],
        ctx("o1"),
      ),
    );
    p = removeLayer(p, "id-2");
    expect(p.objects).toHaveLength(0);
    expect(removeLayer(p, "id-3")).toBe(p);
  });

  it("ordre de dessin : calque du dessous d'abord", () => {
    let p = freshPlan();
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        ctx("top", "id-3"),
      ),
    );
    p = addObject(
      p,
      buildObject(
        "distance",
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
        ctx("bottom"),
      ),
    );
    expect(objectsInDrawOrder(p).map((o) => o.id)).toEqual(["bottom", "top"]);
  });

  it("rotation par quart de tour", () => {
    let p = freshPlan();
    for (let i = 0; i < 4; i++) p = rotateImage(p, 90);
    expect(p.image.rotationDeg).toBe(0);
    expect(rotateImage(p, -90).image.rotationDeg).toBe(-90);
  });

  it("l'enregistrement incrémente la révision et valide le format", () => {
    const p = prepareForSave(freshPlan(), "2026-12-03T13:00:00.000Z");
    expect(p.revision).toBe(1);
    expect(p.updatedAt).toBe("2026-12-03T13:00:00.000Z");
  });
});

describe("outils et mesures", () => {
  it("nombre de points par outil", () => {
    expect(pointsNeeded("distance")).toBe(2);
    expect(pointsNeeded("angle3")).toBe(3);
    expect(pointsNeeded("angle2Lines")).toBe(4);
    expect(pointsNeeded("area")).toBeNull();
    expect(TOOL_SHORTCUTS.d).toBe("distance");
  });

  it("distance calibrée au dixième de mm", () => {
    const cal = buildCalibration({ x: 0, y: 0 }, { x: 200, y: 0 }, 25);
    const o = buildObject(
      "distance",
      [
        { x: 10, y: 10 },
        { x: 10, y: 110 },
      ],
      ctx("d"),
    );
    const [m] = measuresOf(o, cal);
    expect(m?.unit).toBe("mm");
    expect(m?.value).toBeCloseTo(12.5, 10);
    expect(formatMeasure(m!, "fr-CA")).toBe("12,5 mm");
    expect(formatMeasure(m!, "en-CA")).toBe("12.5 mm");
  });

  it("sans calibration : pixels", () => {
    const o = buildObject(
      "distance",
      [
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ],
      ctx("d"),
    );
    expect(measuresOf(o, null)[0]).toEqual({ key: "length", value: 5, unit: "px" });
  });

  it("angle à 3 points et entre deux droites", () => {
    const a = buildObject(
      "angle3",
      [
        { x: 10, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 10 },
      ],
      ctx("a"),
    );
    expect(measuresOf(a, null)[0]?.value).toBeCloseTo(90, 10);
    const l = buildObject(
      "angle2Lines",
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      ctx("l"),
    );
    expect(measuresOf(l, null)[0]?.value).toBeCloseTo(45, 10);
  });

  it("cercle par 3 points : diamètre", () => {
    const cal = buildCalibration({ x: 0, y: 0 }, { x: 10, y: 0 }, 1); // 0,1 mm/px
    const c = buildObject(
      "circle",
      [
        { x: 100, y: 0 },
        { x: 0, y: 100 },
        { x: -100, y: 0 },
      ],
      ctx("c"),
    );
    expect(c.type === "circle" && c.radiusPx).toBeCloseTo(100, 10);
    expect(measuresOf(c, cal)[0]?.value).toBeCloseTo(20, 10);
  });

  it("aire en mm²", () => {
    const cal = buildCalibration({ x: 0, y: 0 }, { x: 10, y: 0 }, 1);
    const sq = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const ms = measuresOf(buildObject("area", sq, ctx("s")), cal);
    expect(ms[0]).toMatchObject({ key: "area", unit: "mm2" });
    expect(ms[0]?.value).toBeCloseTo(100, 10);
    expect(ms[1]?.value).toBeCloseTo(40, 10);
  });

  it("orientation d'une ligne de référence dans ]-90 ; 90]", () => {
    const r = buildObject(
      "referenceLine",
      [
        { x: 10, y: 10 },
        { x: 0, y: 0 },
      ],
      ctx("r"),
    );
    expect(measuresOf(r, null)[1]?.value).toBeCloseTo(45, 10);
  });

  it("refuse une géométrie dégénérée", () => {
    expect(() =>
      buildObject(
        "distance",
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
        ctx("x"),
      ),
    ).toThrow();
    expect(() =>
      buildObject(
        "circle",
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
          { x: 2, y: 2 },
        ],
        ctx("x"),
      ),
    ).toThrow();
    expect(() =>
      buildObject(
        "area",
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        ctx("x"),
      ),
    ).toThrow();
  });
});

describe("poignées", () => {
  it("déplacer une poignée de sommet d'angle", () => {
    const a = buildObject(
      "angle3",
      [
        { x: 10, y: 0 },
        { x: 0, y: 0 },
        { x: 0, y: 10 },
      ],
      ctx("a"),
    );
    expect(handlesOf(a).map((h) => h.key)).toEqual(["a", "vertex", "c"]);
    const b = setHandle(a, "vertex", { x: 1, y: 1 });
    expect(b.type === "angle3" && b.vertex).toEqual({ x: 1, y: 1 });
  });

  it("poignée de rayon d'un cercle", () => {
    const c = buildObject(
      "circle",
      [
        { x: 10, y: 0 },
        { x: 0, y: 10 },
        { x: -10, y: 0 },
      ],
      ctx("c"),
    );
    const d = setHandle(c, "radius", { x: 0, y: 25 });
    expect(d.type === "circle" && d.radiusPx).toBeCloseTo(25, 10);
  });

  it("sommet de polygone et clé inconnue", () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const s = buildObject("area", pts, ctx("s"));
    const t = setHandle(s, "points.2", { x: 20, y: 20 });
    expect(t.type === "area" && t.points[2]).toEqual({ x: 20, y: 20 });
    expect(setHandle(s, "points.9", { x: 0, y: 0 })).toBe(s);
    expect(setHandle(s, "nope", { x: 0, y: 0 })).toBe(s);
  });

  it("translation de tout l'objet", () => {
    const l = buildObject(
      "angle2Lines",
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
      ctx("l"),
    );
    const m = translateObject(l, { x: 5, y: -2 });
    expect(handlesOf(m).map((h) => h.point)).toEqual([
      { x: 5, y: -2 },
      { x: 6, y: -2 },
      { x: 5, y: -1 },
      { x: 6, y: -1 },
    ]);
  });
});

describe("affichage", () => {
  const d = {
    widthPx: 1000,
    heightPx: 500,
    rotationDeg: 0,
    flipHorizontal: false,
    flipVertical: false,
  };

  it("aller-retour image ↔ écran avec rotation et miroir", () => {
    const disp = { ...d, rotationDeg: 37, flipHorizontal: true, flipVertical: true };
    const v = { x: 400, y: 300, zoom: 1.7 };
    const p = { x: 123.4, y: 456.7 };
    const back = screenToImage(v, disp, imageToScreen(v, disp, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it("le centre de l'image est à la position du viewport", () => {
    const v = { x: 400, y: 300, zoom: 2 };
    expect(imageToScreen(v, d, { x: 500, y: 250 })).toEqual({ x: 400, y: 300 });
    expect(konvaProps(v, { ...d, flipHorizontal: true })).toMatchObject({
      scaleX: -2,
      offsetX: 500,
    });
  });

  it("miroir horizontal : la gauche passe à droite", () => {
    const v = { x: 0, y: 0, zoom: 1 };
    const s = imageToScreen(v, { ...d, flipHorizontal: true }, { x: 0, y: 250 });
    expect(s.x).toBeCloseTo(500, 9);
  });

  it("cadrage tenant compte d'un quart de tour", () => {
    expect(fitToView(d, { width: 1048, height: 548 }, 24).zoom).toBeCloseTo(1, 9);
    expect(fitToView({ ...d, rotationDeg: 90 }, { width: 548, height: 1048 }, 24).zoom).toBeCloseTo(
      1,
      9,
    );
  });

  it("le zoom garde fixe le point sous le curseur", () => {
    const v = { x: 400, y: 300, zoom: 1 };
    const at = { x: 100, y: 50 };
    const before = screenToImage(v, d, at);
    const after = screenToImage(zoomAt(v, at, 3), d, at);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
});

describe("calibration", () => {
  it("enregistre la calibration dans le plan", () => {
    const p = setCalibration(freshPlan(), buildCalibration({ x: 0, y: 0 }, { x: 100, y: 0 }, 25));
    expect(p.calibration?.mmPerPx).toBeCloseTo(0.25, 12);
    expect(Plan.safeParse(p).success).toBe(true);
  });
});

describe("état d'édition", () => {
  // Import local pour garder ce bloc autonome.
  it("aperçu puis validation = une seule entrée d'annulation", async () => {
    const { editorReducer, initEditor } = await import("./state");
    const { patchImage } = await import("./plan-ops");
    const p = freshPlan();
    let s = initEditor(p);
    for (let i = 1; i <= 10; i++) {
      s = editorReducer(s, {
        type: "preview",
        fn: (base) => patchImage(base, { brightness: i / 20 }),
      });
    }
    expect(s.history.present.image.brightness).toBeCloseTo(0.5, 12);
    s = editorReducer(s, { type: "commit" });
    expect(s.history.past).toHaveLength(1);
    s = editorReducer(s, { type: "undo" });
    expect(s.history.present).toBe(p);
  });

  it("annuler pendant un geste revient à l'état d'avant le geste", async () => {
    const { editorReducer, initEditor } = await import("./state");
    const { patchImage } = await import("./plan-ops");
    const p = freshPlan();
    let s = editorReducer(initEditor(p), {
      type: "apply",
      fn: (x) => patchImage(x, { invert: true }),
    });
    const afterInvert = s.history.present;
    s = editorReducer(s, { type: "preview", fn: (b) => patchImage(b, { contrast: 0.3 }) });
    s = editorReducer(s, { type: "undo" });
    expect(s.history.present).toBe(p);
    s = editorReducer(s, { type: "redo" });
    expect(s.history.present).toBe(afterInvert);
    s = editorReducer(s, { type: "preview", fn: (b) => patchImage(b, { contrast: 0.3 }) });
    s = editorReducer(s, { type: "cancelGesture" });
    expect(s.history.present).toBe(afterInvert);
    expect(s.gestureBase).toBeNull();
  });
});
