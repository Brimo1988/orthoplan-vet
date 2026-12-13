import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SHARE_TOKEN_RE, hashShareToken, newShareToken, shareExpiry, shareIsActive } from "./share";

describe("jetons de partage", () => {
  it("sont aléatoires, en base64url de 43 caractères", () => {
    const a = newShareToken();
    const b = newShareToken();
    expect(a).toMatch(SHARE_TOKEN_RE);
    expect(a).not.toBe(b);
  });

  it("sont hachés comme dans Postgres : sha256(convert_to(jeton, 'UTF8'))", async () => {
    const t = newShareToken();
    expect(await hashShareToken(t)).toBe(createHash("sha256").update(t, "utf8").digest("hex"));
  });

  it("expirent et se révoquent", () => {
    const at = new Date("2026-12-13T00:00:00Z");
    const base = { id: "s", caseId: "c", createdAt: at.toISOString(), revokedAt: null };
    expect(shareIsActive({ ...base, expiresAt: null }, at)).toBe(true);
    expect(shareIsActive({ ...base, expiresAt: shareExpiry(7, at) }, at)).toBe(true);
    expect(shareIsActive({ ...base, expiresAt: shareExpiry(1, at) }, new Date("2026-12-15"))).toBe(
      false,
    );
    expect(shareIsActive({ ...base, expiresAt: null, revokedAt: at.toISOString() }, at)).toBe(
      false,
    );
    expect(shareExpiry(null)).toBeNull();
  });
});
