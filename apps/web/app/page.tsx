import Link from "next/link";
import { Logo } from "@/components/logo";
import { Disclaimer } from "@/components/disclaimer";
import { buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";

export default function Home() {
  const t = getMessages("fr");
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-8 px-4 py-16 sm:px-6">
      <Logo size={44} />
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t.home.title}</h1>
        <p className="text-lg text-muted">{t.home.lead}</p>
        <p className="text-sm text-muted">{t.home.status}</p>
      </div>
      <div>
        <Link href="/design" className={buttonVariants({ variant: "primary", size: "lg" })}>
          {t.home.designSystem}
        </Link>
      </div>
      <Disclaimer text={t.app.disclaimer} />
    </main>
  );
}
