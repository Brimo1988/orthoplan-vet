/**
 * @orthoplan/core — moteur géométrique, source de vérité des formules.
 * Chaque fonction a son équivalent Swift (apps/ios/Packages/OrthoPlanCore) validé par les mêmes
 * cas de référence JSON (reference-cases/).
 */
export * from "./tolerance.js";
export * from "./errors.js";
export * from "./vec.js";
export * from "./calibration.js";
export * from "./measure.js";
export * from "./circle.js";
export * from "./intersection.js";
export * from "./transform.js";
export * from "./cora.js";
export * from "./tplo.js";
export * from "./osteotomy.js";
export * from "./procedures.js";
export * from "./implant-outline.js";
export type { Point } from "@orthoplan/plan-schema";
