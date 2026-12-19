"use client";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import { GeometryError, applyToPoint } from "@orthoplan/core";
import {
  ArrowLeft,
  Circle,
  Eye,
  EyeOff,
  Hand,
  Keyboard,
  Maximize,
  Minus,
  MousePointer2,
  PanelRight,
  Pentagon,
  Redo2,
  Ruler,
  Slash,
  Target,
  Triangle,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRepository } from "@/lib/data/repository-context";
import type { RadiographRecord } from "@/lib/domain/case";
import { translateObject, type Handle } from "@/lib/workshop/geometry-handles";
import { canRedo, canUndo } from "@/lib/workshop/history";
import { isMoved, isOsteotomy } from "@/lib/workshop/osteotomy";
import { measureText, measuresOf } from "@/lib/workshop/measurements";
import { ANGLE_LABEL, TPA_LABEL, existingAngleAt, findAngleAt } from "@/lib/workshop/angle-at";
import {
  addObject,
  findObject,
  isEditable,
  patchImage,
  removeObjects,
  replaceObject,
  setCalibration,
} from "@/lib/workshop/plan-ops";
import { editorReducer, initEditor, type EditorAction } from "@/lib/workshop/state";
import {
  ANNOTATION_COLORS,
  CALIBRATION_PRESETS_MM,
  TOOL_SHORTCUTS,
  buildCalibration,
  buildObject,
  pointsNeeded,
  type DrawTool,
  type Tool,
} from "@/lib/workshop/tools";
import { fitToView, imageToScreenMatrix, zoomAt, type Viewport } from "@/lib/workshop/viewport";
import { cn } from "@/lib/utils";
import { SidePanel, type PanelTab } from "./side-panel";
import { useAutosave } from "./use-autosave";
import { WorkshopCanvas } from "./workshop-canvas";
import { caseHref } from "@/lib/routes";

const TOOLS: [Tool, ReactNode][] = [
  ["select", <MousePointer2 key="i" size={18} />],
  ["pan", <Hand key="i" size={18} />],
  ["calibrate", <Target key="i" size={18} />],
  ["distance", <Ruler key="i" size={18} />],
  ["angle3", <Triangle key="i" size={18} />],
  ["angle2Lines", <Slash key="i" size={18} />],
  ["circle", <Circle key="i" size={18} />],
  ["area", <Pentagon key="i" size={18} />],
  ["referenceLine", <Minus key="i" size={18} />],
  ["text", <Type key="i" size={18} />],
];
const SHORTCUT_OF = Object.fromEntries(
  Object.entries(TOOL_SHORTCUTS).map(([k, v]) => [v, k.toUpperCase()]),
);

const floating =
  "rounded-lg border border-border bg-surface/95 shadow-[var(--op-shadow-toolbar)] backdrop-blur";
const tbBtn =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-fg hover:bg-surface-2 disabled:opacity-40 aria-pressed:bg-primary aria-pressed:text-primary-fg";

/** Extension de l'atelier (phase 4 : ostéotomie, assistants). */
export interface WorkshopExtension {
  tools?: [string, ReactNode, string][];
  panelTabs?: (ctx: ExtensionContext) => [string, string, ReactNode][];
  imageOverlays?: (ctx: ExtensionContext) => ReactNode;
  screenOverlays?: (ctx: ExtensionContext) => ReactNode;
  /** Calques gardés dans la vue « sans tracés » (ex. implants). */
  bareOverlays?: (ctx: ExtensionContext) => ReactNode;
  /** Poignées propres à certains objets (null : poignées par défaut). */
  handlesFor?: (o: PlanObject) => Handle[] | null;
  /** Boutons d'action ajoutés à la barre d'outils. */
  actions?: (ctx: ExtensionContext) => ToolbarAction[];
}
export interface ToolbarAction {
  key: string;
  label: string;
  icon: ReactNode;
  pressed: boolean;
  run: () => void;
}
/** Assemble plusieurs extensions (outils, onglets et calques dans l'ordre donné). */
export function combineExtensions(...exts: WorkshopExtension[]): WorkshopExtension {
  return {
    tools: exts.flatMap((e) => e.tools ?? []),
    panelTabs: (ctx) => exts.flatMap((e) => e.panelTabs?.(ctx) ?? []),
    imageOverlays: (ctx) =>
      exts.map((e, i) => <Fragment key={i}>{e.imageOverlays?.(ctx)}</Fragment>),
    screenOverlays: (ctx) =>
      exts.map((e, i) => <Fragment key={i}>{e.screenOverlays?.(ctx)}</Fragment>),
    bareOverlays: (ctx) => exts.map((e, i) => <Fragment key={i}>{e.bareOverlays?.(ctx)}</Fragment>),
    handlesFor: (o) => {
      for (const e of exts) {
        const h = e.handlesFor?.(o);
        if (h) return h;
      }
      return null;
    },
    actions: (ctx) => exts.flatMap((e) => e.actions?.(ctx) ?? []),
  };
}
export interface ExtensionContext {
  plan: Plan;
  dispatch: (a: EditorAction) => void;
  selection: string | null;
  onSelect: (id: string | null) => void;
  activeLayerId: string;
  viewport: Viewport;
  /** Taille de la zone de dessin (px écran). */
  size: { width: number; height: number };
  /** Conversion pixels image → écran. */
  s: (p: Point) => Point;
  /** Demande une saisie de points sur l'image ; null annule la saisie en cours. */
  requestPoints: (req: PickRequest | null) => void;
  /** Saisie en cours, s'il y en a une. */
  pick: PickRequest | null;
  /** Message bref affiché sur le canevas. */
  flash: (msg: string) => void;
}
export interface PickRequest {
  /** Nombre de points ; null = contour libre (≥ 3 points, terminé par Entrée ou double-clic). */
  count: number | null;
  hint: string;
  onDone: (pts: Point[]) => void;
}

export function WorkshopEditor({
  radio,
  initialPlan,
  initialRevision,
  initiallySaved,
  image,
  extension,
}: {
  radio: RadiographRecord;
  initialPlan: Plan;
  initialRevision: number;
  initiallySaved: boolean;
  image: HTMLImageElement;
  extension?: WorkshopExtension;
}) {
  const t = useTranslations("workshop");
  const ta = useTranslations("app");
  const locale = useLocale();
  const repo = useRepository();
  const [state, dispatch] = useReducer(editorReducer, initialPlan, initEditor);
  /** Vue nette demandée (radio et fragments seuls, sans tracés). */
  const [bareWanted, setBareWanted] = useState(false);
  const plan = state.history.present;
  /** Une ostéotomie a été appliquée : la vue nette a un sens (avant, la radio seule suffit). */
  const hasCut = plan.objects.some((o) => isOsteotomy(o) && isMoved(o.transform));
  const bare = bareWanted && hasCut;
  const { status, saveNow } = useAutosave(
    repo,
    plan,
    state.gestureBase === null,
    initialRevision,
    initiallySaved,
  );

  const [tool, setToolRaw] = useState<Tool>("select");
  const [selection, setSelection] = useState<string | null>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const [hover, setHover] = useState<Point | null>(null);
  const [activeLayerId, setActiveLayerId] = useState(initialPlan.layers[0]?.id ?? "");
  const [colorIndex, setColorIndex] = useState(0);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<PanelTab>("objects");
  const [help, setHelp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [calDraft, setCalDraft] = useState<[Point, Point] | null>(null);
  const [textAt, setTextAt] = useState<Point | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [pick, setPick] = useState<PickRequest | null>(null);

  // Taille de la zone de dessin et cadrage initial.
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewportState] = useState<Viewport | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r) setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Cadrage initial, puis à chaque quart de tour (l'orientation change le cadrage). Ajustement
  // pendant le rendu plutôt que dans un effet : pas de rendu en cascade.
  const quarter = Math.abs(Math.round(plan.image.rotationDeg / 90)) % 2;
  // Tant que l'utilisateur n'a ni zoomé ni déplacé la vue, un redimensionnement recadre aussi.
  const [userMoved, setUserMoved] = useState(false);
  const fitKey =
    size.width > 0 ? `${quarter}` + (userMoved ? "" : `:${size.width}x${size.height}`) : null;
  const [fittedFor, setFittedFor] = useState<string | null>(null);
  if (fitKey !== null && fitKey !== fittedFor) {
    setFittedFor(fitKey);
    setViewportState(fitToView(plan.image, size));
  }
  const setViewport = useCallback((fn: (v: Viewport) => Viewport) => {
    setUserMoved(true);
    setViewportState((v) => (v ? fn(v) : v));
  }, []);
  const fit = useCallback(() => {
    setUserMoved(false);
    setViewportState(fitToView(plan.image, size));
  }, [plan.image, size]);

  const setTool = useCallback((next: Tool) => {
    setToolRaw(next);
    setDraft([]);
    setHover(null);
    if (next !== "pick") setPick(null);
  }, []);
  const requestPoints = useCallback((req: PickRequest | null) => {
    setPick(req);
    setToolRaw(req ? "pick" : "select");
    setDraft([]);
    setHover(null);
  }, []);
  const finishPick = useCallback(
    (pts: Point[]) => {
      const req = pick;
      requestPoints(null);
      req?.onDone(pts);
    },
    [pick, requestPoints],
  );

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((m) => (m === msg ? null : m)), 3500);
  }, []);

  const color = ANNOTATION_COLORS[colorIndex % ANNOTATION_COLORS.length] as string;

  const create = useCallback(
    (kind: DrawTool, pts: Point[], text?: string) => {
      try {
        const o = buildObject(kind, pts, {
          id: crypto.randomUUID(),
          layerId: activeLayerId,
          color,
          now: new Date().toISOString(),
          text,
        });
        dispatch({ type: "apply", fn: (p) => addObject(p, o) });
        setSelection(o.id);
        setColorIndex((i) => i + 1);
      } catch (e) {
        if (e instanceof GeometryError) flash(t("degenerate"));
        else throw e;
      }
      setDraft([]);
    },
    [activeLayerId, color, flash, t],
  );

  const onDraftPoint = useCallback(
    (pt: Point) => {
      const pts = [...draft, pt];
      const needed = pointsNeeded(tool);
      if (tool === "text") {
        setTextAt(pt);
        return;
      }
      if (tool === "pick") {
        if (pick?.count != null && pts.length >= pick.count) finishPick(pts);
        else setDraft(pts);
        return;
      }
      if (needed !== null && pts.length >= needed) {
        if (tool === "calibrate") {
          setCalDraft([pts[0] as Point, pts[1] as Point]);
          setDraft([]);
        } else create(tool as DrawTool, pts);
        return;
      }
      setDraft(pts);
    },
    [draft, tool, create, pick, finishPick],
  );

  const finishArea = useCallback(() => {
    if (tool === "area" && draft.length >= 3) create("area", draft);
    if (tool === "pick" && pick?.count === null && draft.length >= 3) finishPick(draft);
  }, [tool, draft, create, pick, finishPick]);

  // Raccourcis clavier.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))
        return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? "redo" : "undo" });
      } else if (mod && k === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      } else if (mod && k === "s") {
        e.preventDefault();
        void saveNow();
      } else if (mod) {
        return;
      } else if (e.key === " ") {
        e.preventDefault();
        setSpaceDown(true);
      } else if (e.key === "Escape") {
        if (draft.length) setDraft([]);
        else if (tool !== "select") setTool("select");
        else setSelection(null);
      } else if (e.key === "Enter") {
        finishArea();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection) {
        e.preventDefault();
        dispatch({ type: "apply", fn: (p) => removeObjects(p, [selection]) });
        setSelection(null);
      } else if (e.key.startsWith("Arrow") && selection) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const d = {
          ArrowLeft: { x: -step, y: 0 },
          ArrowRight: { x: step, y: 0 },
          ArrowUp: { x: 0, y: -step },
          ArrowDown: { x: 0, y: step },
        }[e.key];
        if (d)
          dispatch({
            type: "apply",
            fn: (p) => {
              const o = findObject(p, selection);
              return o && isEditable(p, o) ? replaceObject(p, translateObject(o, d)) : p;
            },
          });
      } else if (k === "0") {
        fit();
      } else if (k === "+" || k === "=") {
        setViewport((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, 1.25));
      } else if (k === "-") {
        setViewport((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, 0.8));
      } else if (k === "i") {
        dispatch({ type: "apply", fn: (p) => patchImage(p, { invert: !p.image.invert }) });
      } else if (e.key === "?") {
        setHelp((h) => !h);
      } else if (TOOL_SHORTCUTS[k]) {
        setTool(TOOL_SHORTCUTS[k] as Tool);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " ") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, [draft.length, tool, selection, finishArea, fit, saveNow, setTool, setViewport, size]);

  const labelFor = useCallback(
    (o: PlanObject) => {
      if (measuresOf(o, plan.calibration).length === 0) return null;
      return measureText(o, plan.calibration, locale);
    },
    [plan.calibration, locale],
  );

  const toScreen = useMemo(
    () => (viewport ? imageToScreenMatrix(viewport, plan.image) : null),
    [viewport, plan.image],
  );

  const onDraftUndo = useCallback(() => setDraft((d) => d.slice(0, -1)), []);

  /** Toucher au croisement de deux lignes : mesure d'angle (TPA si ~ perpendiculaires), D65. */
  const onAngleAt = useCallback(
    (at: Point) => {
      if (!toScreen) return false;
      const hit = findAngleAt(plan, at, (q) => applyToPoint(toScreen, q));
      if (!hit) return false;
      const existing = existingAngleAt(plan, hit);
      if (existing) {
        setSelection(existing.id);
        return true;
      }
      const o: PlanObject = {
        id: crypto.randomUUID(),
        layerId: activeLayerId,
        label: hit.tpa ? TPA_LABEL : ANGLE_LABEL,
        locked: false,
        visible: true,
        style: { color: "#F2C14E", strokeWidth: 2, labelVisible: true },
        createdAt: new Date().toISOString(),
        type: "angle2Lines",
        line1: [hit.plateau[0], hit.plateau[1]],
        line2: [hit.axis[0], hit.axis[1]],
      };
      dispatch({ type: "apply", fn: (p) => addObject(p, o) });
      setSelection(o.id);
      return true;
    },
    [toScreen, plan, activeLayerId, dispatch],
  );
  const ctx: ExtensionContext | null =
    viewport && toScreen
      ? {
          plan,
          dispatch,
          selection,
          onSelect: setSelection,
          activeLayerId,
          viewport,
          size,
          s: (q) => applyToPoint(toScreen, q),
          requestPoints,
          pick,
          flash,
        }
      : null;

  const saveLabel = useMemo(() => {
    if (status === "saved") return repo.mode === "demo" ? t("save.local") : t("save.saved");
    return t(`save.${status}`);
  }, [status, repo.mode, t]);

  return (
    <div className="fixed inset-0 flex flex-col bg-canvas text-fg">
      {/* Barre supérieure */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-2">
        <Link
          href={caseHref(radio.caseId)}
          className={tbBtn}
          aria-label={t("backToCase")}
          title={t("backToCase")}
        >
          <ArrowLeft size={18} />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
          {t("title")} <span className="text-muted">· {radio.fileName}</span>
        </h1>
        <button
          className={tbBtn}
          onClick={() => dispatch({ type: "undo" })}
          disabled={!canUndo(state.history)}
          aria-label={t("undo")}
          title={t("undo")}
        >
          <Undo2 size={18} />
        </button>
        <button
          className={tbBtn}
          onClick={() => dispatch({ type: "redo" })}
          disabled={!canRedo(state.history)}
          aria-label={t("redo")}
          title={t("redo")}
        >
          <Redo2 size={18} />
        </button>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
        <button
          className={cn(tbBtn, "hidden sm:inline-flex")}
          aria-label={t("zoomOut")}
          title={t("zoomOut")}
          onClick={() =>
            setViewport((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, 0.8))
          }
        >
          <ZoomOut size={18} />
        </button>
        <span
          className="tabular hidden w-12 text-center text-xs text-muted sm:block"
          aria-live="polite"
        >
          {viewport ? `${Math.round(viewport.zoom * 100)} %` : ""}
        </span>
        <button
          className={cn(tbBtn, "hidden sm:inline-flex")}
          aria-label={t("zoomIn")}
          title={t("zoomIn")}
          onClick={() =>
            setViewport((v) => zoomAt(v, { x: size.width / 2, y: size.height / 2 }, 1.25))
          }
        >
          <ZoomIn size={18} />
        </button>
        <button className={tbBtn} aria-label={t("fit")} title={t("fit")} onClick={fit}>
          <Maximize size={18} />
        </button>
        <span className="mx-1 hidden h-6 w-px bg-border sm:block" />
        <button
          className={cn(
            "hidden rounded-md px-2 py-1 text-xs sm:block",
            plan.calibration ? "text-success" : "text-warning",
          )}
          onClick={() => setTool("calibrate")}
          title={t("calibration.title")}
        >
          {plan.calibration
            ? t("calibration.value", {
                mmPerPx: new Intl.NumberFormat(locale, { maximumSignificantDigits: 4 }).format(
                  plan.calibration.mmPerPx,
                ),
              })
            : t("calibration.none")}
        </button>
        <span
          className={cn(
            "hidden text-xs md:block",
            status === "error" ? "text-danger" : "text-muted",
          )}
          role="status"
          data-testid="save-status"
        >
          {saveLabel}
        </span>
        <button
          className={tbBtn}
          aria-label={t("shortcuts")}
          title={t("shortcuts")}
          aria-pressed={help}
          onClick={() => setHelp((h) => !h)}
        >
          <Keyboard size={18} />
        </button>
        <button
          className={tbBtn}
          aria-label={t("panel")}
          title={t("panel")}
          aria-pressed={panelOpen}
          onClick={() => setPanelOpen((o) => !o)}
        >
          <PanelRight size={18} />
        </button>
      </header>

      {/* Téléphone : panneau sous l'image (jamais par-dessus, pour que le cadrage et les touchers
          visent la partie visible). Tablette et ordinateur : panneau à droite. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div
          ref={host}
          className="relative min-w-0 flex-1 overflow-hidden"
          data-testid="workshop-canvas"
        >
          {viewport && size.width > 0 && (
            <WorkshopCanvas
              plan={plan}
              image={image}
              size={size}
              viewport={viewport}
              setViewport={setViewport}
              tool={tool}
              spaceDown={spaceDown}
              selection={selection}
              onSelect={setSelection}
              draft={draft}
              onDraftPoint={onDraftPoint}
              onDraftUndo={onDraftUndo}
              onAngleAt={onAngleAt}
              onFinishArea={finishArea}
              hover={hover}
              onHover={setHover}
              dispatch={dispatch}
              labelFor={labelFor}
              imageOverlays={ctx && extension?.imageOverlays?.(ctx)}
              screenOverlays={ctx && extension?.screenOverlays?.(ctx)}
              bareOverlays={bare && ctx ? extension?.bareOverlays?.(ctx) : null}
              handlesFor={extension?.handlesFor}
              bare={bare}
            />
          )}

          {/* Après l'ostéotomie : voir la radio coupée sans tracés ni cercles qui cachent le membre. */}
          {hasCut && (
            <button
              className={cn(
                floating,
                "absolute bottom-10 right-2 z-10 inline-flex h-10 items-center gap-2 px-3 text-sm font-medium text-fg",
                bare && "bg-primary text-primary-fg",
              )}
              aria-pressed={bare}
              onClick={() => setBareWanted((b) => !b)}
              data-testid="bare-view"
            >
              {bare ? <Eye size={18} aria-hidden /> : <EyeOff size={18} aria-hidden />}
              {bare ? t("bareView.show") : t("bareView.hide")}
            </button>
          )}

          {/* Barre d'outils flottante */}
          <nav
            aria-label={t("title")}
            className={cn(
              floating,
              "absolute left-2 right-2 top-2 flex gap-0.5 overflow-x-auto p-1 md:right-auto md:max-h-[calc(100%-1rem)] md:flex-col md:overflow-x-visible md:overflow-y-auto",
            )}
          >
            {TOOLS.map(([k, icon]) => (
              <button
                key={k}
                className={tbBtn}
                aria-pressed={tool === k}
                aria-label={`${t(`tools.${k}`)} (${SHORTCUT_OF[k]})`}
                title={`${t(`tools.${k}`)} (${SHORTCUT_OF[k]})`}
                onClick={() => setTool(k)}
              >
                {icon}
              </button>
            ))}
            {extension?.tools?.map(([k, icon, label]) => (
              <button
                key={k}
                className={tbBtn}
                aria-pressed={tool === k}
                aria-label={label}
                title={label}
                onClick={() => setTool(k as Tool)}
              >
                {icon}
              </button>
            ))}
            {ctx &&
              extension?.actions?.(ctx).map((a) => (
                <button
                  key={a.key}
                  className={tbBtn}
                  aria-pressed={a.pressed}
                  aria-label={a.label}
                  title={a.label}
                  onClick={a.run}
                  data-testid={`action-${a.key}`}
                >
                  {a.icon}
                </button>
              ))}
          </nav>

          {/* Aide contextuelle de l'outil */}
          {tool !== "select" && (
            <p
              className={cn(
                floating,
                "pointer-events-none absolute bottom-10 left-1/2 max-w-[90%] -translate-x-1/2 px-3 py-1.5 text-center text-xs",
              )}
            >
              {tool === "pick"
                ? pick?.hint
                : t.has(`toolHints.${tool}`)
                  ? t(`toolHints.${tool}`)
                  : null}
            </p>
          )}
          {notice && (
            <p
              role="alert"
              className={cn(
                floating,
                "absolute left-1/2 top-16 -translate-x-1/2 px-3 py-1.5 text-sm text-warning md:top-3",
              )}
            >
              {notice}
            </p>
          )}
          <p className="pointer-events-none absolute bottom-1 left-2 right-2 truncate text-[11px] text-muted/80">
            {ta("disclaimer")}
          </p>

          {calDraft && (
            <CalibrationDialog
              pts={calDraft}
              onCancel={() => setCalDraft(null)}
              onApply={(mm) => {
                dispatch({
                  type: "apply",
                  fn: (p) => setCalibration(p, buildCalibration(calDraft[0], calDraft[1], mm)),
                });
                setCalDraft(null);
                setTool("select");
              }}
              onRemove={
                plan.calibration
                  ? () => {
                      dispatch({ type: "apply", fn: (p) => setCalibration(p, null) });
                      setCalDraft(null);
                    }
                  : undefined
              }
            />
          )}
          {textAt && (
            <TextDialog
              onCancel={() => setTextAt(null)}
              onApply={(text) => {
                create("text", [textAt], text);
                setTextAt(null);
              }}
            />
          )}
          {help && (
            <div
              className={cn(floating, "absolute right-2 top-2 max-w-sm space-y-2 p-4 text-sm")}
              role="dialog"
              aria-label={t("help.title")}
            >
              <h2 className="font-medium">{t("help.title")}</h2>
              <p>{t("help.tools")}</p>
              <p>{t("help.edit")}</p>
              <p>{t("help.view")}</p>
              <p>{t("help.save")}</p>
            </div>
          )}
        </div>

        {panelOpen && ctx && (
          <div className="h-[42%] shrink-0 md:h-auto md:w-80">
            <SidePanel
              plan={plan}
              dispatch={dispatch}
              tab={tab}
              onTab={setTab}
              selection={selection}
              onSelect={(id) => {
                setSelection(id);
                if (id) setTool("select");
              }}
              activeLayerId={activeLayerId}
              onActiveLayer={setActiveLayerId}
              extraTabs={extension?.panelTabs?.(ctx)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function Dialog({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-surface p-5 shadow-xl"
      >
        <h2 className="text-base font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function CalibrationDialog({
  pts,
  onApply,
  onCancel,
  onRemove,
}: {
  pts: [Point, Point];
  onApply: (mm: number) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const t = useTranslations("workshop.calibration");
  const ta = useTranslations("actions");
  const locale = useLocale();
  const [value, setValue] = useState("25");
  const [error, setError] = useState(false);
  const px = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  const submit = () => {
    const mm = Number(value.replace(",", "."));
    if (!Number.isFinite(mm) || mm <= 0 || mm > 2000) {
      setError(true);
      return;
    }
    onApply(mm);
  };
  return (
    <Dialog title={t("title")}>
      <p className="text-sm text-muted">
        {t("drawn", { px: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(px) })}
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="block space-y-1 text-sm">
          {t("known")}
          <input
            autoFocus
            inputMode="decimal"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(false);
            }}
            aria-invalid={error}
            className="h-10 w-full rounded-md border border-border bg-surface-2 px-3 aria-[invalid=true]:border-danger"
            data-testid="calibration-mm"
          />
        </label>
        {error && <p className="text-xs text-danger">{t("invalid")}</p>}
        <div className="space-y-1">
          <p className="text-xs text-muted">{t("presets")}</p>
          <div className="flex gap-2">
            {CALIBRATION_PRESETS_MM.map((mm) => (
              <button
                key={mm}
                type="button"
                className="rounded-md border border-border px-2 py-1 text-sm hover:bg-surface-2"
                onClick={() => setValue(String(mm))}
              >
                {mm} mm
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted">{t("help")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {onRemove && (
            <button type="button" className="mr-auto text-sm text-danger" onClick={onRemove}>
              {t("remove")}
            </button>
          )}
          <button
            type="button"
            className="rounded-md px-3 py-2 text-sm hover:bg-surface-2"
            onClick={onCancel}
          >
            {ta("cancel")}
          </button>
          <button
            type="submit"
            className="rounded-md bg-primary px-3 py-2 text-sm text-primary-fg hover:bg-primary-hover"
          >
            {t("apply")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function TextDialog({
  onApply,
  onCancel,
}: {
  onApply: (text: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("workshop");
  const ta = useTranslations("actions");
  const [text, setText] = useState("");
  return (
    <Dialog title={t("textPrompt")}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onApply(text.trim());
        }}
      >
        <input
          autoFocus
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t("textPrompt")}
          className="h-10 w-full rounded-md border border-border bg-surface-2 px-3"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md px-3 py-2 text-sm hover:bg-surface-2"
            onClick={onCancel}
          >
            {ta("cancel")}
          </button>
          <button
            type="submit"
            className="rounded-md bg-primary px-3 py-2 text-sm text-primary-fg hover:bg-primary-hover"
          >
            {ta("confirm")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
