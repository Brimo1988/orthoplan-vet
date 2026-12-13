/**
 * Rafraîchit la session Supabase à chaque requête et protège l'espace /cases.
 * En mode démonstration (Supabase non configuré), laisse tout passer.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseConfig } from "@/lib/config";

export async function proxy(req: NextRequest) {
  const cfg = supabaseConfig();
  if (!cfg) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) req.cookies.set(name, value);
        res = NextResponse.next({ request: req });
        for (const { name, value, options } of list) res.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await sb.auth.getUser();
  const p = req.nextUrl.pathname;
  if (!data.user && (p.startsWith("/cases") || p.startsWith("/account"))) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return res;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|icon.svg|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|svg|webp)$).*)",
  ],
};
