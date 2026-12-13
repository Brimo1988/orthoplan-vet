import "fake-indexeddb/auto";
import { beforeAll, describe, expect, it } from "vitest";
import { CaseInput } from "@/lib/domain/case";
import { DemoRepository } from "@/lib/data/demo-repository";
import { EXPORT_FORMAT, eraseUserData, exportUserData } from "./data-export";

beforeAll(() => {
  let n = 0;
  globalThis.URL.createObjectURL = () => `blob:test/${++n}`;
  globalThis.URL.revokeObjectURL = () => {};
});

const blob = (s: string, type = "image/png") => new Blob([s], { type });

describe("portabilité et effacement (Loi 25)", () => {
  it("exporte cas, coordonnées et radiographies puis efface tout", async () => {
    const repo = new DemoRepository(`t-${crypto.randomUUID()}`);
    const c = await repo.createCase(CaseInput.parse({ title: "Rupture LCCr", species: "dog" }));
    await repo.saveContact(c.id, {
      kind: "owner",
      name: "Mme Tremblay",
      phone: "",
      email: "",
      address: "",
    } as never);
    await repo.addRadiograph(c.id, {
      fileName: "a.png",
      mimeType: "image/png",
      widthPx: 10,
      heightPx: 10,
      original: blob("a"),
      display: blob("a"),
      thumbnail: blob("t", "image/jpeg"),
    });
    await repo.setImplantFavorite("plate-x", true);

    const data = await exportUserData(repo, new Date("2026-12-13T00:00:00Z"));
    expect(data.format).toBe(EXPORT_FORMAT);
    expect(data.cases).toHaveLength(1);
    expect(data.cases[0]!.contacts.owner?.name).toBe("Mme Tremblay");
    expect(data.cases[0]!.radiographs).toHaveLength(1);
    expect(data.cases[0]!.plans).toEqual([
      { radiographId: data.cases[0]!.radiographs[0]!.id, plan: null },
    ]);
    expect(data.implantFavorites).toEqual(["plate-x"]);
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);

    expect(await eraseUserData(repo)).toBe(1);
    expect(await repo.listCases({})).toEqual([]);
    expect(await repo.listRadiographs(c.id)).toEqual([]);
    expect(await repo.listImplantFavorites()).toEqual([]);
  });
});
