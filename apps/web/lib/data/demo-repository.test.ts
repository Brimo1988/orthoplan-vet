import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import { createPlan, prepareForSave } from "@/lib/workshop/plan-ops";
import { DemoRepository } from "./demo-repository";
import { PlanConflictError } from "./repository";
import { CSV_TEMPLATE, parseCatalogCsv } from "@orthoplan/implants";

beforeAll(() => {
  let n = 0;
  globalThis.URL.createObjectURL = () => `blob:test/${++n}`;
  globalThis.URL.revokeObjectURL = () => {};
});

const fields = (title: string, extra: Partial<CaseInput> = {}) =>
  CaseInput.parse({ title, species: "dog", ...extra });

const blob = (s: string, type = "image/png") => new Blob([s], { type });

describe("dépôt de démonstration (IndexedDB)", () => {
  it("crée, liste, filtre et met à jour des cas", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const a = await repo.createCase(fields("Rupture LCCr gauche", { breed: "Labrador" }));
    await repo.createCase(fields("Fracture radius", { species: "cat", status: "planned" }));
    expect((await repo.listCases({})).length).toBe(2);
    expect((await repo.listCases({ species: "cat" })).map((c) => c.title)).toEqual([
      "Fracture radius",
    ]);
    expect((await repo.listCases({ text: "labra" })).map((c) => c.id)).toEqual([a.id]);
    const u = await repo.updateCase(a.id, fields("Rupture LCCr gauche", { status: "operated" }));
    expect(u.status).toBe("operated");
    expect(u.updatedAt >= a.updatedAt).toBe(true);
    expect(await repo.getCase("inconnu")).toBeNull();
  });

  it("chiffre les coordonnées au repos", async () => {
    const name = `t-${crypto.randomUUID()}`;
    const repo = new DemoRepository(name);
    const c = await repo.createCase(fields("Cas"));
    await repo.saveContact(c.id, {
      kind: "owner",
      name: "Hélène Côté",
      email: "h@example.test",
      phone: null,
      clinic: null,
      consent: true,
    });
    const got = await repo.getContacts(c.id);
    expect(got.owner?.name).toBe("Hélène Côté");
    // Lecture brute : aucune trace du nom en clair.
    const raw = await new Promise<unknown>((ok) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => {
        const g = req.result.transaction("contacts").objectStore("contacts").getAll();
        g.onsuccess = () => ok(g.result);
      };
    });
    expect(JSON.stringify(raw)).not.toContain("Hélène");
  });

  it("gère radiographies et pièces jointes, et supprime en cascade", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const c = await repo.createCase(fields("Cas radios"));
    const base = { mimeType: "image/png" as const, widthPx: 10, heightPx: 20 };
    const r1 = await repo.addRadiograph(c.id, {
      ...base,
      fileName: "a.png",
      original: blob("a"),
      display: blob("a"),
      thumbnail: blob("ta", "image/jpeg"),
    });
    await repo.addRadiograph(c.id, {
      ...base,
      fileName: "b.png",
      original: blob("b"),
      display: blob("b"),
      thumbnail: blob("tb", "image/jpeg"),
      view: "CrCd",
    });
    await repo.updateRadiograph(r1.id, { view: "ML", laterality: "left" });
    const list = await repo.listRadiographs(c.id);
    expect(list.map((r) => [r.fileName, r.view, r.sortOrder])).toEqual([
      ["a.png", "ML", 0],
      ["b.png", "CrCd", 1],
    ]);
    const withStats = await repo.getCase(c.id);
    expect(withStats?.radiographCount).toBe(2);
    expect(withStats?.coverThumbnail).toMatch(/^blob:/);

    const att = await repo.addAttachment(
      c.id,
      new File(["pdf"], "bilan.pdf", { type: "application/pdf" }),
    );
    expect((await repo.listAttachments(c.id)).map((a) => a.fileName)).toEqual(["bilan.pdf"]);
    expect(await repo.attachmentUrl(att)).toMatch(/^blob:/);

    await repo.deleteCase(c.id);
    expect(await repo.getCase(c.id)).toBeNull();
    expect(await repo.listRadiographs(c.id)).toEqual([]);
    expect(await repo.listAttachments(c.id)).toEqual([]);
  });

  it("enregistre les versions du plan, refuse un conflit, supprime en cascade", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const c = await repo.createCase(fields("Plan"));
    const r = await repo.addRadiograph(c.id, {
      fileName: "a.png",
      mimeType: "image/png",
      widthPx: 100,
      heightPx: 80,
      original: blob("o"),
      display: blob("o"),
      thumbnail: blob("t", "image/jpeg"),
    });
    expect(await repo.getLatestPlan(r.id)).toBeNull();
    const p0 = createPlan(r, { appVersion: "t", layerNames: ["L"] });
    const p1 = prepareForSave(p0);
    await repo.savePlan(p1);
    const p2 = prepareForSave(p1);
    await repo.savePlan(p2);
    expect((await repo.getLatestPlan(r.id))?.revision).toBe(2);
    await expect(repo.savePlan(p2)).rejects.toBeInstanceOf(PlanConflictError);
    await repo.deleteRadiograph(r.id);
    expect(await repo.getLatestPlan(r.id)).toBeNull();
  });

  it("conserve le catalogue personnel d'implants et les favoris", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const { implants } = parseCatalogCsv(CSV_TEMPLATE);
    expect(implants.length).toBeGreaterThan(0);
    await repo.saveCustomImplants(implants);
    await repo.saveCustomImplants(implants); // idempotent : même identifiant, remplacé
    expect((await repo.listCustomImplants()).map((i) => i.id).sort()).toEqual(
      implants.map((i) => i.id).sort(),
    );
    const id = implants[0]!.id;
    await repo.setImplantFavorite(id, true);
    await repo.setImplantFavorite("gen-plate-27", true);
    expect((await repo.listImplantFavorites()).sort()).toEqual(["gen-plate-27", id].sort());
    await repo.setImplantFavorite("gen-plate-27", false);
    await repo.deleteCustomImplant(id);
    expect((await repo.listCustomImplants()).some((i) => i.id === id)).toBe(false);
    expect(await repo.listImplantFavorites()).toEqual([]);
  });

  it("partage un cas par jeton haché, avec expiration et révocation", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const c = await repo.createCase(fields("Cas partagé", { breed: "Beagle" }));
    await repo.saveContact(c.id, {
      kind: "owner",
      name: "Mme Secrète",
      email: null,
      phone: null,
      clinic: null,
      consent: true,
    });
    const r = await repo.addRadiograph(c.id, {
      mimeType: "image/png",
      widthPx: 10,
      heightPx: 20,
      fileName: "a.png",
      original: blob("a"),
      display: blob("a"),
      thumbnail: blob("ta", "image/jpeg"),
    });
    const { share, token } = await repo.createShare(c.id, 7);
    expect(share.expiresAt).not.toBeNull();
    const shared = await repo.getSharedCase(token);
    expect(shared?.case).toMatchObject({ title: "Cas partagé", breed: "Beagle" });
    expect(shared?.radiographs.map((x) => x.id)).toEqual([r.id]);
    expect(JSON.stringify(shared)).not.toContain("Secrète");
    expect(await repo.getSharedCase("x".repeat(43))).toBeNull();
    expect(await repo.getSharedCase("trop-court")).toBeNull();
    await repo.revokeShare(share.id);
    expect(await repo.getSharedCase(token)).toBeNull();
    const [listed] = await repo.listShares(c.id);
    expect(listed?.revokedAt).not.toBeNull();
    await repo.deleteCase(c.id);
    expect(await repo.listShares(c.id)).toEqual([]);
  });
});
