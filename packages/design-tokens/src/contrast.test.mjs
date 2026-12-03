import { describe, expect, it } from "vitest";
import { colors, contrastPairs, annotation } from "./tokens.mjs";
import { contrastRatio } from "./contrast.mjs";

describe("contraste WCAG AA", () => {
  for (const theme of ["light", "dark"]) {
    it.each(contrastPairs)(`${theme}: %s sur %s ≥ %d`, (fg, bg, min) => {
      const ratio = contrastRatio(colors[theme][fg], colors[theme][bg]);
      expect(ratio, `${theme} ${fg}/${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
    });
  }
  it("les annotations restent lisibles sur le canevas sombre (≥ 3:1)", () => {
    for (const [name, hex] of Object.entries(annotation)) {
      expect(contrastRatio(hex, colors.dark.canvas), name).toBeGreaterThanOrEqual(3);
    }
  });
  it("les deux thèmes définissent les mêmes jetons", () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });
  it("calcule un ratio connu (noir/blanc = 21)", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });
});
