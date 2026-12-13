import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  TRIAL_DAYS,
  entitlement,
  newTrial,
  type Entitlement,
  type SubscriptionSnapshot,
} from "./entitlement.js";

interface Case {
  name: string;
  now: string;
  sub: SubscriptionSnapshot | null;
  expected: Entitlement;
}

const file = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "billing-cases",
  "entitlement.json",
);
const { cases } = JSON.parse(readFileSync(file, "utf8")) as { cases: Case[] };

describe("entitlement (cas partagés TS ↔ Swift)", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(entitlement(c.sub, new Date(c.now))).toEqual(c.expected);
  });
});

describe("newTrial", () => {
  it(`ouvre un essai de ${TRIAL_DAYS} jours en écriture`, () => {
    const now = new Date("2026-12-13T12:00:00.000Z");
    const e = entitlement(newTrial(now), now);
    expect(e).toMatchObject({ state: "trial", canWrite: true, daysLeft: TRIAL_DAYS });
  });
});
