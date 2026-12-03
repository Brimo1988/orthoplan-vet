import { getTranslations } from "next-intl/server";
import { FolderOpen } from "lucide-react";

export default async function CasesIndex() {
  const t = await getTranslations("dashboard");
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-muted">
      <FolderOpen size={40} aria-hidden />
      <p>{t("selectCase")}</p>
    </div>
  );
}
