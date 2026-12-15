"use client";
import { useParams } from "next/navigation";
import { ResultsPage } from "@/components/results/results-page";

export default function CaseResultsPage() {
  const { id } = useParams<{ id: string }>();
  return <ResultsPage id={id} />;
}
