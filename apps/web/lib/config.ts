/**
 * Choix de la source de données. Supabase n'est utilisé que si l'URL ET la clé publique sont
 * fournies ; sinon l'app fonctionne en mode démonstration (tout reste dans le navigateur).
 */
export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

export function supabaseConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export const isDemoMode = (): boolean => supabaseConfig() === null;

/** Durée de validité des URLs signées (secondes). */
export const SIGNED_URL_TTL_S = 300;
