import { describe, expect, it, vi } from "vitest";
import type { CaseRepository } from "@/lib/data/repository";
import { ReadOnlyError, withWriteGuard } from "./write-guard";

function fakeRepo() {
  return {
    mode: "demo",
    listCases: vi.fn(async () => []),
    createCase: vi.fn(async () => ({ id: "x" })),
    deleteCase: vi.fn(async () => undefined),
    savePlan: vi.fn(async () => undefined),
  } as unknown as CaseRepository & Record<string, ReturnType<typeof vi.fn>>;
}

describe("withWriteGuard", () => {
  it("laisse tout passer quand l'écriture est permise", async () => {
    const repo = fakeRepo();
    const g = withWriteGuard(repo, () => true);
    await g.createCase({} as never);
    expect(repo.createCase).toHaveBeenCalledOnce();
  });

  it("refuse les écritures en lecture seule sans appeler le dépôt", async () => {
    const repo = fakeRepo();
    const g = withWriteGuard(repo, () => false);
    await expect(g.createCase({} as never)).rejects.toBeInstanceOf(ReadOnlyError);
    await expect(g.savePlan({} as never)).rejects.toBeInstanceOf(ReadOnlyError);
    expect(repo.createCase).not.toHaveBeenCalled();
  });

  it("permet la lecture et la suppression d'un cas en lecture seule", async () => {
    const repo = fakeRepo();
    const g = withWriteGuard(repo, () => false);
    await g.listCases({} as never);
    await g.deleteCase("x");
    expect(repo.deleteCase).toHaveBeenCalledWith("x");
    expect(g.mode).toBe("demo");
  });

  it("relit l'état à chaque appel", async () => {
    const repo = fakeRepo();
    let ok = false;
    const g = withWriteGuard(repo, () => ok);
    await expect(g.createCase({} as never)).rejects.toBeInstanceOf(ReadOnlyError);
    ok = true;
    await g.createCase({} as never);
    expect(repo.createCase).toHaveBeenCalledOnce();
  });
});
