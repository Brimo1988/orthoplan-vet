import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import { DemoRepository } from "./demo-repository";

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
});
