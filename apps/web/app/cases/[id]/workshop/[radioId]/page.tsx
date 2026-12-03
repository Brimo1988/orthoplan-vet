"use client";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";

/** Konva touche `window` au chargement : l'atelier n'est rendu que dans le navigateur. */
const Workshop = dynamic(() => import("@/components/workshop/workshop"), { ssr: false });

export default function WorkshopPage() {
  const { id, radioId } = useParams<{ id: string; radioId: string }>();
  return <Workshop caseId={id} radioId={radioId} />;
}
