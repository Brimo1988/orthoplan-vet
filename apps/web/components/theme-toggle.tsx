"use client";
import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";
const KEY = "op-theme";
const listeners = new Set<() => void>();

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function write(theme: Theme) {
  const el = document.documentElement;
  if (theme === "system") el.removeAttribute("data-theme");
  else el.setAttribute("data-theme", theme);
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function ThemeToggle({
  labels,
}: {
  labels: { light: string; dark: string; system: string; group: string };
}) {
  const theme = useSyncExternalStore(subscribe, read, () => "system" as Theme);
  const items: [Theme, string, typeof Sun][] = [
    ["light", labels.light, Sun],
    ["dark", labels.dark, Moon],
    ["system", labels.system, Monitor],
  ];
  return (
    <div
      role="radiogroup"
      aria-label={labels.group}
      className="inline-flex rounded-md border border-border bg-surface p-0.5"
    >
      {items.map(([t, label, Icon]) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          title={label}
          onClick={() => write(t)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 text-sm cursor-pointer",
            theme === t ? "bg-surface-2 text-fg" : "text-muted hover:text-fg",
          )}
        >
          <Icon size={16} aria-hidden />
          <span className="sr-only sm:not-sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
