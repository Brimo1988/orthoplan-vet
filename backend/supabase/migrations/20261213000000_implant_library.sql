-- Phase 5 — bibliothèque d'implants.
-- Le catalogue de démonstration est livré avec l'app (paquet @orthoplan/implants) ; la base ne
-- stocke que le catalogue PERSONNEL importé et les favoris. Les favoris peuvent viser un implant
-- de démonstration : on les référence donc par la clé de catalogue (texte), sans clé étrangère.

alter table public.implants
  add column catalog_key text check (char_length(catalog_key) between 1 and 64);
create unique index implants_owner_key_idx on public.implants (owner_id, catalog_key);

-- Écriture du catalogue personnel réservée aux comptes avec droit d'écriture (mode lecture seule).
drop policy implants_write on public.implants;
create policy implants_insert on public.implants for insert to authenticated
  with check (owner_id = auth.uid() and private.has_write_entitlement(auth.uid()));
create policy implants_update on public.implants for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and private.has_write_entitlement(auth.uid()));
create policy implants_delete on public.implants for delete to authenticated
  using (owner_id = auth.uid());

drop table public.implant_favorites;
create table public.implant_favorites (
  user_id uuid not null references public.users (id) on delete cascade,
  implant_key text not null check (char_length(implant_key) between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (user_id, implant_key)
);
alter table public.implant_favorites enable row level security;
revoke all on public.implant_favorites from anon;
create policy implant_favorites_all on public.implant_favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
