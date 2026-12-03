-- Phase 2 : pièces jointes, rendu affichable des DICOM, une fiche de coordonnées par type.

-- Une seule fiche « propriétaire » et une seule « référent » par cas (permet l'upsert).
create unique index case_contacts_case_kind_key on public.case_contacts (case_id, kind);

-- Rendu affichable (PNG) d'une radiographie DICOM ; nul pour JPG/PNG (l'original est affichable).
alter table public.radiographs add column display_path text;

-- Le bucket des miniatures accueille aussi le rendu PNG des DICOM.
update storage.buckets
   set allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'],
       file_size_limit = 52428800
 where id = 'thumbnails';

-- ---------------------------------------------------------- attachments -----
-- Bilans, comptes rendus, photos : fichiers privés liés au cas.
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null check (char_length(mime_type) <= 255),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index attachments_case_idx on public.attachments (case_id, created_at);
alter table public.attachments enable row level security;

create policy attachments_select on public.attachments for select to authenticated
  using (private.can_read_case(case_id));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (private.can_write_case(case_id) and created_by = auth.uid());
create policy attachments_delete on public.attachments for delete to authenticated
  using (private.can_write_case(case_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', false, 26214400, null)
on conflict (id) do nothing;

create policy attachments_files_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and private.can_read_case(private.storage_case_id(name)));
create policy attachments_files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and private.can_write_case(private.storage_case_id(name)));
create policy attachments_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and private.can_write_case(private.storage_case_id(name)));

-- Écriture des miniatures (le bucket n'avait qu'une politique de lecture/suppression).
create policy thumbnails_write on storage.objects for insert to authenticated
  with check (bucket_id = 'thumbnails' and private.can_write_case(private.storage_case_id(name)));
