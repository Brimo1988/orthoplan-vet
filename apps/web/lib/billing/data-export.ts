/**
 * Portabilité (Loi 25, art. 27) : copie lisible de toutes les données de l'utilisateur, et
 * effacement complet. Passe par l'interface du dépôt, donc identique en démonstration et en
 * production (la RLS limite chaque lecture aux cas de l'utilisateur).
 */
import type { CaseRepository } from "@/lib/data/repository";

export const EXPORT_FORMAT = "orthoplan-vet.export/1";

export async function exportUserData(repo: CaseRepository, now: Date = new Date()) {
  const cases = await repo.listCases({ species: "all", status: "all", sort: "updated_desc" });
  const detailed = [];
  for (const c of cases) {
    const [contacts, radiographs, attachments, shares] = await Promise.all([
      repo.getContacts(c.id),
      repo.listRadiographs(c.id),
      repo.listAttachments(c.id),
      repo.listShares(c.id),
    ]);
    const plans = [];
    for (const r of radiographs)
      plans.push({ radiographId: r.id, plan: await repo.getLatestPlan(r.id) });
    detailed.push({
      case: c,
      contacts,
      radiographs,
      plans,
      attachments,
      // Les jetons ne sont jamais conservés : seules les métadonnées des liens sont exportées.
      shares,
    });
  }
  const [customImplants, favorites, subscription] = await Promise.all([
    repo.listCustomImplants(),
    repo.listImplantFavorites(),
    repo.getSubscription(),
  ]);
  return {
    format: EXPORT_FORMAT,
    exportedAt: now.toISOString(),
    mode: repo.mode,
    cases: detailed,
    customImplants,
    implantFavorites: favorites,
    subscription,
  };
}

/** Supprime tous les cas (fichiers compris) et le catalogue personnel. Renvoie le nombre de cas supprimés. */
export async function eraseUserData(repo: CaseRepository): Promise<number> {
  const cases = await repo.listCases({ species: "all", status: "all", sort: "updated_desc" });
  for (const c of cases) await repo.deleteCase(c.id);
  for (const i of await repo.listCustomImplants()) await repo.deleteCustomImplant(i.id);
  for (const id of await repo.listImplantFavorites()) await repo.setImplantFavorite(id, false);
  return cases.length;
}
