/**
 * Mode lecture seule côté interface. La base l'impose déjà (RLS, `has_write_entitlement`) ; ce
 * garde évite les écritures vouées à l'échec et s'applique aussi au mode démonstration.
 * Restent permis : consulter, exporter, supprimer ses cas (droit à l'effacement), révoquer un lien,
 * gérer ses favoris et son catalogue personnel.
 */
import type { CaseRepository } from "@/lib/data/repository";

export class ReadOnlyError extends Error {
  constructor() {
    super("read_only");
    this.name = "ReadOnlyError";
  }
}

export const BLOCKED_WHEN_READ_ONLY = [
  "createCase",
  "updateCase",
  "saveContact",
  "addRadiograph",
  "updateRadiograph",
  "deleteRadiograph",
  "addAttachment",
  "deleteAttachment",
  "savePlan",
  "saveCustomImplants",
  "createShare",
] as const satisfies readonly (keyof CaseRepository)[];

const blocked = new Set<string>(BLOCKED_WHEN_READ_ONLY);

export function withWriteGuard(repo: CaseRepository, canWrite: () => boolean): CaseRepository {
  return new Proxy(repo, {
    get(target, prop, receiver) {
      const value: unknown = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      const fn = value as (...args: unknown[]) => unknown;
      if (typeof prop === "string" && blocked.has(prop)) {
        return (...args: unknown[]) =>
          canWrite() ? fn.apply(target, args) : Promise.reject(new ReadOnlyError());
      }
      return fn.bind(target);
    },
  });
}
