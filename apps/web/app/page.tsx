import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/logo";
import { Disclaimer } from "@/components/disclaimer";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { buttonVariants } from "@/components/ui/button";
import { isDemoMode } from "@/lib/config";

export default async function Home() {
  const t = await getTranslations();
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-4 py-16 sm:px-6">
      <div className="flex items-center justify-between">
        <Logo size={44} />
        <LocaleSwitcher />
      </div>
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("home.title")}</h1>
        <p className="text-lg text-muted">{t("home.lead")}</p>
        {isDemoMode() && <p className="text-sm text-muted">{t("home.status")}</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/cases" className={buttonVariants({ variant: "primary", size: "lg" })}>
          {t("home.open")}
        </Link>
        {!isDemoMode() && (
          <Link href="/login" className={buttonVariants({ variant: "secondary", size: "lg" })}>
            {t("home.signIn")}
          </Link>
        )}
        <Link href="/design" className={buttonVariants({ variant: "ghost", size: "lg" })}>
          {t("home.designSystem")}
        </Link>
      </div>
      <Disclaimer text={t("app.disclaimer")} />
    </main>
  );
}
