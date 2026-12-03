"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useState, type ReactNode } from "react";
import { supabaseConfig } from "@/lib/config";
import { browserSupabase } from "@/lib/supabase/browser";
import { DemoRepository } from "./demo-repository";
import type { CaseRepository } from "./repository";
import { SupabaseRepository } from "./supabase-repository";

const RepoContext = createContext<CaseRepository | null>(null);

function createRepository(): CaseRepository {
  return supabaseConfig() ? new SupabaseRepository(browserSupabase()) : new DemoRepository();
}

export function DataProviders({ children }: { children: ReactNode }) {
  const [repo] = useState(createRepository);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <RepoContext.Provider value={repo}>{children}</RepoContext.Provider>
    </QueryClientProvider>
  );
}

export function useRepository(): CaseRepository {
  const repo = useContext(RepoContext);
  if (!repo) throw new Error("useRepository hors de DataProviders");
  return repo;
}

/** Clés de cache TanStack Query. */
export const qk = {
  cases: (q: unknown) => ["cases", q] as const,
  allCases: ["cases"] as const,
  case: (id: string) => ["case", id] as const,
  radiographs: (caseId: string) => ["radiographs", caseId] as const,
  attachments: (caseId: string) => ["attachments", caseId] as const,
  contacts: (caseId: string) => ["contacts", caseId] as const,
};
