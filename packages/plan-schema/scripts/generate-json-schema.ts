// Génère les fichiers dérivés du schéma Zod : plan.schema.json, implant-catalog.schema.json et
// generic-implants.json (catalogue générique pour iOS). `--check` échoue si un fichier diverge.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GENERIC_IMPLANT_CATALOG } from "../src/generic-catalog.js";
import { toImplantCatalogJsonSchema, toJsonSchema } from "../src/validate.js";

const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
const files: [string, string][] = [
  ["../plan.schema.json", json(toJsonSchema())],
  ["../implant-catalog.schema.json", json(toImplantCatalogJsonSchema())],
  ["../generic-implants.json", json(GENERIC_IMPLANT_CATALOG)],
];

const check = process.argv.includes("--check");
let stale = false;
for (const [rel, next] of files) {
  const out = fileURLToPath(new URL(rel, import.meta.url));
  if (check) {
    const current = existsSync(out) ? readFileSync(out, "utf8") : "";
    if (current !== next) {
      console.error(`${rel.slice(3)} est désynchronisé.`);
      stale = true;
    }
  } else {
    writeFileSync(out, next);
    console.log(`Écrit ${out}`);
  }
}
if (stale) {
  console.error("Lancez `pnpm --filter @orthoplan/plan-schema generate`.");
  process.exit(1);
}
if (check) console.log("Fichiers générés à jour.");
