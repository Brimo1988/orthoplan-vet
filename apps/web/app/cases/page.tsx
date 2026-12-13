import { getTranslations } from "next-intl/server";
import { FolderOpen } from "lucide-react";
import { SampleCases } from "@/components/cases/sample-cases";

export default async function CasesIndex() {
  const t = await getTranslations("dashboard");
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 p-8 text-center text-muted">
      <div className="flex flex-col items-center gap-3">
        <FolderOpen size={40} aria-hidden />
        <p>{t("selectCase")}</p>
      </div>
      <SampleCases />
    </div>
  );
}
