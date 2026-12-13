import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SharedResults } from "./shared-results";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("share.page");
  // Lien privé : jamais indexé, jamais transmis en Referer.
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SharedResults token={token} />;
}
