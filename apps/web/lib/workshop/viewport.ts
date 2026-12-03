/**
 * Passage image ↔ écran. Même convention que Konva (x, y, rotation, scaleX, scaleY, offset) :
 *   écran = T(position) · R(rotation) · S(échelle, miroir) · T(-centre de l'image) · image
 * La rotation et le miroir viennent des réglages d'image du plan ; le zoom et la position sont un
 * simple état d'affichage, non enregistré.
 */
import { applyToPoint, compose, invert, type Affine } from "@orthoplan/core";
import type { Point } from "@orthoplan/plan-schema";

export interface Viewport {
  /** Position écran du centre de l'image. */
  x: number;
  y: number;
  zoom: number;
}

export interface Display {
  widthPx: number;
  heightPx: number;
  rotationDeg: number;
  flipHorizontal: boolean;
  flipVertical: boolean;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 40;

export const clampZoom = (z: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Propriétés à passer au groupe Konva qui porte l'image. */
export function konvaProps(v: Viewport, d: Display) {
  return {
    x: v.x,
    y: v.y,
    rotation: d.rotationDeg,
    scaleX: v.zoom * (d.flipHorizontal ? -1 : 1),
    scaleY: v.zoom * (d.flipVertical ? -1 : 1),
    offsetX: d.widthPx / 2,
    offsetY: d.heightPx / 2,
  };
}

/** Matrice image → écran. */
export function imageToScreenMatrix(v: Viewport, d: Display): Affine {
  const rad = (d.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const sx = v.zoom * (d.flipHorizontal ? -1 : 1);
  const sy = v.zoom * (d.flipVertical ? -1 : 1);
  const center: Affine = { a: 1, b: 0, c: 0, d: 1, e: -d.widthPx / 2, f: -d.heightPx / 2 };
  const scale: Affine = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 };
  const rot: Affine = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 };
  const move: Affine = { a: 1, b: 0, c: 0, d: 1, e: v.x, f: v.y };
  return compose(compose(compose(center, scale), rot), move);
}

export function imageToScreen(v: Viewport, d: Display, p: Point): Point {
  return applyToPoint(imageToScreenMatrix(v, d), p);
}

export function screenToImage(v: Viewport, d: Display, p: Point): Point {
  return applyToPoint(invert(imageToScreenMatrix(v, d)), p);
}

/** Cadre l'image entière dans la zone visible, avec une marge. */
export function fitToView(
  d: Display,
  view: { width: number; height: number },
  margin = 24,
): Viewport {
  const quarter = Math.abs(Math.round(d.rotationDeg / 90)) % 2 === 1;
  const w = quarter ? d.heightPx : d.widthPx;
  const h = quarter ? d.widthPx : d.heightPx;
  const zoom = clampZoom(
    Math.min((view.width - 2 * margin) / w, (view.height - 2 * margin) / h) || 1,
  );
  return { x: view.width / 2, y: view.height / 2, zoom };
}

/** Zoom de facteur `factor` en gardant fixe le point écran `at` (molette, pincement). */
export function zoomAt(v: Viewport, at: Point, factor: number): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  const k = zoom / v.zoom;
  return { zoom, x: at.x + (v.x - at.x) * k, y: at.y + (v.y - at.y) * k };
}

export function panBy(v: Viewport, d: Point): Viewport {
  return { ...v, x: v.x + d.x, y: v.y + d.y };
}
