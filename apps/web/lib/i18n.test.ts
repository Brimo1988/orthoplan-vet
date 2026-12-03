import { describe, expect, it } from "vitest";
import { flattenKeys, getMessages, locales } from "./i18n";

describe("catalogues de traduction", () => {
  const fr = flattenKeys(getMessages("fr")).sort();
  it.each(locales)("%s a exactement les mêmes clés que fr", (l) => {
    expect(flattenKeys(getMessages(l)).sort()).toEqual(fr);
  });
  it.each(locales)("%s n'a aucune chaîne vide", (l) => {
    const walk = (o: unknown): string[] =>
      typeof o === "string" ? [o] : Object.values(o as object).flatMap(walk);
    expect(walk(getMessages(l)).every((s) => s.trim().length > 0)).toBe(true);
  });
  it("l'avertissement clinique est présent dans chaque langue", () => {
    for (const l of locales) expect(getMessages(l).app.disclaimer.length).toBeGreaterThan(50);
  });
});
