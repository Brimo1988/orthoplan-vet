// i18n minimal de la Phase 0. En Phase 2, ces mêmes fichiers sont branchés sur next-intl (routage /fr, /en).
import fr from "../messages/fr.json";
import en from "../messages/en.json";

export const locales = ["fr", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "fr";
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
