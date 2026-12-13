/**
 * Source de données de démonstration : tout reste dans ce navigateur (IndexedDB). Aucune donnée
 * ne quitte l'appareil. Les coordonnées sont chiffrées (AES-GCM) avec une clé non exportable
 * propre à l'appareil, comme le sont celles de la version Supabase côté serveur.
 */
import { readDemoSubscription } from "@/lib/billing/demo-subscription";
import type { SubscriptionSnapshot } from "@orthoplan/core";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  AttachmentRecord,
  CaseFields,
  CaseQuery,
  CaseRecord,
  ContactFields,
  ContactKind,
  RadiographRecord,
} from "@/lib/domain/case";
import { applyCaseQuery } from "@/lib/domain/search";
import { Plan } from "@orthoplan/plan-schema";
import { Implant } from "@orthoplan/implants";
import {
  hashShareToken,
  newShareToken,
  shareExpiry,
  shareIsActive,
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

type StoredCase = Omit<CaseRecord, "radiographCount" | "coverThumbnail">;
interface StoredContact {
  key: string; // `${caseId}:${kind}`
  caseId: string;
  iv: Uint8Array;
  data: ArrayBuffer;
}
interface StoredRadiograph extends RadiographRecord {
  original: Blob;
  display: Blob;
  thumbnail: Blob;
}
interface StoredAttachment extends AttachmentRecord {
  blob: Blob;
}

interface StoredPlan {
  key: string; // `${radiographId}:${revision}`
  caseId: string;
  radiographId: string;
  revision: number;
  plan: unknown;
}

interface DemoDb extends DBSchema {
  cases: { key: string; value: StoredCase };
  contacts: { key: string; value: StoredContact; indexes: { byCase: string } };
  radiographs: { key: string; value: StoredRadiograph; indexes: { byCase: string } };
  attachments: { key: string; value: StoredAttachment; indexes: { byCase: string } };
  keys: { key: string; value: CryptoKey };
  plans: {
    key: string;
    value: StoredPlan;
    indexes: { byCase: string; byRadiograph: string };
  };
  implants: { key: string; value: Implant };
  implantFavorites: { key: string; value: { id: string; at: string } };
  shares: {
    key: string;
    value: ShareRecord & { tokenHash: string };
    indexes: { byCase: string; byHash: string };
  };
}

export const DEMO_DB_NAME = "orthoplan-demo";

function now(): string {
  return new Date().toISOString();
}

export class DemoRepository implements CaseRepository {
  readonly mode = "demo" as const;
  private dbPromise: Promise<IDBPDatabase<DemoDb>> | null = null;
  private urls = new Map<string, string>();

  constructor(private readonly dbName = DEMO_DB_NAME) {}

  /** Ouverture paresseuse : rien ne touche IndexedDB pendant le rendu serveur. */
  private get db(): Promise<IDBPDatabase<DemoDb>> {
    this.dbPromise ??= openDB<DemoDb>(this.dbName, 4, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore("cases", { keyPath: "id" });
          db.createObjectStore("contacts", { keyPath: "key" }).createIndex("byCase", "caseId");
          db.createObjectStore("radiographs", { keyPath: "id" }).createIndex("byCase", "caseId");
          db.createObjectStore("attachments", { keyPath: "id" }).createIndex("byCase", "caseId");
          db.createObjectStore("keys");
        }
        if (oldVersion < 2) {
          const plans = db.createObjectStore("plans", { keyPath: "key" });
          plans.createIndex("byCase", "caseId");
          plans.createIndex("byRadiograph", "radiographId");
        }
        if (oldVersion < 3) {
          db.createObjectStore("implants", { keyPath: "id" });
          db.createObjectStore("implantFavorites", { keyPath: "id" });
        }
        if (oldVersion < 4) {
          const shares = db.createObjectStore("shares", { keyPath: "id" });
          shares.createIndex("byCase", "caseId");
          shares.createIndex("byHash", "tokenHash", { unique: true });
        }
      },
    });
    return this.dbPromise;
  }

  private async withStats(c: StoredCase): Promise<CaseRecord> {
    const db = await this.db;
    const rs = await db.getAllFromIndex("radiographs", "byCase", c.id);
    rs.sort((a, b) => a.sortOrder - b.sortOrder);
    const first = rs[0];
    return {
      ...c,
      radiographCount: rs.length,
      coverThumbnail: first ? this.objectUrl(`${first.id}:thumbnail`, first.thumbnail) : null,
    };
  }

  private objectUrl(key: string, blob: Blob): string {
    const existing = this.urls.get(key);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    this.urls.set(key, url);
    return url;
  }

  private revoke(prefix: string) {
    for (const [k, url] of this.urls) {
      if (k.startsWith(prefix)) {
        URL.revokeObjectURL(url);
        this.urls.delete(k);
      }
    }
  }

  async listCases(query: CaseQuery): Promise<CaseRecord[]> {
    const db = await this.db;
    const all = await Promise.all((await db.getAll("cases")).map((c) => this.withStats(c)));
    return applyCaseQuery(all, query);
  }

  async getCase(id: string): Promise<CaseRecord | null> {
    const c = await (await this.db).get("cases", id);
    return c ? this.withStats(c) : null;
  }

  async createCase(fields: CaseFields): Promise<CaseRecord> {
    const t = now();
    const c: StoredCase = { ...fields, id: crypto.randomUUID(), createdAt: t, updatedAt: t };
    await (await this.db).put("cases", c);
    return this.withStats(c);
  }

  async updateCase(id: string, fields: CaseFields): Promise<CaseRecord> {
    const db = await this.db;
    const prev = await db.get("cases", id);
    if (!prev) throw new Error("not_found");
    const c: StoredCase = { ...prev, ...fields, updatedAt: now() };
    await db.put("cases", c);
    return this.withStats(c);
  }

  async deleteCase(id: string): Promise<void> {
    const db = await this.db;
    const tx = db.transaction(
      ["cases", "contacts", "radiographs", "attachments", "plans", "shares"],
      "readwrite",
    );
    await tx.objectStore("cases").delete(id);
    for (const store of ["contacts", "radiographs", "attachments", "plans", "shares"] as const) {
      const keys = await tx.objectStore(store).index("byCase").getAllKeys(id);
      for (const k of keys) await tx.objectStore(store).delete(k);
    }
    await tx.done;
    this.revoke(""); // simple et sûr : les URL seront recréées à la demande
  }

  // --- Coordonnées chiffrées -------------------------------------------------------------------

  private async deviceKey(): Promise<CryptoKey> {
    const db = await this.db;
    const existing = await db.get("keys", "contacts");
    if (existing) return existing;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]);
    await db.put("keys", key, "contacts");
    return key;
  }

  async getContacts(caseId: string): Promise<Partial<Record<ContactKind, ContactFields>>> {
    const db = await this.db;
    const rows = await db.getAllFromIndex("contacts", "byCase", caseId);
    const key = await this.deviceKey();
    const out: Partial<Record<ContactKind, ContactFields>> = {};
    for (const row of rows) {
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: row.iv as Uint8Array<ArrayBuffer> },
        key,
        row.data,
      );
      const c = JSON.parse(new TextDecoder().decode(plain)) as ContactFields;
      out[c.kind] = c;
    }
    return out;
  }

  async saveContact(caseId: string, contact: ContactFields): Promise<void> {
    const key = await this.deviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(JSON.stringify(contact)),
    );
    await (await this.db).put("contacts", { key: `${caseId}:${contact.kind}`, caseId, iv, data });
  }

  // --- Radiographies ---------------------------------------------------------------------------

  async listRadiographs(caseId: string): Promise<RadiographRecord[]> {
    const rs = await (await this.db).getAllFromIndex("radiographs", "byCase", caseId);
    return rs
      .sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
      .map(({ original: _o, display: _d, thumbnail: _t, ...meta }) => meta);
  }

  async addRadiograph(caseId: string, r: NewRadiograph): Promise<RadiographRecord> {
    const db = await this.db;
    const count = (await db.getAllKeysFromIndex("radiographs", "byCase", caseId)).length;
    const meta: RadiographRecord = {
      id: crypto.randomUUID(),
      caseId,
      fileName: r.fileName,
      mimeType: r.mimeType,
      widthPx: r.widthPx,
      heightPx: r.heightPx,
      view: r.view ?? "other",
      laterality: r.laterality ?? "not_applicable",
      takenOn: r.takenOn ?? null,
      sortOrder: count,
      createdAt: now(),
    };
    await db.put("radiographs", {
      ...meta,
      original: r.original,
      display: r.display,
      thumbnail: r.thumbnail,
    });
    await this.touch(caseId);
    return meta;
  }

  async updateRadiograph(id: string, patch: RadiographPatch): Promise<void> {
    const db = await this.db;
    const prev = await db.get("radiographs", id);
    if (!prev) throw new Error("not_found");
    await db.put("radiographs", { ...prev, ...patch });
  }

  async deleteRadiograph(id: string): Promise<void> {
    const db = await this.db;
    const prev = await db.get("radiographs", id);
    await db.delete("radiographs", id);
    for (const k of await db.getAllKeysFromIndex("plans", "byRadiograph", id)) {
      await db.delete("plans", k);
    }
    this.revoke(id);
    if (prev) await this.touch(prev.caseId);
  }

  async radiographUrl(r: RadiographRecord, variant: "display" | "thumbnail"): Promise<string> {
    const row = await (await this.db).get("radiographs", r.id);
    if (!row) throw new Error("not_found");
    return this.objectUrl(`${r.id}:${variant}`, row[variant]);
  }

  // --- Pièces jointes --------------------------------------------------------------------------

  async listAttachments(caseId: string): Promise<AttachmentRecord[]> {
    const rows = await (await this.db).getAllFromIndex("attachments", "byCase", caseId);
    return rows
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(({ blob: _b, ...meta }) => meta);
  }

  async addAttachment(caseId: string, file: File): Promise<AttachmentRecord> {
    const meta: AttachmentRecord = {
      id: crypto.randomUUID(),
      caseId,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      createdAt: now(),
    };
    await (await this.db).put("attachments", { ...meta, blob: file });
    await this.touch(caseId);
    return meta;
  }

  async deleteAttachment(id: string): Promise<void> {
    await (await this.db).delete("attachments", id);
    this.revoke(id);
  }

  async attachmentUrl(a: AttachmentRecord): Promise<string> {
    const row = await (await this.db).get("attachments", a.id);
    if (!row) throw new Error("not_found");
    return this.objectUrl(`${a.id}:file`, row.blob);
  }

  // --- Plans --------------------------------------------------------------------------------

  async getLatestPlan(radiographId: string): Promise<Plan | null> {
    const rows = await (await this.db).getAllFromIndex("plans", "byRadiograph", radiographId);
    const latest = rows.reduce<StoredPlan | null>(
      (best, r) => (!best || r.revision > best.revision ? r : best),
      null,
    );
    return latest ? Plan.parse(latest.plan) : null;
  }

  async savePlan(plan: Plan): Promise<void> {
    const db = await this.db;
    const key = `${plan.radiographId}:${plan.revision}`;
    const tx = db.transaction(["plans", "cases"], "readwrite");
    if (await tx.objectStore("plans").get(key)) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new PlanConflictError();
    }
    await tx.objectStore("plans").put({
      key,
      caseId: plan.caseId,
      radiographId: plan.radiographId,
      revision: plan.revision,
      plan: JSON.parse(JSON.stringify(plan)),
    });
    const c = await tx.objectStore("cases").get(plan.caseId);
    if (c) await tx.objectStore("cases").put({ ...c, updatedAt: now() });
    await tx.done;
  }

  // --- Implants (catalogue personnel et favoris) ---------------------------------------------

  async listCustomImplants(): Promise<Implant[]> {
    const rows = await (await this.db).getAll("implants");
    // Revalidation : une donnée locale altérée ne doit pas casser l'atelier.
    return rows.flatMap((r) => {
      const parsed = Implant.safeParse(r);
      return parsed.success ? [parsed.data] : [];
    });
  }

  async saveCustomImplants(implants: Implant[]): Promise<void> {
    const db = await this.db;
    const tx = db.transaction("implants", "readwrite");
    for (const i of implants) await tx.store.put(JSON.parse(JSON.stringify(i)) as Implant);
    await tx.done;
  }

  async deleteCustomImplant(id: string): Promise<void> {
    const db = await this.db;
    await db.delete("implants", id);
    await db.delete("implantFavorites", id);
  }

  async listImplantFavorites(): Promise<string[]> {
    return (await (await this.db).getAllKeys("implantFavorites")).map(String);
  }

  async setImplantFavorite(implantId: string, favorite: boolean): Promise<void> {
    const db = await this.db;
    if (favorite) await db.put("implantFavorites", { id: implantId, at: now() });
    else await db.delete("implantFavorites", implantId);
  }

  // --- Liens de partage (valables dans ce navigateur seulement) --------------------------------

  async listShares(caseId: string): Promise<ShareRecord[]> {
    const rows = await (await this.db).getAllFromIndex("shares", "byCase", caseId);
    return rows
      .map(({ tokenHash: _h, ...s }) => s)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createShare(
    caseId: string,
    days: ShareDuration,
  ): Promise<{ share: ShareRecord; token: string }> {
    const token = newShareToken();
    const share: ShareRecord = {
      id: crypto.randomUUID(),
      caseId,
      createdAt: now(),
      expiresAt: shareExpiry(days),
      revokedAt: null,
    };
    await (await this.db).put("shares", { ...share, tokenHash: await hashShareToken(token) });
    return { share, token };
  }

  async revokeShare(id: string): Promise<void> {
    const db = await this.db;
    const prev = await db.get("shares", id);
    if (prev && !prev.revokedAt) await db.put("shares", { ...prev, revokedAt: now() });
  }

  async getSharedCase(token: string): Promise<SharedCase | null> {
    if (!SHARE_TOKEN_RE.test(token)) return null;
    const db = await this.db;
    const share = await db.getFromIndex("shares", "byHash", await hashShareToken(token));
    if (!share || !shareIsActive(share)) return null;
    const c = await db.get("cases", share.caseId);
    if (!c) return null;
    const rs = await this.listRadiographs(c.id);
    return {
      case: {
        title: c.title,
        species: c.species,
        breed: c.breed,
        ageMonths: c.ageMonths,
        sex: c.sex,
        weightKg: c.weightKg,
        affectedSide: c.affectedSide,
      },
      radiographs: await Promise.all(
        rs.map(async (r) => ({
          id: r.id,
          view: r.view,
          laterality: r.laterality,
          widthPx: r.widthPx,
          heightPx: r.heightPx,
          imageUrl: await this.radiographUrl(r, "display"),
          plan: await this.getLatestPlan(r.id),
        })),
      ),
    };
  }

  private async touch(caseId: string) {
    const db = await this.db;
    const c = await db.get("cases", caseId);
    if (c) await db.put("cases", { ...c, updatedAt: now() });
  }

  async getSubscription(): Promise<SubscriptionSnapshot | null> {
    return readDemoSubscription();
  }
}
