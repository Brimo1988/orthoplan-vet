"use client";
/**
 * Phase 5 — bibliothèque d'implants génériques, branchée sur l'atelier par son mécanisme
 * d'extension :
 *  - repère écran : implants dessinés à l'échelle (calibration), trous, collisions, poignée de
 *    rotation ;
 *  - panneau « Implants » : recherche, filtres type / fabricant / favoris, boîte à outils des
 *    implants récents, placement, réglage de la taille et de l'orientation, import CSV/JSON.
 *
 * Les formes sont GÉNÉRIQUES (paramétriques) : elles aident à estimer une taille, elles ne
 * remplacent ni les gabarits du fabricant ni l'appréciation du chirurgien.
 */
import {
  CSV_TEMPLATE,
  DEMO_CATALOG,
  IMPLANT_TYPES,
  filterCatalog,
  manufacturersOf,
  mergeCatalogs,
  parseCatalogFile,
  buildImplantObject,
  withSize,
  normalizeDeg,
  type Implant,
  type ImplantType,
  type ImportResult,
} from "@orthoplan/implants";
import type { Plan, Point } from "@orthoplan/plan-schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  Plus,
  RotateCcw,
  RotateCw,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Circle, Group, Label, Line, Shape, Tag, Text } from "react-konva";
import { useRepository } from "@/lib/data/repository-context";
import { addObject, findObject, replaceObject } from "@/lib/workshop/plan-ops";
import {
  DEFAULT_FINISH_COLOR,
  IMPLANT_FINISHES,
  RECENT_KEY,
  finishOf,
  isImplant,
  metalStops,
  parseRecent,
  placeImplants,
  pushRecent,
  type RecentEntry,
} from "@/lib/workshop/implant-library";
import { screenToImage } from "@/lib/workshop/viewport";
import { cn } from "@/lib/utils";
import { NumberField, btn, btnPrimary, h3 } from "./planning";
import type { ExtensionContext, WorkshopExtension } from "./workshop-editor";

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const COLLISION_COLOR = "#FF6B6B";
const flat = (pts: Point[]) => pts.flatMap((p) => [p.x, p.y]);

/* ------------------------------------------------------------------ données */

const implantKeys = {
  custom: ["implants", "custom"] as const,
  favorites: ["implants", "favorites"] as const,
};

export interface ImplantCatalog {
  all: Implant[];
  byId: (id: string) => Implant | undefined;
  favorites: Set<string>;
  toggleFavorite: (id: string) => void;
  importFile: (file: File) => Promise<ImportResult & { saved: number }>;
  deleteCustom: (id: string) => void;
  custom: Implant[];
}

export function useImplantCatalog(): ImplantCatalog {
  const repo = useRepository();
  const qc = useQueryClient();
  const customQ = useQuery({
    queryKey: implantKeys.custom,
    queryFn: () => repo.listCustomImplants(),
  });
  const favQ = useQuery({
    queryKey: implantKeys.favorites,
    queryFn: () => repo.listImplantFavorites(),
  });
  const custom = useMemo(() => customQ.data ?? [], [customQ.data]);
  const all = useMemo(() => mergeCatalogs(DEMO_CATALOG, custom), [custom]);
  const index = useMemo(() => new Map(all.map((i) => [i.id, i])), [all]);
  const favorites = useMemo(() => new Set(favQ.data ?? []), [favQ.data]);

  const fav = useMutation({
    mutationFn: ({ id, on }: { id: string; on: boolean }) => repo.setImplantFavorite(id, on),
    onMutate: ({ id, on }) => {
      qc.setQueryData<string[]>(implantKeys.favorites, (old = []) =>
        on ? [...old.filter((x) => x !== id), id] : old.filter((x) => x !== id),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: implantKeys.favorites }),
  });
  const del = useMutation({
    mutationFn: (id: string) => repo.deleteCustomImplant(id),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: implantKeys.custom });
      void qc.invalidateQueries({ queryKey: implantKeys.favorites });
    },
  });

  const importFile = useCallback(
    async (file: File) => {
      const result = parseCatalogFile(file.name, await file.text());
      if (result.implants.length > 0) {
        await repo.saveCustomImplants(result.implants);
        await qc.invalidateQueries({ queryKey: implantKeys.custom });
      }
      return { ...result, saved: result.implants.length };
    },
    [repo, qc],
  );

  return {
    all,
    byId: (id) => index.get(id),
    favorites,
    toggleFavorite: (id) => fav.mutate({ id, on: !favorites.has(id) }),
    importFile,
    deleteCustom: (id) => del.mutate(id),
    custom,
  };
}

/* -------------------------------------------------------- boîte à outils (local) */

const recentListeners = new Set<() => void>();
function subscribeRecent(cb: () => void) {
  recentListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    recentListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readRecentRaw(): string | null {
  try {
    return localStorage.getItem(RECENT_KEY);
  } catch {
    return null;
  }
}
function useRecent(): [RecentEntry[], (e: RecentEntry) => void] {
  const raw = useSyncExternalStore(subscribeRecent, readRecentRaw, () => null);
  const list = useMemo(() => parseRecent(raw), [raw]);
  const push = useCallback(
    (e: RecentEntry) => {
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(list, e)));
      } catch {
        /* stockage indisponible (navigation privée) : la boîte à outils reste vide */
      }
      recentListeners.forEach((cb) => cb());
    },
    [list],
  );
  return [list, push];
}

/* ------------------------------------------------------------------ extension */

export function useImplantExtension(): WorkshopExtension {
  const t = useTranslations("implants");
  const catalog = useImplantCatalog();
  return useMemo<WorkshopExtension>(
    () => ({
      panelTabs: (ctx) => [
        ["implants", t("tab"), <ImplantsPanel key="i" ctx={ctx} catalog={catalog} />],
      ],
      screenOverlays: (ctx) => <ImplantOverlay ctx={ctx} byId={catalog.byId} />,
      // « Voir sans tracés » garde les implants, sans étiquette ni sélection (D71).
      bareOverlays: (ctx) => <ImplantOverlay ctx={ctx} byId={catalog.byId} bare />,
    }),
    [t, catalog],
  );
}

/** Calque cible des implants (ordre par défaut : mesures, ostéotomie, implants). */
function implantLayerOf(plan: Plan, fallback: string): string {
  return [...plan.layers].sort((a, b) => a.order - b.order)[2]?.id ?? fallback;
}

/* ------------------------------------------------------------------ repère écran */

/** Direction unitaire à l'écran d'un vecteur donné en repère image, posé en `at`. */
function screenDir(s: (p: Point) => Point, at: Point, v: Point): Point {
  const a = s(at);
  const b = s({ x: at.x + v.x, y: at.y + v.y });
  const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / n, y: (b.y - a.y) / n };
}

interface MetalHole {
  c: Point;
  r: number;
  /** Distance entre les centres des demi-cercles (trou oblong), 0 pour un trou rond. */
  len: number;
  dir: Point | null;
}

function holePath(ctx: CanvasRenderingContext2D, h: MetalHole, grow = 0) {
  const r = h.r + grow;
  if (!h.len || !h.dir) {
    ctx.moveTo(h.c.x + r, h.c.y);
    ctx.arc(h.c.x, h.c.y, r, 0, Math.PI * 2);
    return;
  }
  const a = Math.atan2(h.dir.y, h.dir.x);
  const hx = (h.dir.x * h.len) / 2;
  const hy = (h.dir.y * h.len) / 2;
  ctx.moveTo(
    h.c.x + hx + r * Math.cos(a - Math.PI / 2),
    h.c.y + hy + r * Math.sin(a - Math.PI / 2),
  );
  ctx.arc(h.c.x + hx, h.c.y + hy, r, a - Math.PI / 2, a + Math.PI / 2);
  ctx.arc(h.c.x - hx, h.c.y - hy, r, a + Math.PI / 2, a + (3 * Math.PI) / 2);
  ctx.closePath();
}

/**
 * Dessine un implant comme une pièce métallique (plaque ou vis) : dégradé « acier » dans
 * l'épaisseur, trous réellement évidés (la radiographie reste visible au travers), fraisure
 * autour de chaque trou et ombre portée. Rendu générique, sans reprendre un modèle commercial.
 */
function drawMetalImplant(
  ctx: CanvasRenderingContext2D,
  m: {
    outline: Point[];
    holes: MetalHole[];
    details: Point[][];
    axis: Point;
    colliding: boolean;
    accent: string | null;
    /** Teinte du métal (couleur de l'objet). */
    finish: string;
  },
) {
  if (m.outline.length < 3) return;
  const n = { x: -m.axis.y, y: m.axis.x };
  const cx = m.outline.reduce((a, p) => a + p.x, 0) / m.outline.length;
  const cy = m.outline.reduce((a, p) => a + p.y, 0) / m.outline.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of m.outline) {
    const d = (p.x - cx) * n.x + (p.y - cy) * n.y;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(m.outline[0]!.x, m.outline[0]!.y);
    for (const p of m.outline.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    for (const h of m.holes) holePath(ctx, h);
  };
  const grad = ctx.createLinearGradient(cx + n.x * lo, cy + n.y * lo, cx + n.x * hi, cy + n.y * hi);
  for (const [at, c] of metalStops(m.finish)) grad.addColorStop(at, c);

  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 1.5;
  ctx.shadowOffsetY = 2;
  body();
  ctx.fillStyle = grad;
  ctx.fill("evenodd");
  ctx.restore();

  ctx.save();
  if (m.colliding) {
    body();
    ctx.fillStyle = "rgba(255,90,90,0.38)";
    ctx.fill("evenodd");
  }
  // Fraisures : liseré clair autour du trou, arête sombre à l'intérieur.
  for (const h of m.holes) {
    ctx.beginPath();
    holePath(ctx, h, Math.max(0.8, h.r * 0.28));
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = Math.max(0.8, h.r * 0.22);
    ctx.stroke();
    ctx.beginPath();
    holePath(ctx, h);
    ctx.strokeStyle = "rgba(18,22,27,0.9)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  // Filets, cône… en trait sombre fin.
  ctx.strokeStyle = "rgba(25,30,36,0.8)";
  ctx.lineWidth = 1;
  for (const d of m.details) {
    if (d.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(d[0]!.x, d[0]!.y);
    for (const p of d.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  // Arête de la pièce, puis surlignage de sélection.
  ctx.beginPath();
  ctx.moveTo(m.outline[0]!.x, m.outline[0]!.y);
  for (const p of m.outline.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.strokeStyle = "rgba(20,24,29,0.95)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  if (m.accent) {
    ctx.strokeStyle = m.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function ImplantOverlay({
  ctx,
  byId,
  bare = false,
}: {
  ctx: ExtensionContext;
  byId: (id: string) => Implant | undefined;
  /** Vue sans tracés : implant seul, sans étiquette, poignée ni zone de saisie. */
  bare?: boolean;
}) {
  const { plan, s } = ctx;
  const items = useMemo(() => placeImplants(plan, byId), [plan, byId]);
  const locale = useLocale();
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (
    <>
      {items.map(({ object: o, placed, rotateHandle, colliding }) => {
        const selected = !bare && o.id === ctx.selection;
        const color = colliding ? COLLISION_COLOR : o.style.color;
        const pos = s(o.position);
        if (!placed) {
          if (bare) return null;
          // Pas de calibration (ou implant introuvable) : simple repère cliquable.
          return (
            <Group key={o.id}>
              <Circle
                x={pos.x}
                y={pos.y}
                radius={9}
                stroke={color}
                strokeWidth={2}
                dash={[3, 3]}
                fill="rgba(10,12,15,0.4)"
                objId={o.id}
              />
              {o.style.labelVisible && (
                <Label x={pos.x + 12} y={pos.y + 8} listening={false}>
                  <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
                  <Text text={o.label} fill={color} fontSize={12} fontFamily={FONT} padding={4} />
                </Label>
              )}
            </Group>
          );
        }
        const outline = placed.outline.map(s);
        const handle = rotateHandle ? s(rotateHandle) : null;
        const scale = Math.hypot(
          s({ x: 1, y: 0 }).x - s({ x: 0, y: 0 }).x,
          s({ x: 1, y: 0 }).y - s({ x: 0, y: 0 }).y,
        );
        return (
          <Group key={o.id}>
            {/* Rendu « métal » : contour + trous évidés en un seul tracé pair-impair, dégradé
                métallique dans l'épaisseur, fraisures autour des trous, ombre portée. */}
            <Shape
              listening={false}
              sceneFunc={(c) =>
                drawMetalImplant(c._context, {
                  outline,
                  holes: placed.holes.map((h) => {
                    const ctr = s(h);
                    const dir = h.dir ? screenDir(s, h, h.dir) : null;
                    return {
                      c: ctr,
                      r: Math.max(1, h.r * scale),
                      len: h.len && dir ? h.len * scale : 0,
                      dir,
                    };
                  }),
                  details: placed.details.map((d) => d.map(s)),
                  axis: screenDir(s, o.position, {
                    x: Math.cos((o.rotationDeg * Math.PI) / 180),
                    y: Math.sin((o.rotationDeg * Math.PI) / 180),
                  }),
                  colliding,
                  accent: selected ? "#2EC4D6" : null,
                  finish: o.style.color,
                })
              }
            />
            {/* Zone de saisie (invisible) : sélection et déplacement de l'implant. */}
            <Line
              points={flat(outline)}
              closed
              fill="rgba(0,0,0,0.002)"
              strokeEnabled={false}
              hitStrokeWidth={12}
              objId={o.id}
            />
            {selected && handle && (
              <>
                <Line
                  points={[pos.x, pos.y, handle.x, handle.y]}
                  stroke={color}
                  strokeWidth={1}
                  dash={[4, 4]}
                  listening={false}
                />
                <Circle
                  x={handle.x}
                  y={handle.y}
                  radius={8}
                  fill="#0A0C0F"
                  stroke={color}
                  strokeWidth={2}
                  hitStrokeWidth={16}
                  objId={o.id}
                  handleKey="rotate"
                />
              </>
            )}
            {!bare && o.style.labelVisible && (
              // Étiquette à droite de l'implant (et non sur sa position) : lisible même empilé.
              <Label
                x={Math.max(...outline.map((q) => q.x)) + 8}
                y={Math.min(...outline.map((q) => q.y))}
                listening={false}
              >
                <Tag fill="rgba(10,12,15,0.78)" cornerRadius={3} />
                <Text
                  text={`${o.label} · ↻ ${nf.format(o.rotationDeg)}°${colliding ? " · ⚠" : ""}`}
                  fill={color}
                  fontSize={12}
                  fontFamily={FONT}
                  padding={4}
                />
              </Label>
            )}
          </Group>
        );
      })}
    </>
  );
}

/* ------------------------------------------------------------------ panneau */

const select =
  "h-8 w-full rounded-md border border-border bg-surface-2 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary";
const MAX_LISTED = 40;

function ImplantsPanel({ ctx, catalog }: { ctx: ExtensionContext; catalog: ImplantCatalog }) {
  const t = useTranslations("implants");
  const { plan, dispatch } = ctx;
  const [text, setText] = useState("");
  const [type, setType] = useState<ImplantType | "">("");
  const [manufacturer, setManufacturer] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [recent, pushRecentEntry] = useRecent();

  const results = useMemo(
    () =>
      filterCatalog(
        catalog.all,
        {
          text,
          ...(type ? { type } : {}),
          ...(manufacturer ? { manufacturer } : {}),
          favoritesOnly,
        },
        catalog.favorites,
      ),
    [catalog.all, catalog.favorites, text, type, manufacturer, favoritesOnly],
  );
  const manufacturers = useMemo(() => manufacturersOf(catalog.all), [catalog.all]);
  const selected = ctx.selection ? findObject(plan, ctx.selection) : undefined;
  const calibrated = plan.calibration !== null;

  const place = (implant: Implant, sizeId: string) => {
    const size = implant.sizes.find((s) => s.id === sizeId);
    if (!size) return;
    if (!calibrated) {
      ctx.flash(t("needCalibration"));
      return;
    }
    const center = screenToImage(ctx.viewport, plan.image, {
      x: ctx.size.width / 2,
      y: ctx.size.height / 2,
    });
    const o = buildImplantObject(implant, size, {
      id: crypto.randomUUID(),
      layerId: implantLayerOf(plan, ctx.activeLayerId),
      now: new Date().toISOString(),
      position: center,
      color: DEFAULT_FINISH_COLOR,
    });
    dispatch({ type: "apply", fn: (p) => addObject(p, o) });
    ctx.onSelect(o.id);
    pushRecentEntry({ implantId: implant.id, sizeId: size.id });
  };

  const recentItems = recent.flatMap((r) => {
    const implant = catalog.byId(r.implantId);
    const size = implant?.sizes.find((s) => s.id === r.sizeId);
    return implant && size ? [{ implant, size }] : [];
  });

  return (
    <div className="space-y-5 text-sm" data-testid="implants-panel">
      {!calibrated && (
        <p className="rounded-md border border-warning/50 bg-warning/10 p-2 text-xs" role="status">
          {t("needCalibration")}
        </p>
      )}

      {isImplant(selected) && (
        <SelectedImplant
          o={selected}
          ctx={ctx}
          implant={catalog.byId(selected.implantId)}
          byId={catalog.byId}
        />
      )}

      {recentItems.length > 0 && (
        <section className="space-y-2">
          <h3 className={h3}>{t("recent")}</h3>
          <div className="flex flex-wrap gap-1.5">
            {recentItems.map(({ implant, size }) => (
              <button
                key={implant.id}
                className={btn}
                onClick={() => place(implant, size.id)}
                title={t("placeAgain")}
              >
                <Plus size={14} /> {implant.name} · {size.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className={h3}>{t("library")}</h3>
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          className={select}
          data-testid="implant-search"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            className={select}
            value={type}
            onChange={(e) => setType(e.target.value as ImplantType | "")}
            aria-label={t("filterType")}
          >
            <option value="">{t("allTypes")}</option>
            {IMPLANT_TYPES.map((k) => (
              <option key={k} value={k}>
                {t(`types.${k}`)}
              </option>
            ))}
          </select>
          <select
            className={select}
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
            aria-label={t("filterManufacturer")}
          >
            <option value="">{t("allManufacturers")}</option>
            {manufacturers.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={favoritesOnly}
            onChange={(e) => setFavoritesOnly(e.target.checked)}
          />
          {t("favoritesOnly")}
        </label>
        <p className="text-xs text-muted" aria-live="polite">
          {t("count", { n: results.length })}
        </p>
        <ul
          className="divide-y divide-border rounded-md border border-border"
          data-testid="implant-list"
        >
          {results.slice(0, MAX_LISTED).map((i) => (
            <ImplantRow
              key={i.id}
              implant={i}
              open={open === i.id}
              onToggle={() => setOpen(open === i.id ? null : i.id)}
              favorite={catalog.favorites.has(i.id)}
              onFavorite={() => catalog.toggleFavorite(i.id)}
              onPlace={(sizeId) => place(i, sizeId)}
              disabled={!calibrated}
            />
          ))}
        </ul>
        {results.length > MAX_LISTED && (
          <p className="text-xs text-muted">{t("refine", { n: results.length - MAX_LISTED })}</p>
        )}
      </section>

      <ImportSection catalog={catalog} />

      <p className="text-xs text-muted">{t("disclaimer")}</p>
    </div>
  );
}

function ImplantRow({
  implant,
  open,
  onToggle,
  favorite,
  onFavorite,
  onPlace,
  disabled,
}: {
  implant: Implant;
  open: boolean;
  onToggle: () => void;
  favorite: boolean;
  onFavorite: () => void;
  onPlace: (sizeId: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("implants");
  const [sizeId, setSizeId] = useState(implant.sizes[0]!.id);
  return (
    <li className="p-2">
      <div className="flex items-center gap-2">
        <button
          className="rounded p-1 text-muted hover:text-fg"
          onClick={onFavorite}
          aria-pressed={favorite}
          aria-label={favorite ? t("unfavorite") : t("favorite")}
          title={favorite ? t("unfavorite") : t("favorite")}
        >
          <Star size={15} className={cn(favorite && "fill-warning text-warning")} />
        </button>
        <button className="min-w-0 flex-1 text-left" onClick={onToggle} aria-expanded={open}>
          <span className="block truncate font-medium">{implant.name}</span>
          <span className="block truncate text-xs text-muted">
            {t(`types.${implant.type}`)} · {t("sizes", { n: implant.sizes.length })}
            {implant.source === "custom" ? ` · ${implant.manufacturer}` : ""}
          </span>
        </button>
      </div>
      {open && (
        <div className="mt-2 flex items-center gap-2">
          <select
            className={select}
            value={sizeId}
            onChange={(e) => setSizeId(e.target.value)}
            aria-label={t("size")}
          >
            {implant.sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            className={btnPrimary}
            onClick={() => onPlace(sizeId)}
            disabled={disabled}
            data-testid="implant-place"
          >
            <Plus size={14} /> {t("place")}
          </button>
        </div>
      )}
    </li>
  );
}

function SelectedImplant({
  o,
  ctx,
  implant,
  byId,
}: {
  o: Extract<Plan["objects"][number], { type: "implant" }>;
  ctx: ExtensionContext;
  implant: Implant | undefined;
  byId: (id: string) => Implant | undefined;
}) {
  const t = useTranslations("implants");
  const { dispatch } = ctx;
  const update = (fn: (cur: typeof o) => typeof o) =>
    dispatch({
      type: "apply",
      fn: (p) => {
        const cur = findObject(p, o.id);
        return isImplant(cur) ? replaceObject(p, fn(cur)) : p;
      },
    });
  const colliding = useMemo(
    () => placeImplants(ctx.plan, byId).some((p) => p.object.id === o.id && p.colliding),
    [ctx.plan, byId, o.id],
  );
  return (
    <section
      className="space-y-2 rounded-md border border-border p-2.5"
      data-testid="implant-controls"
    >
      <p className="font-medium">{o.label}</p>
      {implant ? (
        <label className="flex items-center justify-between gap-2">
          <span>{t("size")}</span>
          <select
            className={cn(select, "w-40")}
            value={o.sizeId}
            onChange={(e) => {
              const size = implant.sizes.find((s) => s.id === e.target.value);
              if (size) update((cur) => withSize(cur, implant, size));
            }}
            data-testid="implant-size"
          >
            {implant.sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {implant ? (
        <SizeStepper
          implant={implant}
          sizeId={o.sizeId}
          onPick={(size) => update((cur) => withSize(cur, implant, size))}
        />
      ) : (
        <p className="text-xs text-muted">{t("missing")}</p>
      )}
      <div className="space-y-1">
        <span>{t("finish.label")}</span>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t("finish.label")}>
          {IMPLANT_FINISHES.map((f) => {
            const on = finishOf(o.style.color).key === f.key;
            const stops = metalStops(f.color);
            return (
              <button
                key={f.key}
                role="radio"
                aria-checked={on}
                title={t(`finish.${f.key}`)}
                aria-label={t(`finish.${f.key}`)}
                onClick={() =>
                  update((cur) => ({ ...cur, style: { ...cur.style, color: f.color } }))
                }
                className={cn(
                  "h-8 w-8 rounded-full border-2",
                  on ? "border-primary" : "border-border",
                )}
                style={{
                  background: `linear-gradient(135deg, ${stops
                    .map(([at, c]) => `${c} ${Math.round(at * 100)}%`)
                    .join(", ")})`,
                }}
                data-testid={`implant-finish-${f.key}`}
              />
            );
          })}
        </div>
      </div>
      <NumberField
        key={`r${o.rotationDeg}`}
        label={t("rotation")}
        value={o.rotationDeg}
        unit="°"
        onCommit={(v) => update((cur) => ({ ...cur, rotationDeg: normalizeDeg(v) }))}
        testId="implant-rotation"
      />
      <div className="flex flex-wrap gap-2">
        <IconBtn
          label={t("rotateLeft")}
          onClick={() =>
            update((cur) => ({ ...cur, rotationDeg: normalizeDeg(cur.rotationDeg - 5) }))
          }
        >
          <RotateCcw size={14} /> −5°
        </IconBtn>
        <IconBtn
          label={t("rotateRight")}
          onClick={() =>
            update((cur) => ({ ...cur, rotationDeg: normalizeDeg(cur.rotationDeg + 5) }))
          }
        >
          <RotateCw size={14} /> +5°
        </IconBtn>
        <IconBtn
          label={t("flip")}
          pressed={o.flipped}
          onClick={() => update((cur) => ({ ...cur, flipped: !cur.flipped }))}
        >
          <FlipHorizontal2 size={14} /> {t("flip")}
        </IconBtn>
      </div>
      {colliding && (
        <p className="text-xs text-danger" role="status" data-testid="implant-collision">
          {t("collision")}
        </p>
      )}
      <p className="text-xs text-muted">{t("handles")}</p>
    </section>
  );
}

/** Taille précédente / suivante en un toucher (la liste reste disponible au-dessus). */
function SizeStepper({
  implant,
  sizeId,
  onPick,
}: {
  implant: Implant;
  sizeId: string;
  onPick: (size: Implant["sizes"][number]) => void;
}) {
  const t = useTranslations("implants");
  const i = implant.sizes.findIndex((s) => s.id === sizeId);
  const prev = i > 0 ? implant.sizes[i - 1] : undefined;
  const next = i >= 0 ? implant.sizes[i + 1] : undefined;
  return (
    <div className="flex items-center justify-between gap-2">
      <IconBtn label={t("sizeSmaller")} onClick={() => prev && onPick(prev)}>
        <ChevronLeft size={14} /> {t("sizeSmaller")}
      </IconBtn>
      <span className="tabular text-xs text-muted">
        {i + 1} / {implant.sizes.length}
      </span>
      <IconBtn label={t("sizeLarger")} onClick={() => next && onPick(next)}>
        {t("sizeLarger")} <ChevronRight size={14} />
      </IconBtn>
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      className={cn(btn, pressed && "bg-primary text-primary-fg")}
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
    >
      {children}
    </button>
  );
}

const TEMPLATE_NAME = "modele-implants.csv";

/**
 * Télécharge le modèle CSV. Sur iPhone et iPad (Safari, application sur l'écran d'accueil), un
 * lien « data: » avec l'attribut download ne fait rien : on passe par la feuille de partage
 * (« Enregistrer dans Fichiers ») quand elle accepte les fichiers, sinon par un lien « blob: ».
 */
async function downloadTemplate() {
  // BOM UTF-8 : Excel et Numbers lisent alors correctement les accents.
  const blob = new Blob(["\uFEFF", CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
  const touch = window.matchMedia?.("(pointer: coarse)").matches;
  if (touch && typeof File !== "undefined" && navigator.canShare) {
    const file = new File([blob], TEMPLATE_NAME, { type: "text/csv" });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        // Partage annulé par l'utilisateur : rien d'autre à faire.
        if (e instanceof DOMException && e.name === "AbortError") return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = TEMPLATE_NAME;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function ImportSection({ catalog }: { catalog: ImplantCatalog }) {
  const t = useTranslations("implants");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(ImportResult & { saved: number }) | null>(null);
  const [failed, setFailed] = useState(false);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    setResult(null);
    try {
      setResult(await catalog.importFile(file));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-2">
      <h3 className={h3}>{t("import.title")}</h3>
      <p className="text-xs text-muted">{t("import.help")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className={cn(btn, "cursor-pointer", busy && "pointer-events-none opacity-40")}>
          <Upload size={14} /> {busy ? t("import.busy") : t("import.choose")}
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="sr-only"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
            data-testid="implant-import"
          />
        </label>
        <button
          type="button"
          className="text-xs text-primary underline"
          onClick={() => void downloadTemplate()}
          data-testid="implant-template"
        >
          {t("import.template")}
        </button>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted">{t("import.showTemplate")}</summary>
        <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-surface-2 p-2 text-[11px] select-all">
          {CSV_TEMPLATE}
        </pre>
      </details>
      {failed && (
        <p className="text-xs text-danger" role="alert">
          {t("import.failed")}
        </p>
      )}
      {result && (
        <div className="space-y-1 text-xs" role="status" data-testid="implant-import-result">
          <p>{t("import.done", { n: result.saved })}</p>
          {result.issues.length > 0 && (
            <>
              <p className="text-danger">{t("import.errors", { n: result.issues.length })}</p>
              <ul className="list-disc pl-4 text-muted">
                {result.issues.slice(0, 5).map((e, i) => (
                  <li key={i}>
                    {t("import.where", { where: e.where })} {e.message}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {catalog.custom.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">
          {catalog.custom.map((i) => (
            <li key={i.id} className="flex items-center gap-2 p-2">
              <span className="min-w-0 flex-1 truncate">
                {i.name} <span className="text-muted">· {i.manufacturer}</span>
              </span>
              <button
                className="rounded p-1 text-muted hover:text-danger"
                onClick={() => catalog.deleteCustom(i.id)}
                aria-label={t("import.delete", { name: i.name })}
                title={t("import.delete", { name: i.name })}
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
