/**
 * Chiffrement applicatif des coordonnées (côté serveur uniquement), voir ARCHITECTURE.md D6.
 * Format : `v1:<iv base64>:<chiffré+tag base64>` (AES-256-GCM, IV de 12 octets, tag de 16 octets).
 * Le préfixe de version permet une rotation de clé ultérieure.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

export class ContactKeyError extends Error {}

/** Lit la clé (base64, 32 octets). Renvoie null si absente ; lève si mal formée. */
export function loadContactKey(b64: string | undefined = process.env.CONTACT_ENCRYPTION_KEY) {
  if (!b64) return null;
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new ContactKeyError("CONTACT_ENCRYPTION_KEY doit faire 32 octets");
  return key;
}

export function encryptField(plain: string | null, key: Buffer): string | null {
  if (plain == null || plain === "") return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `${VERSION}:${iv.toString("base64")}:${body.toString("base64")}`;
}

export function decryptField(enc: string | null, key: Buffer): string | null {
  if (enc == null || enc === "") return null;
  const [version, ivB64, bodyB64] = enc.split(":");
  if (version !== VERSION || !ivB64 || !bodyB64)
    throw new ContactKeyError("format chiffré inconnu");
  const body = Buffer.from(bodyB64, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(body.subarray(body.length - 16));
  return Buffer.concat([
    decipher.update(body.subarray(0, body.length - 16)),
    decipher.final(),
  ]).toString("utf8");
}
