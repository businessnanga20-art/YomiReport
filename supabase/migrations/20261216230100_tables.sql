-- =============================================================================
-- YomiReport — 002 · Tables (section 14.2 du cahier des charges)
--
-- Principes :
--  * Les lignes de données des clients ne sont PAS ici : elles sont en Parquet
--    dans Storage. Postgres contient les métadonnées et les résultats.
--  * Toute table métier porte organization_id.
--  * Les tables enfants référencent leur parent par une clé composite
--    (id, organization_id) : impossible de rattacher une ligne de l'organisation A
--    à un parent de l'organisation B, même par erreur.
--  * Les valeurs d'état sont en français (affichées telles quelles).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Identité et organisations
-- -----------------------------------------------------------------------------

create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  full_name       text check (char_length(full_name) <= 120),
  phone           text check (char_length(phone) <= 32),
  is_super_admin  boolean not null default false,
  status          text not null default 'actif' check (status in ('actif', 'suspendu')),
  last_seen_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.organizations (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (char_length(name) between 1 and 120),
  slug                 text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  logo_url             text,
  brand_color          text check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  country              text not null default 'GN' check (country ~ '^[A-Z]{2}$'),
  default_currency     text not null default 'GNF' check (default_currency in ('GNF', 'XOF', 'EUR', 'USD')),
  data_retention_days  integer not null default 90 check (data_retention_days between 7 and 3650),
  status               text not null default 'actif' check (status in ('actif', 'suspendu')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.memberships (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  role             text not null check (role in ('org_admin', 'analyst', 'viewer')),
  invited_by       uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, organization_id)
);

create table public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  email            text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role             text not null check (role in ('org_admin', 'analyst', 'viewer')),
  token            text not null unique default public.random_token(),
  expires_at       timestamptz not null default (now() + interval '7 days'),
  accepted_at      timestamptz,
  invited_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- Une seule invitation en attente par adresse et par organisation.
create unique index invitations_pending_unique
  on public.invitations (organization_id, email) where accepted_at is null;

-- -----------------------------------------------------------------------------
-- Projets, jeux de données, versions
-- -----------------------------------------------------------------------------

create table public.projects (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 120),
  description      text check (char_length(description) <= 2000),
  domain           text not null default 'autre' check (domain in (
                     'ventes', 'rh', 'finance', 'stocks', 'clients', 'suivi_evaluation',
                     'sante', 'education', 'production', 'autre')),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  archived         boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);

create table public.datasets (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  project_id          uuid not null,
  name                text not null check (char_length(name) between 1 and 200),
  source              text not null default 'upload' check (source in ('upload', 'kobo')),
  source_file_name    text,
  sheet_name          text,
  domain              text check (domain in (
                        'ventes', 'rh', 'finance', 'stocks', 'clients', 'suivi_evaluation',
                        'sante', 'education', 'production', 'autre')),
  current_version_id  uuid,
  row_count           bigint check (row_count >= 0),
  column_count        integer check (column_count >= 0),
  quality_score       numeric(5, 2) check (quality_score between 0 and 100),
  status              text not null default 'import_en_cours'
                        check (status in ('import_en_cours', 'pret', 'erreur')),
  created_by          uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.dataset_versions (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  dataset_id         uuid not null,
  version_number     integer not null check (version_number >= 1),
  parent_version_id  uuid,
  storage_path       text,
  row_count          bigint check (row_count >= 0),
  column_count       integer check (column_count >= 0),
  quality_score      numeric(5, 2) check (quality_score between 0 and 100),
  created_by         uuid default auth.uid() references public.profiles (id) on delete set null,
  note               text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, organization_id),
  unique (dataset_id, version_number),
  foreign key (dataset_id, organization_id)
    references public.datasets (id, organization_id) on delete cascade,
  foreign key (parent_version_id, organization_id)
    references public.dataset_versions (id, organization_id) on delete set null (parent_version_id),
  -- Le chemin Storage commence obligatoirement par l'organisation propriétaire.
  check (storage_path is null or public.org_id_from_path(storage_path) = organization_id)
);

alter table public.datasets
  add constraint datasets_current_version_fkey
  foreign key (current_version_id, organization_id)
  references public.dataset_versions (id, organization_id)
  on delete set null (current_version_id)
  deferrable initially deferred;

create table public.columns (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  dataset_version_id  uuid not null,
  name                text not null,
  position            integer not null check (position >= 0),
  detected_type       text,
  semantic_role       text,
  role_confirmed      boolean not null default false,
  is_sensitive        boolean not null default false,
  profile             jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (dataset_version_id, position),
  foreign key (dataset_version_id, organization_id)
    references public.dataset_versions (id, organization_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- Audit et corrections
-- -----------------------------------------------------------------------------

create table public.audits (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  dataset_version_id  uuid not null,
  status              text not null default 'en_attente'
                        check (status in ('en_attente', 'en_cours', 'termine', 'echoue')),
  started_at          timestamptz,
  finished_at         timestamptz,
  quality_score       numeric(5, 2) check (quality_score between 0 and 100),
  dimension_scores    jsonb not null default '{}'::jsonb,
  summary             jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (dataset_version_id, organization_id)
    references public.dataset_versions (id, organization_id) on delete cascade
);

create table public.anomalies (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  audit_id         uuid not null,
  code             text not null check (code ~ '^[A-Z]{3}-[0-9]{2}$'),
  family           text not null,
  severity         text not null check (severity in ('bloquante', 'importante', 'mineure')),
  column_names     text[] not null default '{}',
  affected_rows    integer not null default 0 check (affected_rows >= 0),
  affected_pct     numeric(6, 3) check (affected_pct between 0 and 100),
  examples         jsonb not null default '[]'::jsonb,
  explanation      text,
  suggested_steps  jsonb not null default '[]'::jsonb,
  status           text not null default 'ouverte' check (status in ('ouverte', 'corrigee', 'ignoree')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (audit_id, organization_id)
    references public.audits (id, organization_id) on delete cascade
);

create table public.custom_rules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  definition       jsonb not null,
  active           boolean not null default true,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.recipes (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  steps            jsonb not null default '[]'::jsonb,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

-- Historique des corrections : en ajout seul (jamais supprimé, seulement marqué « annulé »).
create table public.transform_steps (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  dataset_id       uuid not null,
  from_version_id  uuid,
  to_version_id    uuid,
  operation        text not null check (operation ~ '^[a-z_]+$'),
  params           jsonb not null default '{}'::jsonb,
  rows_affected    integer check (rows_affected >= 0),
  applied_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  applied_at       timestamptz not null default now(),
  undone           boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (dataset_id, organization_id)
    references public.datasets (id, organization_id) on delete cascade,
  foreign key (from_version_id, organization_id)
    references public.dataset_versions (id, organization_id) on delete set null (from_version_id),
  foreign key (to_version_id, organization_id)
    references public.dataset_versions (id, organization_id) on delete set null (to_version_id)
);

-- -----------------------------------------------------------------------------
-- Indicateurs, tableaux de bord, rapports, partage
-- -----------------------------------------------------------------------------

create table public.indicators (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  domain           text,
  definition       jsonb not null,
  unit             text,
  format           text not null default 'nombre' check (format in ('nombre', 'pourcentage', 'monnaie')),
  target           numeric,
  thresholds       jsonb not null default '{}'::jsonb,
  is_auto          boolean not null default false,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.dashboards (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  layout           jsonb not null default '[]'::jsonb,
  filters          jsonb not null default '{}'::jsonb,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.dashboard_widgets (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  dashboard_id     uuid not null,
  type             text not null,
  config           jsonb not null default '{}'::jsonb,
  position         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (dashboard_id, organization_id)
    references public.dashboards (id, organization_id) on delete cascade
);

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  name             text not null check (char_length(name) between 1 and 200),
  type             text not null check (type in ('pdf', 'excel', 'audit')),
  template         boolean not null default false,
  config           jsonb not null default '{}'::jsonb,
  last_file_path   text check (last_file_path is null or public.org_id_from_path(last_file_path) = organization_id),
  generated_at     timestamptz,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.share_links (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  target_type      text not null check (target_type in ('dashboard', 'report')),
  target_id        uuid not null,
  token            text not null unique default public.random_token(),
  expires_at       timestamptz,
  password_hash    text,
  revoked          boolean not null default false,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Assistant, connexions, traitements
-- -----------------------------------------------------------------------------

create table public.missions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  user_id          uuid default auth.uid() references public.profiles (id) on delete set null,
  question         text not null check (char_length(question) between 1 and 4000),
  plan             jsonb,
  result_summary   jsonb,
  answer_text      text,
  status           text not null default 'en_attente'
                     check (status in ('en_attente', 'en_cours', 'precision_requise', 'termine', 'echoue')),
  tokens_in        integer not null default 0 check (tokens_in >= 0),
  tokens_out       integer not null default 0 check (tokens_out >= 0),
  cost_usd         numeric(12, 6) not null default 0 check (cost_usd >= 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.kobo_connections (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  server_url           text not null check (server_url ~ '^https://'),
  -- Chiffré par le serveur avant insertion ; jamais lisible par les clients.
  api_token_encrypted  text not null,
  created_by           uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.jobs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  type             text not null check (type in ('import', 'audit', 'transform', 'report', 'kobo_sync', 'mission')),
  payload          jsonb not null default '{}'::jsonb,
  status           text not null default 'en_attente'
                     check (status in ('en_attente', 'en_cours', 'termine', 'echoue')),
  progress         integer not null default 0 check (progress between 0 and 100),
  step_label       text,
  error            text,
  attempts         integer not null default 0 check (attempts between 0 and 10),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Consommation, coûts, abonnements, paiements
-- -----------------------------------------------------------------------------

create table public.usage_counters (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  period             text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  files_imported     integer not null default 0 check (files_imported >= 0),
  rows_processed     bigint not null default 0 check (rows_processed >= 0),
  ai_questions       integer not null default 0 check (ai_questions >= 0),
  reports_generated  integer not null default 0 check (reports_generated >= 0),
  storage_bytes      bigint not null default 0 check (storage_bytes >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, period)
);

create table public.ai_usage (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references public.organizations (id) on delete set null,
  user_id          uuid references public.profiles (id) on delete set null,
  feature          text not null check (feature in ('audit', 'assistant', 'rapport', 'regle', 'indicateur', 'role')),
  model            text not null,
  tokens_in        integer not null default 0 check (tokens_in >= 0),
  tokens_out       integer not null default 0 check (tokens_out >= 0),
  cost_usd         numeric(12, 6) not null default 0 check (cost_usd >= 0),
  created_at       timestamptz not null default now()
);

create table public.plans (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[a-z_]+$'),
  name             text not null,
  limits           jsonb not null default '{}'::jsonb,
  price_monthly    numeric(14, 2) check (price_monthly >= 0),
  price_quarterly  numeric(14, 2) check (price_quarterly >= 0),
  price_yearly     numeric(14, 2) check (price_yearly >= 0),
  currency         text not null default 'GNF' check (currency in ('GNF', 'XOF', 'EUR', 'USD')),
  active           boolean not null default true,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null unique references public.organizations (id) on delete cascade,
  plan_code             text not null references public.plans (code) on update cascade,
  status                text not null default 'essai' check (status in ('essai', 'actif', 'expire', 'suspendu')),
  current_period_start  timestamptz not null default now(),
  current_period_end    timestamptz not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (current_period_end > current_period_start)
);

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  plan_code           text not null references public.plans (code) on update cascade,
  period_months       integer not null check (period_months in (1, 3, 12)),
  amount              numeric(14, 2) not null check (amount > 0),
  currency            text not null default 'GNF' check (currency in ('GNF', 'XOF', 'EUR', 'USD')),
  provider            text not null default 'manuel' check (provider in ('manuel', 'agregateur')),
  provider_reference  text check (char_length(provider_reference) <= 100),
  phone               text check (char_length(phone) <= 32),
  status              text not null default 'en_attente'
                        check (status in ('en_attente', 'confirme', 'echoue', 'rembourse')),
  validated_by        uuid references public.profiles (id) on delete set null,
  validated_at        timestamptz,
  invoice_path        text,
  created_by          uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- Idempotence des notifications de paiement : une référence n'est comptée qu'une fois.
  unique (provider, provider_reference)
);

-- -----------------------------------------------------------------------------
-- Journal et annonces
-- -----------------------------------------------------------------------------

-- Journal d'activité : en ajout seul.
create table public.activity_log (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references public.organizations (id) on delete set null,
  user_id          uuid references public.profiles (id) on delete set null,
  action           text not null check (action ~ '^[a-z_.]+$'),
  entity           text,
  entity_id        uuid,
  ip_hash          text,
  details          jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);

create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  message     text not null check (char_length(message) between 1 and 500),
  level       text not null default 'info' check (level in ('info', 'attention', 'critique')),
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);

-- -----------------------------------------------------------------------------
-- Index (clés étrangères et filtres fréquents)
-- -----------------------------------------------------------------------------

create index memberships_organization_idx   on public.memberships (organization_id);
create index invitations_organization_idx   on public.invitations (organization_id);
create index projects_organization_idx      on public.projects (organization_id) where not archived;
create index datasets_project_idx           on public.datasets (project_id);
create index datasets_organization_idx      on public.datasets (organization_id);
create index dataset_versions_dataset_idx   on public.dataset_versions (dataset_id);
create index dataset_versions_org_idx       on public.dataset_versions (organization_id);
create index columns_version_idx            on public.columns (dataset_version_id);
create index columns_organization_idx       on public.columns (organization_id);
create index audits_version_idx             on public.audits (dataset_version_id);
create index audits_organization_idx        on public.audits (organization_id);
create index anomalies_audit_idx            on public.anomalies (audit_id);
create index anomalies_organization_idx     on public.anomalies (organization_id);
create index custom_rules_project_idx       on public.custom_rules (project_id);
create index recipes_project_idx            on public.recipes (project_id);
create index transform_steps_dataset_idx    on public.transform_steps (dataset_id, applied_at desc);
create index transform_steps_org_idx        on public.transform_steps (organization_id);
create index indicators_project_idx         on public.indicators (project_id);
create index dashboards_project_idx         on public.dashboards (project_id);
create index dashboard_widgets_dash_idx     on public.dashboard_widgets (dashboard_id);
create index reports_project_idx            on public.reports (project_id);
create index share_links_target_idx         on public.share_links (target_type, target_id);
create index share_links_organization_idx   on public.share_links (organization_id);
create index missions_project_idx           on public.missions (project_id, created_at desc);
create index missions_organization_idx      on public.missions (organization_id);
create index kobo_connections_org_idx       on public.kobo_connections (organization_id);
create index jobs_queue_idx                 on public.jobs (status, created_at) where status = 'en_attente';
create index jobs_organization_idx          on public.jobs (organization_id, created_at desc);
create index ai_usage_org_created_idx       on public.ai_usage (organization_id, created_at desc);
create index payments_organization_idx      on public.payments (organization_id, created_at desc);
create index payments_pending_idx           on public.payments (created_at) where status = 'en_attente';
create index activity_log_org_created_idx   on public.activity_log (organization_id, created_at desc);
create index activity_log_created_idx       on public.activity_log (created_at desc);

-- -----------------------------------------------------------------------------
-- Déclencheurs : updated_at et immuabilité de organization_id
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'organizations', 'memberships', 'invitations', 'projects', 'datasets',
    'dataset_versions', 'columns', 'audits', 'anomalies', 'custom_rules', 'recipes',
    'transform_steps', 'indicators', 'dashboards', 'dashboard_widgets', 'reports',
    'share_links', 'missions', 'kobo_connections', 'jobs', 'usage_counters', 'plans',
    'subscriptions', 'payments', 'announcements'
  ] loop
    execute format(
      'create trigger set_updated_at before update on public.%I
         for each row execute function public.set_updated_at()', t);
  end loop;

  foreach t in array array[
    'memberships', 'invitations', 'projects', 'datasets', 'dataset_versions', 'columns',
    'audits', 'anomalies', 'custom_rules', 'recipes', 'transform_steps', 'indicators',
    'dashboards', 'dashboard_widgets', 'reports', 'share_links', 'missions',
    'kobo_connections', 'jobs', 'usage_counters', 'subscriptions', 'payments'
  ] loop
    execute format(
      'create trigger prevent_organization_change before update on public.%I
         for each row execute function public.prevent_organization_change()', t);
  end loop;
end;
$$;
