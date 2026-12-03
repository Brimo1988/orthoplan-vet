/**
 * Jetons de design OrthoPlan Vet — identité originale.
 * Couleur de marque : « sarcelle clinique » (teal profond) + accent ambre.
 * Le thème sombre est conçu pour la lecture des radiographies (fond quasi noir neutre,
 * aucune teinte qui fausserait la perception des niveaux de gris).
 * Les paires texte/fond sont vérifiées WCAG AA par les tests (src/contrast.test.mjs).
 */
export const colors = {
  light: {
    bg: "#F6F7F9",
    surface: "#FFFFFF",
    surface2: "#EDF0F3",
    border: "#D3D9E0",
    text: "#141920",
    textMuted: "#4C5663",
    primary: "#1B6670",
    primaryHover: "#155159",
    primaryFg: "#FFFFFF",
    accent: "#9A5B00",
    accentFg: "#FFFFFF",
    danger: "#B42318",
    dangerFg: "#FFFFFF",
    warning: "#8A5A00",
    success: "#1C7442",
    focus: "#1B6670",
    canvas: "#1A1D21",
  },
  dark: {
    bg: "#0A0C0F",
    surface: "#13171C",
    surface2: "#1B2027",
    border: "#2A313A",
    text: "#E6E9ED",
    textMuted: "#9BA5B1",
    primary: "#5CC0CB",
    primaryHover: "#7ED0D9",
    primaryFg: "#052A2E",
    accent: "#F0B14A",
    accentFg: "#2A1A00",
    danger: "#F97066",
    dangerFg: "#2B0603",
    warning: "#F5B544",
    success: "#4CCB88",
    focus: "#7ED0D9",
    canvas: "#000000",
  },
};

/** Couleurs d'annotation sur le canevas : identiques dans les deux thèmes, très visibles sur niveaux de gris. */
export const annotation = {
  cyan: "#2EC4D6",
  yellow: "#F2C14E",
  magenta: "#E05AB8",
  lime: "#8BD346",
  orange: "#F2894E",
  white: "#FFFFFF",
};

export const radius = { sm: 6, md: 10, lg: 16, full: 9999 };
export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
};
export const font = {
  sans: 'system-ui, -apple-system, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  mono: 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace',
  size: { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, "2xl": 28, "3xl": 36 },
};
export const shadow = {
  toolbar: "0 6px 24px rgba(0,0,0,0.18), 0 1px 3px rgba(0,0,0,0.12)",
};

/** Paires à garantir en contraste AA (ratio min.). */
export const contrastPairs = [
  ["text", "bg", 4.5],
  ["text", "surface", 4.5],
  ["text", "surface2", 4.5],
  ["textMuted", "bg", 4.5],
  ["textMuted", "surface", 4.5],
  ["primary", "surface", 4.5],
  ["primaryFg", "primary", 4.5],
  ["accentFg", "accent", 4.5],
  ["dangerFg", "danger", 4.5],
  ["danger", "surface", 4.5],
  ["warning", "surface", 4.5],
  ["success", "surface", 4.5],
  ["focus", "bg", 3],
];
