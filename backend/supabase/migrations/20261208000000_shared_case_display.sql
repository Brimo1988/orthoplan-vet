-- Phase 6 : la vue partagée affiche le rendu (PNG) de chaque radiographie, jamais l'original
-- (un DICOM n'est pas affichable) ; le chemin de l'original n'est plus exposé aux anonymes.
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
  -- Volontairement SANS contacts ni notes cliniques : signalement + plans.
  return jsonb_build_object(
    'case', (select jsonb_build_object('id', c.id, 'title', c.title, 'species', c.species, 'breed', c.breed,
              'age_months', c.age_months, 'sex', c.sex, 'weight_kg', c.weight_kg, 'affected_side', c.affected_side)
             from public.cases c where c.id = v_case),
    'radiographs', coalesce((select jsonb_agg(jsonb_build_object(
              'id', r.id, 'display_path', r.display_path, 'width_px', r.width_px, 'height_px', r.height_px,
              'view', r.view, 'laterality', r.laterality,
              'plan', (select a.plan from public.annotations a where a.radiograph_id = r.id order by a.version desc limit 1))
              order by r.sort_order)
             from public.radiographs r where r.case_id = v_case), '[]'::jsonb)
  );
end $$;
