"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ResultsPage } from "@/components/results/results-page";

/** Variante à paramètre de requête de /cases/[id]/results, pour l'export statique. */
function ResultsFromQuery() {
  const id = useSearchParams().get("id") ?? "";
  return <ResultsPage id={id} />;
}

export default function CaseResultsQueryPage() {
  return (
    <Suspense>
      <ResultsFromQuery />
    </Suspense>
  );
}
