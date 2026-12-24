-- =============================================================================
-- YomiReport — Présentations PowerPoint, alertes sur indicateurs, Google Sheets
--
-- * reports.type accepte « presentation » (PowerPoint).
-- * alerts : règle posée sur un indicateur ; alert_events : déclenchements.
--   Tous les membres lisent, analystes et administrateurs gèrent les règles,
--   le résultat des contrôles est écrit uniquement par le moteur (service_role).
-- * datasets : feuille Google Sheets d'origine et actualisation automatique.
-- =============================================================================

alter table public.reports drop constraint reports_type_check;
alter table public.reports add constraint reports_type_check
  check (type in ('pdf', 'excel', 'audit', 'presentation'));

-- Le stockage des rapports accepte aussi les fichiers PowerPoint.
update storage.buckets
   set allowed_mime_types = array[
     'application/pdf',
     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     'application/vnd.openxmlformats-officedocument.presentationml.presentation']
 where id = 'reports';

alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs add constraint jobs_type_check
  check (type in ('import', 'audit', 'transform', 'report', 'kobo_sync', 'mission', 'sheet_sync', 'alert_check'));

-- ---------------------------------------------------------------- Google Sheets

alter table public.datasets drop constraint datasets_source_check;
alter table public.datasets add constraint datasets_source_check
  check (source in ('upload', 'kobo', 'google_sheets'));

alter table public.datasets
  add column if not exists sheet_id               text check (sheet_id ~ '^[A-Za-z0-9_-]{20,120}$'),
  add column if not exists sheet_gid              text check (sheet_gid ~ '^[0-9]{1,15}$'),
  add column if not exists sheet_auto             boolean not null default true,
  add column if not exists sheet_hash             text check (char_length(sheet_hash) <= 64),
  add column if not exists sheet_base_version_id  uuid,
  add column if not exists sheet_synced_at        timestamptz,
  add column if not exists sheet_error            text check (char_length(sheet_error) <= 500);

alter table public.datasets
  add constraint datasets_sheet_source_check
    check ((source = 'google_sheets') = (sheet_id is not null)),
  add constraint datasets_sheet_base_version_fk
    foreign key (sheet_base_version_id, organization_id)
    references public.dataset_versions (id, organization_id)
    on delete set null (sheet_base_version_id);

create unique index if not exists datasets_sheet_key
  on public.datasets (project_id, sheet_id, coalesce(sheet_gid, '0'))
  where sheet_id is not null;

-- ---------------------------------------------------------------------- Alertes

alter table public.indicators
  add constraint indicators_id_org_key unique (id, organization_id);

create table public.alerts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  indicator_id     uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  condition        text not null check (condition in ('above', 'below', 'change_up', 'change_down', 'no_data')),
  threshold        numeric,
  date_column      text check (char_length(date_column) between 1 and 200),
  granularity      text check (granularity in ('day', 'week', 'month', 'quarter')),
  active           boolean not null default true,
  state            text not null default 'en_attente'
                     check (state in ('en_attente', 'normale', 'declenchee', 'sans_donnees', 'erreur')),
  last_value       numeric,
  last_period      text,
  last_message     text,
  last_checked_at  timestamptz,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  check (condition = 'no_data' or threshold is not null),
  check ((date_column is null) = (granularity is null)),
  check (condition in ('above', 'below') or date_column is not null),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (indicator_id, organization_id)
    references public.indicators (id, organization_id) on delete cascade
);

create table public.alert_events (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  alert_id         uuid not null,
  period_label     text,
  value            numeric,
  message          text not null check (char_length(message) <= 1000),
  read_at          timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (alert_id, organization_id)
    references public.alerts (id, organization_id) on delete cascade
);

create index alerts_project_idx         on public.alerts (project_id);
create index alerts_organization_idx    on public.alerts (organization_id);
create index alerts_indicator_idx       on public.alerts (indicator_id);
create index alert_events_alert_idx     on public.alert_events (alert_id, created_at desc);
create index alert_events_org_idx       on public.alert_events (organization_id);
create index alert_events_unread_idx    on public.alert_events (project_id) where read_at is null;

alter table public.alerts enable row level security;
alter table public.alert_events enable row level security;
revoke all on public.alerts, public.alert_events from anon, authenticated;

create trigger set_updated_at before update on public.alerts
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.alert_events
  for each row execute function public.set_updated_at();
create trigger prevent_organization_change before update on public.alerts
  for each row execute function public.prevent_organization_change();
create trigger prevent_organization_change before update on public.alert_events
  for each row execute function public.prevent_organization_change();

grant select, delete on public.alerts to authenticated;
-- L'état des contrôles (state, last_*) n'est pas modifiable par les utilisateurs.
grant insert (organization_id, project_id, indicator_id, name, condition, threshold, date_column, granularity, active)
  on public.alerts to authenticated;
grant update (indicator_id, name, condition, threshold, date_column, granularity, active)
  on public.alerts to authenticated;

create policy alerts_select on public.alerts
  for select to authenticated using (private.is_member(organization_id));
create policy alerts_insert on public.alerts
  for insert to authenticated
  with check (private.has_org_role(organization_id, array['org_admin', 'analyst']));
create policy alerts_update on public.alerts
  for update to authenticated
  using (private.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (private.has_org_role(organization_id, array['org_admin', 'analyst']));
create policy alerts_delete on public.alerts
  for delete to authenticated
  using (private.has_org_role(organization_id, array['org_admin', 'analyst']));

grant select on public.alert_events to authenticated;
grant update (read_at) on public.alert_events to authenticated;

create policy alert_events_select on public.alert_events
  for select to authenticated using (private.is_member(organization_id));
create policy alert_events_read on public.alert_events
  for update to authenticated
  using (private.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (private.has_org_role(organization_id, array['org_admin', 'analyst']));

grant all on public.alerts, public.alert_events to service_role;
