import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import fr from "@/messages/fr.json";
import en from "@/messages/en.json";
import { SAMPLE_CASES, creditLine } from "./samples";

const pub = join(__dirname, "..", "public");
const credits = readFileSync(join(pub, "samples", "CREDITS.md"), "utf8");

describe("cas d'exemple sur radiographies réelles", () => {
  it.each(SAMPLE_CASES.map((s) => [s.id, s]))("%s : image, crédit et textes présents", (_, s) => {
    expect(existsSync(join(pub, s.file))).toBe(true);
    expect(credits).toContain(s.fileName);
    expect(credits).toContain(s.credit.author);
    expect(credits).toContain(s.credit.sourceUrl);
    expect(creditLine(s)).toContain(s.credit.license);
    for (const m of [fr, en]) {
      const item = (m.samples.items as Record<string, { title: string; notes: string }>)[s.id]!;
      expect(item.title.length).toBeGreaterThan(0);
      expect(() =>
        CaseInput.parse({ ...s.fields, title: item.title, clinicalNotes: item.notes }),
      ).not.toThrow();
    }
  });
});
