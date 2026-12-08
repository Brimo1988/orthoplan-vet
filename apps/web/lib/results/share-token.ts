/**
 * Liens de partage en lecture seule. Le jeton (256 bits aléatoires) n'est montré qu'une fois à
 * son créateur ; la base ne conserve que son SHA-256 (`shares.token_hash`, bytea), calculé de la
 * même façon que `public.get_shared_case` : sha256(utf8(jeton)).
 * Web Crypto uniquement : identique dans le navigateur et sous Node, sans dépendance.
 */

export interface GeneratedShareToken {
  /** Jeton clair (64 caractères hexadécimaux), à placer dans l'URL puis à oublier. */
  plainToken: string;
  /** SHA-256 du jeton, en hexadécimal minuscule (64 caractères). */
  tokenHash: string;
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export async function hashShareToken(plainToken: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(plainToken));
  return hex(new Uint8Array(digest));
}

export async function generateShareToken(): Promise<GeneratedShareToken> {
  const plainToken = hex(crypto.getRandomValues(new Uint8Array(32)));
  return { plainToken, tokenHash: await hashShareToken(plainToken) };
}

/** Représentation attendue par PostgREST pour une colonne bytea. */
export const toByteaLiteral = (hashHex: string) => `\\x${hashHex}`;

export const fromByteaLiteral = (v: string) => (v.startsWith("\\x") ? v.slice(2) : v);

export interface ShareState {
  expiresAt: string | null;
  revokedAt: string | null;
}

export type ShareStatus = "active" | "expired" | "revoked";

/** Même règle que la base : révoqué ou échu = invalide. */
export function shareStatus(s: ShareState, now: Date = new Date()): ShareStatus {
  if (s.revokedAt) return "revoked";
  if (s.expiresAt && new Date(s.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}

/** Durées proposées à la création (jours) ; `null` = sans échéance. */
export const SHARE_EXPIRY_DAYS = [1, 7, 30, null] as const;

export function expiryFromDays(days: number | null, now: Date = new Date()): string | null {
  return days === null ? null : new Date(now.getTime() + days * 86_400_000).toISOString();
}

/** Un jeton valide ne contient que 64 caractères hexadécimaux : refus rapide avant tout appel réseau. */
export const isWellFormedToken = (t: string) => /^[0-9a-f]{64}$/.test(t);
