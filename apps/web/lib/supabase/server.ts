import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseConfig } from "@/lib/config";

/** Client Supabase côté serveur, au nom de l'utilisateur connecté (RLS appliquée). */
export async function serverSupabase() {
  const cfg = supabaseConfig();
  if (!cfg) return null;
  const store = await cookies();
  return createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          /* appelé depuis un composant serveur : le proxy rafraîchit la session */
        }
      },
    },
  });
}
