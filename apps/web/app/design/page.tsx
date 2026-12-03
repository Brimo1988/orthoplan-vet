import type { Metadata } from "next";
import { Circle, Hand, MousePointer2, Redo2, Ruler, Scissors, Triangle, Undo2 } from "lucide-react";
import { colors, annotation } from "@orthoplan/design-tokens";
import { formatMeasurement } from "@orthoplan/core";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Disclaimer } from "@/components/disclaimer";
import { getLocale } from "next-intl/server";
import { getMessages, isLocale } from "@/lib/i18n";

export const metadata: Metadata = { title: "Système de design" };

const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

export default async function DesignPage() {
  const locale = await getLocale();
  const t = getMessages(isLocale(locale) ? locale : "fr");
  const tools = [
    [MousePointer2, t.tools.select, "V"],
    [Hand, t.tools.pan, "H"],
    [Ruler, t.tools.distance, "D"],
    [Triangle, t.tools.angle, "A"],
    [Circle, t.tools.circle, "C"],
    [Scissors, t.tools.osteotomy, "O"],
  ] as const;

  return (
    <main className="mx-auto max-w-5xl space-y-12 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Logo />
        <ThemeToggle
          labels={{
            light: t.design.themeLight,
            dark: t.design.themeDark,
            system: t.design.themeSystem,
            group: t.design.theme,
          }}
        />
      </header>
      <h1 className="text-3xl font-semibold tracking-tight">{t.design.title}</h1>

      <section aria-labelledby="colors" className="space-y-4">
        <h2 id="colors" className="text-xl font-semibold">
          {t.design.colors}
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {Object.keys(colors.light).map((name) => (
            <li key={name} className="overflow-hidden rounded-md border border-border bg-surface">
              <div className="h-14" style={{ background: `var(--op-color-${kebab(name)})` }} />
              <div className="p-2 text-xs">
                <div className="font-medium">{name}</div>
                <div className="font-mono text-muted">
                  {colors.light[name as keyof typeof colors.light]} /{" "}
                  {colors.dark[name as keyof typeof colors.dark]}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="annot" className="space-y-4">
        <h2 id="annot" className="text-xl font-semibold">
          {t.design.annotations}
        </h2>
        <div className="relative h-56 overflow-hidden rounded-lg bg-canvas" aria-hidden>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_40%_50%,#6b6b6b_0%,#2a2a2a_45%,#000_75%)]" />
          <svg viewBox="0 0 600 220" className="absolute inset-0 h-full w-full">
            <line x1="120" y1="170" x2="420" y2="170" stroke={annotation.cyan} strokeWidth="2.5" />
            <line x1="120" y1="170" x2="300" y2="50" stroke={annotation.yellow} strokeWidth="2.5" />
            <path
              d="M190 170 A70 70 0 0 0 178 131"
              fill="none"
              stroke={annotation.yellow}
              strokeWidth="2"
            />
            <circle
              cx="470"
              cy="90"
              r="45"
              fill="none"
              stroke={annotation.magenta}
              strokeWidth="2.5"
            />
            <text
              x="200"
              y="130"
              fill={annotation.yellow}
              fontSize="16"
              fontFamily="var(--op-font-mono)"
            >
              {formatMeasurement(33.69, "°")}
            </text>
            <text
              x="250"
              y="160"
              fill={annotation.cyan}
              fontSize="16"
              fontFamily="var(--op-font-mono)"
            >
              {formatMeasurement(42.04, "mm")}
            </text>
            <text
              x="440"
              y="160"
              fill={annotation.magenta}
              fontSize="16"
              fontFamily="var(--op-font-mono)"
            >
              Ø {formatMeasurement(24, "mm")}
            </text>
          </svg>
          <div className="absolute right-3 top-3 flex gap-1 rounded-lg border border-white/10 bg-black/60 p-1 shadow-toolbar backdrop-blur">
            {Object.entries(annotation).map(([k, v]) => (
              <span key={k} className="h-6 w-6 rounded-sm" style={{ background: v }} title={k} />
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="buttons" className="space-y-4">
        <h2 id="buttons" className="text-xl font-semibold">
          {t.design.buttons}
        </h2>
        <div className="flex flex-wrap gap-3">
          <Button>{t.actions.newCase}</Button>
          <Button variant="secondary">{t.actions.cancel}</Button>
          <Button variant="ghost">{t.actions.export}</Button>
          <Button variant="accent">{t.actions.save}</Button>
          <Button variant="danger">{t.actions.delete}</Button>
          <Button disabled>{t.actions.save}</Button>
        </div>
      </section>

      <section aria-labelledby="toolbar" className="space-y-4">
        <h2 id="toolbar" className="text-xl font-semibold">
          {t.design.toolbar}
        </h2>
        <div
          role="toolbar"
          aria-label={t.design.toolbar}
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-surface p-1 shadow-toolbar"
        >
          {tools.map(([Icon, label, key], i) => (
            <Button
              key={label}
              variant={i === 2 ? "secondary" : "ghost"}
              size="icon"
              aria-label={`${label} (${key})`}
              title={`${label} — ${key}`}
              aria-pressed={i === 2}
            >
              <Icon size={18} aria-hidden />
            </Button>
          ))}
          <span className="mx-1 h-6 w-px bg-border" aria-hidden />
          <Button variant="ghost" size="icon" aria-label={`${t.tools.undo} (⌘Z)`}>
            <Undo2 size={18} aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" aria-label={`${t.tools.redo} (⇧⌘Z)`}>
            <Redo2 size={18} aria-hidden />
          </Button>
        </div>
      </section>

      <section aria-labelledby="type" className="space-y-3">
        <h2 id="type" className="text-xl font-semibold">
          {t.design.typography}
        </h2>
        <p className="text-3xl font-semibold tracking-tight">Plateau tibial — TPA</p>
        <p className="text-base">Rupture du ligament croisé crânial, membre pelvien gauche.</p>
        <p className="text-sm text-muted">Texte secondaire, contraste AA vérifié par les tests.</p>
        <p className="tabular font-mono text-lg">{t.design.measurement} : 24,0 mm · 5,0° · 18,5°</p>
      </section>

      <Disclaimer text={t.app.disclaimer} />
    </main>
  );
}
