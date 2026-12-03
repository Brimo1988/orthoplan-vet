import { describe, expect, it } from "vitest";
import { readFavorites, toggleFavorite, writeFavorites } from "./favorites";

describe("favoris", () => {
  it("bascule, enregistre et relit", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    let ids = toggleFavorite(new Set(), "a");
    ids = toggleFavorite(ids, "b");
    ids = toggleFavorite(ids, "a");
    writeFavorites(storage, ids);
    expect([...readFavorites(storage)]).toEqual(["b"]);
  });

  it("tolère un stockage absent, corrompu ou bloqué", () => {
    expect(readFavorites(null).size).toBe(0);
    expect(readFavorites({ getItem: () => "{oops" }).size).toBe(0);
    expect(readFavorites({ getItem: () => '[1,"x"]' })).toEqual(new Set(["x"]));
    expect(() =>
      writeFavorites(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        new Set(["x"]),
      ),
    ).not.toThrow();
  });
});
