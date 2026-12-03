// Catalogues FR/EN, branchés sur next-intl (i18n/request.ts). Langue mémorisée dans un cookie.
import fr from "../messages/fr.json";
import en from "../messages/en.json";

export const locales = ["fr", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "fr";
export const LOCALE_COOKIE = "op-locale";

export function isLocale(v: unknown): v is Locale {
  return v === "fr" || v === "en";
}
export type Messages = typeof fr;

const catalogs: Record<Locale, Messages> = { fr, en };

export function getMessages(locale: Locale = defaultLocale): Messages {
  return catalogs[locale];
}

/** Liste « a.b.c » de toutes les clés feuilles d'un catalogue. */
export function flattenKeys(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    flattenKeys(v, prefix ? `${prefix}.${k}` : k),
  );
}
