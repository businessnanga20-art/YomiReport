-- =============================================================================
-- YomiReport — 005 · Storage (section 14.3)
--
-- Tous les chemins commencent par l'identifiant de l'organisation :
--   datasets/{organization_id}/{dataset_id}/brut/...   (fichiers bruts, Parquet)
--   reports/{organization_id}/{report_id}/...          (PDF, Excel générés)
--   branding/{organization_id}/logo.png                 (logos, public)
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('datasets', 'datasets', false, 52428800, array[
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.ms-excel',
     'text/csv',
     'text/tab-separated-values',
     'text/plain',
     'application/vnd.apache.parquet',
     'application/octet-stream']),
  ('reports', 'reports', false, 52428800, array[
     'application/pdf',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  ('branding', 'branding', true, 2097152, array[
     'image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Fichiers de données : org_admin et analyst uniquement (jamais les lecteurs,
-- jamais le super-administrateur).
create policy datasets_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'datasets'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

create policy datasets_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'datasets'
              and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

create policy datasets_objects_update on storage.objects
  for update to authenticated
  using (bucket_id = 'datasets'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']))
  with check (bucket_id = 'datasets'
              and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

create policy datasets_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'datasets'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

-- Rapports : téléchargeables par tous les membres (dont viewer), générés par org_admin/analyst.
create policy reports_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'reports' and public.is_member(public.org_id_from_path(name)));

create policy reports_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'reports'
              and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

create policy reports_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'reports'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin', 'analyst']));

-- Logos : lecture publique (bucket public), écriture par org_admin.
create policy branding_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'branding'
              and public.has_org_role(public.org_id_from_path(name), array['org_admin']));

create policy branding_objects_update on storage.objects
  for update to authenticated
  using (bucket_id = 'branding'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin']))
  with check (bucket_id = 'branding'
              and public.has_org_role(public.org_id_from_path(name), array['org_admin']));

create policy branding_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'branding'
         and public.has_org_role(public.org_id_from_path(name), array['org_admin']));
