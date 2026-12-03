/**
 * Rejoue les cas de référence partagés TS ↔ Swift (packages/core/reference-cases/*.json).
 * Le test Swift `ReferenceCasesTests` lit exactement les mêmes fichiers avec le même format.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Point } from "@orthoplan/plan-schema";
import {
  GeometryError,
  angle3Deg,
  angleBetweenLinesDeg,
  angleBetweenSegmentsDeg,
  applyFragmentTransform,
  applyToPoint,
  calibrateLine,
  calibrateSphere,
  circleFrom3Points,
  cora,
  distanceMm,
  distancePx,
  fitCircle,
  fragmentMatrix,
  invert,
  lineIntersection,
  planTploRotation,
  polygonAreaMm2,
  polygonAreaPx2,
  rotationChordMm,
  signedAngleDeg,
  tibialPlateauAngleDeg,
  type FragmentTransform,
  type Line,
} from "./index.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- entrées JSON génériques */
type Flat = Record<string, number>;
type Expected = Record<string, unknown> | null;
interface RefCase {
  name: string;
  fn: string;
  input: any;
  expected: Expected;
  tolerance: number;
  source: string;
}

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "reference-cases");

function flatten(obj: Record<string, unknown>, prefix = ""): Flat {
  const out: Flat = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && typeof v === "object")
      Object.assign(out, flatten(v as Record<string, unknown>, `${prefix}${k}.`));
    else if (typeof v === "number") out[`${prefix}${k}`] = v;
  }
  return out;
}

/** Exécute la fonction nommée et renvoie un résultat aplati (ou null). */
function run(fn: string, i: any): Record<string, unknown> | null {
  const line = (l: any): Line => [l[0] as Point, l[1] as Point];
  switch (fn) {
    case "distancePx":
      return { px: distancePx(i.a, i.b) };
    case "distanceMm":
      return { mm: distanceMm(i.a, i.b, i.mmPerPx) };
    case "calibrateLine":
      return { ...calibrateLine(i.a, i.b, i.knownLengthMm) };
    case "calibrateSphere":
      return { ...calibrateSphere(i.points, i.diameterMm) };
    case "angle3Deg":
      return { deg: angle3Deg(i.a, i.vertex, i.c) };
    case "signedAngleDeg":
      return { deg: signedAngleDeg(i.from, i.to) };
    case "angleBetweenLinesDeg":
      return { deg: angleBetweenLinesDeg(line(i.line1), line(i.line2)) };
    case "angleBetweenSegmentsDeg":
      return { deg: angleBetweenSegmentsDeg(line(i.line1), line(i.line2)) };
    case "polygonAreaPx2":
      return { px2: polygonAreaPx2(i.points) };
    case "polygonAreaMm2":
      return { mm2: polygonAreaMm2(i.points, i.mmPerPx) };
    case "circleFrom3Points":
      return { ...circleFrom3Points(i.a, i.b, i.c) };
    case "fitCircle":
      return { ...fitCircle(i.points) };
    case "lineIntersection": {
      const hit = lineIntersection(line(i.line1), line(i.line2));
      return hit && { point: hit.point };
    }
    case "applyFragmentTransform":
      return { point: applyFragmentTransform(i.transform as FragmentTransform, i.point) };
    case "applyInverseFragmentTransform":
      return {
        point: applyToPoint(invert(fragmentMatrix(i.transform as FragmentTransform)), i.point),
      };
    case "cora": {
      const r = cora(line(i.proximalAxis), line(i.distalAxis));
      return r && { ...r };
    }
    case "tibialPlateauAngleDeg":
      return { deg: tibialPlateauAngleDeg(line(i.tibialPlateau), line(i.mechanicalAxis)) };
    case "planTploRotation":
      return {
        ...planTploRotation({
          tibialPlateau: line(i.tibialPlateau),
          mechanicalAxis: line(i.mechanicalAxis),
          osteotomyCenter: i.osteotomyCenter,
          targetTpaDeg: i.targetTpaDeg,
          bladeRadiusMm: i.bladeRadiusMm,
        }),
      };
    case "rotationChordMm":
      return { mm: rotationChordMm(i.rotationDeg, i.radiusMm) };
    default:
      throw new Error(`fonction inconnue dans les cas de référence : ${fn}`);
  }
}

const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));

describe("cas de référence partagés TS ↔ Swift", () => {
  it("existent", () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
  });

  for (const file of files) {
    const data = JSON.parse(readFileSync(join(DIR, file), "utf8")) as { cases: RefCase[] };
    describe(file, () => {
      it.each(data.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
        const expected = c.expected;
        if (expected && typeof expected.error === "string") {
          let thrown: unknown;
          try {
            run(c.fn, c.input);
          } catch (e) {
            thrown = e;
          }
          expect(thrown).toBeInstanceOf(GeometryError);
          expect((thrown as GeometryError).code).toBe(expected.error);
          return;
        }
        const actual = run(c.fn, c.input);
        if (expected === null) {
          expect(actual).toBeNull();
          return;
        }
        expect(actual).not.toBeNull();
        const flatActual = flatten(actual!);
        for (const [key, value] of Object.entries(flatten(expected))) {
          expect(flatActual[key], `${key}`).toBeDefined();
          expect(
            Math.abs(flatActual[key]! - value),
            `${key} : ${flatActual[key]} ≠ ${value}`,
          ).toBeLessThanOrEqual(c.tolerance);
        }
      });
    });
  }
});
