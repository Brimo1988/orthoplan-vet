"use client";
/**
 * Écran scindé : liste des cas à gauche, détail à droite (≥ 1024 px). Sur tablette en portrait et
 * sur téléphone, un seul panneau à la fois : la liste sur /cases, le détail ailleurs.
 */
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-header";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { cn } from "@/lib/utils";
import { CaseList } from "./case-list";

export function CasesShell({ children }: { children: ReactNode }) {
  // Export statique (GitHub Pages) : les chemins finissent par « / » (trailingSlash) et l'atelier
  // est servi sur /cases/workshop/?id=… ; on normalise avant de comparer.
  const path = usePathname().replace(/\/+$/, "") || "/";
  const atIndex = path === "/cases";
  // L'atelier (Phase 3) occupe tout l'écran.
  if (/^\/cases\/(?:[^/]+\/)?workshop(?:\/|$)/.test(path)) return <>{children}</>;
  return (
    <div className="flex h-dvh flex-col">
      <AppHeader />
      <EntitlementBanner />
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "min-h-0 w-full flex-col border-r border-border bg-surface lg:flex lg:w-[380px] lg:shrink-0",
            atIndex ? "flex" : "hidden",
          )}
        >
          <CaseList />
        </aside>
        <main
          className={cn("min-h-0 flex-1 overflow-y-auto", atIndex ? "hidden lg:block" : "block")}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
