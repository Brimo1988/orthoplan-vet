"use client";
import { useParams } from "next/navigation";
import { CaseDetail } from "@/components/cases/case-detail";

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  return <CaseDetail id={id} />;
}
