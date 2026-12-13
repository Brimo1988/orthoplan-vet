import "server-only";
import { serverSupabase } from "@/lib/supabase/server";

export const noStore = { "cache-control": "no-store" };

/** Utilisateur connecté et sa ligne d'abonnement (RLS : lecture de la sienne uniquement). */
export async function currentBillingUser(): Promise<{
  id: string;
  customerId: string | null;
} | null> {
  const sb = await serverSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: sub } = await sb
    .from("subscriptions")
    .select("provider_customer_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  return { id: data.user.id, customerId: (sub?.provider_customer_id as string | null) ?? null };
}

/** Origine de l'app pour les URL de retour : variable explicite, sinon celle de la requête. */
export function appOrigin(req: Request): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin;
}
