"use client";
import type { Plan, PlanObject } from "@orthoplan/plan-schema";
import { Eye, EyeOff, Lock, LockOpen, Plus, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Input, Select } from "@/components/ui/field";
import { VIEWS } from "@/lib/domain/case";
import { formatMeasure, measuresOf } from "@/lib/workshop/measurements";
import {
  addLayer,
  layersTopDown,
  patchImage,
  patchLayer,
  patchObject,
  patchOrientation,
  removeLayer,
  removeObjects,
  rotateImage,
} from "@/lib/workshop/plan-ops";
import type { EditorAction } from "@/lib/workshop/state";
import { ANNOTATION_COLORS } from "@/lib/workshop/tools";
import { cn } from "@/lib/utils";

export type PanelTab = "objects" | "layers" | "image" | (string & {});

const iconBtn =
  "inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40";

export function SidePanel({
  plan,
  dispatch,
  tab,
  onTab,
  selection,
  onSelect,
  activeLayerId,
  onActiveLayer,
  extraTabs,
}: {
  plan: Plan;
  dispatch: (a: EditorAction) => void;
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  selection: string | null;
  onSelect: (id: string | null) => void;
  activeLayerId: string;
  onActiveLayer: (id: string) => void;
  /** Onglets supplémentaires (ostéotomie, assistants) : [clé, libellé, contenu]. */
  extraTabs?: [string, string, ReactNode][];
}) {
  const t = useTranslations("workshop");
  const tabs: [PanelTab, string][] = [
    ["objects", t("tabs.objects")],
    ["layers", t("tabs.layers")],
    ["image", t("tabs.image")],
    ...(extraTabs ?? []).map(([k, l]) => [k, l] as [PanelTab, string]),
  ];
  return (
    <aside
      aria-label={t("panel")}
      className="flex h-full w-full flex-col overflow-hidden border-l border-border bg-surface"
    >
      <div
        role="tablist"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-border p-1.5"
      >
        {tabs.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => onTab(k)}
            className={cn(
              "whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm",
              tab === k ? "bg-surface-2 font-medium text-fg" : "text-muted hover:text-fg",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === "objects" && (
          <ObjectsTab plan={plan} dispatch={dispatch} selection={selection} onSelect={onSelect} />
        )}
        {tab === "layers" && (
          <LayersTab
            plan={plan}
            dispatch={dispatch}
            activeLayerId={activeLayerId}
            onActiveLayer={onActiveLayer}
          />
        )}
        {tab === "image" && <ImageTab plan={plan} dispatch={dispatch} />}
        {extraTabs?.find(([k]) => k === tab)?.[2]}
      </div>
    </aside>
  );
}

function ObjectsTab({
  plan,
  dispatch,
  selection,
  onSelect,
}: {
  plan: Plan;
  dispatch: (a: EditorAction) => void;
  selection: string | null;
  onSelect: (id: string | null) => void;
}) {
  const t = useTranslations("workshop");
  const locale = useLocale();
  if (plan.objects.length === 0) return <p className="text-sm text-muted">{t("objects.empty")}</p>;
  const sel = plan.objects.find((o) => o.id === selection);
  return (
    <div className="space-y-3">
      <ul className="space-y-1">
        {plan.objects.map((o) => {
          const ms = measuresOf(o, plan.calibration);
          return (
            <li key={o.id}>
              <div
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5",
                  o.id === selection ? "bg-surface-2" : "hover:bg-surface-2/60",
                )}
              >
                <button
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  onClick={() => onSelect(o.id)}
                  aria-current={o.id === selection}
                >
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ background: o.style.color }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">
                      {o.label || (o.type === "text" ? o.text : t(`types.${o.type}`))}
                    </span>
                    {ms.length > 0 && (
                      <span className="tabular block truncate text-xs text-muted">
                        {ms.map((m) => formatMeasure(m, locale)).join(" · ")}
                      </span>
                    )}
                  </span>
                </button>
                <ObjectFlags o={o} dispatch={dispatch} />
              </div>
            </li>
          );
        })}
      </ul>
      {sel && (
        <ObjectEditor key={sel.id} o={sel} plan={plan} dispatch={dispatch} onSelect={onSelect} />
      )}
    </div>
  );
}

function ObjectFlags({ o, dispatch }: { o: PlanObject; dispatch: (a: EditorAction) => void }) {
  const t = useTranslations("workshop.objects");
  return (
    <>
      <button
        className={iconBtn}
        aria-label={o.visible ? t("hide") : t("show")}
        title={o.visible ? t("hide") : t("show")}
        onClick={() =>
          dispatch({ type: "apply", fn: (p) => patchObject(p, o.id, { visible: !o.visible }) })
        }
      >
        {o.visible ? <Eye size={16} /> : <EyeOff size={16} />}
      </button>
      <button
        className={iconBtn}
        aria-label={o.locked ? t("unlock") : t("lock")}
        title={o.locked ? t("unlock") : t("lock")}
        onClick={() =>
          dispatch({ type: "apply", fn: (p) => patchObject(p, o.id, { locked: !o.locked }) })
        }
      >
        {o.locked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>
    </>
  );
}

function ObjectEditor({
  o,
  plan,
  dispatch,
  onSelect,
}: {
  o: PlanObject;
  plan: Plan;
  dispatch: (a: EditorAction) => void;
  onSelect: (id: string | null) => void;
}) {
  const t = useTranslations("workshop.objects");
  const patch = (pt: Partial<PlanObject>) =>
    dispatch({ type: "apply", fn: (p) => patchObject(p, o.id, pt) });
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <label className="block space-y-1 text-xs text-muted">
        {o.type === "text" ? t("label") : t("label")}
        <Input
          className="h-8"
          defaultValue={o.type === "text" ? o.text : (o.label ?? "")}
          maxLength={o.type === "text" ? 500 : 120}
          disabled={o.locked}
          onBlur={(e) =>
            o.type === "text"
              ? patch({ text: e.target.value } as Partial<PlanObject>)
              : patch({ label: e.target.value || undefined })
          }
        />
      </label>
      <div className="space-y-1 text-xs text-muted">
        {t("color")}
        <div className="flex gap-1.5">
          {ANNOTATION_COLORS.map((c) => (
            <button
              key={c}
              aria-label={c}
              aria-pressed={o.style.color === c}
              disabled={o.locked}
              onClick={() => patch({ style: { ...o.style, color: c } })}
              className={cn(
                "h-6 w-6 rounded-full border-2",
                o.style.color === c ? "border-fg" : "border-transparent",
              )}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>
      <label className="block space-y-1 text-xs text-muted">
        {t("layer")}
        <Select
          className="h-8"
          value={o.layerId}
          disabled={o.locked}
          onChange={(e) => patch({ layerId: e.target.value })}
        >
          {layersTopDown(plan).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </label>
      {o.type !== "text" && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={o.style.labelVisible}
            disabled={o.locked}
            onChange={(e) => patch({ style: { ...o.style, labelVisible: e.target.checked } })}
          />
          {t("showLabel")}
        </label>
      )}
      <button
        className="inline-flex items-center gap-1.5 text-sm text-danger disabled:opacity-40"
        disabled={o.locked}
        onClick={() => {
          dispatch({ type: "apply", fn: (p) => removeObjects(p, [o.id]) });
          onSelect(null);
        }}
      >
        <Trash2 size={14} /> {t("delete")}
      </button>
    </div>
  );
}

function LayersTab({
  plan,
  dispatch,
  activeLayerId,
  onActiveLayer,
}: {
  plan: Plan;
  dispatch: (a: EditorAction) => void;
  activeLayerId: string;
  onActiveLayer: (id: string) => void;
}) {
  const t = useTranslations("workshop.layers");
  const to = useTranslations("workshop.objects");
  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs text-muted">
        {t("active")}
        <Select
          className="h-8"
          value={activeLayerId}
          onChange={(e) => onActiveLayer(e.target.value)}
        >
          {layersTopDown(plan).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
      </label>
      <ul className="space-y-1">
        {layersTopDown(plan).map((l) => {
          const count = plan.objects.filter((o) => o.layerId === l.id).length;
          return (
            <li
              key={l.id}
              className="flex items-center gap-1 rounded-md px-1 py-1 hover:bg-surface-2/60"
            >
              <div className="min-w-0 flex-1">
                <input
                  aria-label={t("rename")}
                  defaultValue={l.name}
                  maxLength={80}
                  className="w-full rounded bg-transparent px-1 text-sm focus:bg-surface-2 focus:outline-none"
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== l.name)
                      dispatch({ type: "apply", fn: (p) => patchLayer(p, l.id, { name }) });
                  }}
                />
                <span className="px-1 text-xs text-muted">{t("count", { count })}</span>
              </div>
              <button
                className={iconBtn}
                aria-label={l.visible ? to("hide") : to("show")}
                onClick={() =>
                  dispatch({
                    type: "apply",
                    fn: (p) => patchLayer(p, l.id, { visible: !l.visible }),
                  })
                }
              >
                {l.visible ? <Eye size={16} /> : <EyeOff size={16} />}
              </button>
              <button
                className={iconBtn}
                aria-label={l.locked ? to("unlock") : to("lock")}
                onClick={() =>
                  dispatch({ type: "apply", fn: (p) => patchLayer(p, l.id, { locked: !l.locked }) })
                }
              >
                {l.locked ? <Lock size={16} /> : <LockOpen size={16} />}
              </button>
              <button
                className={iconBtn}
                aria-label={t("delete")}
                title={t("delete")}
                disabled={plan.layers.length <= 1}
                onClick={() => {
                  if (count > 0 && !window.confirm(t("deleteConfirm", { name: l.name, count })))
                    return;
                  dispatch({ type: "apply", fn: (p) => removeLayer(p, l.id) });
                  if (activeLayerId === l.id) {
                    const other = plan.layers.find((x) => x.id !== l.id);
                    if (other) onActiveLayer(other.id);
                  }
                }}
              >
                <Trash2 size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      <button
        className="inline-flex items-center gap-1.5 text-sm text-primary"
        onClick={() => {
          const id = crypto.randomUUID();
          dispatch({
            type: "apply",
            fn: (p) =>
              addLayer(p, {
                id,
                name: t("newName", { n: p.layers.length + 1 }),
                visible: true,
                locked: false,
              }),
          });
          onActiveLayer(id);
        }}
      >
        <Plus size={16} /> {t("add")}
      </button>
    </div>
  );
}

function Slider({
  label,
  value,
  onPreview,
  onCommit,
}: {
  label: string;
  value: number;
  onPreview: (v: number) => void;
  onCommit: () => void;
}) {
  const id = `sl-${label}`;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-muted">
        <label htmlFor={id}>{label}</label>
        <span className="tabular">{Math.round(value * 100)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={-100}
        max={100}
        value={Math.round(value * 100)}
        onChange={(e) => onPreview(Number(e.target.value) / 100)}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
        className="w-full accent-[var(--op-color-primary)]"
      />
    </div>
  );
}

function ImageTab({ plan, dispatch }: { plan: Plan; dispatch: (a: EditorAction) => void }) {
  const t = useTranslations("workshop.image");
  const tv = useTranslations("views");
  const img = plan.image;
  const apply = (fn: (p: Plan) => Plan) => dispatch({ type: "apply", fn });
  const btn =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border px-2 text-sm hover:bg-surface-2";
  return (
    <div className="space-y-4">
      <Slider
        label={t("brightness")}
        value={img.brightness}
        onPreview={(v) =>
          dispatch({ type: "preview", fn: (b) => patchImage(b, { brightness: v }) })
        }
        onCommit={() => dispatch({ type: "commit" })}
      />
      <Slider
        label={t("contrast")}
        value={img.contrast}
        onPreview={(v) => dispatch({ type: "preview", fn: (b) => patchImage(b, { contrast: v }) })}
        onCommit={() => dispatch({ type: "commit" })}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={img.invert}
          onChange={(e) => apply((p) => patchImage(p, { invert: e.target.checked }))}
        />
        {t("invert")}
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button className={btn} onClick={() => apply((p) => rotateImage(p, -90))}>
          <RotateCcw size={16} /> {t("rotateLeft")}
        </button>
        <button className={btn} onClick={() => apply((p) => rotateImage(p, 90))}>
          <RotateCw size={16} /> {t("rotateRight")}
        </button>
        <button
          className={cn(btn, img.flipHorizontal && "bg-surface-2")}
          aria-pressed={img.flipHorizontal}
          onClick={() => apply((p) => patchImage(p, { flipHorizontal: !img.flipHorizontal }))}
        >
          {t("flipH")}
        </button>
        <button
          className={cn(btn, img.flipVertical && "bg-surface-2")}
          aria-pressed={img.flipVertical}
          onClick={() => apply((p) => patchImage(p, { flipVertical: !img.flipVertical }))}
        >
          {t("flipV")}
        </button>
      </div>
      <button
        className="text-sm text-primary"
        onClick={() =>
          apply((p) =>
            patchImage(p, {
              brightness: 0,
              contrast: 0,
              invert: false,
              rotationDeg: 0,
              flipHorizontal: false,
              flipVertical: false,
            }),
          )
        }
      >
        {t("reset")}
      </button>
      <fieldset className="space-y-2 border-t border-border pt-3">
        <legend className="text-sm font-medium">{t("orientation")}</legend>
        <label className="block space-y-1 text-xs text-muted">
          {t("laterality")}
          <Select
            className="h-8"
            value={plan.orientation.laterality}
            onChange={(e) =>
              apply((p) =>
                patchOrientation(p, {
                  laterality: e.target.value as Plan["orientation"]["laterality"],
                }),
              )
            }
          >
            {(["left", "right", "bilateral", "unknown"] as const).map((l) => (
              <option key={l} value={l}>
                {t(`lateralities.${l}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="block space-y-1 text-xs text-muted">
          {t("view")}
          <Select
            className="h-8"
            value={plan.orientation.view}
            onChange={(e) =>
              apply((p) =>
                patchOrientation(p, { view: e.target.value as Plan["orientation"]["view"] }),
              )
            }
          >
            {VIEWS.map((v) => (
              <option key={v} value={v}>
                {tv(v)}
              </option>
            ))}
          </Select>
        </label>
      </fieldset>
    </div>
  );
}
