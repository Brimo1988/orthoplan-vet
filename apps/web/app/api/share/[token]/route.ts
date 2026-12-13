/**
 * Lecture publique d'un lien partagé (mode Supabase). La fonction `get_shared_case` est appelée
 * avec la clé publique (anon) : elle vérifie le jeton, l'expiration et la révocation. La clé de
 * service (serveur uniquement) sert SEULEMENT à signer, pour 5 minutes, les images que cette
 * fonction vient de renvoyer. Rien n'est journalisé.
 */
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { Plan } from "@orthoplan/plan-schema";
import { SIGNED_URL_TTL_S, supabaseConfig } from "@/lib/config";
import { RADIOGRAPH_VIEWS_SET, SIDES_SET } from "@/lib/domain/case";
import { SHARE_TOKEN_RE, type SharedCase, type SharedRadiograph } from "@/lib/domain/share";

export const dynamic = "force-dynamic";

interface RpcRadiograph {
  id: string;
  storage_path: string;
  display_path: string | null;
  mime_type: string;
  width_px: number | null;
  height_px: number | null;
  view: string;
  laterality: string;
  plan: unknown;
}
interface RpcCase {
  title: string;
  species: SharedCase["case"]["species"];
  breed: string | null;
  age_months: number | null;
  sex: SharedCase["case"]["sex"];
  weight_kg: number | string | null;
  affected_side: SharedCase["case"]["affectedSide"];
}

const noStore = { "cache-control": "no-store", "x-robots-tag": "noindex" };

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!SHARE_TOKEN_RE.test(token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: noStore });
  }
  const cfg = supabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!cfg || !serviceKey) {
    return NextResponse.json({ error: "not_configured" }, { status: 503, headers: noStore });
  }
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const anon = createClient(cfg.url, cfg.anonKey, opts);
  const { data, error } = await anon.rpc("get_shared_case", { p_token: token });
  if (error) return NextResponse.json({ error: "db" }, { status: 500, headers: noStore });
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404, headers: noStore });

  const raw = data as { case: RpcCase; radiographs: RpcRadiograph[] };
  const admin = createClient(cfg.url, serviceKey, opts);
  const sign = async (r: RpcRadiograph): Promise<string | null> => {
    // Rendu PNG (DICOM) dans « thumbnails » ; sinon l'original JPG/PNG est affichable.
    const [bucket, path] = r.display_path
      ? ["thumbnails", r.display_path]
      : r.mime_type === "application/dicom"
        ? [null, null]
        : ["radiographs", r.storage_path];
    if (!bucket || !path) return null;
    const res = await admin.storage.from(bucket).createSignedUrl(path, SIGNED_URL_TTL_S);
    return res.data?.signedUrl ?? null;
  };

  const radiographs: SharedRadiograph[] = await Promise.all(
    raw.radiographs.map(async (r) => {
      const plan = Plan.safeParse(r.plan);
      return {
        id: r.id,
        view: (RADIOGRAPH_VIEWS_SET.has(r.view) ? r.view : "other") as SharedRadiograph["view"],
        laterality: (SIDES_SET.has(r.laterality)
          ? r.laterality
          : "not_applicable") as SharedRadiograph["laterality"],
        widthPx: r.width_px ?? 0,
        heightPx: r.height_px ?? 0,
        imageUrl: await sign(r),
        plan: plan.success ? plan.data : null,
      };
    }),
  );
  const c = raw.case;
  const body: SharedCase = {
    case: {
      title: c.title,
      species: c.species,
      breed: c.breed,
      ageMonths: c.age_months,
      sex: c.sex,
      weightKg: c.weight_kg == null ? null : Number(c.weight_kg),
      affectedSide: c.affected_side,
    },
    radiographs,
  };
  return NextResponse.json(body, { headers: noStore });
}
