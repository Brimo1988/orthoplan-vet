-- Phase 6 : la page publique d'un lien partagé affiche les radiographies annotées.
-- get_shared_case renvoie en plus le chemin du rendu affichable et les dimensions de l'image ;
-- les URLs signées sont créées côté serveur (route /api/share/[token]), jamais par le visiteur.
-- Toujours SANS coordonnées ni notes cliniques.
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
  return jsonb_build_object(
    'case', (select jsonb_build_object('id', c.id, 'title', c.title, 'species', c.species, 'breed', c.breed,
              'age_months', c.age_months, 'sex', c.sex, 'weight_kg', c.weight_kg, 'affected_side', c.affected_side)
             from public.cases c where c.id = v_case),
    'radiographs', coalesce((select jsonb_agg(jsonb_build_object(
              'id', r.id, 'storage_path', r.storage_path, 'display_path', r.display_path,
              'mime_type', r.mime_type, 'width_px', r.width_px, 'height_px', r.height_px,
              'view', r.view, 'laterality', r.laterality,
              'plan', (select a.plan from public.annotations a where a.radiograph_id = r.id order by a.version desc limit 1))
              order by r.sort_order)
             from public.radiographs r where r.case_id = v_case), '[]'::jsonb)
  );
end $$;

revoke execute on function public.get_shared_case(text) from public;
grant execute on function public.get_shared_case(text) to anon, authenticated;
