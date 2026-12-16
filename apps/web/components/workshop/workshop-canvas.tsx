"use client";
/**
 * Canevas de l'atelier (Konva). Deux couches :
 *  - l'image, transformée (zoom, position, rotation, miroir) et filtrée (luminosité, contraste,
 *    inversion) par le filtre natif du canevas 2D ;
 *  - les annotations, dessinées en coordonnées écran.
 * Entrées : souris, stylet (Apple Pencil) et tactile via Pointer Events. Avec un stylet actif, un
 * doigt déplace la vue au lieu de dessiner (rejet de la paume).
 */
import { filterCss } from "@/lib/workshop/filter";
import { circleFrom3Points, distancePx } from "@orthoplan/core";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import type Konva from "konva";
import type { Context } from "konva/lib/Context";
import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { Circle, Group, Layer, Line, Shape, Stage } from "react-konva";
import { setHandle, translateObject } from "@/lib/workshop/geometry-handles";
import { findObject, isEditable, isShown, objectsInDrawOrder } from "@/lib/workshop/plan-ops";
import type { EditorAction } from "@/lib/workshop/state";
import { syncBladeFromCut } from "@/lib/workshop/wizards";
import { CLOSE_POLYGON_SCREEN_PX, pointsNeeded, type Tool } from "@/lib/workshop/tools";
import {
  imageToScreenMatrix,
  konvaProps,
  panBy,
  screenToImage,
  zoomAt,
  type Viewport,
} from "@/lib/workshop/viewport";
import { applyToPoint } from "@orthoplan/core";
import { Handles, MeasureLabel, ObjectShape } from "./object-shapes";

export interface CanvasProps {
  plan: Plan;
  image: HTMLImageElement;
  size: { width: number; height: number };
  viewport: Viewport;
  setViewport: (fn: (v: Viewport) => Viewport) => void;
  tool: Tool;
  spaceDown: boolean;
  selection: string | null;
  onSelect: (id: string | null) => void;
  draft: readonly Point[];
  onDraftPoint: (p: Point) => void;
  onFinishArea: () => void;
  hover: Point | null;
  onHover: (p: Point | null) => void;
  dispatch: (a: EditorAction) => void;
  labelFor: (o: PlanObject) => string | null;
  /** Couches supplémentaires dans le repère image (fragments d'ostéotomie, implants). */
  imageOverlays?: ReactNode;
  /** Couches supplémentaires dans le repère écran. */
  screenOverlays?: ReactNode;
  /** Masque l'image de base (aperçu « après » d'une ostéotomie, par exemple). */
  renderBaseImage?: boolean;
}

type Gesture =
  | { kind: "pan"; last: Point }
  | { kind: "pinch"; dist: number; mid: Point; start: Viewport }
  | { kind: "move"; id: string; from: Point }
  | { kind: "handle"; id: string; key: string };

export { filterCss };

export function WorkshopCanvas(p: CanvasProps) {
  const { plan, viewport, size, tool } = p;
  const display = plan.image;
  const pointers = useRef(new Map<number, { pos: Point; type: string }>());
  const gesture = useRef<Gesture | null>(null);
  const penSeen = useRef(false);

  const m = useMemo(() => imageToScreenMatrix(viewport, display), [viewport, display]);
  const s = useCallback((q: Point) => applyToPoint(m, q), [m]);
  const toImage = useCallback(
    (q: Point) => screenToImage(viewport, display, q),
    [viewport, display],
  );

  const local = (e: PointerEvent | WheelEvent | MouseEvent, stage: Konva.Stage): Point => {
    const r = stage.container().getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const drawing = tool !== "select" && tool !== "pan";

  function onPointerDown(e: Konva.KonvaEventObject<PointerEvent>) {
    const stage = e.target.getStage();
    if (!stage) return;
    const evt = e.evt;
    const pos = local(evt, stage);
    // Un pointeur « principal » est le premier contact : rien d'autre n'est appuyé. Les doigts
    // d'un toucher précédent dont le « pointerup » s'est perdu (iOS, PWA) sont oubliés, sinon le
    // toucher suivant passerait pour un pincement à deux doigts et ne poserait aucun point.
    if (evt.isPrimary) {
      const lost = gesture.current;
      if (lost?.kind === "move" || lost?.kind === "handle") p.dispatch({ type: "commit" });
      pointers.current.clear();
      gesture.current = null;
    }
    // Capture sur la zone de Konva (`content`) et non sur son conteneur : Konva écoute
    // `content`, et un pointeur capturé par le conteneur ne lui parviendrait plus. Au doigt,
    // les « pointermove » se perdaient : poignées, déplacements et panoramique restaient figés.
    stage.content.setPointerCapture?.(evt.pointerId);
    pointers.current.set(evt.pointerId, { pos, type: evt.pointerType });
    if (evt.pointerType === "pen") penSeen.current = true;

    if (pointers.current.size === 2) {
      // Deux doigts : pincement + déplacement. Un geste d'édition en cours est validé.
      if (gesture.current?.kind === "move" || gesture.current?.kind === "handle")
        p.dispatch({ type: "commit" });
      const [a, b] = [...pointers.current.values()].map((x) => x.pos) as [Point, Point];
      gesture.current = {
        kind: "pinch",
        dist: distancePx(a, b) || 1,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        start: viewport,
      };
      return;
    }
    if (pointers.current.size > 2) return;

    const panOnly =
      evt.button === 1 ||
      tool === "pan" ||
      p.spaceDown ||
      (evt.pointerType === "touch" && penSeen.current);
    if (panOnly) {
      gesture.current = { kind: "pan", last: pos };
      return;
    }
    if (evt.button !== 0 && evt.pointerType === "mouse") return;

    if (drawing) {
      const img = toImage(pos);
      if ((tool === "area" || tool === "pick") && p.draft.length >= 3) {
        const first = p.draft[0] as Point;
        if (distancePx(s(first), pos) <= CLOSE_POLYGON_SCREEN_PX) {
          p.onFinishArea();
          return;
        }
      }
      const last = p.draft[p.draft.length - 1];
      if (last && distancePx(s(last), pos) < 3) return; // double-clic : pas de point en double
      p.onDraftPoint(img);
      return;
    }

    // Outil sélection.
    const attrs = e.target.attrs as { objId?: string; handleKey?: string };
    const id = attrs.objId ?? null;
    if (!id) {
      p.onSelect(null);
      gesture.current = { kind: "pan", last: pos };
      return;
    }
    p.onSelect(id);
    const o = findObject(plan, id);
    if (!o || !isEditable(plan, o)) return;
    gesture.current = attrs.handleKey
      ? { kind: "handle", id, key: attrs.handleKey }
      : { kind: "move", id, from: toImage(pos) };
  }

  function onPointerMove(e: Konva.KonvaEventObject<PointerEvent>) {
    const stage = e.target.getStage();
    if (!stage) return;
    const evt = e.evt;
    const pos = local(evt, stage);
    const ptr = pointers.current.get(evt.pointerId);
    if (ptr) ptr.pos = pos;
    const g = gesture.current;

    if (!g) {
      if (drawing && evt.pointerType !== "touch") p.onHover(toImage(pos));
      return;
    }
    switch (g.kind) {
      case "pinch": {
        const pts = [...pointers.current.values()].map((x) => x.pos);
        if (pts.length < 2) return;
        const [a, b] = pts as [Point, Point];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const factor = (distancePx(a, b) || 1) / g.dist;
        const moved = panBy(g.start, { x: mid.x - g.mid.x, y: mid.y - g.mid.y });
        p.setViewport(() => zoomAt(moved, mid, factor));
        return;
      }
      case "pan": {
        const d = { x: pos.x - g.last.x, y: pos.y - g.last.y };
        g.last = pos;
        p.setViewport((v) => panBy(v, d));
        return;
      }
      case "move": {
        const at = toImage(pos);
        const d = { x: at.x - g.from.x, y: at.y - g.from.y };
        p.dispatch({
          type: "preview",
          fn: (base) => {
            const o = findObject(base, g.id);
            return o ? replaceIn(base, translateObject(o, d)) : base;
          },
        });
        return;
      }
      case "handle": {
        const at = toImage(pos);
        p.dispatch({
          type: "preview",
          fn: (base) => {
            const o = findObject(base, g.id);
            if (!o) return base;
            const next = replaceIn(base, setHandle(o, g.key, at));
            // Rayon de lame : l'assistant TPLO/CBLO qui pilote la coupe suit la poignée.
            return g.key === "cut.radius" ? syncBladeFromCut(next, g.id) : next;
          },
        });
        return;
      }
    }
  }

  function onPointerUp(e: Konva.KonvaEventObject<PointerEvent>) {
    pointers.current.delete(e.evt.pointerId);
    const g = gesture.current;
    if (g?.kind === "move" || g?.kind === "handle") p.dispatch({ type: "commit" });
    if (pointers.current.size === 0) gesture.current = null;
    else if (g?.kind === "pinch") {
      const rest = [...pointers.current.values()][0];
      gesture.current = rest ? { kind: "pan", last: rest.pos } : null;
    }
  }

  function onWheel(e: Konva.KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    if (!stage) return;
    const at = local(e.evt, stage);
    // deltaMode 1 = lignes (Firefox) : ramené en pixels.
    const dy = e.evt.deltaMode === 1 ? e.evt.deltaY * 16 : e.evt.deltaY;
    const factor = Math.exp(-dy * (e.evt.ctrlKey ? 0.01 : 0.0015));
    p.setViewport((v) => zoomAt(v, at, factor));
  }

  const visible = objectsInDrawOrder(plan).filter((o) => isShown(plan, o));
  const selected = p.selection ? findObject(plan, p.selection) : undefined;
  const cursor = tool === "pan" || p.spaceDown ? "grab" : drawing ? "crosshair" : "default";

  return (
    <Stage
      width={size.width}
      height={size.height}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => p.onHover(null)}
      onDblClick={() => (tool === "area" || tool === "pick") && p.onFinishArea()}
      onDblTap={() => (tool === "area" || tool === "pick") && p.onFinishArea()}
      onWheel={onWheel}
      style={{ touchAction: "none", cursor }}
    >
      <Layer listening={false}>
        <Group {...konvaProps(viewport, display)}>
          {p.renderBaseImage !== false && (
            <Shape
              width={display.widthPx}
              height={display.heightPx}
              sceneFunc={(ctx: Context) => {
                const c = ctx._context;
                c.save();
                c.filter = filterCss(display);
                c.imageSmoothingEnabled = viewport.zoom < 2;
                c.drawImage(p.image, 0, 0, display.widthPx, display.heightPx);
                c.restore();
              }}
            />
          )}
          {p.imageOverlays}
        </Group>
      </Layer>
      <Layer>
        {plan.calibration && tool === "calibrate" && (
          <>
            <Line
              points={[s(plan.calibration.a), s(plan.calibration.b)].flatMap((q) => [q.x, q.y])}
              stroke="#FFFFFF"
              strokeWidth={1.5}
              dash={[4, 4]}
              listening={false}
            />
            <MeasureLabel
              at={s(plan.calibration.b)}
              text={`${plan.calibration.knownLengthMm} mm`}
              color="#FFFFFF"
            />
          </>
        )}
        {visible.map((o) => (
          <ObjectShape
            key={o.id}
            o={o}
            s={s}
            zoom={viewport.zoom}
            selected={o.id === p.selection}
            label={p.labelFor(o)}
          />
        ))}
        {p.screenOverlays}
        {tool === "select" && selected && isShown(plan, selected) && isEditable(plan, selected) && (
          <Handles o={selected} s={s} />
        )}
        <DraftPreview tool={tool} draft={p.draft} hover={p.hover} s={s} zoom={viewport.zoom} />
      </Layer>
    </Stage>
  );
}

function replaceIn(plan: Plan, next: PlanObject): Plan {
  return { ...plan, objects: plan.objects.map((o) => (o.id === next.id ? next : o)) };
}

/** Tracé en cours : points posés + élastique jusqu'au curseur. */
function DraftPreview({
  tool,
  draft,
  hover,
  s,
  zoom,
}: {
  tool: Tool;
  draft: readonly Point[];
  hover: Point | null;
  s: (p: Point) => Point;
  zoom: number;
}) {
  if (draft.length === 0) return null;
  const pts = hover ? [...draft, hover] : [...draft];
  const sp = pts.map(s);
  const color = tool === "calibrate" ? "#FFFFFF" : "#2EC4D6";
  let preview: ReactNode = null;
  const needed = pointsNeeded(tool);
  if (tool === "circle" && pts.length === 3) {
    let c: ReturnType<typeof circleFrom3Points> | null;
    try {
      c = circleFrom3Points(pts[0]!, pts[1]!, pts[2]!);
    } catch {
      c = null; // points alignés : pas d'aperçu
    }
    if (c) {
      const cs = s(c.center);
      preview = (
        <Circle
          x={cs.x}
          y={cs.y}
          radius={c.radiusPx * zoom}
          stroke={color}
          strokeWidth={1}
          dash={[6, 4]}
          listening={false}
        />
      );
    }
  } else if (tool === "angle2Lines") {
    preview = (
      <>
        <Line
          points={sp.slice(0, 2).flatMap((q) => [q.x, q.y])}
          stroke={color}
          strokeWidth={1.5}
          listening={false}
        />
        {sp.length > 2 && (
          <Line
            points={sp.slice(2, 4).flatMap((q) => [q.x, q.y])}
            stroke={color}
            strokeWidth={1.5}
            listening={false}
          />
        )}
      </>
    );
  } else if (tool !== "circle" && (needed === null || needed > 1)) {
    preview = (
      <Line
        points={sp.flatMap((q) => [q.x, q.y])}
        stroke={color}
        strokeWidth={1.5}
        dash={tool === "calibrate" ? [4, 4] : undefined}
        closed={tool === "area" && sp.length > 2}
        fill={tool === "area" ? "rgba(46,196,214,0.12)" : undefined}
        listening={false}
      />
    );
  }
  return (
    <>
      {preview}
      {draft.map((q, i) => {
        const c = s(q);
        return (
          <Circle
            key={i}
            x={c.x}
            y={c.y}
            radius={i === 0 && tool === "area" ? 6 : 4}
            fill={color}
            stroke="#0A0C0F"
            strokeWidth={1}
            listening={false}
          />
        );
      })}
    </>
  );
}
