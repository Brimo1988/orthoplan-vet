import { describe, expect, it } from "vitest";
import {
  ANGLE_TOLERANCE_DEG,
  LENGTH_TOLERANCE_MM,
  formatMeasurement,
  roundForDisplay,
} from "./tolerance.js";

describe("tolérances", () => {
  it("fixe ±0,1° et ±0,1 mm", () => {
    expect(ANGLE_TOLERANCE_DEG).toBe(0.1);
    expect(LENGTH_TOLERANCE_MM).toBe(0.1);
  });
  it.each([
    [12.34, 12.3],
    [12.35, 12.4],
    [-0.04, 0],
    [0, 0],
  ])("arrondit %d → %d", (input, expected) => {
    expect(roundForDisplay(input)).toBe(expected);
  });
});

describe("formatMeasurement", () => {
  it("utilise la virgule en français et le point en anglais", () => {
    expect(formatMeasurement(33.69, "°", "fr")).toBe("33,7°");
    expect(formatMeasurement(33.69, "°", "en")).toBe("33.7°");
    expect(formatMeasurement(42, "mm")).toBe(`42,0${String.fromCharCode(0xa0)}mm`);
  });
});
