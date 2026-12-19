"use client";
/**
 * Phase 4 — ostéotomie virtuelle et assistants chirurgicaux, branchés sur l'atelier par son
 * mécanisme d'extension :
 *  - repère image : fragments découpés dans la radiographie et redessinés à leur nouvelle place ;
 *  - repère écran : contours, pivot, étiquette (rotation, translation), tracés des assistants ;
 *  - panneau « Planification » : coupes, réglages numériques, comparaison avant/après, assistants.
 */
import { GeometryError } from "@orthoplan/core";
import { arcSweepDeg } from "@orthoplan/core";
import type { Plan, PlanObject, Point } from "@orthoplan/plan-schema";
import type { Context } from "konva/lib/Context";
import {
  Check,
  CircleDashed,
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  Scissors,
  Target,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Circle, Group, Label, Line, Shape, Tag, Text } from "react-konva";
import { isShown, findObject, addObject, replaceObject } from "@/lib/workshop/plan-ops";
import { bladeHandles } from "@/lib/workshop/geometry-handles";
import {
  BLADE_SWEEP_RANGE,
  arcCutFrom3Points,
  bladeRingPoint,
  bladeTravelPx,
  buildOsteotomy,
  defaultBladeLimit,
  displayedPivot,
  isMoved,
  isOsteotomy,
  moveBlade,
  movedOutlineOf,
  outlineOf,
  rotateHandlePoint,
  setBladeSweep,
  tploBladeCut,
  withLimit,
  type Osteotomy,
} from "@/lib/workshop/osteotomy";
import { screenToImage } from "@/lib/workshop/viewport";
import {
  WIZARDS,
  WIZARD_KINDS,
  BLADE_PRESETS_MM,
  BLADE_RANGE_MM,
  computeWizard,
  setBladeRadius,
  syncBladeFromCut,
  arcRadiusPx,
  maxBladeRadiusPx,
  bladeTpaPlan,
  bladeTpaAfter,
  tploBladeMm,
  tploLandmarks,
  placeTploCenter,
  readWizard,
  writeWizard,
  type ApplyContext,
  type WizardKind,
  type WizardRow,
} from "@/lib/workshop/wizards";
import { cn } from "@/lib/utils";
import {
  BLADE_CYAN,
  BLADE_GUIDE_RATIO,
  BLADE_RED,
  BLADE_RING_PX,
  LIMIT_YELLOW,
} from "./object-shapes";
import { filterCss } from "./workshop-canvas";
import type { ExtensionContext, WorkshopExtension } from "./workshop-editor";

interface PlanningUi {
  /** Position du curseur avant/après (0–1 de la largeur), ou null : comparaison désactivée. */
  compare: number | null;
  /** Fragment « recollé » : on ne noircit plus la zone d'origine. */
  hideGap: boolean;
  wizard: WizardKind | null;
  /** Lames passées à l'étape « coupe » (l'anneau cyan fait alors tourner le plateau). */
  cutting: string[];
}

type Setter = (fn: (u: PlanningUi) => PlanningUi) => void;

/** Étape d'une lame : « blade » (placer, orienter, dimensionner) ou « cut » (tourner). */
function bladePhase(o: Osteotomy, ui: PlanningUi): "blade" | "cut" {
  return isMoved(o.transform) || ui.cutting.includes(o.id) ? "cut" : "blade";
}

type Blade = Osteotomy & { cut: Extract<Osteotomy["cut"], { kind: "arc" }> };
const isBlade = (o: PlanObject | undefined): o is Blade => isOsteotomy(o) && o.cut.kind === "arc";

const flat = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y]);
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const WIZARD_COLOR = "#B794F6";

/** Calques cibles des objets créés (ordre par défaut : mesures, ostéotomie, implants). */
function layersFor(plan: Plan, fallback: string) {
  const byOrder = [...plan.layers].sort((a, b) => a.order - b.order);
  return {
    osteotomyLayerId: byOrder[1]?.id ?? fallback,
    implantLayerId: byOrder[2]?.id ?? fallback,
  };
}

function applyCtx(plan: Plan, activeLayerId: string): ApplyContext {
  return {
    newId: () => crypto.randomUUID(),
    now: new Date().toISOString(),
    ...layersFor(plan, activeLayerId),
  };
}

export function usePlanningExtension(image: HTMLImageElement): WorkshopExtension {
  const t = useTranslations("planning");
  const [ui, setUi] = useState<PlanningUi>({
    compare: null,
    hideGap: false,
    wizard: null,
    cutting: [],
  });
  return useMemo<WorkshopExtension>(
    () => ({
      panelTabs: (ctx) => [
        ["planning", t("tab"), <PlanningPanel key="p" ctx={ctx} ui={ui} setUi={setUi} />],
      ],
      imageOverlays: (ctx) => <FragmentImages ctx={ctx} image={image} ui={ui} />,
      screenOverlays: (ctx) => <ScreenOverlays ctx={ctx} ui={ui} />,
      handlesFor: (o) => (isBlade(o) ? bladeHandles(o, bladePhase(o, ui)) : null),
      actions: (ctx) => [
        {
          key: "blade",
          label: t("saw.place"),
          icon: <CircleDashed size={18} />,
          pressed: ctx.pick?.hint === t("saw.hint"),
          run: () => startBlade(ctx, t, setUi),
        },
      ],
    }),
    [image, ui, t],
  );
}

/* ------------------------------------------------------------------ repère image */

function shownOsteotomies(plan: Plan): Osteotomy[] {
  return plan.objects.filter(isOsteotomy).filter((o) => isShown(plan, o));
}

function FragmentImages({
  ctx,
  image,
  ui,
}: {
  ctx: ExtensionContext;
  image: HTMLImageElement;
  ui: PlanningUi;
}) {
  const { plan, viewport, size } = ctx;
  const w = plan.image.widthPx;
  const h = plan.image.heightPx;
  const moved = shownOsteotomies(plan).filter((o) => isMoved(o.transform));
  if (moved.length === 0) return null;
  // Comparaison : la partie gauche de l'écran montre l'avant, la droite l'après.
  let clip: Point[] | null = null;
  if (ui.compare !== null) {
    const x = ui.compare * size.width;
    clip = [
      { x, y: 0 },
      { x: size.width, y: 0 },
      { x: size.width, y: size.height },
      { x, y: size.height },
    ].map((q) => screenToImage(viewport, plan.image, q));
  }
  const path = (pts: Point[]) => (c: Context) => {
    c.beginPath();
    pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
    c.closePath();
  };
  return (
    <Group clipFunc={clip ? path(clip) : undefined} listening={false}>
      {moved.map((o) => {
        let outline: Point[];
        try {
          outline = outlineOf(o, w, h);
        } catch {
          return null;
        }
        const { pivot, translation, rotationDeg } = o.transform;
        return (
          <Fragment key={o.id}>
            {!ui.hideGap && <Line points={flat(outline)} closed fill="#000000" />}
            <Group
              x={pivot.x + translation.x}
              y={pivot.y + translation.y}
              offsetX={pivot.x}
              offsetY={pivot.y}
              rotation={rotationDeg}
              clipFunc={path(outline)}
            >
              <Shape
                sceneFunc={(kctx: Context) => {
                  const c = kctx._context;
                  c.save();
                  c.filter = filterCss(plan.image);
                  c.drawImage(image, 0, 0, w, h);
                  c.restore();
                }}
              />
            </Group>
          </Fragment>
        );
      })}
    </Group>
  );
}

/* ------------------------------------------------------------------ repère écran */

function ScreenOverlays({ ctx, ui }: { ctx: ExtensionContext; ui: PlanningUi }) {
  const locale = useLocale();
  const { plan, s } = ctx;
  const w = plan.image.widthPx;
  const h = plan.image.heightPx;
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <>
      {shownOsteotomies(plan).map((o) => {
        if (isBlade(o))
          return (
            <BladeOverlay
              key={o.id}
              o={o}
              ctx={ctx}
              phase={bladePhase(o, ui)}
              selected={o.id === ctx.selection}
            />
          );
        let outline: Point[];
        let movedOutline: Point[];
        try {
          outline = outlineOf(o, w, h).map(s);
          movedOutline = movedOutlineOf(o, w, h).map(s);
        } catch {
          return null;
        }
        const selected = o.id === ctx.selection;
        const pv = s(displayedPivot(o.transform));
        const tr = Math.hypot(o.transform.translation.x, o.transform.translation.y);
        const trText = plan.calibration
          ? `${nf.format(tr * plan.calibration.mmPerPx)} mm`
          : `${nf.format(tr)} px`;
        return (
          <Group key={o.id}>
            {isMoved(o.transform) && (
              <Line
                points={flat(outline)}
                closed
                stroke={o.style.color}
                strokeWidth={1}
                dash={[6, 5]}
                opacity={0.7}
                listening={false}
              />
            )}
            <Line
              points={flat(movedOutline)}
              closed
              stroke={o.style.color}
              strokeWidth={o.style.strokeWidth + (selected ? 1 : 0)}
              fill="rgba(242,165,65,0.04)"
              hitStrokeWidth={14}
              shadowColor="#000"
              shadowBlur={selected ? 6 : 2}
              shadowOpacity={0.8}
              objId={o.id}
            />
            <Line
              points={[pv.x - 7, pv.y, pv.x + 7, pv.y]}
              stroke={o.style.color}
              strokeWidth={1.5}
              listening={false}
            />
            <Line
              points={[pv.x, pv.y - 7, pv.x, pv.y + 7]}
              stroke={o.style.color}
              strokeWidth={1.5}
              listening={false}
            />
            {o.style.labelVisible && (
              <Label x={pv.x + 10} y={pv.y + 10} listening={false}>
                <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
                <Text
                  text={`${o.label ? `${o.label} · ` : ""}↻ ${nf.format(o.transform.rotationDeg)}° · ↔ ${trText}`}
                  fill={o.style.color}
                  fontSize={13}
                  fontFamily={FONT}
                  padding={4}
                />
              </Label>
            )}
          </Group>
        );
      })}
      {ui.wizard && <WizardOverlay plan={plan} kind={ui.wizard} s={s} />}
      {ui.compare !== null && (
        <Line
          points={[ui.compare * ctx.size.width, 0, ui.compare * ctx.size.width, ctx.size.height]}
          stroke="#FFFFFF"
          strokeWidth={1.5}
          dash={[6, 4]}
          listening={false}
        />
      )}
    </>
  );
}

/** Points d'un arc de cercle (pixels image), échantillonné tous les ~3°. */
function arcPoints(c: Point, r: number, fromDeg: number, sweepDeg: number): Point[] {
  const n = Math.max(2, Math.ceil(sweepDeg / 3));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((fromDeg + (sweepDeg * i) / n) * Math.PI) / 180;
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  });
}

/**
 * Lame (scie circulaire) dessinée comme dans un planificateur : trait de coupe rouge fin (cercle
 * complet), cercle de lame bleu clair fin juste à l'extérieur, fine tige bleu clair du centre vers
 * la poignée d'orientation / de rotation. Après « Commencer la coupe », seul le fragment tourne :
 * la zone qu'il libère est noircie (repère image), sans contour supplémentaire (D64).
 */
function BladeOverlay({
  o,
  ctx,
  phase,
  selected,
}: {
  o: Osteotomy;
  ctx: ExtensionContext;
  phase: "blade" | "cut";
  selected: boolean;
}) {
  const t = useTranslations("planning");
  const locale = useLocale();
  if (o.cut.kind !== "arc") return null;
  const { plan, s } = ctx;
  const cut = o.cut;
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const full = arcPoints(cut.center, cut.radiusPx, 0, 360).map(s);
  const guide = arcPoints(cut.center, cut.radiusPx * BLADE_GUIDE_RATIO, 0, 360).map(s);
  const c = s(cut.center);
  const rScreen = Math.hypot(full[0]!.x - c.x, full[0]!.y - c.y);
  const pv = s(displayedPivot(o.transform));
  const ring = s(phase === "cut" ? rotateHandlePoint(o) : bladeRingPoint(cut));
  const lim = cut.limit ?? defaultBladeLimit(cut);
  const la = s(lim.a);
  const lb = s(lim.b);
  const mm = plan.calibration?.mmPerPx;
  const travel = bladeTravelPx(o);
  const len = (px: number) => (mm ? `${nf.format(px * mm)} mm` : `${nf.format(px)} px`);
  const size = mm ? `${nf.format(cut.radiusPx * mm)} mm` : `${nf.format(cut.radiusPx)} px`;
  const text =
    phase === "cut" && travel
      ? `↻ ${nf.format(o.transform.rotationDeg)}° · ${t("saw.arcShort")} ${len(travel.arc)}`
      : `${t("saw.name")} ${size}`;
  // La tige part du centre et s'arrête au bord de l'anneau (rayon 11 px écran).
  const dx = ring.x - pv.x;
  const dy = ring.y - pv.y;
  const d = Math.hypot(dx, dy) || 1;
  const stem = { x: ring.x - (dx / d) * BLADE_RING_PX, y: ring.y - (dy / d) * BLADE_RING_PX };
  return (
    <Group>
      {/* Cercle de lame bleu clair, fin, concentrique et un peu plus grand que la coupe. */}
      <Line
        points={flat(guide)}
        closed
        stroke={BLADE_CYAN}
        strokeWidth={selected ? 1.5 : 1.25}
        listening={false}
      />
      {/* Trait de coupe rouge fin : c'est lui qu'on saisit pour sélectionner la lame. */}
      <Line
        points={flat(full)}
        closed
        stroke={BLADE_RED}
        strokeWidth={1}
        hitStrokeWidth={24}
        objId={o.id}
      />
      <Line
        points={[pv.x, pv.y, stem.x, stem.y]}
        stroke={BLADE_CYAN}
        strokeWidth={1.25}
        opacity={0.9}
        listening={false}
      />
      {phase === "blade" && selected && (
        // Interligne fémoro-tibial : le fragment s'arrête là (rien du fémur au-delà).
        <Group listening={false}>
          <Line
            points={[la.x, la.y, lb.x, lb.y]}
            stroke={LIMIT_YELLOW}
            strokeWidth={1.25}
            dash={[6, 4]}
            opacity={0.85}
          />
          <Label x={lb.x + 8} y={lb.y - 10}>
            <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
            <Text
              text={t("saw.jointLine")}
              fill={LIMIT_YELLOW}
              fontSize={12}
              fontFamily={FONT}
              padding={3}
            />
          </Label>
        </Group>
      )}
      <Circle x={pv.x} y={pv.y} radius={2.5} fill={BLADE_RED} listening={false} />
      {o.style.labelVisible && selected && (
        <Label x={c.x + rScreen * 0.5 + 8} y={c.y + 8} listening={false}>
          <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
          <Text text={text} fill="#FFFFFF" fontSize={13} fontFamily={FONT} padding={4} />
        </Label>
      )}
    </Group>
  );
}

/** Tracés saisis par l'assistant ouvert (points et segments). */
function WizardOverlay({
  plan,
  kind,
  s,
}: {
  plan: Plan;
  kind: WizardKind;
  s: (p: Point) => Point;
}) {
  const input = readWizard(plan, kind);
  return (
    <Group listening={false}>
      {WIZARDS[kind].steps.map((step) => {
        const pts = (input.points[step.key] ?? []).map(s);
        if (pts.length === 0) return null;
        return (
          <Group key={step.key}>
            {pts.length > 1 && (
              <Line
                points={flat(pts)}
                closed={step.count === null}
                stroke={WIZARD_COLOR}
                strokeWidth={1.5}
                dash={step.count === null ? [5, 4] : undefined}
              />
            )}
            {pts.map((p, i) => (
              <Line
                key={i}
                points={[
                  p.x - 5,
                  p.y - 5,
                  p.x + 5,
                  p.y + 5,
                  p.x,
                  p.y,
                  p.x - 5,
                  p.y + 5,
                  p.x + 5,
                  p.y - 5,
                ]}
                stroke={WIZARD_COLOR}
                strokeWidth={1.5}
              />
            ))}
          </Group>
        );
      })}
    </Group>
  );
}

/* ------------------------------------------------------------------ panneau */

export const btn =
  "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-40";
export const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-fg hover:bg-primary-hover disabled:opacity-40";
export const h3 = "text-xs font-semibold uppercase tracking-wide text-muted";

type T = (key: string) => string;

/**
 * Pose une lame (scie circulaire) d'un toucher au centre de rotation. Si l'assistant TPLO connaît
 * déjà le plateau et l'axe, la corde suit le plateau et l'arc part du côté distal ; sinon l'arc
 * est sous le centre. Rayon : lame suggérée (ou 24 mm), à défaut un huitième de l'image.
 */
function startBlade(ctx: ExtensionContext, t: T, setUi: Setter) {
  if (ctx.pick?.hint === t("saw.hint")) {
    ctx.requestPoints(null);
    return;
  }
  ctx.requestPoints({
    count: 1,
    hint: t("saw.hint"),
    onDone: (pts) => {
      const plan = ctx.plan;
      const center = pts[0]!;
      const wiz = readWizard(plan, "tplo");
      const { plateau, axis } = tploLandmarks({
        ...wiz,
        points: Object.fromEntries(
          Object.entries(wiz.points).filter(([, pts]) => pts.length === 2),
        ),
      });
      // L'assistant a déjà sa lame : on la déplace au lieu d'en poser une seconde (deux cercles
      // superposés, dont un seul coupait, prêtaient à confusion — D70).
      const own = wiz.objectId ? findObject(plan, wiz.objectId) : undefined;
      if (isOsteotomy(own) && own.cut.kind === "arc") {
        ctx.dispatch({
          type: "apply",
          fn: (p) => syncBladeFromCut(replaceObject(p, moveBlade(own, center)), own.id),
        });
        setUi((u) => ({ ...u, cutting: u.cutting.filter((id) => id !== own.id) }));
        ctx.onSelect(own.id);
        return;
      }
      const mmPerPx = plan.calibration?.mmPerPx;
      const radiusPx = Math.min(
        plateau
          ? arcRadiusPx(plan, center, plateau)
          : mmPerPx
            ? 24 / mmPerPx
            : Math.min(plan.image.widthPx, plan.image.heightPx) / 8,
        maxBladeRadiusPx(plan, center),
      );
      const o = buildOsteotomy(tploBladeCut(center, radiusPx, plateau, axis), {
        id: crypto.randomUUID(),
        now: new Date().toISOString(),
        layerId: layersFor(plan, ctx.activeLayerId).osteotomyLayerId,
        imageW: plan.image.widthPx,
        imageH: plan.image.heightPx,
        label: t("saw.name"),
      });
      ctx.dispatch({ type: "apply", fn: (p) => addObject(p, o) });
      setUi((u) => ({ ...u, cutting: u.cutting.filter((id) => id !== o.id) }));
      ctx.onSelect(o.id);
    },
  });
}

function PlanningPanel({
  ctx,
  ui,
  setUi,
}: {
  ctx: ExtensionContext;
  ui: PlanningUi;
  setUi: (fn: (u: PlanningUi) => PlanningUi) => void;
}) {
  const t = useTranslations("planning");
  const ta = useTranslations("app");
  const { plan, dispatch } = ctx;
  const selected = ctx.selection ? findObject(plan, ctx.selection) : undefined;

  const startCut = (kind: "polygon" | "line" | "arc") => {
    ctx.requestPoints({
      count: kind === "polygon" ? null : kind === "line" ? 2 : 3,
      hint: t(`cut.hint.${kind}`),
      onDone: (pts) => {
        try {
          const cut =
            kind === "polygon"
              ? { kind, points: pts }
              : kind === "line"
                ? { kind, a: pts[0]!, b: pts[1]!, keepSide: "left" as const }
                : arcCutFrom3Points(pts[0]!, pts[1]!, pts[2]!);
          const o = buildOsteotomy(cut, {
            id: crypto.randomUUID(),
            now: new Date().toISOString(),
            layerId: layersFor(plan, ctx.activeLayerId).osteotomyLayerId,
            imageW: plan.image.widthPx,
            imageH: plan.image.heightPx,
          });
          dispatch({ type: "apply", fn: (p) => addObject(p, o) });
          ctx.onSelect(o.id);
        } catch (e) {
          if (e instanceof GeometryError) ctx.flash(t("degenerate"));
          else throw e;
        }
      },
    });
  };

  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-2">
        <h3 className={h3}>{t("saw.title")}</h3>
        <button
          className={cn(btnPrimary, "w-full justify-center py-2")}
          aria-pressed={ctx.pick?.hint === t("saw.hint")}
          onClick={() => startBlade(ctx, t, setUi)}
          data-testid="saw-place"
        >
          <CircleDashed size={16} /> {t("saw.place")}
        </button>
        {isBlade(selected) ? (
          <SawControls key={selected.id} o={selected} ctx={ctx} ui={ui} setUi={setUi} />
        ) : (
          <p className="text-xs text-muted">{t("saw.help")}</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{t("cut.title")}</h3>
        <div className="flex flex-wrap gap-2">
          {(["polygon", "line", "arc"] as const).map((k) => (
            <button
              key={k}
              className={btn}
              onClick={() => startCut(k)}
              aria-pressed={ctx.pick?.hint === t(`cut.hint.${k}`)}
              data-testid={`cut-${k}`}
            >
              <Scissors size={14} /> {t(`cut.${k}`)}
            </button>
          ))}
        </div>
        {isOsteotomy(selected) && !isBlade(selected) ? (
          <OsteotomyControls o={selected} ctx={ctx} />
        ) : (
          <p className="text-xs text-muted">{t("cut.help")}</p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{t("compare.title")}</h3>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={ui.compare !== null}
            onChange={(e) => setUi((u) => ({ ...u, compare: e.target.checked ? 0.5 : null }))}
            data-testid="compare-toggle"
          />
          {t("compare.enable")}
        </label>
        {ui.compare !== null && (
          <label className="block space-y-1">
            <span className="flex justify-between text-xs text-muted">
              <span>{t("compare.before")}</span>
              <span>{t("compare.after")}</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(ui.compare * 100)}
              onChange={(e) => setUi((u) => ({ ...u, compare: Number(e.target.value) / 100 }))}
              className="w-full"
              aria-label={t("compare.slider")}
            />
          </label>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={ui.hideGap}
            onChange={(e) => setUi((u) => ({ ...u, hideGap: e.target.checked }))}
          />
          {t("compare.reattach")}
        </label>
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{t("wizards.title")}</h3>
        <div className="flex flex-wrap gap-1.5">
          {WIZARD_KINDS.map((k) => (
            <button
              key={k}
              className={cn(btn, ui.wizard === k && "bg-surface-2 font-medium")}
              aria-pressed={ui.wizard === k}
              onClick={() => setUi((u) => ({ ...u, wizard: u.wizard === k ? null : k }))}
              data-testid={`wizard-${k}`}
            >
              {t(`wizards.${k}.name`)}
            </button>
          ))}
        </div>
        {ui.wizard && <WizardPanel key={ui.wizard} kind={ui.wizard} ctx={ctx} />}
      </section>

      <p className="text-xs text-muted">{ta("disclaimer")}</p>
    </div>
  );
}

export function NumberField({
  label,
  value,
  unit,
  onCommit,
  step = 0.5,
  testId,
}: {
  label: string;
  value: number;
  unit: string;
  onCommit: (v: number) => void;
  step?: number;
  testId?: string;
}) {
  const locale = useLocale();
  const shown = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(value);
  const [text, setText] = useState(shown);
  const commit = () => {
    const v = Number(text.replace(",", "."));
    if (Number.isFinite(v)) onCommit(v);
    else setText(shown);
  };
  return (
    <label className="flex items-center justify-between gap-2" lang={locale}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <input
        inputMode="decimal"
        type="number"
        step={step}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="h-8 w-24 rounded-md border border-border bg-surface-2 px-2 text-right tabular"
        data-testid={testId}
      />
      <span className="w-7 text-xs text-muted">{unit}</span>
    </label>
  );
}

function OsteotomyControls({ o, ctx }: { o: Osteotomy; ctx: ExtensionContext }) {
  const t = useTranslations("planning");
  const { plan, dispatch } = ctx;
  const mmPerPx = plan.calibration?.mmPerPx ?? null;
  const unit = mmPerPx ? "mm" : "px";
  const toUnit = (px: number) => (mmPerPx ? px * mmPerPx : px);
  const fromUnit = (v: number) => (mmPerPx ? v / mmPerPx : v);
  const set = (transform: Osteotomy["transform"]) =>
    dispatch({
      type: "apply",
      fn: (p) => {
        const cur = findObject(p, o.id);
        return isOsteotomy(cur) ? replaceObject(p, { ...cur, transform }) : p;
      },
    });
  const tr = o.transform;
  return (
    <div
      className="space-y-2 rounded-md border border-border p-2.5"
      data-testid="osteotomy-controls"
    >
      <p className="font-medium">{o.label || t("cut.fragment")}</p>
      {/* `key` : le champ se réinitialise quand la valeur change ailleurs (poignée, annulation). */}
      <NumberField
        key={`r${tr.rotationDeg}`}
        label={t("cut.rotation")}
        value={tr.rotationDeg}
        unit="°"
        onCommit={(v) => set({ ...tr, rotationDeg: v })}
        testId="osteotomy-rotation"
      />
      <NumberField
        key={`x${tr.translation.x}`}
        label={t("cut.dx")}
        value={toUnit(tr.translation.x)}
        unit={unit}
        onCommit={(v) => set({ ...tr, translation: { ...tr.translation, x: fromUnit(v) } })}
      />
      <NumberField
        key={`y${tr.translation.y}`}
        label={t("cut.dy")}
        value={toUnit(tr.translation.y)}
        unit={unit}
        onCommit={(v) => set({ ...tr, translation: { ...tr.translation, y: fromUnit(v) } })}
      />
      <div className="flex flex-wrap gap-2">
        {o.cut.kind === "line" && (
          <button
            className={btn}
            onClick={() =>
              dispatch({
                type: "apply",
                fn: (p) => {
                  const cur = findObject(p, o.id);
                  if (!isOsteotomy(cur) || cur.cut.kind !== "line") return p;
                  const keepSide = cur.cut.keepSide === "left" ? "right" : "left";
                  return replaceObject(p, { ...cur, cut: { ...cur.cut, keepSide } });
                },
              })
            }
          >
            {t("cut.flipSide")}
          </button>
        )}
        <button
          className={btn}
          disabled={!isMoved(tr)}
          onClick={() => set({ ...tr, rotationDeg: 0, translation: { x: 0, y: 0 } })}
        >
          <RotateCcw size={14} /> {t("cut.reset")}
        </button>
      </div>
      <p className="text-xs text-muted">{t("cut.handles")}</p>
    </div>
  );
}

/** Règle le rayon d'une lame (px image) ; l'assistant TPLO/CBLO qui la pilote suit. */
function withBladeRadius(plan: Plan, id: string, radiusPx: number): Plan {
  const cur = findObject(plan, id);
  if (!isBlade(cur) || cur.cut.kind !== "arc" || !(radiusPx > 0)) return plan;
  const next = replaceObject(plan, {
    ...cur,
    cut: withLimit(cur.cut, { ...cur.cut, radiusPx }),
  });
  return syncBladeFromCut(next, id);
}

const sliderCls = "h-9 min-w-0 flex-1";

/**
 * Réglages d'une lame, en deux étapes comme dans un planificateur :
 *  1. lame : taille (curseur gradué + tailles courantes), ouverture, « Commencer la coupe » ;
 *  2. coupe : rotation du plateau (anneau cyan, curseur, ±0,5°), déplacement le long de la lame
 *     (arc r·θ) et corde (2r·sin θ/2), « Annuler la coupe » ou « Terminé ».
 */
function SawControls({
  o,
  ctx,
  ui,
  setUi,
}: {
  o: Osteotomy;
  ctx: ExtensionContext;
  ui: PlanningUi;
  setUi: Setter;
}) {
  const t = useTranslations("planning");
  const locale = useLocale();
  const { plan, dispatch } = ctx;
  if (o.cut.kind !== "arc") return null;
  const cut = o.cut;
  const phase = bladePhase(o, ui);
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const mmPerPx = plan.calibration?.mmPerPx ?? null;
  const unit = mmPerPx ? "mm" : "px";
  const toUnit = (px: number) => (mmPerPx ? px * mmPerPx : px);
  // Jamais plus grand que la tête tibiale (D70) : le curseur s'arrête à la lame maximale.
  const maxPx = maxBladeRadiusPx(plan, cut.center);
  const sizeRange = mmPerPx
    ? {
        ...BLADE_RANGE_MM,
        max: Math.max(BLADE_RANGE_MM.min, Math.floor(maxPx * mmPerPx * 2) / 2),
      }
    : { min: 10, max: Math.max(10, Math.floor(maxPx)), step: 1 };
  const size = Math.round(toUnit(cut.radiusPx) * 2) / 2;
  const radiusFrom = (v: number) => (mmPerPx ? v / mmPerPx : v);
  const update = (mode: "preview" | "apply", fn: (p: Plan) => Plan) => dispatch({ type: mode, fn });
  const resize = (mode: "preview" | "apply", v: number) =>
    update(mode, (p) => withBladeRadius(p, o.id, radiusFrom(v)));
  const reshape = (mode: "preview" | "apply", sweep: number) =>
    update(mode, (p) => {
      const cur = findObject(p, o.id);
      return isBlade(cur) && cur.cut.kind === "arc"
        ? replaceObject(p, { ...cur, cut: setBladeSweep(cur.cut, sweep) })
        : p;
    });
  const rotate = (mode: "preview" | "apply", deg: number) =>
    update(mode, (p) => {
      const cur = findObject(p, o.id);
      const r = Math.max(-60, Math.min(60, Math.round(deg * 10) / 10));
      return isBlade(cur)
        ? replaceObject(p, { ...cur, transform: { ...cur.transform, rotationDeg: r } })
        : p;
    });
  const commit = () => dispatch({ type: "commit" });
  const sweep = Math.round(arcSweepDeg(cut.startDeg, cut.endDeg));
  const rot = o.transform.rotationDeg;
  const travel = bladeTravelPx(o)!;
  const ticks = `blade-ticks-${o.id}`;
  // Rotation calculée depuis le plateau et l'axe tracés pour viser le TPA cible (D71).
  const aim = bladeTpaPlan(plan, o);
  const aimRot = aim ? Math.max(-60, Math.min(60, Math.round(aim.rotationDeg * 10) / 10)) : null;
  const tpaAfter = aim ? bladeTpaAfter(plan, o, rot) : null;

  if (phase === "blade")
    return (
      <div className="space-y-3 rounded-md border border-border p-2.5" data-testid="saw-controls">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className={h3}>{t("saw.size")}</span>
            <span className="tabular font-medium" data-testid="saw-size">
              {nf.format(size)} {unit}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              className={cn(btn, "h-9 w-9 justify-center p-0")}
              onClick={() => resize("apply", Math.max(sizeRange.min, size - sizeRange.step))}
              aria-label={t("blade.smaller")}
              data-testid="saw-minus"
            >
              <Minus size={14} />
            </button>
            <input
              type="range"
              min={sizeRange.min}
              max={sizeRange.max}
              step={sizeRange.step}
              value={size}
              list={mmPerPx ? ticks : undefined}
              onChange={(e) => resize("preview", Number(e.target.value))}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
              className={cn(sliderCls, "accent-[#E5484D]")}
              aria-label={t("saw.size")}
              data-testid="saw-size-slider"
            />
            <button
              className={cn(btn, "h-9 w-9 justify-center p-0")}
              onClick={() => resize("apply", Math.min(sizeRange.max, size + sizeRange.step))}
              aria-label={t("blade.larger")}
              data-testid="saw-plus"
            >
              <Plus size={14} />
            </button>
          </div>
          {mmPerPx ? (
            <>
              <datalist id={ticks}>
                {BLADE_PRESETS_MM.map((mm) => (
                  <option key={mm} value={mm} />
                ))}
              </datalist>
              <div className="flex flex-wrap gap-1" role="group" aria-label={t("blade.presets")}>
                {BLADE_PRESETS_MM.map((mm) => (
                  <button
                    key={mm}
                    className={cn(
                      btn,
                      "h-8 px-2 text-xs tabular",
                      size === mm && "bg-primary text-primary-fg",
                    )}
                    onClick={() => resize("apply", mm)}
                    disabled={mm > sizeRange.max}
                    data-testid={`saw-preset-${mm}`}
                  >
                    {mm}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs text-warning">{t("blade.needsCalibration")}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className={h3}>{t("saw.opening")}</span>
            <span className="tabular font-medium" data-testid="saw-opening">
              {sweep}°
            </span>
          </div>
          <input
            type="range"
            min={BLADE_SWEEP_RANGE.min}
            max={BLADE_SWEEP_RANGE.max}
            step={BLADE_SWEEP_RANGE.step}
            value={sweep}
            onChange={(e) => reshape("preview", Number(e.target.value))}
            onPointerUp={commit}
            onKeyUp={commit}
            onBlur={commit}
            className={cn(sliderCls, "w-full accent-[#E5484D]")}
            aria-label={t("saw.opening")}
            data-testid="saw-opening-slider"
          />
        </div>
        <p className="text-xs text-muted">{t("saw.bladeHelp")}</p>
        <button
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-success px-3 py-2 text-sm font-medium text-primary-fg hover:opacity-90"
          onClick={() => {
            if (aimRot !== null) rotate("apply", aimRot);
            setUi((u) => ({ ...u, cutting: [...u.cutting, o.id] }));
          }}
          data-testid="saw-start"
        >
          <Scissors size={16} /> {t("saw.start")}
        </button>
      </div>
    );

  return (
    <div className="space-y-3 rounded-md border border-border p-2.5" data-testid="saw-controls">
      <dl className="divide-y divide-border rounded-md bg-surface-2/50" data-testid="saw-results">
        {(
          [
            ["size", `${nf.format(size)} ${unit}`],
            ["rotation", `${nf.format(rot)}°`],
            ["arc", `${nf.format(toUnit(travel.arc))} ${unit}`],
            ["chord", `${nf.format(toUnit(travel.chord))} ${unit}`],
            ...(aim
              ? ([
                  ["tpa", `${nf.format(aim.tpaDeg)}°`],
                  ["tpaAfter", tpaAfter === null ? "—" : `${nf.format(tpaAfter)}°`],
                ] as const)
              : []),
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 px-2 py-1">
            <dt className="text-muted">{t(`saw.results.${k}`)}</dt>
            <dd className="tabular font-medium" data-testid={`saw-${k}`}>
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center gap-1.5">
        <button
          className={cn(btn, "h-9 w-9 justify-center p-0")}
          onClick={() => rotate("apply", rot - 0.5)}
          aria-label={t("saw.rotateLess")}
          data-testid="saw-rot-minus"
        >
          <Minus size={14} />
        </button>
        <input
          type="range"
          min={-60}
          max={60}
          step={0.5}
          value={rot}
          onChange={(e) => rotate("preview", Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
          className={cn(sliderCls, "accent-[#38D6FF]")}
          aria-label={t("saw.results.rotation")}
          data-testid="saw-rot-slider"
        />
        <button
          className={cn(btn, "h-9 w-9 justify-center p-0")}
          onClick={() => rotate("apply", rot + 0.5)}
          aria-label={t("saw.rotateMore")}
          data-testid="saw-rot-plus"
        >
          <Plus size={14} />
        </button>
      </div>
      {aim && aimRot !== null ? (
        <button
          className={cn(btn, "w-full justify-center")}
          onClick={() => rotate("apply", aimRot)}
          disabled={Math.abs(rot - aimRot) < 0.05}
          data-testid="saw-aim"
        >
          <Target size={14} /> {t("saw.aim", { deg: nf.format(aim.targetTpaDeg) })}
        </button>
      ) : (
        <p className="text-xs text-warning" data-testid="saw-no-landmarks">
          {t("saw.noLandmarks")}
        </p>
      )}
      <p className="text-xs text-muted">{t("saw.cutHelp")}</p>
      <div className="flex gap-2">
        <button
          className={cn(btn, "flex-1 justify-center")}
          onClick={() => {
            update("apply", (p) => {
              const cur = findObject(p, o.id);
              return isBlade(cur)
                ? replaceObject(p, {
                    ...cur,
                    transform: { ...cur.transform, rotationDeg: 0, translation: { x: 0, y: 0 } },
                  })
                : p;
            });
            setUi((u) => ({ ...u, cutting: u.cutting.filter((id) => id !== o.id) }));
          }}
          data-testid="saw-cancel"
        >
          <RotateCcw size={14} /> {t("saw.cancel")}
        </button>
        <button
          className={cn(btnPrimary, "flex-1 justify-center")}
          onClick={() => ctx.onSelect(null)}
          data-testid="saw-done"
        >
          <Check size={14} /> {t("saw.done")}
        </button>
      </div>
    </div>
  );
}

/**
 * Rayon de lame TPLO/CBLO : curseur + boutons −/+ (0,5 mm), appliqué en direct à la coupe. La
 * poignée orange au milieu de l'arc fait la même chose sur le canevas.
 */
function BladeControl({ kind, ctx }: { kind: "tplo" | "cblo"; ctx: ExtensionContext }) {
  const t = useTranslations("planning");
  const locale = useLocale();
  const { plan, dispatch } = ctx;
  const input = readWizard(plan, kind);
  const chosen = input.params.bladeRadius ?? 0;
  const center = input.points.center?.[0];
  const plateau = input.points.plateau;
  const auto =
    center && plateau?.length === 2 ? tploBladeMm(plan, center, [plateau[0]!, plateau[1]!]) : null;
  const shown = chosen > 0 ? chosen : (auto ?? 0);
  // Avant le centre de rotation, aucun rayon n'est connu : on part d'une lame moyenne.
  const base = shown || 24;
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const { min, max, step } = BLADE_RANGE_MM;
  const preview = (mm: number) =>
    dispatch({ type: "preview", fn: (p) => setBladeRadius(p, kind, mm) });
  const apply = (mm: number) => dispatch({ type: "apply", fn: (p) => setBladeRadius(p, kind, mm) });
  const commit = () => dispatch({ type: "commit" });
  const disabled = !plan.calibration;
  return (
    <div className="space-y-1.5" data-testid="blade-control">
      <div className="flex items-center justify-between gap-2">
        <span>{t("blade.label")}</span>
        <span className="tabular font-medium" data-testid="blade-value">
          {shown > 0 ? `${nf.format(shown)} mm` : "—"}
          {chosen === 0 && shown > 0 ? ` (${t("blade.auto")})` : ""}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          className={cn(btn, "h-9 w-9 justify-center p-0")}
          disabled={disabled || shown <= min}
          onClick={() => apply(Math.max(min, base - step))}
          aria-label={t("blade.smaller")}
          data-testid="blade-minus"
        >
          <Minus size={14} />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={base}
          disabled={disabled}
          onChange={(e) => preview(Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onBlur={commit}
          className="h-9 min-w-0 flex-1 accent-[#F2A541]"
          aria-label={t("blade.label")}
          data-testid="blade-slider"
        />
        <button
          className={cn(btn, "h-9 w-9 justify-center p-0")}
          disabled={disabled || shown >= max}
          onClick={() => apply(Math.min(max, base + step))}
          aria-label={t("blade.larger")}
          data-testid="blade-plus"
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t("blade.presets")}>
        {BLADE_PRESETS_MM.map((mm) => (
          <button
            key={mm}
            className={cn(
              btn,
              "h-8 px-2 text-xs tabular",
              shown === mm && "bg-primary text-primary-fg",
            )}
            disabled={disabled}
            onClick={() => apply(mm)}
            data-testid={`blade-preset-${mm}`}
          >
            {mm}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>{disabled ? t("blade.needsCalibration") : t("blade.hint")}</span>
        {chosen > 0 && (
          <button className="underline" onClick={() => apply(0)} data-testid="blade-auto">
            {t("blade.auto")}
          </button>
        )}
      </div>
    </div>
  );
}

function WizardPanel({ kind, ctx }: { kind: WizardKind; ctx: ExtensionContext }) {
  const t = useTranslations("planning");
  const locale = useLocale();
  const { plan, dispatch } = ctx;
  const def = WIZARDS[kind];
  const input = readWizard(plan, kind);
  const result = computeWizard(kind, plan);
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  const pickStep = (key: string, count: number | null) => {
    ctx.requestPoints({
      count,
      hint: t(`wizards.${kind}.steps.${key}`),
      onDone: (pts) => {
        // Le réducteur applique `fn` plus tard (au rendu) : le plan suivant est calculé ici,
        // tout de suite, pour connaître l'identifiant de la coupe à sélectionner.
        const step = (p: Plan): Plan => {
          if (kind === "tplo" && key === "center") {
            return placeTploCenter(p, pts[0]!, applyCtx(p, ctx.activeLayerId));
          }
          const cur = readWizard(p, kind);
          return writeWizard(p, kind, { ...cur, points: { ...cur.points, [key]: pts } });
        };
        const base = ctx.plan;
        const next = step(base);
        dispatch({ type: "apply", fn: (p) => (p === base ? next : step(p)) });
        const placed =
          kind === "tplo" && key === "center" ? readWizard(next, "tplo").objectId : undefined;
        // La coupe posée est sélectionnée : ses poignées (centre, rayon, rotation) sont
        // aussitôt saisissables, au lieu qu'un glisser déplace toute l'image.
        if (placed) ctx.onSelect(placed);
      },
    });
  };

  const fmt = (r: WizardRow) =>
    r.value === null || r.value === undefined
      ? "—"
      : `${nf.format(r.value)} ${r.unit === "deg" ? "°" : r.unit}`;

  return (
    <div className="space-y-3 rounded-md border border-border p-2.5" data-testid="wizard-panel">
      <p className="text-xs text-muted">{t(`wizards.${kind}.intro`)}</p>
      {def.needsCalibration && !plan.calibration && (
        <p className="text-xs text-warning">{t("warnings.calibration")}</p>
      )}
      <ol className="space-y-1.5">
        {def.steps.map((step, i) => {
          const n = input.points[step.key]?.length ?? 0;
          const done = step.count === null ? n >= 3 : n === step.count;
          const active = ctx.pick?.hint === t(`wizards.${kind}.steps.${step.key}`);
          return (
            <li key={step.key} className="flex items-start gap-2">
              <span
                className={cn(
                  "mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px]",
                  done ? "bg-success text-primary-fg" : "bg-surface-2 text-muted",
                )}
              >
                {done ? <Check size={12} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1 text-xs">
                {t(`wizards.${kind}.steps.${step.key}`)}
              </span>
              <button
                className={cn(btn, "px-2 py-1 text-xs")}
                aria-pressed={active}
                onClick={() => (active ? ctx.requestPoints(null) : pickStep(step.key, step.count))}
                data-testid={`step-${step.key}`}
              >
                <Crosshair size={12} /> {done ? t("wizards.redo") : t("wizards.pick")}
              </button>
            </li>
          );
        })}
      </ol>
      {def.params.map((prm) =>
        prm.key === "bladeRadius" && (kind === "tplo" || kind === "cblo") ? (
          <BladeControl key={prm.key} kind={kind} ctx={ctx} />
        ) : (
          <NumberField
            key={`${prm.key}${input.params[prm.key]}`}
            label={t(`params.${prm.key}`)}
            value={input.params[prm.key] ?? prm.default}
            unit={prm.unit === "deg" ? "°" : "mm"}
            step={prm.step}
            onCommit={(v) => {
              const clamped = Math.min(prm.max, Math.max(prm.min, v));
              dispatch({
                type: "apply",
                fn: (p) => {
                  const cur = readWizard(p, kind);
                  return writeWizard(p, kind, {
                    ...cur,
                    params: { ...cur.params, [prm.key]: clamped },
                  });
                },
              });
            }}
          />
        ),
      )}
      {result && (
        <div className="space-y-2">
          {result.rows.length > 0 && (
            <dl
              className="divide-y divide-border rounded-md bg-surface-2/50"
              data-testid="wizard-results"
            >
              {result.rows.map((r) => (
                <div key={r.key} className="flex justify-between gap-2 px-2 py-1">
                  <dt className="text-muted">{t(`results.${r.key}`)}</dt>
                  <dd className="tabular font-medium">{fmt(r)}</dd>
                </div>
              ))}
            </dl>
          )}
          {result.warnings.map((w) => (
            <p key={w} className="text-xs text-warning">
              {t(`warnings.${w}`)}
            </p>
          ))}
          {result.apply && (
            <button
              className={btnPrimary}
              onClick={() => {
                // Calcul immédiat (le réducteur n'appelle `fn` qu'au rendu) pour connaître
                // l'objet à sélectionner.
                const r = computeWizard(kind, plan);
                if (!r?.apply) return;
                const out = r.apply(plan, applyCtx(plan, ctx.activeLayerId));
                dispatch({
                  type: "apply",
                  fn: (p) =>
                    p === plan
                      ? out.plan
                      : (computeWizard(kind, p)?.apply?.(p, applyCtx(p, ctx.activeLayerId)).plan ??
                        p),
                });
                if (out.selectId) ctx.onSelect(out.selectId);
              }}
              data-testid="wizard-apply"
            >
              {t(`wizards.${kind}.apply`)}
            </button>
          )}
        </div>
      )}
      {!result && <p className="text-xs text-muted">{t("wizards.incomplete")}</p>}
    </div>
  );
}

export type { ReactNode };
