// Génère dist/tokens.css (web) et apps/ios/OrthoPlanVet/DesignSystem/Tokens.generated.swift (iOS).
// `--check` échoue si les fichiers committés ne correspondent pas aux jetons.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { colors, annotation, radius, space, font, shadow } from "../src/tokens.mjs";

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const cssVars = (obj, prefix) =>
  Object.entries(obj)
    .map(([k, v]) => `  --op-${prefix}-${kebab(String(k))}: ${v};`)
    .join("\n");
const px = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, `${v}px`]));

const css = `/* Fichier généré par packages/design-tokens/scripts/build.mjs — ne pas modifier à la main. */
:root {
  color-scheme: light;
${cssVars(colors.light, "color")}
${cssVars(annotation, "annot")}
${cssVars(px(radius), "radius")}
${cssVars(px(space), "space")}
  --op-font-sans: ${font.sans};
  --op-font-mono: ${font.mono};
${cssVars(px(font.size), "text")}
  --op-shadow-toolbar: ${shadow.toolbar};
}
:root[data-theme="dark"] {
  color-scheme: dark;
${cssVars(colors.dark, "color")}
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
${cssVars(colors.dark, "color").replace(/^ {2}/gm, "    ")}
  }
}
`;

const rgb = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4));
const swiftColor = (name) => {
  const [lr, lg, lb] = rgb(colors.light[name]);
  const [dr, dg, db] = rgb(colors.dark[name]);
  return `    static let ${name} = Color(light: (${lr}, ${lg}, ${lb}), dark: (${dr}, ${dg}, ${db}))`;
};
const swift = `// Fichier généré par packages/design-tokens/scripts/build.mjs — ne pas modifier à la main.
import SwiftUI

enum OPColor {
${Object.keys(colors.light).map(swiftColor).join("\n")}
}

enum OPAnnotationColor {
${Object.entries(annotation)
  .map(([k, v]) => {
    const [r, g, b] = rgb(v);
    return `    static let ${k} = Color(red: ${r}, green: ${g}, blue: ${b})`;
  })
  .join("\n")}
}

enum OPRadius {
${Object.entries(radius)
  .map(([k, v]) => `    static let ${k}: CGFloat = ${v}`)
  .join("\n")}
}

enum OPSpace {
${Object.entries(space)
  .map(([k, v]) => `    static let s${k}: CGFloat = ${v}`)
  .join("\n")}
}
`;

const root = fileURLToPath(new URL("..", import.meta.url));
const outputs = [
  [`${root}generated/tokens.css`, css],
  [`${root}../../apps/ios/OrthoPlanVet/DesignSystem/Tokens.generated.swift`, swift],
];

let drift = false;
for (const [path, content] of outputs) {
  if (process.argv.includes("--check")) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== content) {
      console.error(`Désynchronisé : ${path}`);
      drift = true;
    }
  } else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`Écrit ${path}`);
  }
}
if (drift) process.exit(1);
