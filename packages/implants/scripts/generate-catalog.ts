/**
 * Génère catalog/demo-catalog.json : le catalogue de démonstration AVEC les formes précalculées
 * (mm), lu tel quel par l'app iOS (même dessin que le web, sans dupliquer les formules).
 * `--check` échoue si le fichier versionné n'est pas à jour.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_CATALOG, implantShape } from "../src/index.js";

const round = (n: number) => Math.round(n * 1000) / 1000;
const pt = (p: { x: number; y: number }) => [round(p.x), round(p.y)];

const out = {
  $comment:
    "Généré par packages/implants/scripts/generate-catalog.ts — ne pas modifier à la main. Implants GÉNÉRIQUES de démonstration, coordonnées en mm (repère local, x = grand axe).",
  version: 1,
  implants: DEMO_CATALOG.map((i) => ({
    ...i,
    sizes: i.sizes.map((s) => {
      const shape = implantShape(i.type, s.dimensions);
      return {
        ...s,
        shape: {
          outline: shape.outline.map(pt),
          holes: shape.holes.map((h) =>
            h.len
              ? [round(h.x), round(h.y), round(h.r), round(h.len)]
              : [round(h.x), round(h.y), round(h.r)],
          ),
          details: shape.details.map((l) => l.map(pt)),
        },
      };
    }),
  })),
};

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "catalog", "demo-catalog.json");
const text = JSON.stringify(out) + "\n";
if (process.argv.includes("--check")) {
  const current = readFileSync(file, "utf8");
  if (current !== text) {
    console.error(
      "catalog/demo-catalog.json n'est pas à jour : lancez `pnpm --filter @orthoplan/implants generate`.",
    );
    process.exit(1);
  }
  console.log("catalog/demo-catalog.json à jour.");
} else {
  writeFileSync(file, text);
  console.log(`catalog/demo-catalog.json : ${out.implants.length} implants.`);
}
