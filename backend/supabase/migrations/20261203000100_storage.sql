-- Stockage privé des radiographies et miniatures.
-- Chemin imposé : {case_id}/{radiograph_id}/{fichier}. Accès via URLs signées de courte durée (≤ 5 min).
-- Chiffrement au repos assuré par le fournisseur (AES-256) ; aucun bucket public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('radiographs', 'radiographs', false, 104857600, array['image/jpeg', 'image/png', 'application/dicom']),
  ('thumbnails', 'thumbnails', false, 5242880, array['image/webp', 'image/jpeg']),
  ('clinic-logos', 'clinic-logos', false, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml'])
on conflict (id) do nothing;

create or replace function private.storage_case_id(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return ((storage.foldername(p_name))[1])::uuid;
exception when others then
  return null;
end $$;
grant execute on function private.storage_case_id(text) to authenticated;

create policy radiographs_read on storage.objects for select to authenticated
  using (bucket_id in ('radiographs', 'thumbnails') and private.can_read_case(private.storage_case_id(name)));
create policy radiographs_write on storage.objects for insert to authenticated
  with check (bucket_id = 'radiographs' and private.can_write_case(private.storage_case_id(name)));
create policy radiographs_delete on storage.objects for delete to authenticated
  using (bucket_id in ('radiographs', 'thumbnails') and private.can_write_case(private.storage_case_id(name)));

-- Logos de clinique : dossier = identifiant de l'utilisateur.
create policy logos_rw on storage.objects for all to authenticated
  using (bucket_id = 'clinic-logos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'clinic-logos' and (storage.foldername(name))[1] = auth.uid()::text);
