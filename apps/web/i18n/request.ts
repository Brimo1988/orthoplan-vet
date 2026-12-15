// Langue choisie par cookie (pas de préfixe d'URL) : voir ARCHITECTURE.md D23.
import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE, defaultLocale, getMessages, isLocale } from "@/lib/i18n";

export default getRequestConfig(async () => {
  // Export statique (GitHub Pages, D56) : pas de requête, donc langue par défaut.
  if (process.env.NEXT_PUBLIC_STATIC_EXPORT === "1") {
    return {
      locale: defaultLocale,
      messages: getMessages(defaultLocale),
      timeZone: "America/Toronto",
    };
  }
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale = isLocale(fromCookie) ? fromCookie : null;
  if (!locale) {
    const accept = (await headers()).get("accept-language") ?? "";
    locale = /^en\b/i.test(accept.trim()) ? "en" : defaultLocale;
  }
  return { locale, messages: getMessages(locale), timeZone: "America/Toronto" };
});
