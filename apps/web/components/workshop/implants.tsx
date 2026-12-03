"use client";
/**
 * Phase 5 — bibliothèque d'implants GÉNÉRIQUES et placement à l'échelle, branchés sur l'atelier
 * par son mécanisme d'extension :
 *  - repère écran : contour de chaque implant calculé par @orthoplan/core à partir de ses
 *    dimensions et de la calibration, étiquette, poignée de rotation ;
 *  - panneau « Implants » : recherche, catégorie, taille, placement, réglages de l'implant
 *    sélectionné, import CSV/JSON des implants de l'utilisateur.
 */
import {
  GeometryError,
  implantOutline,
  implantToImage,
  outlineBounds,
  placeImplantOutline,
} from "@orthoplan/core";
import {
  IMPLANT_TYPES,
  type ImplantDefinition,
  type ImplantDimensions,
  type ImplantShape,
  type ImplantSize,
  type ImplantType,
  type Point,
} from "@orthoplan/plan-schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Crosshair,
  Download,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { Circle, Group, Label, Line, Tag, Text } from "react-konva";
import { useRepository } from "@/lib/data/repository-context";
import { readFavorites, toggleFavorite, writeFavorites } from "@/lib/implants/favorites";
import { CSV_TEMPLATE, parseImplantFile, type ImportIssue } from "@/lib/implants/import";
import {
  buildLibrary,
  createImplantObject,
  describeSize,
  filterLibrary,
  findCollisions,
  findSize,
  implantLayerId,
  isImplant,
  localizedName,
  manufacturersOf,
  normalizeRotation,
  withSize,
  type ImplantObject,
  type LibraryEntry,
} from "@/lib/implants/library";
import { addObject, findObject, isEditable, isShown, replaceObject } from "@/lib/workshop/plan-ops";
import { cn } from "@/lib/utils";
import { NumberField } from "./planning";
import type { ExtensionContext, WorkshopExtension } from "./workshop-editor";

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const flat = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y]);
const btn =
  "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm hover:bg-surface-2 disabled:opacity-40";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-fg hover:bg-primary-hover disabled:opacity-40";
const h3 = "text-xs font-semibold uppercase tracking-wide text-muted";
const field = "h-8 w-full rounded-md border border-border bg-surface-2 px-2 text-sm";
/** Contour d'un implant en chevauchement (ambre, lisible sur fond de radiographie). */
const COLLISION_COLOR = "#F5B544";

export const customImplantsKey = ["customImplants"] as const;

/** Implants importés par l'utilisateur (compte Supabase ou navigateur en mode démo). */
function useCustomImplants() {
  const repo = useRepository();
  return useQuery({ queryKey: customImplantsKey, queryFn: () => repo.listCustomImplants() });
}

export function useImplantsExtension(): WorkshopExtension {
  const t = useTranslations("implants");
  const { data: custom } = useCustomImplants();
  const library = useMemo(() => buildLibrary(custom ?? []), [custom]);
  return useMemo<WorkshopExtension>(
    () => ({
      panelTabs: (ctx) => [
        ["implants", t("tab"), <ImplantsPanel key="i" ctx={ctx} library={library} />],
      ],
      screenOverlays: (ctx) => <ImplantOverlays ctx={ctx} />,
    }),
    [library, t],
  );
}

/** localStorage, ou null s'il est inaccessible (navigation privée, politique du navigateur). */
function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ libellés */

/** Descripteur localisé d'une taille : « 8 trous · 98 mm », « Ø 3,5 × 20 mm »… */
function useSizeText() {
  const t = useTranslations("implants.size");
  const locale = useLocale();
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (shape: ImplantShape, d: ImplantDimensions) => {
    const x = describeSize(shape, d);
    const parts: string[] = [];
    if (x.holes !== undefined)
      parts.push(
        x.headHoles
          ? t("headHoles", { head: x.headHoles, n: x.holes })
          : t("holes", { n: x.holes }),
      );
    if (x.diameterMm !== undefined && x.lengthMm !== undefined)
      parts.push(`Ø ${nf.format(x.diameterMm)} × ${nf.format(x.lengthMm)} mm`);
    else if (x.diameterMm !== undefined) parts.push(`Ø ${nf.format(x.diameterMm)} mm`);
    else if (x.widthMm !== undefined && x.lengthMm !== undefined)
      parts.push(`${nf.format(x.widthMm)} × ${nf.format(x.lengthMm)} mm`);
    else if (x.lengthMm !== undefined) parts.push(`${nf.format(x.lengthMm)} mm`);
    return parts.join(" · ");
  };
}

function sizeOptionText(
  entry: LibraryEntry,
  size: ImplantSize,
  sizeText: ReturnType<typeof useSizeText>,
): string {
  const desc = sizeText(entry.def.shape, size.dimensionsMm);
  // Implants importés : le libellé de l'utilisateur prime (il peut porter sa propre référence).
  if (entry.source === "custom") return desc ? `${size.label} (${desc})` : size.label;
  return desc || size.label;
}

/* ------------------------------------------------------------------ repère écran */

function ImplantOverlays({ ctx }: { ctx: ExtensionContext }) {
  const { plan, s } = ctx;
  const mmPerPx = plan.calibration?.mmPerPx ?? null;
  const origin = s({ x: 0, y: 0 });
  const unit = s({ x: 1, y: 0 });
  const scale = Math.hypot(unit.x - origin.x, unit.y - origin.y); // px écran par px image
  const implants = plan.objects.filter(isImplant).filter((o) => isShown(plan, o));
  const collisions = useMemo(() => findCollisions(plan, (o) => isShown(plan, o)), [plan]);
  return (
    <>
      {implants.map((o) => (
        <ImplantShapeView
          key={o.id}
          o={o}
          ctx={ctx}
          mmPerPx={mmPerPx}
          scale={scale}
          selected={o.id === ctx.selection}
          colliding={collisions.has(o.id)}
        />
      ))}
    </>
  );
}

function ImplantShapeView({
  o,
  ctx,
  mmPerPx,
  scale,
  selected,
  colliding,
}: {
  o: ImplantObject;
  ctx: ExtensionContext;
  mmPerPx: number | null;
  scale: number;
  selected: boolean;
  colliding: boolean;
}) {
  const t = useTranslations("implants");
  const { s } = ctx;
  const snap = o.catalogSnapshot;
  const color = colliding ? COLLISION_COLOR : o.style.color;
  const text = o.label || `${snap.name} · ${snap.sizeLabel}`;
  const at = s(o.position);

  let outline: ReturnType<typeof implantOutline> | null = null;
  if (mmPerPx && snap.shape && snap.dimensionsMm) {
    try {
      outline = implantOutline(snap.shape, snap.dimensionsMm);
    } catch (e) {
      if (!(e instanceof GeometryError)) throw e;
    }
  }

  // Sans calibration (ou instantané incomplet) : simple repère, l'échelle est inconnue.
  if (!outline || !mmPerPx) {
    return (
      <Group>
        <Circle x={at.x} y={at.y} radius={9} stroke={color} strokeWidth={1.5} objId={o.id} />
        <Line points={[at.x - 13, at.y, at.x + 13, at.y]} stroke={color} listening={false} />
        <Line points={[at.x, at.y - 13, at.x, at.y + 13]} stroke={color} listening={false} />
        {o.style.labelVisible && (
          <Label x={at.x + 12} y={at.y + 12} listening={false}>
            <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
            <Text
              text={`${text} · ${t("noScale")}`}
              fill={color}
              fontSize={13}
              fontFamily={FONT}
              padding={4}
            />
          </Label>
        )}
      </Group>
    );
  }

  const placement = {
    position: o.position,
    rotationDeg: o.rotationDeg,
    flipped: o.flipped,
    mmPerPx,
  };
  const placed = placeImplantOutline(outline, placement);
  const local = outlineBounds(outline);
  const sw = o.style.strokeWidth + (selected ? 0.75 : 0);
  // Poignée de rotation : au-delà de l'extrémité « haute » (−y local), à distance fixe à l'écran.
  const topImg = implantToImage({ x: 0, y: local.minY }, placement);
  const top = s(topImg);
  const dir = { x: top.x - at.x, y: top.y - at.y };
  const len = Math.hypot(dir.x, dir.y) || 1;
  const knob = { x: top.x + (dir.x / len) * 26, y: top.y + (dir.y / len) * 26 };
  const bottom = s(implantToImage({ x: 0, y: local.maxY }, placement));
  const showKnob = selected && isEditable(ctx.plan, o);

  return (
    <Group>
      {placed.polygons.map((poly, i) => (
        <Line
          key={`p${i}`}
          points={flat(poly.map(s))}
          closed
          stroke={color}
          strokeWidth={sw}
          dash={colliding ? [6, 3] : undefined}
          fill={colliding ? "rgba(245,181,68,0.18)" : "rgba(123,211,137,0.16)"}
          hitStrokeWidth={12}
          shadowColor="#000"
          shadowBlur={selected ? 6 : 2}
          shadowOpacity={0.8}
          objId={o.id}
        />
      ))}
      {placed.polylines.map((l, i) => (
        <Line
          key={`l${i}`}
          points={flat(l.map(s))}
          stroke={color}
          strokeWidth={1}
          opacity={0.85}
          listening={false}
        />
      ))}
      {placed.holes.map((h, i) => {
        const c = s(h.center);
        return (
          <Circle
            key={`h${i}`}
            x={c.x}
            y={c.y}
            radius={Math.max(h.radius * scale, 0.5)}
            stroke={color}
            strokeWidth={1}
            fill="rgba(10,12,15,0.55)"
            listening={false}
          />
        );
      })}
      {o.style.labelVisible && (
        <Label x={bottom.x + 10} y={bottom.y + 6} listening={false}>
          <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
          <Text text={text} fill={color} fontSize={13} fontFamily={FONT} padding={4} />
        </Label>
      )}
      {showKnob && (
        <>
          <Line
            points={[top.x, top.y, knob.x, knob.y]}
            stroke="#FFFFFF"
            strokeWidth={1}
            dash={[3, 3]}
            listening={false}
          />
          <Circle
            x={knob.x}
            y={knob.y}
            radius={6}
            fill="#0A0C0F"
            stroke="#FFFFFF"
            strokeWidth={1.5}
            hitStrokeWidth={14}
            objId={o.id}
            handleKey="rotate"
          />
        </>
      )}
    </Group>
  );
}

/* ------------------------------------------------------------------ panneau */

function ImplantsPanel({ ctx, library }: { ctx: ExtensionContext; library: LibraryEntry[] }) {
  const t = useTranslations("implants");
  const ta = useTranslations("app");
  const locale = useLocale();
  const sizeText = useSizeText();
  const { plan, dispatch } = ctx;
  const [query, setQuery] = useState("");
  const [type, setType] = useState<ImplantType | "all">("all");
  const [maker, setMaker] = useState<string>("");
  const [favOnly, setFavOnly] = useState(false);
  // Favoris : préférence du navigateur (l'atelier est rendu côté client uniquement).
  const [favorites, setFavorites] = useState<Set<string>>(() => readFavorites(safeStorage()));
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [sizeId, setSizeId] = useState<string | null>(null);

  const flipFavorite = (id: string) =>
    setFavorites((cur) => {
      const next = toggleFavorite(cur, id);
      writeFavorites(safeStorage(), next);
      return next;
    });

  const makers = useMemo(() => manufacturersOf(library), [library]);
  const results = useMemo(
    () =>
      filterLibrary(library, query, type, {
        ...(maker ? { manufacturer: maker } : {}),
        ...(favOnly ? { only: favorites } : {}),
      }),
    [library, query, type, maker, favOnly, favorites],
  );
  const collisions = useMemo(() => findCollisions(plan, (o) => isShown(plan, o)), [plan]);
  const picked = library.find((e) => e.def.id === pickedId) ?? null;
  const size = picked ? (findSize(picked.def, sizeId ?? "") ?? picked.def.sizes[0]!) : null;
  const calibrated = !!plan.calibration;
  const selected = ctx.selection ? findObject(plan, ctx.selection) : undefined;

  const labelFor = (entry: LibraryEntry, sz: ImplantSize) =>
    `${localizedName(entry.def, locale)} · ${sizeOptionText(entry, sz, sizeText)}`;

  const place = () => {
    if (!picked || !size) return;
    const entry = picked;
    const sz = size;
    ctx.requestPoints({
      count: 1,
      hint: t("placeHint"),
      onDone: ([at]) => {
        if (!at) return;
        const o = createImplantObject({
          def: entry.def,
          size: sz,
          name: localizedName(entry.def, locale),
          label: labelFor(entry, sz),
          at,
          layerId: implantLayerId(plan, ctx.activeLayerId),
          id: crypto.randomUUID(),
          now: new Date().toISOString(),
        });
        dispatch({ type: "apply", fn: (p) => addObject(p, o) });
        ctx.onSelect(o.id);
      },
    });
  };

  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-2">
        <h3 className={h3}>{t("library")}</h3>
        {!calibrated && (
          <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs" role="note">
            {t("needsCalibration")}
          </p>
        )}
        <input
          type="search"
          className={field}
          placeholder={t("search")}
          aria-label={t("search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="implant-search"
        />
        <select
          className={field}
          aria-label={t("category")}
          value={type}
          onChange={(e) => setType(e.target.value as ImplantType | "all")}
          data-testid="implant-type"
        >
          <option value="all">{t("types.all")}</option>
          {IMPLANT_TYPES.map((k) => (
            <option key={k} value={k}>
              {t(`types.${k}`)}
            </option>
          ))}
        </select>
        {makers.length > 1 && (
          <select
            className={field}
            aria-label={t("manufacturer")}
            value={maker}
            onChange={(e) => setMaker(e.target.value)}
            data-testid="implant-manufacturer"
          >
            <option value="">{t("allManufacturers")}</option>
            {makers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={favOnly}
            onChange={(e) => setFavOnly(e.target.checked)}
            data-testid="implant-favorites-only"
          />
          {t("favoritesOnly")}
        </label>
        <ul
          className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border"
          data-testid="implant-list"
        >
          {results.length === 0 && (
            <li className="p-2 text-xs text-muted">
              {favOnly && favorites.size === 0 ? t("noFavorite") : t("noResult")}
            </li>
          )}
          {results.map((e) => {
            const fav = favorites.has(e.def.id);
            const name = localizedName(e.def, locale);
            return (
              <li key={e.def.id} className="flex items-center">
                <button
                  className="shrink-0 rounded p-1.5 text-muted hover:text-warning"
                  aria-pressed={fav}
                  aria-label={t(fav ? "unfavorite" : "favorite", { name })}
                  title={t(fav ? "unfavorite" : "favorite", { name })}
                  onClick={() => flipFavorite(e.def.id)}
                  data-testid="implant-favorite"
                >
                  <Star size={14} className={cn(fav && "fill-warning text-warning")} />
                </button>
                <button
                  className={cn(
                    "flex min-w-0 flex-1 items-baseline justify-between gap-2 py-1.5 pr-2 text-left hover:bg-surface-2",
                    e.def.id === pickedId && "bg-surface-2 font-medium",
                  )}
                  aria-pressed={e.def.id === pickedId}
                  onClick={() => {
                    setPickedId(e.def.id);
                    setSizeId(e.def.sizes[0]!.id);
                  }}
                >
                  <span className="min-w-0 truncate">{name}</span>
                  <span className="shrink-0 text-xs text-muted">
                    {e.source === "custom" ? e.def.manufacturer : t(`types.${e.def.type}`)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {picked && size && (
          <div className="space-y-2 rounded-md border border-border p-2.5">
            <p className="font-medium">{localizedName(picked.def, locale)}</p>
            {picked.def.notes && <p className="text-xs text-muted">{picked.def.notes}</p>}
            <select
              className={field}
              aria-label={t("sizeLabel")}
              value={size.id}
              onChange={(e) => setSizeId(e.target.value)}
              data-testid="implant-size"
            >
              {picked.def.sizes.map((sz) => (
                <option key={sz.id} value={sz.id}>
                  {sizeOptionText(picked, sz, sizeText)}
                </option>
              ))}
            </select>
            <button
              className={btnPrimary}
              disabled={!calibrated}
              onClick={place}
              aria-pressed={ctx.pick?.hint === t("placeHint")}
              data-testid="implant-place"
            >
              <Crosshair size={14} /> {t("place")}
            </button>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{t("selected")}</h3>
        {collisions.size > 0 && (
          <p
            className="flex gap-1.5 text-xs text-warning"
            role="status"
            data-testid="implant-collisions"
          >
            <TriangleAlert size={14} className="shrink-0" aria-hidden />
            {t("collisionCount", { count: collisions.size })}
          </p>
        )}
        {selected && isImplant(selected) ? (
          <ImplantControls
            o={selected}
            ctx={ctx}
            library={library}
            labelFor={labelFor}
            overlaps={(collisions.get(selected.id) ?? []).map((id) => {
              const other = findObject(plan, id);
              return other && isImplant(other) ? other.label || other.catalogSnapshot.name : id;
            })}
          />
        ) : (
          <p className="text-xs text-muted">{t("selectHelp")}</p>
        )}
      </section>

      <CustomImplants library={library} />

      <p className="text-xs text-muted">{t("genericNotice")}</p>
      <p className="text-xs text-muted">{ta("disclaimer")}</p>
    </div>
  );
}

function ImplantControls({
  o,
  ctx,
  library,
  labelFor,
  overlaps,
}: {
  o: ImplantObject;
  ctx: ExtensionContext;
  library: LibraryEntry[];
  labelFor: (e: LibraryEntry, s: ImplantSize) => string;
  overlaps: string[];
}) {
  const t = useTranslations("implants");
  const locale = useLocale();
  const sizeText = useSizeText();
  const { dispatch } = ctx;
  const editable = isEditable(ctx.plan, o);
  const entry = library.find((e) => e.def.id === o.implantId);
  const set = (fn: (cur: ImplantObject) => ImplantObject) =>
    dispatch({
      type: "apply",
      fn: (p) => {
        const cur = findObject(p, o.id);
        return cur && isImplant(cur) ? replaceObject(p, fn(cur)) : p;
      },
    });
  const snap = o.catalogSnapshot;
  const dims = snap.shape && snap.dimensionsMm ? sizeText(snap.shape, snap.dimensionsMm) : "";
  const currentSize = entry ? findSize(entry.def, o.sizeId) : undefined;

  return (
    <div className="space-y-2 rounded-md border border-border p-2.5" data-testid="implant-controls">
      <p className="font-medium">{snap.name}</p>
      <p className="text-xs text-muted">
        {snap.manufacturer}
        {dims && ` · ${dims}`}
        {snap.reference && ` · ${t("reference")} ${snap.reference}`}
      </p>
      {entry ? (
        <select
          className={field}
          aria-label={t("sizeLabel")}
          value={o.sizeId}
          disabled={!editable}
          onChange={(e) => {
            const next = findSize(entry.def, e.target.value);
            if (!next) return;
            const prev = currentSize ? labelFor(entry, currentSize) : "";
            set((cur) =>
              withSize(cur, entry.def, next, localizedName(entry.def, locale), {
                prev,
                next: labelFor(entry, next),
              }),
            );
          }}
          data-testid="implant-size-selected"
        >
          {entry.def.sizes.map((sz) => (
            <option key={sz.id} value={sz.id}>
              {sizeOptionText(entry, sz, sizeText)}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-xs text-muted">{t("notInLibrary")}</p>
      )}
      <NumberField
        key={`r${o.rotationDeg}`}
        label={t("rotation")}
        value={o.rotationDeg}
        unit="°"
        step={1}
        onCommit={(v) => set((cur) => ({ ...cur, rotationDeg: normalizeRotation(v) }))}
        testId="implant-rotation"
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          className={btn}
          disabled={!editable}
          onClick={() =>
            set((cur) => ({ ...cur, rotationDeg: normalizeRotation(cur.rotationDeg - 90) }))
          }
          aria-label={t("rotateLeft")}
          title={t("rotateLeft")}
        >
          <RotateCcw size={14} /> 90°
        </button>
        <button
          className={btn}
          disabled={!editable}
          onClick={() =>
            set((cur) => ({ ...cur, rotationDeg: normalizeRotation(cur.rotationDeg + 90) }))
          }
          aria-label={t("rotateRight")}
          title={t("rotateRight")}
        >
          <RotateCw size={14} /> 90°
        </button>
        <button
          className={cn(btn, o.flipped && "bg-surface-2")}
          disabled={!editable}
          aria-pressed={o.flipped}
          onClick={() => set((cur) => ({ ...cur, flipped: !cur.flipped }))}
          data-testid="implant-flip"
        >
          <FlipHorizontal2 size={14} /> {t("flip")}
        </button>
      </div>
      {overlaps.length > 0 && (
        <p className="flex gap-1.5 text-xs text-warning" role="alert" data-testid="implant-overlap">
          <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
          {t("collision", { names: overlaps.join(", ") })}
        </p>
      )}
      <p className="text-xs text-muted">{t("handles")}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ import */

function CustomImplants({ library }: { library: LibraryEntry[] }) {
  const t = useTranslations("implants.import");
  const locale = useLocale();
  const repo = useRepository();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<{ count: number; issues: ImportIssue[] } | null>(null);
  const custom = library.filter((e) => e.source === "custom");
  const genericIds = new Set(library.filter((e) => e.source === "generic").map((e) => e.def.id));
  const refresh = () => qc.invalidateQueries({ queryKey: customImplantsKey });

  const importFiles = useMutation({
    mutationFn: async (files: File[]) => {
      let ok: ImplantDefinition[] = [];
      const issues: ImportIssue[] = [];
      for (const f of files) {
        const r = parseImplantFile(f.name, await f.text());
        issues.push(...r.issues.map((i) => ({ ...i, where: `${f.name} · ${i.where}` })));
        for (const imp of r.implants) {
          if (genericIds.has(imp.id))
            issues.push({ where: `${f.name} · ${imp.id}`, message: t("reservedId") });
          else ok = [...ok.filter((x) => x.id !== imp.id), imp];
        }
      }
      if (ok.length) await repo.saveCustomImplants(ok);
      setReport({ count: ok.length, issues });
    },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => repo.deleteCustomImplant(id),
    onSettled: refresh,
  });
  const template = () => {
    const url = URL.createObjectURL(new Blob([CSV_TEMPLATE], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "orthoplan-implants-modele.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-2">
      <h3 className={h3}>{t("title")}</h3>
      <p className="text-xs text-muted">{t("help")}</p>
      <div className="flex flex-wrap gap-1.5">
        <button
          className={btn}
          onClick={() => input.current?.click()}
          disabled={importFiles.isPending}
          data-testid="implant-import"
        >
          <Upload size={14} /> {importFiles.isPending ? t("importing") : t("button")}
        </button>
        <button className={btn} onClick={template}>
          <Download size={14} /> {t("template")}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) importFiles.mutate(files);
        }}
        data-testid="implant-import-input"
      />
      {importFiles.isError && (
        <p className="text-xs text-danger" role="alert">
          {t("failed")}
        </p>
      )}
      {report && (
        <div className="space-y-1 text-xs" role="status" data-testid="implant-import-report">
          <p>{t("result", { count: report.count })}</p>
          {report.issues.length > 0 && (
            <ul className="max-h-32 list-disc overflow-y-auto pl-4 text-danger">
              {report.issues.slice(0, 20).map((i, k) => (
                <li key={k}>
                  {i.where} : {i.message}
                </li>
              ))}
              {report.issues.length > 20 && (
                <li>{t("more", { count: report.issues.length - 20 })}</li>
              )}
            </ul>
          )}
        </div>
      )}
      {custom.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {custom.map((e) => (
            <li key={e.def.id} className="flex items-center justify-between gap-2 px-2 py-1.5">
              <span className="min-w-0 truncate">
                {localizedName(e.def, locale)}{" "}
                <span className="text-xs text-muted">
                  · {e.def.manufacturer} · {t("sizes", { count: e.def.sizes.length })}
                </span>
              </span>
              <button
                className="rounded p-1 text-muted hover:bg-surface-2 hover:text-danger"
                onClick={() => remove.mutate(e.def.id)}
                aria-label={t("delete", { name: localizedName(e.def, locale) })}
                title={t("delete", { name: localizedName(e.def, locale) })}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
