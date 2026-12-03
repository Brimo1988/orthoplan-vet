"use client";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/lib/config";

let client: SupabaseClient | null = null;

/** Client Supabase du navigateur (session dans les cookies, partagée avec le serveur). */
export function browserSupabase(): SupabaseClient {
  const cfg = supabaseConfig();
  if (!cfg) throw new Error("Supabase n'est pas configuré");
  client ??= createBrowserClient(cfg.url, cfg.anonKey);
  return client;
}
