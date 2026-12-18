/**
 * Phase 6 — rendu d'un plan sur sa radiographie, hors de l'atelier (fiche, PNG, PDF, lien partagé).
 * Canvas 2D natif, sans Konva : l'image et les fragments sont dessinés avec la même matrice que
 * l'atelier (rotation, miroir), les annotations en coordonnées de sortie (texte toujours droit).
 */
import { applyToPoint, compose, fragmentMatrix, type Affine } from "@orthoplan/core";
import type { Implant } from "@orthoplan/implants";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import { filterCss } from "@/lib/workshop/filter";
import { placeImplants } from "@/lib/workshop/implant-library";
import { measureText } from "@/lib/workshop/measurements";
import { isTpa, tpaGeometry } from "@/lib/workshop/angle-at";
import { isMoved, isOsteotomy, OSTEOTOMY_COLOR, outlineOf } from "@/lib/workshop/osteotomy";
import { isShown, objectsInDrawOrder } from "@/lib/workshop/plan-ops";
import { imageToScreenMatrix } from "@/lib/workshop/viewport";

export interface OutputFrame {
  width: number;
  height: number;
  /** Matrice image → sortie. */
  matrix: Affine;
  /** Facteur d'échelle image → sortie. */
  scale: number;
}

/**
 * Cadre de sortie : image tournée/retournée selon le plan, entièrement visible, côté le plus long
 * limité à `maxSide` (jamais agrandie).
 */
export function outputFrame(image: Plan["image"], maxSide: number): OutputFrame {
  const rad = (image.rotationDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const bw = image.widthPx * c + image.heightPx * s;
  const bh = image.widthPx * s + image.heightPx * c;
  const scale = Math.min(1, maxSide / Math.max(bw, bh));
  const width = Math.max(1, Math.round(bw * scale));
  const height = Math.max(1, Math.round(bh * scale));
  const matrix = imageToScreenMatrix({ x: width / 2, y: height / 2, zoom: scale }, image);
  return { width, height, matrix, scale };
}

export interface RenderOptions {
  maxSide?: number;
  locale: string;
  lookup: (implantId: string) => Implant | undefined;
}

type Ctx = CanvasRenderingContext2D;

const setM = (ctx: Ctx, m: Affine) => ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);

function polyline(ctx: Ctx, pts: readonly Point[], closed = false) {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (closed) ctx.closePath();
}

/** Étiquette lisible sur fond sombre. */
function label(ctx: Ctx, text: string, at: Point, color: string, unit: number) {
  ctx.font = `600 ${Math.round(13 * unit)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const pad = 4 * unit;
  const w = ctx.measureText(text).width;
  const h = 18 * unit;
  const x = at.x + 8 * unit;
  const y = at.y - h - 4 * unit;
  ctx.fillStyle = "rgba(10,12,15,0.82)";
  ctx.fillRect(x, y, w + 2 * pad, h);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + pad, y + h / 2);
}

function anchorOf(o: PlanObject): Point | null {
  switch (o.type) {
    case "distance":
    case "referenceLine":
      return o.b;
    case "angle3":
      return o.vertex;
    case "angle2Lines":
      // TPA : étiquette au croisement plateau / axe.
      return isTpa(o) ? (tpaGeometry(o.line1, o.line2)?.vertex ?? o.line2[1]) : o.line2[1];
    case "circle":
      return { x: o.center.x + o.radiusPx, y: o.center.y };
    case "area":
      return o.points[0] ?? null;
    case "text":
      return o.at;
    default:
      return null;
  }
}

function drawObject(ctx: Ctx, o: PlanObject, f: (p: Point) => Point, scale: number, unit: number) {
  const color = o.style.color;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.5, o.style.strokeWidth * unit);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(o.type === "referenceLine" ? [8 * unit, 6 * unit] : []);
  switch (o.type) {
    case "distance":
    case "referenceLine":
      polyline(ctx, [f(o.a), f(o.b)]);
      ctx.stroke();
      break;
    case "angle3":
      polyline(ctx, [f(o.a), f(o.vertex), f(o.c)]);
      ctx.stroke();
      break;
    case "angle2Lines": {
      polyline(ctx, o.line1.map(f));
      ctx.stroke();
      polyline(ctx, o.line2.map(f));
      ctx.stroke();
      // TPA (D65) : perpendiculaire à l'axe au croisement et arc jusqu'au plateau.
      const g = isTpa(o)
        ? tpaGeometry(o.line1.map(f) as [Point, Point], o.line2.map(f) as [Point, Point])
        : null;
      if (g) {
        const r = 34 * unit;
        const [p0, p1] = o.line1.map(f) as [Point, Point];
        const len = Math.max(70 * unit, 0.6 * Math.hypot(p1.x - p0.x, p1.y - p0.y));
        ctx.setLineDash([8 * unit, 5 * unit]);
        polyline(ctx, [
          { x: g.vertex.x - g.perp.x * len * 0.35, y: g.vertex.y - g.perp.y * len * 0.35 },
          { x: g.vertex.x + g.perp.x * len, y: g.vertex.y + g.perp.y * len },
        ]);
        ctx.stroke();
        ctx.setLineDash([]);
        const a1 = Math.atan2(g.perp.y, g.perp.x);
        let d = Math.atan2(g.plat.y, g.plat.x) - a1;
        while (d <= -Math.PI) d += 2 * Math.PI;
        while (d > Math.PI) d -= 2 * Math.PI;
        ctx.beginPath();
        ctx.arc(g.vertex.x, g.vertex.y, r, a1, a1 + d, d < 0);
        ctx.stroke();
      }
      break;
    }
    case "circle": {
      const c = f(o.center);
      ctx.beginPath();
      ctx.arc(c.x, c.y, o.radiusPx * scale, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "area":
      polyline(ctx, o.points.map(f), true);
      ctx.globalAlpha = 0.15;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      break;
    default:
      break;
  }
  ctx.setLineDash([]);
}

/** Dessine le plan dans un canevas neuf. `image` doit être chargée. */
export function renderPlan(
  image: CanvasImageSource,
  plan: Plan,
  opts: RenderOptions,
): HTMLCanvasElement {
  const frame = outputFrame(plan.image, opts.maxSide ?? 2400);
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const w = plan.image.widthPx;
  const h = plan.image.heightPx;
  const f = (p: Point) => applyToPoint(frame.matrix, p);
  // Taille des traits et du texte proportionnelle à la sortie (lisible en PDF comme à l'écran).
  const unit = Math.max(1, Math.max(frame.width, frame.height) / 850);

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, frame.width, frame.height);

  // Image filtrée.
  ctx.save();
  setM(ctx, frame.matrix);
  ctx.filter = filterCss(plan.image);
  ctx.drawImage(image, 0, 0, w, h);
  ctx.restore();

  const objects = objectsInDrawOrder(plan).filter((o) => isShown(plan, o));

  // Fragments d'ostéotomie déplacés : zone d'origine masquée, fragment redessiné à sa place.
  for (const o of objects) {
    if (!isOsteotomy(o) || !isMoved(o.transform)) continue;
    let outline: Point[];
    try {
      outline = outlineOf(o, w, h);
    } catch {
      continue;
    }
    ctx.save();
    setM(ctx, frame.matrix);
    polyline(ctx, outline, true);
    ctx.fillStyle = "rgba(10,12,15,0.92)";
    ctx.fill();
    setM(ctx, compose(fragmentMatrix(o.transform), frame.matrix));
    polyline(ctx, outline, true);
    ctx.clip();
    ctx.filter = filterCss(plan.image);
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // Contours des ostéotomies (avant en pointillé, après en trait plein).
  for (const o of objects) {
    if (!isOsteotomy(o)) continue;
    let outline: Point[];
    try {
      outline = outlineOf(o, w, h);
    } catch {
      continue;
    }
    ctx.strokeStyle = OSTEOTOMY_COLOR;
    ctx.lineWidth = 1.5 * unit;
    if (isMoved(o.transform)) {
      ctx.setLineDash([6 * unit, 5 * unit]);
      polyline(ctx, outline.map(f), true);
      ctx.stroke();
      ctx.setLineDash([]);
      const m = compose(fragmentMatrix(o.transform), frame.matrix);
      polyline(
        ctx,
        outline.map((p) => applyToPoint(m, p)),
        true,
      );
      ctx.lineWidth = 2 * unit;
      ctx.stroke();
    } else {
      polyline(ctx, outline.map(f), true);
      ctx.stroke();
    }
  }

  // Mesures et textes.
  for (const o of objects) {
    if (o.type === "implant" || o.type === "osteotomy") continue;
    drawObject(ctx, o, f, frame.scale, unit);
    const at = anchorOf(o);
    if (!at || !o.style.labelVisible) continue;
    const text = o.type === "text" ? o.text : measureText(o, plan.calibration, opts.locale);
    if (text) label(ctx, text, f(at), o.style.color, unit);
  }

  // Implants à l'échelle.
  for (const p of placeImplants(plan, opts.lookup)) {
    const color = p.colliding ? "#FF6B6B" : p.object.style.color;
    const snap = p.object.catalogSnapshot;
    if (p.placed) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5 * unit;
      polyline(ctx, p.placed.outline.map(f), true);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.25;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      for (const hole of p.placed.holes) {
        const c = f(hole);
        ctx.beginPath();
        ctx.arc(c.x, c.y, Math.max(1, hole.r * frame.scale), 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const d of p.placed.details) {
        polyline(ctx, d.map(f));
        ctx.stroke();
      }
      const xs = p.placed.outline.map((q) => f(q));
      const right = xs.reduce((a, q) => (q.x > a.x ? q : a), xs[0] ?? f(p.object.position));
      const top = Math.min(...xs.map((q) => q.y));
      label(
        ctx,
        `${snap.name} — ${snap.sizeLabel}`,
        { x: right.x, y: top + 18 * unit },
        color,
        unit,
      );
    } else {
      const c = f(p.object.position);
      ctx.strokeStyle = color;
      ctx.setLineDash([4 * unit, 4 * unit]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 10 * unit, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      label(ctx, `${snap.name} — ${snap.sizeLabel}`, c, color, unit);
    }
  }
  return canvas;
}

/** Charge une image (URL signée, blob: ou data:) prête à dessiner. */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image_load"));
    img.src = url;
  });
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), type, 0.92),
  );
}
