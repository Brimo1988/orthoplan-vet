import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ContactKeyError, decryptField, encryptField, loadContactKey } from "./contacts";

const key = randomBytes(32);

describe("chiffrement des coordonnées", () => {
  it("chiffre puis déchiffre (accents compris)", () => {
    const enc = encryptField("Hélène Côté, 514-555-0199", key)!;
    expect(enc).toMatch(/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(enc).not.toContain("Hélène");
    expect(decryptField(enc, key)).toBe("Hélène Côté, 514-555-0199");
  });

  it("utilise un IV différent à chaque fois", () => {
    expect(encryptField("x", key)).not.toBe(encryptField("x", key));
  });

  it("laisse passer les valeurs vides", () => {
    expect(encryptField(null, key)).toBeNull();
    expect(encryptField("", key)).toBeNull();
    expect(decryptField(null, key)).toBeNull();
  });

  it("refuse un chiffré altéré ou une mauvaise clé", () => {
    const enc = encryptField("secret", key)!;
    const [v, iv, body] = enc.split(":");
    const tampered = Buffer.from(body!, "base64");
    tampered[0]! ^= 1;
    expect(() => decryptField(`${v}:${iv}:${tampered.toString("base64")}`, key)).toThrow();
    expect(() => decryptField(enc, randomBytes(32))).toThrow();
    expect(() => decryptField("v9:a:b", key)).toThrow(ContactKeyError);
  });

  it("valide la longueur de la clé", () => {
    expect(loadContactKey(undefined)).toBeNull();
    expect(loadContactKey(randomBytes(32).toString("base64"))?.length).toBe(32);
    expect(() => loadContactKey(randomBytes(16).toString("base64"))).toThrow(ContactKeyError);
  });
});
