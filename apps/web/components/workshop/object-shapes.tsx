"use client";
/**
 * Dessin des objets du plan dans le repère ÉCRAN (épaisseurs et textes constants quel que soit le
 * zoom, jamais en miroir). Les points sont convertis par `toScreen`.
 */
import type { Context } from "konva/lib/Context";
import { Circle, Group, Label, Line, Rect, Shape, Tag, Text } from "react-konva";
import type { PlanObject, Point } from "@orthoplan/plan-schema";
import { handlesOf, type Handle } from "@/lib/workshop/geometry-handles";
import { isTpa, tpaGeometry } from "@/lib/workshop/angle-at";
import { lineIntersection } from "@orthoplan/core";

export const HANDLE_SIZE = 10;
// Zone de saisie élargie autour des poignées : un doigt (≈ 40 px) doit pouvoir les attraper.
const HIT = 30;
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

const flat = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y]);

export function MeasureLabel({ at, text, color }: { at: Point; text: string; color: string }) {
  return (
    <Label x={at.x} y={at.y} listening={false}>
      <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
      <Text text={text} fill={color} fontSize={13} fontFamily={FONT} padding={4} />
    </Label>
  );
}

/** Arc d'angle au sommet `v`, du rayon vers `a` au rayon vers `c` (le plus court). */
function AngleArc({
  v,
  a,
  c,
  color,
  r = 26,
}: {
  v: Point;
  a: Point;
  c: Point;
  color: string;
  r?: number;
}) {
  return (
    <Shape
      listening={false}
      stroke={color}
      strokeWidth={1.5}
      sceneFunc={(ctx: Context, shape) => {
        const a1 = Math.atan2(a.y - v.y, a.x - v.x);
        const a2 = Math.atan2(c.y - v.y, c.x - v.x);
        let d = a2 - a1;
        while (d <= -Math.PI) d += 2 * Math.PI;
        while (d > Math.PI) d -= 2 * Math.PI;
        ctx.beginPath();
        ctx.arc(v.x, v.y, r, a1, a1 + d, d < 0);
        ctx.strokeShape(shape);
      }}
    />
  );
}

export function labelAnchor(o: PlanObject, s: (p: Point) => Point): Point {
  switch (o.type) {
    case "distance":
    case "referenceLine": {
      const a = s(o.a);
      const b = s(o.b);
      return { x: (a.x + b.x) / 2 + 8, y: (a.y + b.y) / 2 + 8 };
    }
    case "angle3": {
      const v = s(o.vertex);
      return { x: v.x + 14, y: v.y + 14 };
    }
    case "angle2Lines": {
      const g = angleGeometry(o, s);
      if (g) {
        // Près de l'arc, du côté de sa bissectrice.
        const b = { x: g.u.x + g.w.x, y: g.u.y + g.w.y };
        const n = Math.hypot(b.x, b.y) || 1;
        const d = ANGLE_ARC_PX + 10;
        const at = { x: g.vertex.x + (b.x / n) * d, y: g.vertex.y + (b.y / n) * d };
        // L'étiquette s'étend vers la droite et le bas depuis son coin : décalée si elle partirait
        // vers la gauche ou le haut, pour ne pas recouvrir l'arc.
        return { x: b.x < 0 ? at.x - 70 : at.x, y: b.y < 0 ? at.y - 22 : at.y };
      }
      const p = [...o.line1, ...o.line2].map(s);
      return {
        x: p.reduce((m, q) => m + q.x, 0) / 4 + 8,
        y: p.reduce((m, q) => m + q.y, 0) / 4 + 8,
      };
    }
    case "circle": {
      const c = s(o.center);
      return { x: c.x + 8, y: c.y + 8 };
    }
    case "area": {
      const p = o.points.map(s);
      return {
        x: p.reduce((m, q) => m + q.x, 0) / p.length,
        y: p.reduce((m, q) => m + q.y, 0) / p.length,
      };
    }
    case "text":
      return s(o.at);
    case "osteotomy":
      return s(o.transform.pivot);
    case "implant":
      return s(o.position);
  }
}

/** Rayon écran de l'arc d'un angle entre deux droites. */
const ANGLE_ARC_PX = 34;

/**
 * Sommet et directions (écran) de l'arc d'un angle entre deux droites : pour un TPA, de la
 * perpendiculaire à l'axe (u) vers le plateau (w) ; sinon entre les deux droites, angle aigu.
 * `null` si les droites sont parallèles.
 */
function angleGeometry(
  o: Extract<PlanObject, { type: "angle2Lines" }>,
  s: (p: Point) => Point,
): { vertex: Point; u: Point; w: Point; tpa: boolean } | null {
  const l1 = [s(o.line1[0]), s(o.line1[1])] as const;
  const l2 = [s(o.line2[0]), s(o.line2[1])] as const;
  if (isTpa(o)) {
    const g = tpaGeometry(l1, l2);
    return g ? { vertex: g.vertex, u: g.perp, w: g.plat, tpa: true } : null;
  }
  let x;
  try {
    x = lineIntersection(l1, l2);
  } catch {
    return null;
  }
  if (!x) return null;
  const dir = (l: readonly [Point, Point]) => {
    const far =
      Math.hypot(l[0].x - x.point.x, l[0].y - x.point.y) >
      Math.hypot(l[1].x - x.point.x, l[1].y - x.point.y)
        ? l[0]
        : l[1];
    const v = { x: far.x - x.point.x, y: far.y - x.point.y };
    const n = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / n, y: v.y / n };
  };
  const u = dir(l1);
  let w = dir(l2);
  // Angle aigu : on retourne la seconde direction si l'angle dépasse 90°.
  if (u.x * w.x + u.y * w.y < 0) w = { x: -w.x, y: -w.y };
  return { vertex: x.point, u, w, tpa: false };
}

interface ShapeProps {
  o: PlanObject;
  s: (p: Point) => Point;
  zoom: number;
  selected: boolean;
  label: string | null;
  /**
   * Angle mesuré au croisement de deux lignes déjà tracées (D65) : ses droites, confondues avec
   * ces lignes, ne sont pas redessinées par-dessus.
   */
  hideLines?: boolean;
}

/** Forme d'un objet de mesure. Les ostéotomies et implants ont leur propre rendu. */
export function ObjectShape({ o, s, zoom, selected, label, hideLines }: ShapeProps) {
  const color = o.style.color;
  const sw = o.style.strokeWidth + (selected ? 1 : 0);
  const common = {
    stroke: color,
    strokeWidth: sw,
    hitStrokeWidth: HIT,
    objId: o.id,
    shadowColor: "#000",
    shadowBlur: selected ? 6 : 2,
    shadowOpacity: 0.8,
    lineCap: "round" as const,
    lineJoin: "round" as const,
  };
  let body: React.ReactNode;
  switch (o.type) {
    case "distance": {
      const a = s(o.a);
      const b = s(o.b);
      // Petites barres d'extrémité perpendiculaires.
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const n = { x: (-(b.y - a.y) / len) * 6, y: ((b.x - a.x) / len) * 6 };
      body = (
        <>
          <Line points={flat([a, b])} {...common} />
          <Line
            points={flat([
              { x: a.x - n.x, y: a.y - n.y },
              { x: a.x + n.x, y: a.y + n.y },
            ])}
            {...common}
          />
          <Line
            points={flat([
              { x: b.x - n.x, y: b.y - n.y },
              { x: b.x + n.x, y: b.y + n.y },
            ])}
            {...common}
          />
        </>
      );
      break;
    }
    case "referenceLine":
      body = <Line points={flat([s(o.a), s(o.b)])} {...common} dash={[10, 6]} />;
      break;
    case "angle3":
      body = (
        <>
          <Line points={flat([s(o.a), s(o.vertex), s(o.c)])} {...common} />
          <AngleArc v={s(o.vertex)} a={s(o.a)} c={s(o.c)} color={color} />
        </>
      );
      break;
    case "angle2Lines": {
      const g = angleGeometry(o, s);
      const arcEnd = (v: Point, r: number) => ({
        x: (g?.vertex.x ?? 0) + v.x * r,
        y: (g?.vertex.y ?? 0) + v.y * r,
      });
      const perpLen = g?.tpa
        ? Math.max(
            70,
            0.6 * Math.hypot(s(o.line1[1]).x - s(o.line1[0]).x, s(o.line1[1]).y - s(o.line1[0]).y),
          )
        : 0;
      body = (
        <>
          {!hideLines && <Line points={flat(o.line1.map(s))} {...common} />}
          {!hideLines && <Line points={flat(o.line2.map(s))} {...common} />}
          {g?.tpa && (
            // Perpendiculaire à l'axe au point de croisement : le TPA se mesure depuis elle.
            <Line
              points={flat([arcEnd(g.u, -perpLen * 0.35), arcEnd(g.u, perpLen)])}
              {...common}
              strokeWidth={Math.max(1, sw - 0.5)}
              dash={[8, 5]}
            />
          )}
          {g && (
            <AngleArc
              v={g.vertex}
              a={arcEnd(g.u, 10)}
              c={arcEnd(g.w, 10)}
              color={color}
              r={ANGLE_ARC_PX}
            />
          )}
          {g && (
            // Zone de saisie au sommet : toucher l'angle le sélectionne.
            <Circle
              x={g.vertex.x}
              y={g.vertex.y}
              radius={ANGLE_ARC_PX}
              objId={o.id}
              fill="rgba(0,0,0,0.001)"
            />
          )}
        </>
      );
      break;
    }
    case "circle": {
      const c = s(o.center);
      body = (
        <>
          <Circle x={c.x} y={c.y} radius={o.radiusPx * zoom} {...common} />
          <Circle x={c.x} y={c.y} radius={2} fill={color} listening={false} />
        </>
      );
      break;
    }
    case "area":
      body = <Line points={flat(o.points.map(s))} closed fill={`${color}22`} {...common} />;
      break;
    case "text": {
      const p = s(o.at);
      body = (
        <Label x={p.x} y={p.y} objId={o.id}>
          <Tag
            fill="rgba(10,12,15,0.78)"
            cornerRadius={3}
            stroke={selected ? color : undefined}
            objId={o.id}
          />
          <Text
            text={o.text || "…"}
            fill={color}
            fontSize={15}
            fontFamily={FONT}
            padding={5}
            objId={o.id}
          />
        </Label>
      );
      break;
    }
    default:
      return null;
  }
  const showLabel = label && o.style.labelVisible && o.type !== "text";
  return (
    <Group>
      {body}
      {showLabel ? <MeasureLabel at={labelAnchor(o, s)} text={label} color={color} /> : null}
    </Group>
  );
}

export const BLADE_RED = "#E5484D";
/** Bleu clair du cercle de lame et de ses poignées (D64). */
export const BLADE_CYAN = "#4FD8F0";
/** Le cercle de lame bleu est un peu plus grand que le trait de coupe rouge. */
export const BLADE_GUIDE_RATIO = 1.06;
/** Rayon écran de l'anneau d'orientation / de rotation. */
export const BLADE_RING_PX = 11;
/** Interligne fémoro-tibial qui borne le fragment TPLO. */
export const LIMIT_YELLOW = "#F5D547";

/** Poignées d'un objet sélectionné et modifiable (carrées ; rondes pour la lame). */
export function Handles({
  o,
  s,
  handles = handlesOf(o),
}: {
  o: PlanObject;
  s: (p: Point) => Point;
  handles?: Handle[];
}) {
  const blade = o.type === "osteotomy" && o.cut.kind === "arc";
  return (
    <>
      {handles.map((h) => {
        const p = s(h.point);
        const common = { x: p.x, y: p.y, objId: o.id, handleKey: h.key };
        if (h.key === "blade.move")
          // Cercle cyan au centre de la lame : on la saisit pour la déplacer.
          return (
            <Circle
              key={h.key}
              {...common}
              radius={9}
              fill="rgba(79,216,240,0.10)"
              stroke={BLADE_CYAN}
              strokeWidth={1.5}
              hitStrokeWidth={HIT + 16}
            />
          );
        if (h.key === "blade.orient" || (blade && h.key === "rotate"))
          // Anneau cyan au bout de la tige : orienter la lame, puis faire tourner le plateau.
          return (
            <Circle
              key={h.key}
              {...common}
              radius={BLADE_RING_PX}
              fill="rgba(10,12,15,0.25)"
              stroke={BLADE_CYAN}
              strokeWidth={1.75}
              hitStrokeWidth={HIT + 8}
            />
          );
        if (h.key === "blade.limitA" || h.key === "blade.limitB")
          // Extrémités de l'interligne : losange jaune, à poser sur l'articulation.
          return (
            <Rect
              key={h.key}
              {...common}
              width={13}
              height={13}
              offsetX={6.5}
              offsetY={6.5}
              rotation={45}
              fill={LIMIT_YELLOW}
              stroke="#0A0C0F"
              strokeWidth={1.5}
              hitStrokeWidth={HIT + 8}
            />
          );
        if (h.key === "cut.radius")
          // Poignée de rayon de lame : ronde, sur l'arc, plus grosse que les autres.
          return (
            <Circle
              key={h.key}
              {...common}
              radius={blade ? 6 : 8}
              fill={blade ? BLADE_RED : "#F2A541"}
              stroke="#FFFFFF"
              strokeWidth={blade ? 1.5 : 2}
              hitStrokeWidth={HIT + 8}
            />
          );
        return (
          <Rect
            key={h.key}
            {...common}
            x={p.x - HANDLE_SIZE / 2}
            y={p.y - HANDLE_SIZE / 2}
            width={HANDLE_SIZE}
            height={HANDLE_SIZE}
            fill="#0A0C0F"
            stroke="#FFFFFF"
            strokeWidth={1.5}
            hitStrokeWidth={HIT}
          />
        );
      })}
    </>
  );
}
