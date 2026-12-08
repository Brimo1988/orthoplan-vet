import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  expiryFromDays,
  fromByteaLiteral,
  generateShareToken,
  hashShareToken,
  isWellFormedToken,
  shareStatus,
  toByteaLiteral,
} from "./share-token";

describe("jeton de partage", () => {
  it("génère 256 bits aléatoires, différents à chaque appel", async () => {
    const a = await generateShareToken();
    const b = await generateShareToken();
    expect(a.plainToken).toMatch(/^[0-9a-f]{64}$/);
    expect(a.plainToken).not.toBe(b.plainToken);
    expect(isWellFormedToken(a.plainToken)).toBe(true);
  });
  it("ne conserve que le SHA-256 (même calcul que sha256(convert_to(jeton,'UTF8')) en base)", async () => {
    const { plainToken, tokenHash } = await generateShareToken();
    expect(tokenHash).toBe(createHash("sha256").update(plainToken, "utf8").digest("hex"));
    expect(tokenHash).not.toContain(plainToken);
    // vecteur de test connu (SHA-256 de "abc")
    expect(await hashShareToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
  it("convertit le hachage au format bytea de PostgREST et inversement", () => {
    expect(toByteaLiteral("ab12")).toBe("\\xab12");
    expect(fromByteaLiteral("\\xab12")).toBe("ab12");
    expect(fromByteaLiteral("ab12")).toBe("ab12");
  });
  it("refuse les jetons mal formés", () => {
    for (const t of ["", "abc", "Z".repeat(64), "a".repeat(63), "a".repeat(65), "A".repeat(64)])
      expect(isWellFormedToken(t)).toBe(false);
  });
});

describe("statut d'un lien", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  it("actif sans échéance", () =>
    expect(shareStatus({ expiresAt: null, revokedAt: null }, now)).toBe("active"));
  it("actif avant l'échéance, expiré à l'échéance exacte", () => {
    expect(shareStatus({ expiresAt: "2026-12-08T12:00:01Z", revokedAt: null }, now)).toBe("active");
    expect(shareStatus({ expiresAt: "2026-12-08T12:00:00Z", revokedAt: null }, now)).toBe(
      "expired",
    );
  });
  it("révoqué l'emporte sur tout", () =>
    expect(shareStatus({ expiresAt: null, revokedAt: "2026-12-01T00:00:00Z" }, now)).toBe(
      "revoked",
    ));
  it("calcule l'échéance en jours", () => {
    expect(expiryFromDays(null, now)).toBeNull();
    expect(expiryFromDays(7, now)).toBe("2026-12-15T12:00:00.000Z");
  });
});
