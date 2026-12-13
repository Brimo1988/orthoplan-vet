/**
 * Phase 6 — liens de partage en lecture seule. Le jeton n'est montré qu'une fois, à la création :
 * seul son hachage SHA-256 est conservé (table `shares` ou IndexedDB en démonstration).
 */
import type { Plan } from "@orthoplan/plan-schema";
import type { CaseFields, RadiographView, Side } from "./case";

export interface ShareRecord {
  id: string;
  caseId: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

/** Ce que voit le destinataire d'un lien : signalement et plans, jamais les coordonnées. */
export interface SharedCase {
  case: Pick<
    CaseFields,
    "title" | "species" | "breed" | "ageMonths" | "sex" | "weightKg" | "affectedSide"
  >;
  radiographs: SharedRadiograph[];
}

export interface SharedRadiograph {
  id: string;
  view: RadiographView;
  laterality: Side;
  widthPx: number;
  heightPx: number;
  /** URL temporaire de l'image affichable (null si elle ne peut pas être servie). */
  imageUrl: string | null;
  plan: Plan | null;
}

/** Durées proposées à la création d'un lien (jours ; null = sans expiration). */
export const SHARE_DURATIONS = [1, 7, 30, null] as const;
export type ShareDuration = (typeof SHARE_DURATIONS)[number];

/** Format d'un jeton : 32 octets aléatoires en base64url (43 caractères). */
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function newShareToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SHA-256 du jeton (UTF-8), en hexadécimal minuscule — identique à `sha256(convert_to(...))`. */
export async function hashShareToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function shareIsActive(s: ShareRecord, at = new Date()): boolean {
  return !s.revokedAt && (!s.expiresAt || new Date(s.expiresAt) > at);
}

export function shareExpiry(days: ShareDuration, from = new Date()): string | null {
  return days === null ? null : new Date(from.getTime() + days * 86_400_000).toISOString();
}
