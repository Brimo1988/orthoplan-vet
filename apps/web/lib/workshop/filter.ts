import type { Plan } from "@orthoplan/plan-schema";

/** Réglages d'image du plan en filtre CSS de canevas (rendu GPU, original intact, D27). */
export function filterCss(img: Plan["image"]): string {
  const parts = [
    `brightness(${(1 + img.brightness).toFixed(3)})`,
    `contrast(${(1 + img.contrast).toFixed(3)})`,
  ];
  if (img.invert) parts.push("invert(1)");
  return parts.join(" ");
}
