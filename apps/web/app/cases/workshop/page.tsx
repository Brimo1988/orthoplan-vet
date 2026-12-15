"use client";
import { Suspense } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";

const Workshop = dynamic(() => import("@/components/workshop/workshop"), { ssr: false });

/** Variante à paramètres de requête de /cases/[id]/workshop/[radioId], pour l'export statique. */
function WorkshopFromQuery() {
  const q = useSearchParams();
  return <Workshop caseId={q.get("id") ?? ""} radioId={q.get("radio") ?? ""} />;
}

export default function WorkshopQueryPage() {
  return (
    <Suspense>
      <WorkshopFromQuery />
    </Suspense>
  );
}
