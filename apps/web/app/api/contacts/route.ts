/**
 * Coordonnées du propriétaire et du référent : chiffrées/déchiffrées ici, côté serveur, avec une
 * clé hors base (D6). La requête s'exécute au nom de l'utilisateur : la RLS limite l'accès au
 * propriétaire et aux éditeurs du cas. Aucun contenu n'est journalisé.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { CONTACT_KINDS, ContactInput, type ContactFields } from "@/lib/domain/case";
import { decryptField, encryptField, loadContactKey } from "@/lib/crypto/contacts";
import { serverSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const PutBody = z.object({ caseId: z.uuid(), contact: ContactInput });

async function context() {
  const key = loadContactKey();
  const sb = await serverSupabase();
  if (!key || !sb)
    return { error: NextResponse.json({ error: "not_configured" }, { status: 503 }) };
  const { data } = await sb.auth.getUser();
  if (!data.user) return { error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  return { key, sb };
}

export async function GET(req: NextRequest) {
  const caseId = z.uuid().safeParse(req.nextUrl.searchParams.get("caseId"));
  if (!caseId.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const ctx = await context();
  if ("error" in ctx) return ctx.error;
  const { data, error } = await ctx.sb
    .from("case_contacts")
    .select("kind,name_enc,email_enc,phone_enc,clinic_enc,consent_at")
    .eq("case_id", caseId.data);
  if (error) return NextResponse.json({ error: "db" }, { status: 500 });
  const out: Partial<Record<(typeof CONTACT_KINDS)[number], ContactFields>> = {};
  for (const r of data) {
    out[r.kind as ContactFields["kind"]] = {
      kind: r.kind,
      name: decryptField(r.name_enc, ctx.key),
      email: decryptField(r.email_enc, ctx.key),
      phone: decryptField(r.phone_enc, ctx.key),
      clinic: decryptField(r.clinic_enc, ctx.key),
      consent: r.consent_at != null,
    };
  }
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}

export async function PUT(req: NextRequest) {
  const parsed = PutBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const ctx = await context();
  if ("error" in ctx) return ctx.error;
  const { caseId, contact } = parsed.data;
  const { error } = await ctx.sb.from("case_contacts").upsert(
    {
      case_id: caseId,
      kind: contact.kind,
      name_enc: encryptField(contact.name, ctx.key),
      email_enc: encryptField(contact.email, ctx.key),
      phone_enc: encryptField(contact.phone, ctx.key),
      clinic_enc: encryptField(contact.clinic, ctx.key),
      consent_at: contact.consent ? new Date().toISOString() : null,
    },
    { onConflict: "case_id,kind" },
  );
  if (error) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return new NextResponse(null, { status: 204 });
}
