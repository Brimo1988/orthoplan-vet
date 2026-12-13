-- Phase 8 : droit à l'effacement (Loi 25) même en lecture seule.
-- Un propriétaire dont l'abonnement est échu peut déjà supprimer ses cas (cases_delete), mais les
-- politiques de suppression des fichiers exigeaient le droit d'écriture : les radiographies et
-- pièces jointes seraient restées orphelines. Le propriétaire du cas peut désormais toujours
-- supprimer ses fichiers. Les autres écritures restent bloquées.
create policy case_files_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id in ('radiographs', 'thumbnails', 'attachments')
    and private.case_role(private.storage_case_id(name)) = 'owner'
  );

-- Même règle pour les lignes de pièces jointes et de radiographies (suppression explicite avant
-- la cascade, et nettoyage d'un fichier isolé).
create policy attachments_owner_delete on public.attachments for delete to authenticated
  using (private.case_role(case_id) = 'owner');
create policy radiographs_owner_delete on public.radiographs for delete to authenticated
  using (private.case_role(case_id) = 'owner');
