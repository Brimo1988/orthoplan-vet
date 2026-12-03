// Retour des liens magiques et des fournisseurs OAuth (Apple, Google, Microsoft).
import { NextResponse, type NextRequest } from "next/server";
import { serverSupabase } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const next = req.nextUrl.searchParams.get("next");
  // Uniquement un chemin interne (pas de redirection ouverte).
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/cases";
  const sb = await serverSupabase();
  if (code && sb) {
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(target, req.url));
  }
  return NextResponse.redirect(new URL("/login?error=callback", req.url));
}
