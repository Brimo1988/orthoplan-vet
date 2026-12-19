// Verrou d'accès du site statique (D66). Le mot de passe n'est jamais stocké :
// la configuration (NEXT_PUBLIC_SITE_LOCK) ne contient qu'un sel et une empreinte
// PBKDF2-SHA-256, au format « sel_hex:itérations:empreinte_hex ».
// Simple barrière pour un usage personnel : le code d'un site statique reste lisible.

export interface SiteLock {
  salt: Uint8Array;
  iterations: number;
  hash: string;
}

export const UNLOCK_KEY = "op-site-unlock";

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function parseSiteLock(raw: string | undefined): SiteLock | null {
  const m = /^([0-9a-f]{16,}):(\d+):([0-9a-f]{64})$/i.exec((raw ?? "").trim());
  if (!m) return null;
  const iterations = Number(m[2]);
  if (!Number.isSafeInteger(iterations) || iterations < 1) return null;
  return { salt: hexToBytes(m[1]!.toLowerCase()), iterations, hash: m[3]!.toLowerCase() };
}

export async function derive(password: string, lock: SiteLock): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: lock.salt as BufferSource,
      iterations: lock.iterations,
    },
    key,
    256,
  );
  return bytesToHex(bits);
}

export async function checkPassword(password: string, lock: SiteLock): Promise<boolean> {
  return (await derive(password, lock)) === lock.hash;
}

export const SITE_LOCK = parseSiteLock(process.env.NEXT_PUBLIC_SITE_LOCK);
