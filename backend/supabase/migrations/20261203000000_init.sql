-- =============================================================================
-- OrthoPlan Vet — schéma initial (Phase 0)
-- Postgres 15+ / Supabase. Toutes les tables exposées ont la RLS activée.
-- Principes : minimisation des données (Loi 25), aucune donnée de contact en clair
-- (chiffrement applicatif AES-256-GCM côté serveur, colonnes *_enc), historique de plan
-- en ajout seul, mode lecture seule si l'abonnement est expiré (appliqué ici, côté base).
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, anon;

-- ---------------------------------------------------------------- types -----
create type public.species as enum ('dog', 'cat');
create type public.sex as enum ('male', 'male_neutered', 'female', 'female_spayed', 'unknown');
create type public.side as enum ('left', 'right', 'bilateral', 'not_applicable');
create type public.case_status as enum ('draft', 'planned', 'operated', 'archived');
create type public.case_role as enum ('owner', 'editor', 'mentor', 'student', 'viewer');
create type public.org_role as enum ('owner', 'admin', 'member');
create type public.contact_kind as enum ('owner', 'referrer');
create type public.radiograph_view as enum ('ML', 'LM', 'CrCd', 'CdCr', 'VD', 'DV', 'other');
create type public.implant_type as enum (
  'plate', 'tplo_plate', 'screw', 'cage', 'pin', 'wire',
  'thr_cup', 'thr_stem', 'thr_head', 'other'
);
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled', 'expired');
create type public.subscription_plan as enum ('trial', 'monthly', 'annual');
create type public.billing_provider as enum ('none', 'stripe', 'app_store');

-- ------------------------------------------------------------- helpers -----
create or replace function private.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- users -----
-- Profil applicatif, 1:1 avec auth.users. Supprimé en cascade avec le compte.
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 120),
  locale text not null default 'fr-CA' check (locale in ('fr-CA', 'en-CA')),
  clinic_name text check (char_length(clinic_name) <= 200),
  clinic_logo_path text,
  terms_accepted_at timestamptz,
  privacy_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger users_touch before update on public.users
  for each row execute function private.touch_updated_at();

-- -------------------------------------------------------- organizations -----
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  created_by uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

-- --------------------------------------------------------- subscriptions -----
-- Écrit uniquement par le service (webhooks Stripe / App Store Server Notifications).
create table public.subscriptions (
  user_id uuid primary key references public.users (id) on delete cascade,
  status public.subscription_status not null default 'trialing',
  plan public.subscription_plan not null default 'trial',
  provider public.billing_provider not null default 'none',
  provider_customer_id text,
  provider_subscription_id text,
  app_store_original_transaction_id text,
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function private.touch_updated_at();

-- Droit d'écriture : essai non échu ou abonnement actif (ou en période de grâce).
create or replace function private.has_write_entitlement(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subscriptions s
    where s.user_id = p_user
      and (
        (s.status = 'trialing' and s.trial_ends_at > now())
        or (s.status in ('active', 'past_due') and coalesce(s.current_period_end, now()) >= now() - interval '3 days')
      )
  );
$$;

-- --------------------------------------------------------------- cases -----
create table public.cases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete cascade,
  organization_id uuid references public.organizations (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  species public.species not null,
  breed text check (char_length(breed) <= 120),
  age_months integer check (age_months between 0 and 400),
  sex public.sex not null default 'unknown',
  weight_kg numeric(5, 2) check (weight_kg > 0 and weight_kg < 200),
  affected_side public.side not null default 'not_applicable',
  status public.case_status not null default 'draft',
  clinical_notes text check (char_length(clinical_notes) <= 20000),
  history text check (char_length(history) <= 20000),
  workup text check (char_length(workup) <= 20000),
  search tsvector generated always as (
    to_tsvector('french',
      coalesce(title, '') || ' ' || coalesce(breed, '') || ' ' ||
      coalesce(clinical_notes, '') || ' ' || coalesce(history, ''))
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cases_owner_idx on public.cases (owner_id, updated_at desc);
create index cases_search_idx on public.cases using gin (search);
create trigger cases_touch before update on public.cases
  for each row execute function private.touch_updated_at();

-- Collaborateurs d'un cas (partage nominatif, mentor/étudiant).
create table public.case_members (
  case_id uuid not null references public.cases (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role public.case_role not null,
  added_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (case_id, user_id),
  check (role <> 'owner')
);

create or replace function private.case_role(p_case uuid)
returns public.case_role language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.cases c where c.id = p_case and c.owner_id = auth.uid())
      then 'owner'::public.case_role
    else (select m.role from public.case_members m where m.case_id = p_case and m.user_id = auth.uid())
  end;
$$;

create or replace function private.can_read_case(p_case uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.case_role(p_case) is not null;
$$;

-- Écriture : propriétaire ou éditeur, ET l'abonnement du propriétaire du cas permet l'écriture.
create or replace function private.can_write_case(p_case uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.case_role(p_case) in ('owner', 'editor')
     and private.has_write_entitlement((select c.owner_id from public.cases c where c.id = p_case));
$$;

-- Coordonnées : chiffrées côté serveur (AES-256-GCM, clé hors base). Jamais lues par mentor/étudiant/lecteur.
create table public.case_contacts (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  kind public.contact_kind not null,
  name_enc text,
  email_enc text,
  phone_enc text,
  clinic_enc text,
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index case_contacts_case_idx on public.case_contacts (case_id);
create trigger case_contacts_touch before update on public.case_contacts
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------- radiographs -----
create table public.radiographs (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  storage_path text not null unique,
  thumbnail_path text,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/dicom')),
  width_px integer check (width_px > 0),
  height_px integer check (height_px > 0),
  laterality public.side not null default 'not_applicable',
  view public.radiograph_view not null default 'other',
  taken_on date,
  sort_order integer not null default 0,
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index radiographs_case_idx on public.radiographs (case_id, sort_order);

-- Plans (annotations) : historique en ajout seul. Restaurer = insérer une nouvelle version.
create table public.annotations (
  id uuid primary key default gen_random_uuid(),
  radiograph_id uuid not null references public.radiographs (id) on delete cascade,
  case_id uuid not null references public.cases (id) on delete cascade,
  version integer not null check (version >= 0),
  schema_version text not null,
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and plan ? 'schemaVersion'),
  restored_from integer,
  created_by uuid references public.users (id) on delete set null,
  client_platform text check (client_platform in ('web', 'ios')),
  created_at timestamptz not null default now(),
  unique (radiograph_id, version),
  check (plan ->> 'schemaVersion' = schema_version)
);
create index annotations_latest_idx on public.annotations (radiograph_id, version desc);

-- Cohérence case_id ↔ radiograph (empêche d'écrire un plan dans le cas d'autrui).
create or replace function private.annotations_check_case() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.radiographs r where r.id = new.radiograph_id and r.case_id = new.case_id) then
    raise exception 'radiograph % does not belong to case %', new.radiograph_id, new.case_id;
  end if;
  return new;
end $$;
create trigger annotations_check_case before insert on public.annotations
  for each row execute function private.annotations_check_case();

-- --------------------------------------------------------------- implants -----
-- owner_id null = catalogue global (démonstration générique, import partenaire validé).
create table public.implants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.users (id) on delete cascade,
  manufacturer text not null check (char_length(manufacturer) between 1 and 120),
  name text not null check (char_length(name) between 1 and 200),
  type public.implant_type not null,
  reference text check (char_length(reference) <= 80),
  characteristics jsonb not null default '{}'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index implants_type_idx on public.implants (type, manufacturer);

create table public.implant_sizes (
  id uuid primary key default gen_random_uuid(),
  implant_id uuid not null references public.implants (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),
  reference text check (char_length(reference) <= 80),
  dimensions_mm jsonb not null default '{}'::jsonb,
  svg text check (char_length(svg) <= 200000),
  sort_order integer not null default 0
);
create index implant_sizes_implant_idx on public.implant_sizes (implant_id, sort_order);

create table public.implant_favorites (
  user_id uuid not null references public.users (id) on delete cascade,
  implant_id uuid not null references public.implants (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, implant_id)
);

-- --------------------------------------------------------------- shares -----
-- Lien en lecture seule : seul le hachage SHA-256 du jeton est stocké.
create table public.shares (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  token_hash bytea not null unique,
  created_by uuid not null references public.users (id) on delete cascade,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index shares_case_idx on public.shares (case_id);

-- ------------------------------------------------------------- comments -----
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  radiograph_id uuid references public.radiographs (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete cascade,
  author_id uuid not null references public.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  anchor jsonb,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index comments_case_idx on public.comments (case_id, created_at);
create trigger comments_touch before update on public.comments
  for each row execute function private.touch_updated_at();

-- ------------------------------------------------------------ audit log -----
-- Aucune donnée de santé ni de contact : uniquement qui, quoi, sur quel identifiant, quand.
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.users (id) on delete set null,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_id uuid,
  created_at timestamptz not null default now()
);
create index audit_log_actor_idx on public.audit_log (actor_id, created_at desc);

create or replace function public.log_event(p_action text, p_entity uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, action, entity_id) values (auth.uid(), p_action, p_entity);
$$;

-- -------------------------------------------- nouvel utilisateur (essai) -----
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id) values (new.id) on conflict do nothing;
  insert into public.subscriptions (user_id, status, plan, trial_ends_at)
    values (new.id, 'trialing', 'trial', now() + interval '30 days')
    on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ------------------------------------------------- lien partagé (anon) -----
create or replace function public.get_shared_case(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_case uuid;
begin
  select s.case_id into v_case
  from public.shares s
  where s.token_hash = sha256(convert_to(p_token, 'UTF8'))
    and s.revoked_at is null
    and (s.expires_at is null or s.expires_at > now());
  if v_case is null then
    return null;
  end if;
  -- Volontairement SANS contacts ni notes cliniques complètes : signalement + plans.
  return jsonb_build_object(
    'case', (select jsonb_build_object('id', c.id, 'title', c.title, 'species', c.species, 'breed', c.breed,
              'age_months', c.age_months, 'sex', c.sex, 'weight_kg', c.weight_kg, 'affected_side', c.affected_side)
             from public.cases c where c.id = v_case),
    'radiographs', coalesce((select jsonb_agg(jsonb_build_object(
              'id', r.id, 'storage_path', r.storage_path, 'view', r.view, 'laterality', r.laterality,
              'plan', (select a.plan from public.annotations a where a.radiograph_id = r.id order by a.version desc limit 1))
              order by r.sort_order)
             from public.radiographs r where r.case_id = v_case), '[]'::jsonb)
  );
end $$;

-- =============================================================== RLS =====
alter table public.users enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.subscriptions enable row level security;
alter table public.cases enable row level security;
alter table public.case_members enable row level security;
alter table public.case_contacts enable row level security;
alter table public.radiographs enable row level security;
alter table public.annotations enable row level security;
alter table public.implants enable row level security;
alter table public.implant_sizes enable row level security;
alter table public.implant_favorites enable row level security;
alter table public.shares enable row level security;
alter table public.comments enable row level security;
alter table public.audit_log enable row level security;

-- users : soi-même uniquement ; les collaborateurs d'un cas voient le nom d'affichage.
create policy users_select on public.users for select to authenticated using (
  id = auth.uid()
  or exists (select 1 from public.case_members m join public.cases c on c.id = m.case_id
             where (c.owner_id = auth.uid() and m.user_id = users.id)
                or (m.user_id = auth.uid() and c.owner_id = users.id))
);
create policy users_update on public.users for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- organisations
create policy orgs_select on public.organizations for select to authenticated using (
  exists (select 1 from public.organization_members m where m.organization_id = id and m.user_id = auth.uid())
);
create policy orgs_insert on public.organizations for insert to authenticated with check (created_by = auth.uid());
create policy org_members_select on public.organization_members for select to authenticated using (user_id = auth.uid());

-- abonnements : lecture de son propre statut ; écriture réservée au service_role.
create policy subscriptions_select on public.subscriptions for select to authenticated using (user_id = auth.uid());

-- cas
create policy cases_select on public.cases for select to authenticated using (private.can_read_case(id));
create policy cases_insert on public.cases for insert to authenticated
  with check (owner_id = auth.uid() and private.has_write_entitlement(auth.uid()));
create policy cases_update on public.cases for update to authenticated
  using (private.can_write_case(id)) with check (private.can_write_case(id));
create policy cases_delete on public.cases for delete to authenticated using (owner_id = auth.uid());

-- membres d'un cas : gérés par le propriétaire
create policy case_members_select on public.case_members for select to authenticated using (private.can_read_case(case_id));
create policy case_members_insert on public.case_members for insert to authenticated
  with check (private.case_role(case_id) = 'owner');
create policy case_members_delete on public.case_members for delete to authenticated
  using (private.case_role(case_id) = 'owner' or user_id = auth.uid());

-- contacts : propriétaire/éditeur uniquement
create policy contacts_all on public.case_contacts for all to authenticated
  using (private.case_role(case_id) in ('owner', 'editor'))
  with check (private.can_write_case(case_id));

-- radiographies
create policy radiographs_select on public.radiographs for select to authenticated using (private.can_read_case(case_id));
create policy radiographs_insert on public.radiographs for insert to authenticated with check (private.can_write_case(case_id));
create policy radiographs_update on public.radiographs for update to authenticated
  using (private.can_write_case(case_id)) with check (private.can_write_case(case_id));
create policy radiographs_delete on public.radiographs for delete to authenticated using (private.can_write_case(case_id));

-- plans : lecture par tout membre, ajout par propriétaire/éditeur ; ni mise à jour ni suppression.
create policy annotations_select on public.annotations for select to authenticated using (private.can_read_case(case_id));
create policy annotations_insert on public.annotations for insert to authenticated
  with check (private.can_write_case(case_id) and created_by = auth.uid());

-- implants : catalogue global en lecture + catalogue personnel
create policy implants_select on public.implants for select to authenticated using (owner_id is null or owner_id = auth.uid());
create policy implants_write on public.implants for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy implant_sizes_select on public.implant_sizes for select to authenticated using (
  exists (select 1 from public.implants i where i.id = implant_id and (i.owner_id is null or i.owner_id = auth.uid()))
);
create policy implant_sizes_write on public.implant_sizes for all to authenticated
  using (exists (select 1 from public.implants i where i.id = implant_id and i.owner_id = auth.uid()))
  with check (exists (select 1 from public.implants i where i.id = implant_id and i.owner_id = auth.uid()));
create policy implant_favorites_all on public.implant_favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- partages : propriétaire du cas uniquement
create policy shares_all on public.shares for all to authenticated
  using (private.case_role(case_id) = 'owner')
  with check (private.case_role(case_id) = 'owner' and created_by = auth.uid());

-- commentaires : tout membre lit et commente (mentor/étudiant inclus) ; on ne modifie que les siens.
create policy comments_select on public.comments for select to authenticated using (private.can_read_case(case_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (private.can_read_case(case_id) and author_id = auth.uid());
create policy comments_update on public.comments for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = auth.uid() or private.case_role(case_id) = 'owner');

-- journal d'audit : lecture de ses propres événements, écriture via log_event() uniquement.
create policy audit_select on public.audit_log for select to authenticated using (actor_id = auth.uid());

-- ============================================================= droits =====
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
revoke execute on function public.get_shared_case(text) from public;
grant execute on function public.get_shared_case(text) to anon, authenticated;
revoke execute on function public.log_event(text, uuid) from public, anon;
grant execute on function public.log_event(text, uuid) to authenticated;
revoke insert, update, delete on public.subscriptions, public.audit_log from authenticated;
