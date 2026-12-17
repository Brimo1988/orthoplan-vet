/**
 * Poignées d'édition des objets du plan : chaque point modifiable a une clé stable
 * (« a », « vertex », « line1.0 », « points.3 », « radius »…).
 * Tout est exprimé en pixels de l'image originale.
 */
import type { PlanObject, Point } from "@orthoplan/plan-schema";
import {
  bladeRingPoint,
  defaultBladeLimit,
  displayedPivot,
  isMoved,
  moveBlade,
  movePivot,
  orientBlade,
  rotateHandlePoint,
  rotationFromHandle,
  setBladeLimitEnd,
  withLimit,
} from "./osteotomy";

export interface Handle {
  key: string;
  point: Point;
}

/** Poignée de rayon d'une coupe en arc : au milieu de l'arc (sens horaire de début à fin). */
export function arcRadiusHandlePoint(cut: {
  center: Point;
  radiusPx: number;
  startDeg: number;
  endDeg: number;
}): Point {
  const sweep = (((cut.endDeg - cut.startDeg) % 360) + 360) % 360;
  const mid = ((cut.startDeg + sweep / 2) * Math.PI) / 180;
  return {
    x: cut.center.x + cut.radiusPx * Math.cos(mid),
    y: cut.center.y + cut.radiusPx * Math.sin(mid),
  };
}

const idx = (key: string, prefix: string): number | null => {
  if (!key.startsWith(prefix)) return null;
  const n = Number(key.slice(prefix.length));
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/** Liste des poignées d'un objet (vide pour un objet sans géométrie éditable ici). */
export function handlesOf(o: PlanObject): Handle[] {
  switch (o.type) {
    case "distance":
    case "referenceLine":
      return [
        { key: "a", point: o.a },
        { key: "b", point: o.b },
      ];
    case "angle3":
      return [
        { key: "a", point: o.a },
        { key: "vertex", point: o.vertex },
        { key: "c", point: o.c },
      ];
    case "angle2Lines":
      return [
        { key: "line1.0", point: o.line1[0] },
        { key: "line1.1", point: o.line1[1] },
        { key: "line2.0", point: o.line2[0] },
        { key: "line2.1", point: o.line2[1] },
      ];
    case "circle":
      return [
        { key: "center", point: o.center },
        { key: "radius", point: { x: o.center.x + o.radiusPx, y: o.center.y } },
      ];
    case "area":
      return o.points.map((p, i) => ({ key: `points.${i}`, point: p }));
    case "text":
      return [{ key: "at", point: o.at }];
    case "osteotomy": {
      // Pivot et poignée de rotation sont affichés sur le fragment DÉPLACÉ ; les points de coupe
      // restent sur l'image d'origine.
      const pivot = [
        { key: "pivot", point: displayedPivot(o.transform) },
        { key: "rotate", point: rotateHandlePoint(o) },
      ];
      const cut = o.cut;
      if (cut.kind === "polygon")
        return [...cut.points.map((p, i) => ({ key: `cut.points.${i}`, point: p })), ...pivot];
      if (cut.kind === "line")
        return [{ key: "cut.a", point: cut.a }, { key: "cut.b", point: cut.b }, ...pivot];
      return [
        { key: "cut.center", point: cut.center },
        { key: "cut.radius", point: arcRadiusHandlePoint(cut) },
        ...pivot,
      ];
    }
    case "implant":
      return [{ key: "position", point: o.position }];
  }
}

/**
 * Poignées d'une lame (ostéotomie en arc), selon l'étape :
 *  - « blade » : déplacer la lame (cercle cyan au centre), l'orienter (anneau cyan), régler son
 *    rayon (point rouge sur l'arc) ;
 *  - « cut » : faire tourner le plateau (anneau cyan qui suit le fragment).
 */
export function bladeHandles(o: PlanObject, phase: "blade" | "cut"): Handle[] {
  if (o.type !== "osteotomy" || o.cut.kind !== "arc") return handlesOf(o);
  if (phase === "cut") return [{ key: "rotate", point: rotateHandlePoint(o) }];
  const limit = o.cut.limit ?? defaultBladeLimit(o.cut);
  return [
    { key: "blade.limitA", point: limit.a },
    { key: "blade.limitB", point: limit.b },
    { key: "blade.move", point: o.cut.center },
    { key: "blade.orient", point: bladeRingPoint(o.cut) },
    { key: "cut.radius", point: arcRadiusHandlePoint(o.cut) },
  ];
}

/** Déplace une poignée. Retourne l'objet inchangé si la clé est inconnue. */
export function setHandle(o: PlanObject, key: string, p: Point): PlanObject {
  switch (o.type) {
    case "distance":
    case "referenceLine":
      if (key === "a") return { ...o, a: p };
      if (key === "b") return { ...o, b: p };
      return o;
    case "angle3":
      if (key === "a" || key === "vertex" || key === "c") return { ...o, [key]: p };
      return o;
    case "angle2Lines": {
      const m = /^line([12])\.([01])$/.exec(key);
      if (!m) return o;
      const lineKey = m[1] === "1" ? "line1" : "line2";
      const line = [...o[lineKey]] as [Point, Point];
      line[Number(m[2])] = p;
      return { ...o, [lineKey]: line };
    }
    case "circle":
      if (key === "center") return { ...o, center: p };
      if (key === "radius") {
        const r = Math.hypot(p.x - o.center.x, p.y - o.center.y);
        return r > 0 ? { ...o, radiusPx: r } : o;
      }
      return o;
    case "area": {
      const i = idx(key, "points.");
      if (i === null || i >= o.points.length) return o;
      const points = o.points.slice();
      points[i] = p;
      return { ...o, points };
    }
    case "text":
      return key === "at" ? { ...o, at: p } : o;
    case "osteotomy": {
      if (key === "pivot") return { ...o, transform: movePivot(o.transform, p) };
      if (key === "rotate") return { ...o, transform: rotationFromHandle(o, p) };
      if (key === "blade.move") return moveBlade(o, p);
      if (key === "blade.orient")
        return o.cut.kind === "arc" ? { ...o, cut: orientBlade(o.cut, p) } : o;
      if (key === "blade.limitA" || key === "blade.limitB")
        return o.cut.kind === "arc"
          ? { ...o, cut: setBladeLimitEnd(o.cut, key === "blade.limitA" ? "a" : "b", p) }
          : o;
      const cut = o.cut;
      if (cut.kind === "polygon") {
        const i = idx(key, "cut.points.");
        if (i === null || i >= cut.points.length) return o;
        const points = cut.points.slice();
        points[i] = p;
        return { ...o, cut: { ...cut, points } };
      }
      if (cut.kind === "line") {
        if (key === "cut.a") return { ...o, cut: { ...cut, a: p } };
        if (key === "cut.b") return { ...o, cut: { ...cut, b: p } };
        return o;
      }
      if (key === "cut.radius") {
        // Rayon de lame : distance du centre de la coupe à la poignée (au moins 2 px).
        const r = Math.hypot(p.x - cut.center.x, p.y - cut.center.y);
        return r >= 2 ? { ...o, cut: withLimit(cut, { ...cut, radiusPx: r }) } : o;
      }
      return key === "cut.center" ? { ...o, cut: { ...cut, center: p } } : o;
    }
    case "implant": {
      if (key === "position") return { ...o, position: p };
      if (key === "rotate") {
        // Le grand axe de l'implant s'oriente vers la poignée (degrés, sens horaire, 0,1°).
        const dx = p.x - o.position.x;
        const dy = p.y - o.position.y;
        if (dx === 0 && dy === 0) return o;
        return { ...o, rotationDeg: Math.round((Math.atan2(dy, dx) * 1800) / Math.PI) / 10 };
      }
      return o;
    }
  }
}

const shift = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });

/**
 * Translation de tout l'objet. Pour une ostéotomie, c'est le FRAGMENT qui se déplace
 * (`transform.translation`) ; le tracé de coupe se modifie par ses poignées.
 */
export function translateObject(o: PlanObject, d: Point): PlanObject {
  switch (o.type) {
    case "distance":
    case "referenceLine":
      return { ...o, a: shift(o.a, d), b: shift(o.b, d) };
    case "angle3":
      return { ...o, a: shift(o.a, d), vertex: shift(o.vertex, d), c: shift(o.c, d) };
    case "angle2Lines":
      return {
        ...o,
        line1: [shift(o.line1[0], d), shift(o.line1[1], d)],
        line2: [shift(o.line2[0], d), shift(o.line2[1], d)],
      };
    case "circle":
      return { ...o, center: shift(o.center, d) };
    case "area":
      return { ...o, points: o.points.map((p) => shift(p, d)) };
    case "text":
      return { ...o, at: shift(o.at, d) };
    case "osteotomy":
      // Lame pas encore tournée : on déplace la lame elle-même (centre et pivot).
      if (o.cut.kind === "arc" && !isMoved(o.transform))
        return moveBlade(o, shift(o.cut.center, d));
      return {
        ...o,
        transform: { ...o.transform, translation: shift(o.transform.translation, d) },
      };
    case "implant":
      return { ...o, position: shift(o.position, d) };
  }
}

/** Boîte englobante (pixels image) des poignées : sert au cadrage et à l'étiquette. */
export function boundsOf(o: PlanObject): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const pts = handlesOf(o).map((h) => h.point);
  if (o.type === "circle") {
    pts.push({ x: o.center.x - o.radiusPx, y: o.center.y - o.radiusPx });
    pts.push({ x: o.center.x + o.radiusPx, y: o.center.y + o.radiusPx });
  }
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}
