import { z } from "zod";
import { Plan } from "./plan.js";
import { ImplantCatalog } from "./implants.js";

/** Valide et normalise (valeurs par défaut appliquées). Lève une ZodError si invalide. */
export function parsePlan(input: unknown): Plan {
  return Plan.parse(input);
}

export function safeParsePlan(input: unknown) {
  return Plan.safeParse(input);
}

/** JSON Schema (draft 2020-12) publié pour iOS et les intégrations tierces. */
export function toJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(Plan, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  });
  return {
    ...schema,
    $id: "https://schemas.orthoplan.vet/plan/1.0.0.json",
    title: "OrthoPlan Vet — Plan préopératoire",
  };
}

/** JSON Schema du catalogue d'implants (import CSV/JSON, catalogue générique pour iOS). */
export function toImplantCatalogJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(ImplantCatalog, {
    target: "draft-2020-12",
    io: "input",
    unrepresentable: "any",
  });
  return {
    ...schema,
    $id: "https://schemas.orthoplan.vet/implant-catalog/1.json",
    title: "OrthoPlan Vet — Catalogue d'implants génériques",
  };
}
