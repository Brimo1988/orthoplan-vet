-- Phase 5 : implants personnels importés (CSV/JSON).
-- Le catalogue GÉNÉRIQUE n'est pas stocké en base : il est livré avec les applications
-- (packages/plan-schema, generic-implants.json) pour fonctionner hors ligne à l'identique sur le
-- Web et l'iPad. La base ne contient que les implants importés par chaque utilisateur.
-- `key` reprend l'identifiant du fichier importé (même format que le catalogue générique) :
-- c'est lui que le plan référence (`implantId`, `sizeId`).
alter table public.implants
  add column key text check (key ~ '^[A-Za-z0-9._:-]{1,64}$');
alter table public.implant_sizes
  add column key text check (key ~ '^[A-Za-z0-9._:-]{1,64}$');

create unique index implants_owner_key_idx on public.implants (owner_id, key);
create unique index implant_sizes_implant_key_idx on public.implant_sizes (implant_id, key);
