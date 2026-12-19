import { describe, expect, it } from "vitest";
import { checkPassword, derive, parseSiteLock } from "./lock";

describe("verrou d'accès", () => {
  it("refuse une configuration invalide", () => {
    expect(parseSiteLock(undefined)).toBeNull();
    expect(parseSiteLock("abc")).toBeNull();
    expect(parseSiteLock("00112233445566778899:0:" + "a".repeat(64))).toBeNull();
  });

  it("accepte le bon mot de passe et refuse les autres", async () => {
    const base = parseSiteLock("00112233445566778899aabb:1000:" + "0".repeat(64))!;
    const hash = await derive("secret-test", base);
    const lock = parseSiteLock(`00112233445566778899aabb:1000:${hash}`)!;
    expect(await checkPassword("secret-test", lock)).toBe(true);
    expect(await checkPassword("Secret-test", lock)).toBe(false);
    expect(await checkPassword("", lock)).toBe(false);
  });
});
