"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { CaseDetail } from "@/components/cases/case-detail";

/** Variante à paramètre de requête de /cases/[id], pour l'export statique. */
function CaseFromQuery() {
  const id = useSearchParams().get("id") ?? "";
  return <CaseDetail id={id} />;
}

export default function CaseViewPage() {
  return (
    <Suspense>
      <CaseFromQuery />
    </Suspense>
  );
}
