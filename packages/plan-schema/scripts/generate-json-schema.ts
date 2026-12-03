// Génère plan.schema.json à partir du schéma Zod. `--check` échoue si le fichier committé diverge.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { toJsonSchema } from "../src/validate.js";

const out = fileURLToPath(new URL("../plan.schema.json", import.meta.url));
const next = JSON.stringify(toJsonSchema(), null, 2) + "\n";

if (process.argv.includes("--check")) {
  const current = existsSync(out) ? readFileSync(out, "utf8") : "";
  if (current !== next) {
    console.error(
      "plan.schema.json est désynchronisé : lancez `pnpm --filter @orthoplan/plan-schema generate`.",
    );
    process.exit(1);
  }
  console.log("plan.schema.json à jour.");
} else {
  writeFileSync(out, next);
  console.log(`Écrit ${out}`);
}
