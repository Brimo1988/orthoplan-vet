/**
 * En-tête de clinique des PDF : nom, adresse, téléphone, courriel et logo. Conservé sur l'appareil
 * (localStorage) : ce sont des données de la clinique, jamais des données de patient (D41).
 */
import { z } from "zod";

export const CLINIC_KEY = "orthoplan.clinic";
/** Logo : PNG ou JPEG en data URL, 300 Ko maximum. */
export const MAX_LOGO_BYTES = 300 * 1024;

const text = (max: number) => z.string().trim().max(max).default("");

export const ClinicProfile = z.object({
  name: text(120),
  address: text(200),
  phone: text(40),
  email: text(120),
  surgeon: text(120),
  logo: z
    .string()
    .max(Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 64)
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/)
    .nullable()
    .default(null),
});
export type ClinicProfile = z.output<typeof ClinicProfile>;

export const EMPTY_CLINIC: ClinicProfile = ClinicProfile.parse({});

export function parseClinic(raw: string | null): ClinicProfile {
  if (!raw) return EMPTY_CLINIC;
  try {
    const r = ClinicProfile.safeParse(JSON.parse(raw));
    return r.success ? r.data : EMPTY_CLINIC;
  } catch {
    return EMPTY_CLINIC;
  }
}

/** Lignes d'en-tête sous le nom de la clinique. */
export function clinicLines(c: ClinicProfile): string[] {
  return [c.surgeon, c.address, [c.phone, c.email].filter(Boolean).join(" · ")].filter(Boolean);
}

/** Décode un logo data URL en octets pour le PDF. */
export function logoBytes(c: ClinicProfile): { bytes: Uint8Array; kind: "png" | "jpg" } | null {
  const m = c.logo?.match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (!m) return null;
  const bin = atob(m[2]!);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, kind: m[1] === "png" ? "png" : "jpg" };
}
