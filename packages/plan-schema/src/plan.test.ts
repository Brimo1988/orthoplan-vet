import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parsePlan, safeParsePlan, toJsonSchema } from "./validate.js";

const fx = (dir: string) =>
  readdirSync(join(__dirname, "..", "fixtures", dir)).map((f) => ({
    name: f,
    data: JSON.parse(readFileSync(join(__dirname, "..", "fixtures", dir, f), "utf8")) as unknown,
  }));

describe("format de plan (Zod)", () => {
  it.each(fx("valid"))("accepte $name", ({ data }) => {
    const plan = parsePlan(data);
    expect(plan.schemaVersion).toBe("1.0.0");
  });

  it.each(fx("invalid"))("rejette $name", ({ data }) => {
    expect(safeParsePlan(data).success).toBe(false);
  });

  it("applique les valeurs par défaut", () => {
    const invalid = fx("invalid").find((f) => f.name === "wrong-version.json")!;
    const data = { ...(invalid.data as object), schemaVersion: "1.0.0" };
    const plan = parsePlan(data);
    expect(plan.image.invert).toBe(false);
    expect(plan.layers[0]!.visible).toBe(true);
    expect(plan.wizards).toEqual([]);
  });
});

describe("JSON Schema publié", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats.default(ajv);
  const validate = ajv.compile(toJsonSchema());

  it.each(fx("valid"))("valide $name", ({ data }) => {
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
  });

  it("rejette les champs inconnus et les valeurs hors bornes", () => {
    const data = fx("invalid").find((f) => f.name === "negative-calibration.json")!.data;
    expect(validate(data)).toBe(false);
    const extra = { ...(fx("valid")[0]!.data as object), unexpected: true };
    expect(validate(extra)).toBe(false);
  });
});
