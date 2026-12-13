import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { asUser, commitAs, createDb, createUser } from "./harness";

const A = "aaaaaaaa-0000-4000-8000-000000000001"; // chirurgien propriétaire
const B = "bbbbbbbb-0000-4000-8000-000000000002"; // collègue sans accès, puis étudiant
const E = "eeeeeeee-0000-4000-8000-000000000003"; // abonnement expiré
const CASE = "c0000000-0000-4000-8000-00000000000c";
const RADIO = "d0000000-0000-4000-8000-00000000000d";

const plan = (v: number) => JSON.stringify({ schemaVersion: "1.0.0", revision: v });

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  for (const u of [A, B, E]) await createUser(db, u);
  await db.query(
    "update public.subscriptions set status = 'expired', trial_ends_at = now() - interval '1 day' where user_id = $1",
    [E],
  );
  await commitAs(db, A, async (tx) => {
    await tx.query(
      "insert into public.cases (id, owner_id, title, species, breed, clinical_notes) values ($1, $2, 'Rupture LCCr gauche', 'dog', 'Labrador', 'Boiterie postérieure gauche, tiroir positif')",
      [CASE, A],
    );
    await tx.query(
      "insert into public.radiographs (id, case_id, storage_path, mime_type, view) values ($1, $2, $3, 'image/png', 'ML')",
      [RADIO, CASE, `${CASE}/${RADIO}/original.png`],
    );
    await tx.query(
      "insert into public.annotations (radiograph_id, case_id, version, schema_version, plan, created_by) values ($1, $2, 0, '1.0.0', $3, $4)",
      [RADIO, CASE, plan(0), A],
    );
    await tx.query(
      "insert into public.case_contacts (case_id, kind, name_enc) values ($1, 'owner', 'v1:chiffré')",
      [CASE],
    );
  });
});

describe("inscription", () => {
  it("crée le profil et un essai gratuit de 30 jours", async () => {
    const { rows } = await db.query<{ status: string; days: number }>(
      "select status, round(extract(epoch from trial_ends_at - now()) / 86400)::int as days from public.subscriptions where user_id = $1",
      [A],
    );
    expect(rows[0]).toEqual({ status: "trialing", days: 30 });
  });
});

describe("isolement des cas", () => {
  it("le propriétaire voit son cas", async () => {
    const n = await asUser(
      db,
      A,
      async (tx) => (await tx.query("select id from public.cases")).rows.length,
    );
    expect(n).toBe(1);
  });
  it("un autre utilisateur ne voit ni le cas, ni les radios, ni les plans, ni les contacts", async () => {
    const counts = await asUser(db, B, async (tx) => {
      const q = async (t: string) => (await tx.query(`select 1 from public.${t}`)).rows.length;
      return [
        await q("cases"),
        await q("radiographs"),
        await q("annotations"),
        await q("case_contacts"),
      ];
    });
    expect(counts).toEqual([0, 0, 0, 0]);
  });
  it("anon ne lit aucune table", async () => {
    await expect(asUser(db, null, (tx) => tx.query("select 1 from public.cases"))).rejects.toThrow(
      /permission denied/,
    );
  });
  it("on ne peut pas créer un cas au nom d'autrui", async () => {
    await expect(
      asUser(db, B, (tx) =>
        tx.query("insert into public.cases (owner_id, title, species) values ($1, 'x', 'cat')", [
          A,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("collaboration mentor/étudiant", () => {
  it("un étudiant lit le cas et commente, sans écrire le plan ni voir les contacts", async () => {
    await commitAs(db, A, async (tx) => {
      await tx.query(
        "insert into public.case_members (case_id, user_id, role, added_by) values ($1, $2, 'student', $3)",
        [CASE, B, A],
      );
    });
    await asUser(db, B, async (tx) => {
      expect((await tx.query("select 1 from public.cases")).rows).toHaveLength(1);
      expect((await tx.query("select 1 from public.case_contacts")).rows).toHaveLength(0);
      await tx.query(
        "insert into public.comments (case_id, author_id, body) values ($1, $2, 'Pourquoi ce rayon de lame ?')",
        [CASE, B],
      );
      const upd = await tx.query("update public.cases set title = 'piraté' returning id");
      expect(upd.rows).toHaveLength(0);
    });
    await expect(
      asUser(db, B, (tx) =>
        tx.query(
          "insert into public.annotations (radiograph_id, case_id, version, schema_version, plan, created_by) values ($1, $2, 1, '1.0.0', $3, $4)",
          [RADIO, CASE, plan(1), B],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("historique des plans", () => {
  it("est en ajout seul : pas de mise à jour ni de suppression", async () => {
    await asUser(db, A, async (tx) => {
      expect(
        (await tx.query("update public.annotations set version = 9 returning id")).rows,
      ).toHaveLength(0);
      expect((await tx.query("delete from public.annotations returning id")).rows).toHaveLength(0);
      await tx.query(
        "insert into public.annotations (radiograph_id, case_id, version, schema_version, plan, created_by) values ($1, $2, 1, '1.0.0', $3, $4)",
        [RADIO, CASE, plan(1), A],
      );
    });
  });
  it("refuse une version en double", async () => {
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          "insert into public.annotations (radiograph_id, case_id, version, schema_version, plan, created_by) values ($1, $2, 0, '1.0.0', $3, $4)",
          [RADIO, CASE, plan(0), A],
        ),
      ),
    ).rejects.toThrow(/duplicate key/);
  });
  it("refuse un plan dont schemaVersion diverge", async () => {
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          "insert into public.annotations (radiograph_id, case_id, version, schema_version, plan, created_by) values ($1, $2, 5, '1.0.0', $3, $4)",
          [RADIO, CASE, JSON.stringify({ schemaVersion: "2.0.0" }), A],
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("abonnement expiré → lecture seule", () => {
  it("bloque la création de cas", async () => {
    await expect(
      asUser(db, E, (tx) =>
        tx.query("insert into public.cases (owner_id, title, species) values ($1, 'x', 'cat')", [
          E,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
  });
  it("le propriétaire peut toujours effacer son cas ET ses fichiers (Loi 25)", async () => {
    const ECASE = "c0000000-0000-4000-8000-0000000000e1";
    const path = `${ECASE}/r1/original.png`;
    await db.query(
      "insert into public.cases (id, owner_id, title, species) values ($1, $2, 'ancien', 'cat')",
      [ECASE, E],
    );
    await db.query(
      "insert into storage.objects (bucket_id, name) values ('radiographs', $1), ('attachments', $2)",
      [path, `${ECASE}/a1/note.pdf`],
    );
    const left = await asUser(db, E, async (tx) => {
      // Pas d'ajout possible…
      await tx.query("savepoint s");
      await expect(
        tx.query("insert into storage.objects (bucket_id, name) values ('radiographs', $1)", [
          `${ECASE}/r2/x.png`,
        ]),
      ).rejects.toThrow(/row-level security/);
      await tx.query("rollback to savepoint s");
      // …mais l'effacement est complet.
      await tx.query("delete from storage.objects where name like $1", [`${ECASE}/%`]);
      await tx.query("delete from public.cases where id = $1", [ECASE]);
      return (await tx.query("select 1 from storage.objects where name like $1", [`${ECASE}/%`]))
        .rows.length;
    });
    expect(left).toBe(0);
    // asUser annule sa transaction : on nettoie les données préparées.
    await db.query("delete from storage.objects where name like $1", [`${ECASE}/%`]);
    await db.query("delete from public.cases where id = $1", [ECASE]);
  });
  it("un tiers ne peut pas effacer les fichiers d'un cas", async () => {
    const extra = `${CASE}/${RADIO}/extra.png`;
    await db.query("insert into storage.objects (bucket_id, name) values ('radiographs', $1)", [
      extra,
    ]);
    const removed = await asUser(
      db,
      B,
      async (tx) =>
        (
          await tx.query("delete from storage.objects where name like $1 returning 1", [
            `${CASE}/%`,
          ])
        ).rows.length,
    );
    expect(removed).toBe(0);
    await db.query("delete from storage.objects where name = $1", [extra]);
  });
  it("l'utilisateur ne peut pas modifier son propre abonnement", async () => {
    await expect(
      asUser(db, E, (tx) => tx.query("update public.subscriptions set status = 'active'")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("lien de partage en lecture seule", () => {
  const token = "jeton-de-test-très-long-et-aléatoire";
  const hash = createHash("sha256").update(token, "utf8").digest();

  it("donne le signalement et le dernier plan, sans contacts", async () => {
    await commitAs(db, A, async (tx) => {
      await tx.query(
        "insert into public.shares (case_id, token_hash, created_by) values ($1, $2, $3)",
        [CASE, hash, A],
      );
    });
    const data = await asUser(
      db,
      null,
      async (tx) =>
        (
          await tx.query<{ d: Record<string, unknown> }>("select public.get_shared_case($1) as d", [
            token,
          ])
        ).rows[0]!.d,
    );
    expect(JSON.stringify(data)).not.toContain("chiffré");
    expect(data).toMatchObject({
      case: { id: CASE, species: "dog" },
      radiographs: [{ id: RADIO, plan: { schemaVersion: "1.0.0" } }],
    });
    // Phase 6 : chemin du rendu affichable et dimensions, pour la page publique.
    const radio = (data.radiographs as Record<string, unknown>[])[0]!;
    expect(Object.keys(radio)).toEqual(
      expect.arrayContaining(["display_path", "mime_type", "width_px", "height_px"]),
    );
  });
  it("ne renvoie rien pour un mauvais jeton ou un lien révoqué", async () => {
    const bad = await asUser(
      db,
      null,
      async (tx) =>
        (await tx.query<{ d: unknown }>("select public.get_shared_case('faux') as d")).rows[0]!.d,
    );
    expect(bad).toBeNull();
    await db.query("update public.shares set revoked_at = now()");
    const revoked = await asUser(
      db,
      null,
      async (tx) =>
        (await tx.query<{ d: unknown }>("select public.get_shared_case($1) as d", [token])).rows[0]!
          .d,
    );
    expect(revoked).toBeNull();
  });
  it("accepte le hachage envoyé en texte hexadécimal (client web) et respecte l'expiration", async () => {
    const t2 = "un-autre-jeton-de-test-aleatoire";
    const hex = createHash("sha256").update(t2, "utf8").digest("hex");
    await commitAs(db, A, async (tx) => {
      await tx.query(
        "insert into public.shares (case_id, token_hash, created_by, expires_at) values ($1, $2::text::bytea, $3, now() + interval '1 day')",
        [CASE, `\\x${hex}`, A],
      );
    });
    const read = async () =>
      asUser(
        db,
        null,
        async (tx) =>
          (await tx.query<{ d: unknown }>("select public.get_shared_case($1) as d", [t2])).rows[0]!
            .d,
      );
    expect(await read()).not.toBeNull();
    await db.query(
      "update public.shares set expires_at = now() - interval '1 minute' where revoked_at is null",
    );
    expect(await read()).toBeNull();
  });
});

describe("stockage", () => {
  it("seuls les membres du cas lisent ses fichiers", async () => {
    await db.query("insert into storage.objects (bucket_id, name) values ('radiographs', $1)", [
      `${CASE}/${RADIO}/original.png`,
    ]);
    const seen = async (u: string) =>
      asUser(db, u, async (tx) => (await tx.query("select 1 from storage.objects")).rows.length);
    expect(await seen(A)).toBe(1);
    expect(await seen(E)).toBe(0);
  });
});

describe("recherche plein texte", () => {
  it("trouve un cas par mot-clé français (racinisation)", async () => {
    const n = await asUser(
      db,
      A,
      async (tx) =>
        (
          await tx.query(
            "select id from public.cases where search @@ websearch_to_tsquery('french', 'boiteries tiroir')",
          )
        ).rows.length,
    );
    expect(n).toBe(1);
  });
});

describe("pièces jointes (phase 2)", () => {
  const ATT = "a7700000-0000-4000-8000-0000000000a7";
  it("le propriétaire ajoute une pièce jointe ; un tiers ne la voit pas", async () => {
    await commitAs(db, A, async (tx) => {
      await tx.query(
        "insert into public.attachments (id, case_id, storage_path, file_name, mime_type, size_bytes, created_by) values ($1, $2, $3, 'bilan.pdf', 'application/pdf', 1024, $4)",
        [ATT, CASE, `${CASE}/${ATT}/bilan.pdf`, A],
      );
    });
    const count = (u: string) =>
      asUser(db, u, async (tx) => (await tx.query("select 1 from public.attachments")).rows.length);
    expect(await count(A)).toBe(1);
    expect(await count(E)).toBe(0);
  });

  it("refuse d'attribuer l'ajout à quelqu'un d'autre", async () => {
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          "insert into public.attachments (case_id, storage_path, file_name, mime_type, size_bytes, created_by) values ($1, 'x/y/z', 'z', 'text/plain', 1, $2)",
          [CASE, B],
        ),
      ),
    ).rejects.toThrow();
  });

  it("une seule fiche de coordonnées par type et par cas", async () => {
    await expect(
      asUser(db, A, (tx) =>
        tx.query("insert into public.case_contacts (case_id, kind) values ($1, 'owner')", [CASE]),
      ),
    ).rejects.toThrow(/duplicate|unique/i);
  });

  it("un tiers ne peut pas déposer de fichier dans le dossier du cas", async () => {
    await expect(
      asUser(db, E, (tx) =>
        tx.query("insert into storage.objects (bucket_id, name) values ('attachments', $1)", [
          `${CASE}/x/evil.pdf`,
        ]),
      ),
    ).rejects.toThrow();
  });
});

describe("bibliothèque d'implants (phase 5)", () => {
  it("catalogue personnel privé, favoris par clé, lecture seule respectée", async () => {
    await commitAs(db, A, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        "insert into public.implants (owner_id, catalog_key, manufacturer, name, type) values ($1, 'cus-ma-plaque', 'Ma clinique', 'Ma plaque', 'plate') returning id",
        [A],
      );
      await tx.query(
        "insert into public.implant_sizes (implant_id, label, dimensions_mm) values ($1, '6 trous', '{\"lengthMm\":48}')",
        [rows[0]!.id],
      );
      await tx.query(
        "insert into public.implant_favorites (user_id, implant_key) values ($1, 'gen-plate-27')",
        [A],
      );
    });
    const seenByB = await asUser(db, B, async (tx) => [
      (await tx.query("select 1 from public.implants")).rows.length,
      (await tx.query("select 1 from public.implant_sizes")).rows.length,
      (await tx.query("select 1 from public.implant_favorites")).rows.length,
    ]);
    expect(seenByB).toEqual([0, 0, 0]);
    await expect(
      asUser(db, B, (tx) =>
        tx.query("insert into public.implant_favorites (user_id, implant_key) values ($1, 'x')", [
          A,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    // Clé unique par propriétaire.
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          "insert into public.implants (owner_id, catalog_key, manufacturer, name, type) values ($1, 'cus-ma-plaque', 'X', 'Y', 'plate')",
          [A],
        ),
      ),
    ).rejects.toThrow(/duplicate key/);
    // Abonnement expiré : pas d'import.
    await expect(
      asUser(db, E, (tx) =>
        tx.query(
          "insert into public.implants (owner_id, catalog_key, manufacturer, name, type) values ($1, 'k', 'X', 'Y', 'plate')",
          [E],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      asUser(db, null, (tx) => tx.query("select 1 from public.implant_favorites")),
    ).rejects.toThrow(/permission denied/);
  });
});
