"use client";
/**
 * Source de données de production : Supabase (Postgres + RLS + stockage privé).
 * Les coordonnées passent par /api/contacts, qui les chiffre côté serveur (clé hors base).
 * Les fichiers ne sont lisibles que par URLs signées de courte durée.
 */
import { subscriptionFromRow, type SubscriptionRow } from "./supabase-mapping";
import type { SubscriptionSnapshot } from "@orthoplan/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SIGNED_URL_TTL_S } from "@/lib/config";
import type {
  AttachmentRecord,
  CaseFields,
  CaseQuery,
  CaseRecord,
  ContactFields,
  ContactKind,
  RadiographRecord,
} from "@/lib/domain/case";
import { toPrefixTsQuery } from "@/lib/domain/search";
import { Plan } from "@orthoplan/plan-schema";
import type { Implant } from "@orthoplan/implants";
import {
  hashShareToken,
  newShareToken,
  shareExpiry,
  SHARE_TOKEN_RE,
  type ShareDuration,
  type ShareRecord,
  type SharedCase,
} from "@/lib/domain/share";
import {
  PlanConflictError,
  type CaseRepository,
  type NewRadiograph,
  type RadiographPatch,
} from "./repository";
import {
  CASE_COLUMNS,
  attachmentFromRow,
  caseFromRow,
  caseToRow,
  extensionFor,
  implantFromRows,
  implantSizesToRows,
  implantToRow,
  radiographFromRow,
  safeFileName,
  type AttachmentRow,
  type CaseRow,
  type ImplantRow,
  type ImplantSizeRow,
  type RadiographRow,
} from "./supabase-mapping";

const RADIO_COLUMNS =
  "id,case_id,storage_path,thumbnail_path,display_path,mime_type,width_px,height_px,view,laterality,taken_on,sort_order,created_at";

interface ShareRow {
  id: string;
  case_id: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

function shareFromRow(r: ShareRow): ShareRecord {
  return {
    id: r.id,
    caseId: r.case_id,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
  };
}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export class SupabaseRepository implements CaseRepository {
  readonly mode = "supabase" as const;
  /** Chemins de stockage connus par identifiant de radiographie (évite une requête par URL). */
  private paths = new Map<string, { original: string; display: string; thumb: string | null }>();

  constructor(private readonly sb: SupabaseClient) {}

  private async userId(): Promise<string> {
    const { data } = await this.sb.auth.getUser();
    if (!data.user) throw new Error("not_authenticated");
    return data.user.id;
  }

  private async signed(bucket: string, path: string): Promise<string> {
    const { data, error } = await this.sb.storage
      .from(bucket)
      .createSignedUrl(path, SIGNED_URL_TTL_S);
    if (error || !data) throw new Error(error?.message ?? "signed_url");
    return data.signedUrl;
  }

  private async stats(caseIds: string[]) {
    const out = new Map<string, { radiographCount: number; coverThumbnail: string | null }>();
    if (caseIds.length === 0) return out;
    const rows = check(
      await this.sb
        .from("radiographs")
        .select("case_id,thumbnail_path,sort_order,created_at")
        .in("case_id", caseIds)
        .order("sort_order")
        .order("created_at"),
    ) as Pick<RadiographRow, "case_id" | "thumbnail_path">[];
    const firstThumb = new Map<string, string>();
    for (const r of rows) {
      const s = out.get(r.case_id) ?? { radiographCount: 0, coverThumbnail: null };
      s.radiographCount += 1;
      out.set(r.case_id, s);
      if (r.thumbnail_path && !firstThumb.has(r.case_id))
        firstThumb.set(r.case_id, r.thumbnail_path);
    }
    if (firstThumb.size > 0) {
      const { data } = await this.sb.storage
        .from("thumbnails")
        .createSignedUrls([...firstThumb.values()], SIGNED_URL_TTL_S);
      const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
      for (const [caseId, path] of firstThumb) {
        out.get(caseId)!.coverThumbnail = byPath.get(path) ?? null;
      }
    }
    return out;
  }

  private async withStats(rows: CaseRow[]): Promise<CaseRecord[]> {
    const stats = await this.stats(rows.map((r) => r.id));
    return rows.map((r) =>
      caseFromRow(r, stats.get(r.id) ?? { radiographCount: 0, coverThumbnail: null }),
    );
  }

  async listCases(q: CaseQuery): Promise<CaseRecord[]> {
    let req = this.sb.from("cases").select(CASE_COLUMNS);
    const ts = toPrefixTsQuery(q.text);
    if (ts) req = req.textSearch("search", ts, { config: "french" });
    if (q.species && q.species !== "all") req = req.eq("species", q.species);
    if (q.status && q.status !== "all") req = req.eq("status", q.status);
    if (q.from) req = req.gte("created_at", `${q.from}T00:00:00`);
    if (q.to) req = req.lte("created_at", `${q.to}T23:59:59.999`);
    const sort = q.sort ?? "updated_desc";
    req =
      sort === "created_desc"
        ? req.order("created_at", { ascending: false })
        : sort === "title_asc"
          ? req.order("title", { ascending: true })
          : sort === "title_desc"
            ? req.order("title", { ascending: false })
            : req.order("updated_at", { ascending: false });
    const rows = check(await req.limit(500)) as unknown as CaseRow[];
    return this.withStats(rows);
  }

  async getCase(id: string): Promise<CaseRecord | null> {
    const row = check(
      await this.sb.from("cases").select(CASE_COLUMNS).eq("id", id).maybeSingle(),
    ) as unknown as CaseRow | null;
    return row ? (await this.withStats([row]))[0]! : null;
  }

  async createCase(fields: CaseFields): Promise<CaseRecord> {
    const owner = await this.userId();
    const row = check(
      await this.sb
        .from("cases")
        .insert({ ...caseToRow(fields), owner_id: owner })
        .select(CASE_COLUMNS)
        .single(),
    ) as unknown as CaseRow;
    return caseFromRow(row, { radiographCount: 0, coverThumbnail: null });
  }

  async updateCase(id: string, fields: CaseFields): Promise<CaseRecord> {
    const row = check(
      await this.sb
        .from("cases")
        .update(caseToRow(fields))
        .eq("id", id)
        .select(CASE_COLUMNS)
        .single(),
    ) as unknown as CaseRow;
    return (await this.withStats([row]))[0]!;
  }

  async deleteCase(id: string): Promise<void> {
    // Fichiers d'abord (la cascade SQL ne touche pas le stockage), puis la ligne.
    const [radios, atts] = await Promise.all([
      this.sb
        .from("radiographs")
        .select("storage_path,thumbnail_path,display_path")
        .eq("case_id", id),
      this.sb.from("attachments").select("storage_path").eq("case_id", id),
    ]);
    const r = (radios.data ?? []) as Pick<
      RadiographRow,
      "storage_path" | "thumbnail_path" | "display_path"
    >[];
    const thumbs = r.flatMap((x) => [x.thumbnail_path, x.display_path]).filter(Boolean) as string[];
    if (r.length) await this.sb.storage.from("radiographs").remove(r.map((x) => x.storage_path));
    if (thumbs.length) await this.sb.storage.from("thumbnails").remove(thumbs);
    const a = (atts.data ?? []) as { storage_path: string }[];
    if (a.length) await this.sb.storage.from("attachments").remove(a.map((x) => x.storage_path));
    check(await this.sb.from("cases").delete().eq("id", id));
  }

  // --- Coordonnées (chiffrées côté serveur) ------------------------------------------------------

  async getContacts(caseId: string): Promise<Partial<Record<ContactKind, ContactFields>>> {
    const res = await fetch(`/api/contacts?caseId=${encodeURIComponent(caseId)}`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`contacts_${res.status}`);
    return (await res.json()) as Partial<Record<ContactKind, ContactFields>>;
  }

  async saveContact(caseId: string, contact: ContactFields): Promise<void> {
    const res = await fetch("/api/contacts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caseId, contact }),
    });
    if (!res.ok) throw new Error(`contacts_${res.status}`);
  }

  // --- Radiographies ---------------------------------------------------------------------------

  async listRadiographs(caseId: string): Promise<RadiographRecord[]> {
    const rows = check(
      await this.sb
        .from("radiographs")
        .select(RADIO_COLUMNS)
        .eq("case_id", caseId)
        .order("sort_order")
        .order("created_at"),
    ) as unknown as RadiographRow[];
    for (const r of rows) {
      this.paths.set(r.id, {
        original: r.storage_path,
        display: r.display_path ?? r.storage_path,
        thumb: r.thumbnail_path,
      });
    }
    return rows.map(radiographFromRow);
  }

  async addRadiograph(caseId: string, r: NewRadiograph): Promise<RadiographRecord> {
    const uid = await this.userId();
    const id = crypto.randomUUID();
    const original = `${caseId}/${id}/original.${extensionFor(r.mimeType)}`;
    const thumb = `${caseId}/${id}/thumb.jpg`;
    const display = r.mimeType === "application/dicom" ? `${caseId}/${id}/display.png` : null;
    const up = async (bucket: string, path: string, body: Blob, contentType: string) => {
      const { error } = await this.sb.storage.from(bucket).upload(path, body, { contentType });
      if (error) throw new Error(error.message);
    };
    await up("radiographs", original, r.original, r.mimeType);
    await up("thumbnails", thumb, r.thumbnail, "image/jpeg");
    if (display) await up("thumbnails", display, r.display, "image/png");
    const { count } = await this.sb
      .from("radiographs")
      .select("id", { count: "exact", head: true })
      .eq("case_id", caseId);
    const row = check(
      await this.sb
        .from("radiographs")
        .insert({
          id,
          case_id: caseId,
          storage_path: original,
          thumbnail_path: thumb,
          display_path: display,
          mime_type: r.mimeType,
          width_px: r.widthPx,
          height_px: r.heightPx,
          view: r.view ?? "other",
          laterality: r.laterality ?? "not_applicable",
          taken_on: r.takenOn ?? null,
          sort_order: count ?? 0,
          created_by: uid,
        })
        .select(RADIO_COLUMNS)
        .single(),
    ) as unknown as RadiographRow;
    this.paths.set(id, { original, display: display ?? original, thumb });
    return radiographFromRow(row);
  }

  async updateRadiograph(id: string, patch: RadiographPatch): Promise<void> {
    const row: Record<string, unknown> = {};
    if (patch.view !== undefined) row.view = patch.view;
    if (patch.laterality !== undefined) row.laterality = patch.laterality;
    if (patch.takenOn !== undefined) row.taken_on = patch.takenOn;
    if (patch.sortOrder !== undefined) row.sort_order = patch.sortOrder;
    check(await this.sb.from("radiographs").update(row).eq("id", id));
  }

  async deleteRadiograph(id: string): Promise<void> {
    const row = check(
      await this.sb
        .from("radiographs")
        .select("storage_path,thumbnail_path,display_path")
        .eq("id", id)
        .maybeSingle(),
    ) as Pick<RadiographRow, "storage_path" | "thumbnail_path" | "display_path"> | null;
    if (!row) return;
    await this.sb.storage.from("radiographs").remove([row.storage_path]);
    const thumbs = [row.thumbnail_path, row.display_path].filter(Boolean) as string[];
    if (thumbs.length) await this.sb.storage.from("thumbnails").remove(thumbs);
    check(await this.sb.from("radiographs").delete().eq("id", id));
    this.paths.delete(id);
  }

  async radiographUrl(r: RadiographRecord, variant: "display" | "thumbnail"): Promise<string> {
    if (!this.paths.has(r.id)) await this.listRadiographs(r.caseId);
    const p = this.paths.get(r.id);
    if (!p) throw new Error("not_found");
    if (variant === "thumbnail") return this.signed("thumbnails", p.thumb ?? p.original);
    return p.display === p.original
      ? this.signed("radiographs", p.original)
      : this.signed("thumbnails", p.display);
  }

  // --- Pièces jointes --------------------------------------------------------------------------

  async listAttachments(caseId: string): Promise<AttachmentRecord[]> {
    const rows = check(
      await this.sb
        .from("attachments")
        .select("id,case_id,storage_path,file_name,mime_type,size_bytes,created_at")
        .eq("case_id", caseId)
        .order("created_at"),
    ) as unknown as AttachmentRow[];
    return rows.map(attachmentFromRow);
  }

  async addAttachment(caseId: string, file: File): Promise<AttachmentRecord> {
    const uid = await this.userId();
    const id = crypto.randomUUID();
    const path = `${caseId}/${id}/${safeFileName(file.name)}`;
    const mime = file.type || "application/octet-stream";
    const { error } = await this.sb.storage
      .from("attachments")
      .upload(path, file, { contentType: mime });
    if (error) throw new Error(error.message);
    const row = check(
      await this.sb
        .from("attachments")
        .insert({
          id,
          case_id: caseId,
          storage_path: path,
          file_name: file.name.slice(0, 255),
          mime_type: mime,
          size_bytes: file.size,
          created_by: uid,
        })
        .select("id,case_id,storage_path,file_name,mime_type,size_bytes,created_at")
        .single(),
    ) as unknown as AttachmentRow;
    return attachmentFromRow(row);
  }

  async deleteAttachment(id: string): Promise<void> {
    const row = check(
      await this.sb.from("attachments").select("storage_path").eq("id", id).maybeSingle(),
    ) as { storage_path: string } | null;
    if (!row) return;
    await this.sb.storage.from("attachments").remove([row.storage_path]);
    check(await this.sb.from("attachments").delete().eq("id", id));
  }

  async attachmentUrl(a: AttachmentRecord): Promise<string> {
    const row = check(
      await this.sb.from("attachments").select("storage_path").eq("id", a.id).single(),
    ) as { storage_path: string };
    return this.signed("attachments", row.storage_path);
  }

  // --- Plans (table annotations, ajout seul) --------------------------------------------------

  async getLatestPlan(radiographId: string): Promise<Plan | null> {
    const row = check(
      await this.sb
        .from("annotations")
        .select("plan")
        .eq("radiograph_id", radiographId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ) as { plan: unknown } | null;
    return row ? Plan.parse(row.plan) : null;
  }

  async savePlan(plan: Plan): Promise<void> {
    const uid = await this.userId();
    const res = await this.sb.from("annotations").insert({
      radiograph_id: plan.radiographId,
      case_id: plan.caseId,
      version: plan.revision,
      schema_version: plan.schemaVersion,
      plan,
      created_by: uid,
      client_platform: "web",
    });
    // 23505 = violation d'unicité (radiograph_id, version) : un autre appareil a enregistré avant.
    if (res.error?.code === "23505") throw new PlanConflictError();
    check(res);
  }

  // --- Implants personnels et favoris ---------------------------------------------------------

  async listCustomImplants(): Promise<Implant[]> {
    const uid = await this.userId();
    const rows = check(
      await this.sb
        .from("implants")
        .select(
          "id,catalog_key,manufacturer,name,type,reference,characteristics,implant_sizes(label,reference,dimensions_mm,sort_order)",
        )
        .eq("owner_id", uid)
        .not("catalog_key", "is", null)
        .order("name"),
    ) as unknown as (Omit<ImplantRow, "is_demo" | "owner_id"> & {
      id: string;
      implant_sizes: Omit<ImplantSizeRow, "implant_id">[];
    })[];
    return rows.flatMap((r) => {
      const implant = implantFromRows(r, r.implant_sizes);
      return implant ? [implant] : [];
    });
  }

  async saveCustomImplants(implants: Implant[]): Promise<void> {
    const uid = await this.userId();
    for (const i of implants) {
      const saved = check(
        await this.sb
          .from("implants")
          .upsert(implantToRow(i, uid), { onConflict: "owner_id,catalog_key" })
          .select("id")
          .single(),
      ) as { id: string };
      // Les tailles sont remplacées en bloc : l'import fait foi.
      check(await this.sb.from("implant_sizes").delete().eq("implant_id", saved.id));
      check(await this.sb.from("implant_sizes").insert(implantSizesToRows(i, saved.id)));
    }
  }

  async deleteCustomImplant(id: string): Promise<void> {
    const uid = await this.userId();
    check(await this.sb.from("implants").delete().eq("owner_id", uid).eq("catalog_key", id));
    check(await this.sb.from("implant_favorites").delete().eq("implant_key", id));
  }

  async listImplantFavorites(): Promise<string[]> {
    const rows = check(await this.sb.from("implant_favorites").select("implant_key")) as {
      implant_key: string;
    }[];
    return rows.map((r) => r.implant_key);
  }

  async setImplantFavorite(implantId: string, favorite: boolean): Promise<void> {
    const uid = await this.userId();
    if (favorite) {
      check(
        await this.sb
          .from("implant_favorites")
          .upsert({ user_id: uid, implant_key: implantId }, { onConflict: "user_id,implant_key" }),
      );
    } else {
      check(await this.sb.from("implant_favorites").delete().eq("implant_key", implantId));
    }
  }

  // --- Liens de partage (seul le hachage du jeton est stocké) ----------------------------------

  async listShares(caseId: string): Promise<ShareRecord[]> {
    const rows = check(
      await this.sb
        .from("shares")
        .select("id,case_id,created_at,expires_at,revoked_at")
        .eq("case_id", caseId)
        .order("created_at", { ascending: false }),
    ) as ShareRow[];
    return rows.map(shareFromRow);
  }

  async createShare(
    caseId: string,
    days: ShareDuration,
  ): Promise<{ share: ShareRecord; token: string }> {
    const uid = await this.userId();
    const token = newShareToken();
    const row = check(
      await this.sb
        .from("shares")
        .insert({
          case_id: caseId,
          token_hash: `\\x${await hashShareToken(token)}`,
          created_by: uid,
          expires_at: shareExpiry(days),
        })
        .select("id,case_id,created_at,expires_at,revoked_at")
        .single(),
    ) as ShareRow;
    // Journal d'audit sans donnée de santé (qui, quoi, quel identifiant) ; un échec n'empêche rien.
    await this.sb.rpc("log_event", { p_action: "share.create", p_entity: row.id });
    return { share: shareFromRow(row), token };
  }

  async revokeShare(id: string): Promise<void> {
    check(
      await this.sb
        .from("shares")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", id)
        .is("revoked_at", null),
    );
    await this.sb.rpc("log_event", { p_action: "share.revoke", p_entity: id });
  }

  async getSharedCase(token: string): Promise<SharedCase | null> {
    if (!SHARE_TOKEN_RE.test(token)) return null;
    const res = await fetch(`/api/share/${encodeURIComponent(token)}`, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`share_${res.status}`);
    return (await res.json()) as SharedCase;
  }

  async getSubscription(): Promise<SubscriptionSnapshot | null> {
    const uid = await this.userId();
    const { data, error } = await this.sb
      .from("subscriptions")
      .select("status, plan, provider, trial_ends_at, current_period_end")
      .eq("user_id", uid)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? subscriptionFromRow(data as SubscriptionRow) : null;
  }
}
