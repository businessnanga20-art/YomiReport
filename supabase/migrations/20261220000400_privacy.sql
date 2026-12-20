-- =============================================================================
-- YomiReport — Confidentialité (phase 12, sections 13 et 14)
--
-- 1. Rétention : liste des fichiers bruts envoyés dont l'âge dépasse la durée de
--    conservation de leur organisation (organizations.data_retention_days).
--    Seuls les fichiers du dossier {org}/{dataset}/brut/ sont visés, jamais
--    meta.json (options de lecture utilisées par le script exporté) ni les
--    versions Parquet du jeu de données.
-- 2. Suppression complète d'une organisation : liste de tous ses objets Storage
--    (datasets, reports, branding, invoices) pour les effacer avant la ligne organizations.
--
-- Ces deux fonctions ne sont exécutables que par service_role (tâche planifiée
-- et action serveur, après vérification du rôle org_admin côté serveur).
-- =============================================================================

create or replace function public.retention_expired_raw_files(max_files integer default 500)
returns table (
  organization_id  uuid,
  dataset_id       uuid,
  object_name      text,
  uploaded_at      timestamptz,
  size_bytes       bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select org.id,
         ds.id,
         so.name,
         so.created_at,
         coalesce((so.metadata ->> 'size')::bigint, 0)
    from storage.objects so
    join public.organizations org
      on org.id = public.org_id_from_path(so.name)
    left join public.datasets ds
      on ds.organization_id = org.id
     and ds.id::text = split_part(so.name, '/', 2)
   where so.bucket_id = 'datasets'
     and split_part(so.name, '/', 3) = 'brut'
     and split_part(so.name, '/', 4) <> ''
     and split_part(so.name, '/', 4) <> 'meta.json'
     and so.created_at < now() - make_interval(days => org.data_retention_days)
   order by so.created_at
   limit greatest(1, least(coalesce(max_files, 500), 5000));
$$;

create or replace function public.organization_storage_objects(org_id uuid)
returns table (bucket_id text, object_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select so.bucket_id, so.name
    from storage.objects so
   where so.bucket_id in ('datasets', 'reports', 'branding', 'invoices')
     and public.org_id_from_path(so.name) = org_id
   order by so.bucket_id, so.name;
$$;

revoke all on function
  public.retention_expired_raw_files(integer),
  public.organization_storage_objects(uuid)
from public, anon, authenticated;

grant execute on function
  public.retention_expired_raw_files(integer),
  public.organization_storage_objects(uuid)
to service_role;
