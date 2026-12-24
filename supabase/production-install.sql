-- =============================================================================
-- YomiReport — Installation complète de la base de PRODUCTION
-- Généré automatiquement à partir de supabase/migrations (17 migrations).
-- À coller en une fois dans Supabase → SQL Editor → Run, sur un projet VIDE.
-- Tout s'exécute dans une seule transaction : en cas d'erreur, rien n'est appliqué.
-- Ne contient aucun compte de démonstration.
-- =============================================================================

begin;

do $guard$ begin
  if to_regclass('public.organizations') is not null then
    raise exception 'YomiReport semble déjà installé sur cette base : installation annulée.';
  end if;
end $guard$;


-- ---------------------------------------------------------------------------
-- Migration 20261216230000_foundation.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 001 · Fondations
-- Fonctions utilitaires communes à toutes les tables.
-- =============================================================================

-- Met à jour automatiquement la colonne updated_at.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Interdit de déplacer une ligne d'une organisation à une autre.
create or replace function public.prevent_organization_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'organization_id ne peut pas être modifié'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Jeton aléatoire (≈ 244 bits) sans dépendre d'une extension.
create or replace function public.random_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

-- Extrait l'identifiant d'organisation d'un chemin de Storage « {organization_id}/... ».
-- Renvoie null si le premier segment n'est pas un UUID.
create or replace function public.org_id_from_path(path text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  first_segment text := split_part(path, '/', 1);
begin
  if first_segment ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return first_segment::uuid;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migration 20261216230100_tables.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Migration 20261216230200_security_functions.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 003 · Fonctions de sécurité (section 14.3)
--
-- Toutes les fonctions sont « security definer » avec search_path vide : elles
-- lisent memberships/profiles sans dépendre des politiques RLS (pas de récursion)
-- et ne peuvent pas être détournées par un objet homonyme.
-- Un utilisateur « suspendu » perd immédiatement tout accès.
-- =============================================================================

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_super_admin and p.status = 'actif'
       from public.profiles p
      where p.id = (select auth.uid())),
    false);
$$;

create or replace function public.is_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.organization_id = org_id
       and m.user_id = (select auth.uid())
       and p.status = 'actif');
$$;

create or replace function public.has_org_role(org_id uuid, roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.organization_id = org_id
       and m.user_id = (select auth.uid())
       and m.role = any (roles)
       and p.status = 'actif');
$$;

-- Vrai si l'utilisateur connecté partage au moins une organisation avec target.
create or replace function public.shares_organization_with(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.memberships mine
      join public.memberships theirs on theirs.organization_id = mine.organization_id
      join public.profiles p on p.id = mine.user_id
     where mine.user_id = (select auth.uid())
       and theirs.user_id = target
       and p.status = 'actif');
$$;

-- -----------------------------------------------------------------------------
-- Création automatique du profil à l'inscription
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Garde-fou : une organisation garde toujours au moins un administrateur
-- -----------------------------------------------------------------------------

create or replace function public.ensure_org_keeps_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'org_admin' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'org_admin' then
    return new;
  end if;
  -- Suppression en cascade de l'organisation ou du compte : rien à protéger.
  if not exists (select 1 from public.organizations o where o.id = old.organization_id)
     or not exists (select 1 from public.profiles p where p.id = old.user_id) then
    return coalesce(new, old);
  end if;
  if not exists (
    select 1 from public.memberships m
     where m.organization_id = old.organization_id
       and m.role = 'org_admin'
       and m.id <> old.id) then
    raise exception 'L''organisation doit conserver au moins un administrateur.'
      using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger ensure_org_keeps_admin
  before update or delete on public.memberships
  for each row execute function public.ensure_org_keeps_admin();

-- -----------------------------------------------------------------------------
-- Création d'organisation (inscription) : organisation + administrateur + essai
-- Seul chemin de création pour un utilisateur ; l'insertion directe est interdite.
-- -----------------------------------------------------------------------------

create or replace function public.create_organization(
  org_name text,
  org_country text default 'GN',
  org_currency text default 'GNF')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  base_slug text;
  new_org uuid;
  trial_days integer;
begin
  if uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = uid and status = 'actif') then
    raise exception 'Compte suspendu.' using errcode = '42501';
  end if;
  if org_name is null or char_length(btrim(org_name)) = 0 then
    raise exception 'Le nom de l''organisation est obligatoire.' using errcode = '22023';
  end if;

  base_slug := trim(both '-' from regexp_replace(
    lower(translate(btrim(org_name),
      'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ',
      'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')),
    '[^a-z0-9]+', '-', 'g'));
  if base_slug = '' then
    base_slug := 'organisation';
  end if;

  insert into public.organizations (name, slug, country, default_currency)
  values (btrim(org_name),
          left(base_slug, 50) || '-' || substr(public.random_token(), 1, 6),
          coalesce(org_country, 'GN'),
          coalesce(org_currency, 'GNF'))
  returning id into new_org;

  insert into public.memberships (user_id, organization_id, role)
  values (uid, new_org, 'org_admin');

  select coalesce((limits ->> 'trial_days')::integer, 14) into trial_days
    from public.plans where code = 'gratuit';

  insert into public.subscriptions (organization_id, plan_code, status, current_period_end)
  values (new_org, 'gratuit', 'essai', now() + make_interval(days => coalesce(trial_days, 14)));

  insert into public.activity_log (organization_id, user_id, action, entity, entity_id)
  values (new_org, uid, 'organization.created', 'organizations', new_org);

  return new_org;
end;
$$;

-- -----------------------------------------------------------------------------
-- Journal d'activité : seule voie d'écriture pour les utilisateurs
-- -----------------------------------------------------------------------------

create or replace function public.log_activity(
  org_id uuid,
  action_name text,
  entity_name text default null,
  target_id uuid default null,
  extra jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if org_id is null and not public.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  if org_id is not null and not (public.is_member(org_id) or public.is_super_admin()) then
    raise exception 'Accès refusé à cette organisation.' using errcode = '42501';
  end if;

  insert into public.activity_log (organization_id, user_id, action, entity, entity_id, details)
  values (org_id, (select auth.uid()), action_name, entity_name, target_id, coalesce(extra, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution : jamais pour anon, uniquement pour les comptes connectés
-- -----------------------------------------------------------------------------

revoke execute on function
  public.is_super_admin(),
  public.is_member(uuid),
  public.has_org_role(uuid, text[]),
  public.shares_organization_with(uuid),
  public.create_organization(text, text, text),
  public.log_activity(uuid, text, text, uuid, jsonb),
  public.handle_new_user(),
  public.ensure_org_keeps_admin()
from public, anon;

grant execute on function
  public.is_super_admin(),
  public.is_member(uuid),
  public.has_org_role(uuid, text[]),
  public.shares_organization_with(uuid),
  public.create_organization(text, text, text),
  public.log_activity(uuid, text, text, uuid, jsonb)
to authenticated;

-- Les utilitaires techniques ne sont appelables par personne d'autre.
revoke execute on function
  public.set_updated_at(),
  public.prevent_organization_change()
from public, anon, authenticated;
-- random_token sert de valeur par défaut (invitations, liens de partage) et
-- org_id_from_path sert dans des contraintes et dans les politiques de Storage.
revoke execute on function public.random_token() from public, anon;
grant execute on function public.random_token() to authenticated;
grant execute on function public.org_id_from_path(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Migration 20261216230300_rls_policies.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 004 · Droits et politiques RLS (section 14.3)
--
-- Deux couches de défense :
--  1. GRANT : ce que chaque rôle Postgres peut faire, au niveau des colonnes
--     (ex. un utilisateur ne peut techniquement pas modifier is_super_admin).
--  2. RLS : quelles lignes il peut voir ou modifier.
--
-- Matrice des rôles dans une organisation :
--  * org_admin : tout, dont membres, invitations, paiements, suppression de projets.
--  * analyst   : lecture et écriture des données de travail (jeux de données,
--                audits, corrections, indicateurs, tableaux de bord, rapports…).
--  * viewer    : lecture des projets, indicateurs, tableaux de bord et rapports.
--  * super_admin (plateforme) : métadonnées uniquement — jamais le contenu des
--    fichiers (colonnes, anomalies, missions, recettes… lui sont invisibles).
--
-- Les écritures techniques (traitements, compteurs, coûts IA, connexions Kobo)
-- passent par le serveur avec la clé service_role, qui contourne RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Repartir de zéro : aucun droit implicite pour anon et authenticated
-- -----------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;

do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Profils
-- -----------------------------------------------------------------------------

grant select on public.profiles to authenticated;
grant update (full_name, phone, last_seen_at) on public.profiles to authenticated;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid())
         or public.shares_organization_with(id)
         or public.is_super_admin());

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 3. Organisations (création via create_organization uniquement)
-- -----------------------------------------------------------------------------

grant select on public.organizations to authenticated;
grant update (name, logo_url, brand_color, country, default_currency, data_retention_days)
  on public.organizations to authenticated;

create policy organizations_select on public.organizations
  for select to authenticated
  using (public.is_member(id) or public.is_super_admin());

create policy organizations_update_admin on public.organizations
  for update to authenticated
  using (public.has_org_role(id, array['org_admin']))
  with check (public.has_org_role(id, array['org_admin']));

-- -----------------------------------------------------------------------------
-- 4. Membres et invitations (org_admin)
-- -----------------------------------------------------------------------------

grant select, insert, delete on public.memberships to authenticated;
grant update (role) on public.memberships to authenticated;

create policy memberships_select on public.memberships
  for select to authenticated
  using (user_id = (select auth.uid())
         or public.is_member(organization_id)
         or public.is_super_admin());

create policy memberships_insert_admin on public.memberships
  for insert to authenticated
  with check (public.has_org_role(organization_id, array['org_admin']));

create policy memberships_update_admin on public.memberships
  for update to authenticated
  using (public.has_org_role(organization_id, array['org_admin']))
  with check (public.has_org_role(organization_id, array['org_admin']));

-- Un administrateur retire un membre ; chacun peut quitter une organisation.
-- (Le déclencheur ensure_org_keeps_admin protège le dernier administrateur.)
create policy memberships_delete on public.memberships
  for delete to authenticated
  using (public.has_org_role(organization_id, array['org_admin'])
         or user_id = (select auth.uid()));

grant select, insert, delete on public.invitations to authenticated;
grant update (role, expires_at) on public.invitations to authenticated;

create policy invitations_admin on public.invitations
  for all to authenticated
  using (public.has_org_role(organization_id, array['org_admin']))
  with check (public.has_org_role(organization_id, array['org_admin']));

create policy invitations_select_super_admin on public.invitations
  for select to authenticated
  using (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 5. Projets : lecture par tous les membres, écriture analyst+, suppression org_admin
-- -----------------------------------------------------------------------------

grant select, insert, update, delete on public.projects to authenticated;

create policy projects_select on public.projects
  for select to authenticated
  using (public.is_member(organization_id) or public.is_super_admin());

create policy projects_insert on public.projects
  for insert to authenticated
  with check (public.has_org_role(organization_id, array['org_admin', 'analyst']));

create policy projects_update on public.projects
  for update to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (public.has_org_role(organization_id, array['org_admin', 'analyst']));

create policy projects_delete on public.projects
  for delete to authenticated
  using (public.has_org_role(organization_id, array['org_admin']));

-- -----------------------------------------------------------------------------
-- 6. Contenus consultables par les lecteurs (viewer) :
--    indicateurs, tableaux de bord, éléments de tableaux de bord, rapports
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['indicators', 'dashboards', 'dashboard_widgets', 'reports'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    execute format($p$
      create policy %1$s_select on public.%1$I
        for select to authenticated
        using (public.is_member(organization_id))$p$, t);

    execute format($p$
      create policy %1$s_insert on public.%1$I
        for insert to authenticated
        with check (public.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);

    execute format($p$
      create policy %1$s_update on public.%1$I
        for update to authenticated
        using (public.has_org_role(organization_id, array['org_admin', 'analyst']))
        with check (public.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);

    execute format($p$
      create policy %1$s_delete on public.%1$I
        for delete to authenticated
        using (public.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Données de travail : réservées à org_admin et analyst
-- -----------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'datasets', 'dataset_versions', 'columns', 'audits', 'anomalies',
    'custom_rules', 'recipes', 'share_links'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);

    execute format($p$
      create policy %1$s_workers on public.%1$I
        for all to authenticated
        using (public.has_org_role(organization_id, array['org_admin', 'analyst']))
        with check (public.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
end;
$$;

-- Le super-administrateur voit les métadonnées des jeux de données
-- (nom, taille, nombre de lignes) — jamais leur contenu.
create policy datasets_select_super_admin on public.datasets
  for select to authenticated using (public.is_super_admin());
create policy dataset_versions_select_super_admin on public.dataset_versions
  for select to authenticated using (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 8. Historique des corrections : traçable, jamais supprimé
-- -----------------------------------------------------------------------------

grant select, insert on public.transform_steps to authenticated;
grant update (undone) on public.transform_steps to authenticated;

create policy transform_steps_select on public.transform_steps
  for select to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']));

create policy transform_steps_insert on public.transform_steps
  for insert to authenticated
  with check (public.has_org_role(organization_id, array['org_admin', 'analyst'])
              and applied_by = (select auth.uid()));

create policy transform_steps_undo on public.transform_steps
  for update to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (public.has_org_role(organization_id, array['org_admin', 'analyst']));

-- -----------------------------------------------------------------------------
-- 9. Missions de l'assistant
-- -----------------------------------------------------------------------------

grant select, insert, delete on public.missions to authenticated;

create policy missions_select on public.missions
  for select to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']));

create policy missions_insert on public.missions
  for insert to authenticated
  with check (public.has_org_role(organization_id, array['org_admin', 'analyst'])
              and user_id = (select auth.uid()));

create policy missions_delete on public.missions
  for delete to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']));

-- -----------------------------------------------------------------------------
-- 10. Tables techniques : lecture seule pour les utilisateurs
-- -----------------------------------------------------------------------------

-- Connexions KoboToolbox : le jeton chiffré n'est jamais exposé (droit par colonne).
grant select (id, organization_id, server_url, created_by, created_at, updated_at)
  on public.kobo_connections to authenticated;

create policy kobo_connections_select on public.kobo_connections
  for select to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst']));

-- File de traitements : progression visible (temps réel), écriture par le serveur.
grant select on public.jobs to authenticated;

create policy jobs_select on public.jobs
  for select to authenticated
  using (public.has_org_role(organization_id, array['org_admin', 'analyst'])
         or public.is_super_admin());

-- Compteurs de consommation.
grant select on public.usage_counters to authenticated;

create policy usage_counters_select on public.usage_counters
  for select to authenticated
  using (public.is_member(organization_id) or public.is_super_admin());

-- Coûts IA : super-administrateur uniquement.
grant select on public.ai_usage to authenticated;

create policy ai_usage_select_super_admin on public.ai_usage
  for select to authenticated
  using (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 11. Formules, abonnements, paiements
-- -----------------------------------------------------------------------------

grant select on public.plans to anon, authenticated;
grant insert, update, delete on public.plans to authenticated;

create policy plans_select_public on public.plans
  for select to anon
  using (active);

create policy plans_select on public.plans
  for select to authenticated
  using (active or public.is_super_admin());

create policy plans_write_super_admin on public.plans
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

grant select, insert on public.subscriptions to authenticated;
grant update (plan_code, status, current_period_start, current_period_end)
  on public.subscriptions to authenticated;

create policy subscriptions_select on public.subscriptions
  for select to authenticated
  using (public.is_member(organization_id) or public.is_super_admin());

create policy subscriptions_write_super_admin on public.subscriptions
  for insert to authenticated
  with check (public.is_super_admin());

create policy subscriptions_update_super_admin on public.subscriptions
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- Paiement Orange Money déclaré par l'administrateur de l'organisation,
-- validé uniquement par le super-administrateur.
grant select on public.payments to authenticated;
grant insert (organization_id, plan_code, period_months, amount, currency,
              provider_reference, phone)
  on public.payments to authenticated;
grant update (status, validated_by, validated_at, invoice_path)
  on public.payments to authenticated;

create policy payments_select on public.payments
  for select to authenticated
  using (public.has_org_role(organization_id, array['org_admin']) or public.is_super_admin());

create policy payments_declare on public.payments
  for insert to authenticated
  with check (public.has_org_role(organization_id, array['org_admin'])
              and status = 'en_attente'
              and provider = 'manuel'
              and validated_by is null
              and validated_at is null
              and created_by = (select auth.uid()));

create policy payments_validate_super_admin on public.payments
  for update to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 12. Journal d'activité : lecture seule (écriture via log_activity)
-- -----------------------------------------------------------------------------

grant select on public.activity_log to authenticated;

create policy activity_log_select on public.activity_log
  for select to authenticated
  using ((organization_id is not null and public.has_org_role(organization_id, array['org_admin']))
         or public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 13. Annonces (bandeau)
-- -----------------------------------------------------------------------------

grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;

create policy announcements_select_public on public.announcements
  for select to anon
  using (active and starts_at <= now() and (ends_at is null or ends_at > now()));

create policy announcements_select on public.announcements
  for select to authenticated
  using ((active and starts_at <= now() and (ends_at is null or ends_at > now()))
         or public.is_super_admin());

create policy announcements_write_super_admin on public.announcements
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- 14. Le serveur (service_role) garde un accès complet
-- -----------------------------------------------------------------------------

grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- Migration 20261216230400_storage.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Migration 20261216230500_plans.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 006 · Formules (section 11.1)
-- Valeurs modifiables ensuite depuis /admin. Prix « à définir » : null.
-- =============================================================================

insert into public.plans (code, name, limits, price_monthly, price_quarterly, price_yearly, currency, sort_order)
values
  ('gratuit', 'Gratuit', jsonb_build_object(
     'trial_days', 14,
     'users', 1,
     'files_per_month', 5,
     'max_rows_per_file', 10000,
     'max_file_mb', 50,
     'ai_questions_per_month', 20,
     'storage_bytes', 200 * 1024 * 1024::bigint,
     'kobo', false,
     'script_export', false,
     'custom_logo', false),
   0, 0, 0, 'GNF', 1),
  ('pro', 'Pro', jsonb_build_object(
     'users', 3,
     'files_per_month', 50,
     'max_rows_per_file', 200000,
     'max_file_mb', 50,
     'ai_questions_per_month', 300,
     'storage_bytes', 5 * 1024 * 1024 * 1024::bigint,
     'kobo', true,
     'script_export', true,
     'custom_logo', true),
   null, null, null, 'GNF', 2),
  ('equipe', 'Équipe', jsonb_build_object(
     'users', 10,
     'files_per_month', 200,
     'max_rows_per_file', 500000,
     'max_file_mb', 50,
     'ai_questions_per_month', 1500,
     'storage_bytes', 25 * 1024 * 1024 * 1024::bigint,
     'kobo', true,
     'script_export', true,
     'custom_logo', true),
   null, null, null, 'GNF', 3)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Migration 20261216230600_private_helpers.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 007 · Fonctions de contrôle hors de l'API publique
--
-- is_super_admin, is_member, has_org_role et shares_organization_with servent
-- uniquement aux politiques RLS. Dans le schéma public, PostgREST les exposait
-- en RPC (/rest/v1/rpc/...). Le schéma « private » n'est pas exposé par l'API.
--
-- Les politiques référencent les fonctions par identifiant interne : elles
-- suivent le déplacement sans être recréées. Seul log_activity, qui appelle
-- ces fonctions par leur nom, doit être réécrite.
-- =============================================================================

create schema if not exists private;

revoke all on schema private from public, anon;
-- Les politiques s'évaluent avec le rôle de l'appelant : il lui faut l'usage
-- du schéma et le droit d'exécution, mais l'API ne peut pas l'atteindre.
grant usage on schema private to authenticated, service_role;

alter function public.is_super_admin() set schema private;
alter function public.is_member(uuid) set schema private;
alter function public.has_org_role(uuid, text[]) set schema private;
alter function public.shares_organization_with(uuid) set schema private;

revoke execute on function
  private.is_super_admin(),
  private.is_member(uuid),
  private.has_org_role(uuid, text[]),
  private.shares_organization_with(uuid)
from public, anon;

grant execute on function
  private.is_super_admin(),
  private.is_member(uuid),
  private.has_org_role(uuid, text[]),
  private.shares_organization_with(uuid)
to authenticated, service_role;

-- log_activity appelait public.is_super_admin() / public.is_member().
create or replace function public.log_activity(
  org_id uuid,
  action_name text,
  entity_name text default null,
  target_id uuid default null,
  extra jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if org_id is null and not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  if org_id is not null and not (private.is_member(org_id) or private.is_super_admin()) then
    raise exception 'Accès refusé à cette organisation.' using errcode = '42501';
  end if;

  insert into public.activity_log (organization_id, user_id, action, entity, entity_id, details)
  values (org_id, (select auth.uid()), action_name, entity_name, target_id, coalesce(extra, '{}'::jsonb))
  returning id into new_id;
  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migration 20261217000100_invitations_members.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — 008 · Invitations et liste des membres (phase 2)
--
-- * get_invitation   : affiche une invitation à partir de son jeton (page
--                      /invitation/[token]), même avant connexion.
-- * accept_invitation: l'invité connecté rejoint l'organisation. L'adresse du
--                      compte doit être celle de l'invitation.
-- * organization_members : membres d'une organisation avec leur e-mail
--                      (auth.users n'est pas lisible directement).
-- =============================================================================

create or replace function public.get_invitation(invite_token text)
returns table (
  organization_name text,
  role              text,
  email             text,
  expired           boolean,
  accepted          boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, i.role, i.email, i.expires_at <= now(), i.accepted_at is not null
    from public.invitations i
    join public.organizations o on o.id = i.organization_id
   where i.token = invite_token
     and char_length(invite_token) >= 32;
$$;

create or replace function public.accept_invitation(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.invitations%rowtype;
  user_email text;
begin
  if uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = uid and status = 'actif') then
    raise exception 'Compte suspendu.' using errcode = '42501';
  end if;

  select * into inv from public.invitations where token = invite_token for update;
  if not found then
    raise exception 'Invitation introuvable.' using errcode = 'P0002';
  end if;
  if inv.accepted_at is not null then
    raise exception 'Cette invitation a déjà été utilisée.' using errcode = '22023';
  end if;
  if inv.expires_at <= now() then
    raise exception 'Cette invitation a expiré.' using errcode = '22023';
  end if;

  select lower(u.email) into user_email from auth.users u where u.id = uid;
  if user_email is distinct from inv.email then
    raise exception 'Cette invitation est destinée à une autre adresse e-mail.' using errcode = '42501';
  end if;

  insert into public.memberships (user_id, organization_id, role, invited_by)
  values (uid, inv.organization_id, inv.role, inv.invited_by)
  on conflict (user_id, organization_id) do nothing;

  update public.invitations set accepted_at = now() where id = inv.id;

  insert into public.activity_log (organization_id, user_id, action, entity, entity_id, details)
  values (inv.organization_id, uid, 'member.joined', 'memberships', uid,
          jsonb_build_object('role', inv.role));

  return inv.organization_id;
end;
$$;

create or replace function public.organization_members(org_id uuid)
returns table (
  user_id      uuid,
  full_name    text,
  email        text,
  role         text,
  status       text,
  joined_at    timestamptz,
  last_seen_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, u.email::text, m.role, p.status, m.created_at, p.last_seen_at
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
   where m.organization_id = org_id
     and (private.is_member(org_id) or private.is_super_admin())
   order by m.created_at;
$$;

revoke execute on function
  public.get_invitation(text),
  public.accept_invitation(text),
  public.organization_members(uuid)
from public, anon;

grant execute on function public.get_invitation(text) to anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.organization_members(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Migration 20261217000200_jobs_queue.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — File de traitements (section 14.4)
--
-- Le worker Python (clé service_role) réclame une tâche à la fois avec
-- FOR UPDATE SKIP LOCKED : plusieurs workers peuvent tourner sans doublon.
-- 3 tentatives maximum ; une tâche bloquée (worker arrêté) est relancée.
-- La progression est diffusée aux navigateurs par Supabase Realtime (RLS).
-- =============================================================================

create or replace function public.claim_next_job(job_types text[] default null)
returns setof public.jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.jobs;
begin
  select *
    into j
    from public.jobs
   where status = 'en_attente'
     and (job_types is null or type = any (job_types))
     and coalesce((payload ->> 'not_before')::timestamptz, now()) <= now()
   order by created_at
   for update skip locked
   limit 1;

  if not found then
    return;
  end if;

  update public.jobs
     set status = 'en_cours',
         started_at = now(),
         finished_at = null,
         attempts = attempts + 1,
         progress = 0,
         error = null
   where id = j.id
  returning * into j;

  return next j;
end;
$$;

-- Tâches « en cours » depuis trop longtemps : worker interrompu.
create or replace function public.requeue_stale_jobs(max_minutes integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.jobs
     set status = case when attempts >= 3 then 'echoue' else 'en_attente' end,
         error = case when attempts >= 3
                      then 'Le traitement a été interrompu plusieurs fois. Réessayez ou contactez le support.'
                      else error end,
         finished_at = case when attempts >= 3 then now() else null end
   where status = 'en_cours'
     and started_at < now() - make_interval(mins => max_minutes);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.claim_next_job(text[]) from public, anon, authenticated;
revoke all on function public.requeue_stale_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_next_job(text[]) to service_role;
grant execute on function public.requeue_stale_jobs(integer) to service_role;

create index if not exists jobs_queue_idx on public.jobs (status, created_at) where status = 'en_attente';

-- Progression en temps réel (filtrée par la RLS de jobs : org_admin et analyst).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'jobs') then
    alter publication supabase_realtime add table public.jobs;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migration 20261218000100_anomalies_details.sql
-- ---------------------------------------------------------------------------
-- Détails des anomalies produits par le moteur d'audit (phase 4).
alter table public.anomalies
  add column if not exists title        text,
  add column if not exists row_indices  integer[] not null default '{}',
  add column if not exists safe         boolean not null default false,
  add column if not exists details      jsonb not null default '{}'::jsonb;

create index if not exists anomalies_audit_idx on public.anomalies (audit_id, severity);
create index if not exists audits_version_idx on public.audits (dataset_version_id, created_at desc);
create index if not exists transform_steps_dataset_idx on public.transform_steps (dataset_id, applied_at desc);

-- ---------------------------------------------------------------------------
-- Migration 20261218000200_billing_admin.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — Phases 10 et 11 · Super-administration, abonnements, paiements
--
-- * platform_settings      : réglages de la plateforme (numéro Orange Money,
--                            taux de change d'affichage, mode maintenance…).
--                            Lisibles par tous, modifiables par le super-admin.
-- * payments (colonnes)    : numéro de facture, période couverte, motif de refus.
-- * payment_events         : notifications reçues des prestataires de paiement
--                            (idempotence des webhooks). Super-admin uniquement.
-- * subscription_reminders : rappels d'expiration déjà envoyés (J-7, J-1).
-- * profiles.sign_in_count : nombre de connexions (vue Utilisateurs).
-- * Le montant d'un paiement déclaré est imposé par la base (prix de la formule),
--   jamais par le navigateur.
-- * confirm_payment / reject_payment : validation manuelle par le super-admin,
--   activation ou prolongation de l'abonnement dans la même transaction.
-- * Fonctions d'agrégation /admin : métadonnées et compteurs uniquement, jamais
--   le contenu des fichiers.
-- * Bucket privé « invoices » : factures PDF ({organization_id}/{payment_id}.pdf).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Réglages de la plateforme (une seule ligne)
-- -----------------------------------------------------------------------------

create table public.platform_settings (
  id                      boolean primary key default true check (id),
  -- Numéro Orange Money affiché aux clients pour le paiement manuel. Vide par défaut.
  orange_money_number     text check (char_length(orange_money_number) <= 32),
  orange_money_holder     text check (char_length(orange_money_holder) <= 120),
  -- Taux d'affichage : combien d'unités de la monnaie de référence (GNF) vaut 1 unité.
  exchange_rates          jsonb not null default '{"GNF": 1, "XOF": 15.2, "EUR": 9950, "USD": 8650}'::jsonb,
  maintenance_mode        boolean not null default false,
  maintenance_message     text check (char_length(maintenance_message) <= 500),
  -- Seuil d'alerte mensuel du coût IA par organisation (USD).
  ai_cost_alert_usd       numeric(12, 2) not null default 50 check (ai_cost_alert_usd >= 0),
  invoice_issuer_name     text not null default 'YomiReport' check (char_length(invoice_issuer_name) between 1 and 120),
  invoice_issuer_details  text check (char_length(invoice_issuer_details) <= 500),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

insert into public.platform_settings (id) values (true) on conflict (id) do nothing;

create trigger set_updated_at before update on public.platform_settings
  for each row execute function public.set_updated_at();

alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to anon, authenticated;
grant update (orange_money_number, orange_money_holder, exchange_rates, maintenance_mode,
              maintenance_message, ai_cost_alert_usd, invoice_issuer_name, invoice_issuer_details)
  on public.platform_settings to authenticated;
grant all on public.platform_settings to service_role;

-- Rien de secret ici : le numéro de paiement et le mode maintenance sont publics.
create policy platform_settings_select on public.platform_settings
  for select to anon, authenticated
  using (true);

create policy platform_settings_update_super_admin on public.platform_settings
  for update to authenticated
  using (private.is_super_admin())
  with check (private.is_super_admin());

-- -----------------------------------------------------------------------------
-- 2. Profils : nombre de connexions
-- -----------------------------------------------------------------------------

alter table public.profiles
  add column sign_in_count integer not null default 0 check (sign_in_count >= 0);

-- Appelée par le serveur juste après une connexion réussie.
create or replace function public.record_sign_in()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Connexion requise.' using errcode = '42501';
  end if;
  update public.profiles
     set last_seen_at = now(), sign_in_count = sign_in_count + 1
   where id = uid;
  insert into public.activity_log (organization_id, user_id, action, entity, entity_id)
  values (null, uid, 'auth.signed_in', 'profiles', uid);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Paiements : facture, période couverte, motif de refus
-- -----------------------------------------------------------------------------

alter table public.payments
  add column invoice_number    text unique,
  add column covered_from      timestamptz,
  add column covered_until     timestamptz,
  add column rejection_reason  text check (char_length(rejection_reason) <= 500),
  add constraint payments_invoice_path_org
    check (invoice_path is null or public.org_id_from_path(invoice_path) = organization_id);

create sequence if not exists public.invoice_number_seq;
revoke all on sequence public.invoice_number_seq from public, anon, authenticated;

-- Le montant déclaré est TOUJOURS celui de la formule pour la période choisie.
create or replace function public.payments_enforce_amount()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.plans%rowtype;
  price numeric;
begin
  if new.provider <> 'manuel' then
    return new;
  end if;
  select * into p from public.plans where code = new.plan_code;
  if not found or not p.active or p.code = 'gratuit' then
    raise exception 'Cette formule ne peut pas être achetée.' using errcode = '22023';
  end if;
  price := case new.period_months
             when 1 then p.price_monthly
             when 3 then p.price_quarterly
             when 12 then p.price_yearly
           end;
  if price is null or price <= 0 then
    raise exception 'Le prix de cette formule n''est pas encore défini.' using errcode = '22023';
  end if;
  new.amount := price;
  new.currency := p.currency;
  return new;
end;
$$;

create trigger payments_enforce_amount
  before insert on public.payments
  for each row execute function public.payments_enforce_amount();

-- Validation manuelle (Orange Money) : active ou prolonge l'abonnement.
create or replace function public.confirm_payment(payment_id uuid)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.payments%rowtype;
  sub public.subscriptions%rowtype;
  period_start timestamptz;
  period_end timestamptz;
  extending boolean := false;
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;

  select * into pay from public.payments where id = payment_id for update;
  if not found then
    raise exception 'Paiement introuvable.' using errcode = 'P0002';
  end if;
  if pay.status <> 'en_attente' then
    raise exception 'Ce paiement a déjà été traité.' using errcode = '22023';
  end if;

  select * into sub from public.subscriptions where organization_id = pay.organization_id for update;
  if found and sub.status = 'actif' and sub.plan_code = pay.plan_code and sub.current_period_end > now() then
    extending := true;
    period_start := sub.current_period_end;
  else
    period_start := now();
  end if;
  period_end := period_start + make_interval(months => pay.period_months);

  if found then
    update public.subscriptions
       set plan_code = pay.plan_code,
           status = 'actif',
           current_period_start = case when extending then sub.current_period_start else period_start end,
           current_period_end = period_end
     where id = sub.id;
  else
    insert into public.subscriptions (organization_id, plan_code, status, current_period_start, current_period_end)
    values (pay.organization_id, pay.plan_code, 'actif', period_start, period_end);
  end if;

  update public.payments
     set status = 'confirme',
         validated_by = (select auth.uid()),
         validated_at = now(),
         covered_from = period_start,
         covered_until = period_end,
         invoice_number = 'YR-' || to_char(now(), 'YYYY') || '-'
                          || lpad(nextval('public.invoice_number_seq')::text, 5, '0')
   where id = pay.id
  returning * into pay;

  insert into public.activity_log (organization_id, user_id, action, entity, entity_id, details)
  values (pay.organization_id, (select auth.uid()), 'admin.payment_confirmed', 'payments', pay.id,
          jsonb_build_object('plan', pay.plan_code, 'mois', pay.period_months,
                             'montant', pay.amount, 'monnaie', pay.currency));
  return pay;
end;
$$;

create or replace function public.reject_payment(payment_id uuid, reason text default null)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.payments%rowtype;
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  update public.payments
     set status = 'echoue',
         validated_by = (select auth.uid()),
         validated_at = now(),
         rejection_reason = nullif(left(btrim(coalesce(reason, '')), 500), '')
   where id = payment_id and status = 'en_attente'
  returning * into pay;
  if not found then
    raise exception 'Ce paiement est introuvable ou a déjà été traité.' using errcode = '22023';
  end if;
  insert into public.activity_log (organization_id, user_id, action, entity, entity_id, details)
  values (pay.organization_id, (select auth.uid()), 'admin.payment_rejected', 'payments', pay.id,
          jsonb_build_object('motif', pay.rejection_reason));
  return pay;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Notifications des prestataires de paiement (idempotence des webhooks)
-- -----------------------------------------------------------------------------

create table public.payment_events (
  id               uuid primary key default gen_random_uuid(),
  provider         text not null check (provider in ('manuel', 'agregateur')),
  event_id         text not null check (char_length(event_id) between 1 and 200),
  organization_id  uuid references public.organizations (id) on delete set null,
  payment_id       uuid references public.payments (id) on delete set null,
  payload          jsonb not null default '{}'::jsonb,
  received_at      timestamptz not null default now(),
  processed_at     timestamptz,
  unique (provider, event_id)
);

create index payment_events_payment_idx on public.payment_events (payment_id);

alter table public.payment_events enable row level security;
revoke all on public.payment_events from anon, authenticated;
grant select on public.payment_events to authenticated;
grant all on public.payment_events to service_role;

create policy payment_events_select_super_admin on public.payment_events
  for select to authenticated
  using (private.is_super_admin());

-- -----------------------------------------------------------------------------
-- 5. Rappels d'expiration déjà envoyés (une fois par échéance et par type)
-- -----------------------------------------------------------------------------

create table public.subscription_reminders (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  period_end       timestamptz not null,
  kind             text not null check (kind in ('j7', 'j1')),
  sent_at          timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  unique (organization_id, period_end, kind)
);

create trigger prevent_organization_change before update on public.subscription_reminders
  for each row execute function public.prevent_organization_change();

alter table public.subscription_reminders enable row level security;
revoke all on public.subscription_reminders from anon, authenticated;
grant select on public.subscription_reminders to authenticated;
grant all on public.subscription_reminders to service_role;

create policy subscription_reminders_select on public.subscription_reminders
  for select to authenticated
  using (private.has_org_role(organization_id, array['org_admin']) or private.is_super_admin());

-- Passe en « expiré » les abonnements échus (tâche planifiée, service_role).
create or replace function public.expire_subscriptions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.subscriptions
     set status = 'expire'
   where status in ('essai', 'actif')
     and current_period_end < now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Agrégats pour /admin (super-administrateur uniquement)
-- -----------------------------------------------------------------------------

-- Comptes : e-mail et dates de connexion (auth.users n'est pas lisible par l'API).
create or replace function public.admin_users()
returns table (
  id                  uuid,
  email               text,
  full_name           text,
  status              text,
  is_super_admin      boolean,
  created_at          timestamptz,
  email_confirmed_at  timestamptz,
  last_sign_in_at     timestamptz,
  last_seen_at        timestamptz,
  sign_in_count       integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  return query
    select p.id, u.email::text, p.full_name, p.status, p.is_super_admin, p.created_at,
           u.email_confirmed_at, u.last_sign_in_at, p.last_seen_at, p.sign_in_count
      from public.profiles p
      join auth.users u on u.id = p.id
     order by p.created_at desc;
end;
$$;

-- Stockage utilisé par organisation (tailles des fichiers, jamais leur contenu).
create or replace function public.admin_storage_usage()
returns table (organization_id uuid, bytes bigint, files bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  return query
    select public.org_id_from_path(o.name) as organization_id,
           coalesce(sum(coalesce((o.metadata ->> 'size')::bigint, 0)), 0)::bigint as bytes,
           count(*)::bigint as files
      from storage.objects o
     where o.bucket_id in ('datasets', 'reports', 'branding', 'invoices')
       and public.org_id_from_path(o.name) is not null
     group by 1;
end;
$$;

-- Coûts IA agrégés par organisation, fonctionnalité et mois.
create or replace function public.admin_ai_usage(from_ts timestamptz, to_ts timestamptz)
returns table (
  organization_id  uuid,
  feature          text,
  month            text,
  calls            bigint,
  tokens_in        bigint,
  tokens_out       bigint,
  cost_usd         numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  return query
    select a.organization_id, a.feature, to_char(a.created_at at time zone 'UTC', 'YYYY-MM'),
           count(*)::bigint, coalesce(sum(a.tokens_in), 0)::bigint, coalesce(sum(a.tokens_out), 0)::bigint,
           coalesce(sum(a.cost_usd), 0)::numeric
      from public.ai_usage a
     where a.created_at >= from_ts and a.created_at < to_ts
     group by 1, 2, 3;
end;
$$;

-- Utilisation détaillée par organisation et par utilisateur sur une période.
create or replace function public.admin_usage(from_ts timestamptz, to_ts timestamptz)
returns table (
  organization_id  uuid,
  user_id          uuid,
  imports          bigint,
  audits           bigint,
  corrections      bigint,
  reports          bigint,
  ai_questions     bigint,
  exports          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_super_admin() then
    raise exception 'Action réservée au super-administrateur.' using errcode = '42501';
  end if;
  return query
    with j as (
      select jb.organization_id, jb.created_by as user_id,
             count(*) filter (where jb.type in ('import', 'kobo_sync')) as imports,
             count(*) filter (where jb.type = 'audit') as audits,
             count(*) filter (where jb.type = 'transform') as corrections,
             count(*) filter (where jb.type = 'report') as reports
        from public.jobs jb
       where jb.created_at >= from_ts and jb.created_at < to_ts
       group by 1, 2
    ), ai as (
      select a.organization_id, a.user_id, count(*) as ai_questions
        from public.ai_usage a
       where a.created_at >= from_ts and a.created_at < to_ts
         and a.feature = 'assistant'
       group by 1, 2
    ), ex as (
      select l.organization_id, l.user_id, count(*) as exports
        from public.activity_log l
       where l.created_at >= from_ts and l.created_at < to_ts
         and l.action like '%export%'
       group by 1, 2
    ), keys as (
      select j.organization_id, j.user_id from j
      union select ai.organization_id, ai.user_id from ai
      union select ex.organization_id, ex.user_id from ex
    )
    select k.organization_id, k.user_id,
           coalesce(j.imports, 0)::bigint, coalesce(j.audits, 0)::bigint,
           coalesce(j.corrections, 0)::bigint, coalesce(j.reports, 0)::bigint,
           coalesce(ai.ai_questions, 0)::bigint, coalesce(ex.exports, 0)::bigint
      from keys k
      left join j on j.organization_id is not distinct from k.organization_id and j.user_id is not distinct from k.user_id
      left join ai on ai.organization_id is not distinct from k.organization_id and ai.user_id is not distinct from k.user_id
      left join ex on ex.organization_id is not distinct from k.organization_id and ex.user_id is not distinct from k.user_id
     where k.organization_id is not null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Bucket privé des factures
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('invoices', 'invoices', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Lecture : administrateurs de l'organisation et super-admin. Écriture : serveur seulement.
create policy invoices_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'invoices'
         and (private.has_org_role(public.org_id_from_path(name), array['org_admin'])
              or private.is_super_admin()));

-- -----------------------------------------------------------------------------
-- 8. Droits d'exécution
-- -----------------------------------------------------------------------------

revoke execute on function
  public.record_sign_in(),
  public.payments_enforce_amount(),
  public.confirm_payment(uuid),
  public.reject_payment(uuid, text),
  public.expire_subscriptions(),
  public.admin_users(),
  public.admin_storage_usage(),
  public.admin_ai_usage(timestamptz, timestamptz),
  public.admin_usage(timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.record_sign_in(),
  public.confirm_payment(uuid),
  public.reject_payment(uuid, text),
  public.admin_users(),
  public.admin_storage_usage(),
  public.admin_ai_usage(timestamptz, timestamptz),
  public.admin_usage(timestamptz, timestamptz)
to authenticated;

grant execute on function public.expire_subscriptions() to service_role;

-- ---------------------------------------------------------------------------
-- Migration 20261218003000_kobo_sync.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — Phase 6 · Connexion KoboToolbox
--
-- * kobo_connections : nom d'utilisateur Kobo (affichage) et date de dernière
--   utilisation. Le jeton chiffré (api_token_encrypted) reste invisible pour
--   tous les rôles clients : seul le moteur (service_role) le lit et le déchiffre.
-- * datasets : lien vers la connexion, le formulaire (uid Kobo), le groupe
--   répété éventuel, la recette rejouée automatiquement à chaque mise à jour
--   et la date de dernière synchronisation.
-- =============================================================================

alter table public.kobo_connections
  add column if not exists username      text check (char_length(username) <= 150),
  add column if not exists last_used_at  timestamptz;

-- Clés composites : garantissent que les liens restent dans la même organisation.
alter table public.kobo_connections
  add constraint kobo_connections_id_org_key unique (id, organization_id);
alter table public.recipes
  add constraint recipes_id_org_key unique (id, organization_id);

alter table public.datasets
  add column if not exists kobo_connection_id  uuid,
  add column if not exists kobo_asset_uid      text check (char_length(kobo_asset_uid) <= 100),
  add column if not exists kobo_repeat_group   text check (char_length(kobo_repeat_group) <= 500),
  add column if not exists kobo_recipe_id      uuid,
  add column if not exists kobo_synced_at      timestamptz;

alter table public.datasets
  add constraint datasets_kobo_connection_fk
    foreign key (kobo_connection_id, organization_id)
    references public.kobo_connections (id, organization_id)
    on delete set null (kobo_connection_id),
  add constraint datasets_kobo_recipe_fk
    foreign key (kobo_recipe_id, organization_id)
    references public.recipes (id, organization_id)
    on delete set null (kobo_recipe_id),
  add constraint datasets_kobo_source_check
    check (kobo_asset_uid is null or source = 'kobo');

-- Une seule table par (projet, formulaire, groupe répété).
create unique index if not exists datasets_kobo_table_key
  on public.datasets (project_id, kobo_asset_uid, coalesce(kobo_repeat_group, ''))
  where kobo_asset_uid is not null;
create index if not exists datasets_kobo_connection_idx
  on public.datasets (kobo_connection_id) where kobo_connection_id is not null;

-- Droits : la lecture par colonne exclut toujours le jeton chiffré.
-- (Les écritures sur kobo_connections restent réservées au serveur, service_role.)
revoke select on public.kobo_connections from authenticated;
grant select (id, organization_id, server_url, username, last_used_at, created_by, created_at, updated_at)
  on public.kobo_connections to authenticated;

-- ---------------------------------------------------------------------------
-- Migration 20261220000400_privacy.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Migration 20261221220001_lock_trigger_functions.sql
-- ---------------------------------------------------------------------------
-- Fonctions de déclencheur : jamais exécutables directement par un utilisateur.
-- (Selon les droits par défaut du projet Supabase, « authenticated » pouvait en hériter.)
revoke execute on function
  public.handle_new_user(),
  public.ensure_org_keeps_admin()
from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Migration 20261224100000_alerts_sheets_presentations.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Migration 20261225090000_workspace_features.sql
-- ---------------------------------------------------------------------------
-- =============================================================================
-- YomiReport — Outils, récits, tâches, sources, équipe (ajouts du 25/12/2026)
-- =============================================================================

-- 1. Outils ------------------------------------------------------------------
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('audit', 'assistant', 'rapport', 'regle', 'indicateur', 'role', 'outil'));

alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs add constraint jobs_type_check
  check (type in ('import', 'audit', 'transform', 'report', 'kobo_sync', 'mission', 'sheet_sync',
                  'alert_check', 'source_sync', 'automation_run'));

-- 2. Projets privés -----------------------------------------------------------
-- Un projet privé n'est visible que de son créateur, des membres ajoutés et des
-- administrateurs de l'organisation. Les politiques « restrictives » ci-dessous
-- s'ajoutent aux politiques existantes : elles ne donnent aucun droit nouveau.

alter table public.projects
  add column visibility text not null default 'equipe' check (visibility in ('equipe', 'prive'));

create table public.project_members (
  project_id       uuid not null,
  user_id          uuid not null,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade
);
create index project_members_user_idx on public.project_members (user_id);
create index project_members_org_idx  on public.project_members (organization_id);

create function private.is_project_member(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members m
                  where m.project_id = p and m.user_id = (select auth.uid()));
$$;

create function private.can_see_project(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects x
     where x.id = p
       and (x.visibility = 'equipe'
            or x.created_by = (select auth.uid())
            or private.is_project_member(x.id)
            or private.has_org_role(x.organization_id, array['org_admin'])
            or private.is_super_admin()));
$$;

-- Un élément introuvable n'est pas masqué ici : les autres politiques s'en chargent.
create function private.can_see_dataset(d uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_project(x.project_id) from public.datasets x where x.id = d), true);
$$;

create function private.can_see_version(v uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_dataset(x.dataset_id) from public.dataset_versions x where x.id = v), true);
$$;

create function private.can_see_audit(a uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_version(x.dataset_version_id) from public.audits x where x.id = a), true);
$$;

create function private.can_see_dashboard(d uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_project(x.project_id) from public.dashboards x where x.id = d), true);
$$;

create policy projects_private on public.projects as restrictive
  for all to authenticated
  using (visibility = 'equipe'
         or created_by = (select auth.uid())
         or private.is_project_member(id)
         or private.has_org_role(organization_id, array['org_admin'])
         or private.is_super_admin())
  with check (true);

-- 3. Récits de données ----------------------------------------------------------

create table public.stories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  title            text not null check (char_length(title) between 1 and 200),
  intro            text check (char_length(intro) <= 2000),
  chapters         jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(chapters) = 'array' and jsonb_array_length(chapters) <= 12),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

alter table public.share_links drop constraint share_links_target_type_check;
alter table public.share_links
  add constraint share_links_target_type_check check (target_type in ('dashboard', 'report', 'story')),
  add column embed        boolean not null default false,
  add column embed_sites  text[] not null default '{}' check (cardinality(embed_sites) <= 20),
  add column embed_theme  text not null default 'clair' check (embed_theme in ('clair', 'sombre'));

create function private.target_project(kind text, target uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select case kind
    when 'project'   then target
    when 'dashboard' then (select project_id from public.dashboards where id = target)
    when 'report'    then (select project_id from public.reports where id = target)
    when 'story'     then (select project_id from public.stories where id = target)
  end;
$$;

create function private.can_see_target(kind text, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.can_see_project(private.target_project(kind, target)), true);
$$;

-- Versions enregistrées d'un tableau de bord.
create table public.dashboard_versions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  dashboard_id     uuid not null,
  label            text not null check (char_length(label) between 1 and 200),
  snapshot         jsonb not null,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (dashboard_id, organization_id)
    references public.dashboards (id, organization_id) on delete cascade
);

-- 4. Connexions à d'autres sources --------------------------------------------------
-- Le secret est chiffré par le moteur ; il n'est jamais lisible par un utilisateur.

create table public.connections (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  kind              text not null check (kind in ('postgresql', 'mysql', 'sqlserver', 'airtable', 'hubspot', 'slack')),
  name              text not null check (char_length(name) between 1 and 120),
  config            jsonb not null default '{}'::jsonb,
  secret_encrypted  text not null,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, organization_id)
);

alter table public.datasets drop constraint datasets_source_check;
alter table public.datasets add constraint datasets_source_check
  check (source in ('upload', 'kobo', 'google_sheets', 'connection', 'public'));
alter table public.datasets
  add column connection_id  uuid,
  add column source_config  jsonb,
  add constraint datasets_connection_fk
    foreign key (connection_id, organization_id)
    references public.connections (id, organization_id) on delete set null (connection_id);

-- 5. Contexte métier et agents --------------------------------------------------------

create table public.context_entries (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid,
  kind             text not null check (kind in ('definition', 'regle', 'document')),
  title            text not null check (char_length(title) between 1 and 200),
  body             text not null check (char_length(body) between 1 and 20000),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.agents (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 100),
  description      text check (char_length(description) <= 500),
  instructions     text not null check (char_length(instructions) between 1 and 4000),
  checks           text[] not null default '{}' check (cardinality(checks) <= 10),
  starters         text[] not null default '{}' check (cardinality(starters) <= 8),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);

alter table public.missions
  add column agent_id uuid,
  add constraint missions_agent_fk foreign key (agent_id, organization_id)
    references public.agents (id, organization_id) on delete set null (agent_id);

-- 6. Automatisations : tâches programmées et flux de données ------------------------------

create table public.automations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  kind             text not null default 'tache' check (kind in ('tache', 'flux')),
  name             text not null check (char_length(name) between 1 and 200),
  frequency        text not null default 'manuel' check (frequency in ('manuel', 'jour', 'semaine', 'mois')),
  run_day          smallint check (run_day between 1 and 31),
  steps            jsonb not null
                     check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 12),
  active           boolean not null default true,
  last_run_at      timestamptz,
  last_status      text check (last_status in ('termine', 'echoue', 'partiel')),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  check (frequency <> 'semaine' or run_day between 1 and 7),
  check (frequency <> 'mois' or run_day is not null),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.automation_runs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  automation_id    uuid not null,
  trigger          text not null default 'manuel' check (trigger in ('manuel', 'programme')),
  status           text not null default 'en_attente'
                     check (status in ('en_attente', 'en_cours', 'termine', 'partiel', 'echoue')),
  log              jsonb not null default '[]'::jsonb,
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (automation_id, organization_id)
    references public.automations (id, organization_id) on delete cascade
);

-- 7. Équipe : commentaires, notifications, présence ------------------------------------------

create table public.comments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  target_type      text not null check (target_type in ('project', 'dashboard', 'report', 'story')),
  target_id        uuid not null,
  parent_id        uuid,
  author_id        uuid default auth.uid() references public.profiles (id) on delete set null,
  body             text not null check (char_length(body) between 1 and 4000),
  mentions         uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (parent_id, organization_id)
    references public.comments (id, organization_id) on delete cascade
);

create table public.notifications (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  user_id          uuid not null,
  project_id       uuid,
  kind             text not null check (kind in ('mention', 'reponse', 'alerte', 'automatisation', 'partage')),
  title            text not null check (char_length(title) <= 200),
  body             text check (char_length(body) <= 1000),
  href             text check (href like '/%' and href not like '//%' and char_length(href) <= 500),
  read_at          timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade,
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.project_presence (
  project_id       uuid not null,
  user_id          uuid not null default auth.uid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  seen_at          timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade
);

-- 8. Charte graphique ---------------------------------------------------------------------------

alter table public.organizations
  add column brand_palette text[] not null default '{}'
    check (cardinality(brand_palette) <= 8
           and array_to_string(brand_palette, ',') ~ '^(#[0-9A-Fa-f]{6}(,#[0-9A-Fa-f]{6})*)?$'),
  add column brand_footer text check (char_length(brand_footer) <= 200);
grant update (brand_palette, brand_footer) on public.organizations to authenticated;

-- 9. Index, déclencheurs, droits --------------------------------------------------------------------

create index stories_project_idx            on public.stories (project_id);
create index stories_org_idx                on public.stories (organization_id);
create index dashboard_versions_dash_idx    on public.dashboard_versions (dashboard_id, created_at desc);
create index dashboard_versions_org_idx     on public.dashboard_versions (organization_id);
create index connections_org_idx            on public.connections (organization_id);
create index datasets_connection_idx        on public.datasets (connection_id) where connection_id is not null;
create index context_entries_org_idx        on public.context_entries (organization_id, project_id);
create index agents_org_idx                 on public.agents (organization_id);
create index missions_agent_idx             on public.missions (agent_id) where agent_id is not null;
create index automations_project_idx        on public.automations (project_id);
create index automations_org_idx            on public.automations (organization_id);
create index automation_runs_auto_idx       on public.automation_runs (automation_id, created_at desc);
create index automation_runs_org_idx        on public.automation_runs (organization_id);
create index comments_target_idx            on public.comments (target_type, target_id, created_at);
create index comments_project_idx           on public.comments (project_id);
create index comments_org_idx               on public.comments (organization_id);
create index comments_parent_idx            on public.comments (parent_id) where parent_id is not null;
create index notifications_user_idx         on public.notifications (user_id, organization_id, created_at desc);
create index notifications_project_idx      on public.notifications (project_id);
create index project_presence_org_idx       on public.project_presence (organization_id);
create index project_presence_user_idx      on public.project_presence (user_id);

do $$
declare
  t text;
begin
  foreach t in array array['project_members', 'stories', 'dashboard_versions', 'connections', 'context_entries',
                           'agents', 'automations', 'automation_runs', 'comments', 'notifications', 'project_presence'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create trigger prevent_organization_change before update on public.%I
                    for each row execute function public.prevent_organization_change()', t);
  end loop;
  foreach t in array array['stories', 'connections', 'context_entries', 'agents', 'automations'] loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

-- Récits, contexte : lecture par les membres, écriture par analystes et administrateurs.
grant select, delete on public.stories, public.context_entries, public.agents, public.automations to authenticated;
grant insert (organization_id, project_id, title, intro, chapters), update (title, intro, chapters)
  on public.stories to authenticated;
grant insert (organization_id, project_id, kind, title, body), update (project_id, kind, title, body)
  on public.context_entries to authenticated;
grant insert (organization_id, name, description, instructions, checks, starters),
      update (name, description, instructions, checks, starters)
  on public.agents to authenticated;
-- L'état des exécutions est écrit uniquement par le serveur.
grant insert (organization_id, project_id, kind, name, frequency, run_day, steps, active),
      update (name, frequency, run_day, steps, active)
  on public.automations to authenticated;
grant select on public.automation_runs to authenticated;
grant select, delete on public.dashboard_versions to authenticated;
grant insert (organization_id, dashboard_id, label, snapshot) on public.dashboard_versions to authenticated;
grant select (id, organization_id, kind, name, config, created_by, created_at, updated_at)
  on public.connections to authenticated;
grant select, delete on public.project_members to authenticated;
grant insert (project_id, user_id, organization_id) on public.project_members to authenticated;

create policy stories_select on public.stories
  for select to authenticated using (private.is_member(organization_id));
create policy context_entries_select on public.context_entries
  for select to authenticated using (private.is_member(organization_id));
create policy project_members_select on public.project_members
  for select to authenticated using (private.is_member(organization_id));

do $$
declare
  t text;
begin
  foreach t in array array['stories', 'context_entries', 'project_members', 'agents', 'automations', 'dashboard_versions'] loop
    execute format($p$create policy %1$s_workers on public.%1$I for all to authenticated
      using (private.has_org_role(organization_id, array['org_admin', 'analyst']))
      with check (private.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
  foreach t in array array['automation_runs', 'connections'] loop
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (private.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
end;
$$;

-- Commentaires : tous les membres lisent et écrivent en leur nom.
grant select, delete on public.comments to authenticated;
grant insert (organization_id, project_id, target_type, target_id, parent_id, body, mentions), update (resolved_at)
  on public.comments to authenticated;
create policy comments_select on public.comments
  for select to authenticated using (private.is_member(organization_id));
create policy comments_insert on public.comments
  for insert to authenticated
  with check (private.is_member(organization_id) and author_id = (select auth.uid())
              and private.target_project(target_type, target_id) = project_id);
create policy comments_resolve on public.comments
  for update to authenticated
  using (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin', 'analyst']));
create policy comments_delete on public.comments
  for delete to authenticated
  using (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin']));

-- Notifications : chacun ne voit que les siennes ; elles sont créées par le serveur.
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_own on public.notifications
  for all to authenticated
  using (user_id = (select auth.uid()) and private.is_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_member(organization_id));

grant select, delete on public.project_presence to authenticated;
grant insert (project_id, organization_id, seen_at), update (project_id, organization_id, seen_at)
  on public.project_presence to authenticated;
create policy project_presence_select on public.project_presence
  for select to authenticated using (private.is_member(organization_id));
create policy project_presence_own on public.project_presence
  for all to authenticated
  using (user_id = (select auth.uid()) and private.is_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_member(organization_id));

-- 10. Projets privés : tout ce qui dépend d'un projet suit sa visibilité ---------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['datasets', 'custom_rules', 'recipes', 'indicators', 'dashboards', 'reports', 'missions',
                           'alerts', 'alert_events', 'stories', 'automations', 'automation_runs', 'comments',
                           'project_members', 'project_presence'] loop
    execute format('create policy %1$s_private on public.%1$I as restrictive for all to authenticated
                    using (private.can_see_project(project_id)) with check (private.can_see_project(project_id))', t);
  end loop;
end;
$$;
create policy context_entries_private on public.context_entries as restrictive for all to authenticated
  using (project_id is null or private.can_see_project(project_id))
  with check (project_id is null or private.can_see_project(project_id));
create policy notifications_private on public.notifications as restrictive for all to authenticated
  using (project_id is null or private.can_see_project(project_id));
create policy dataset_versions_private on public.dataset_versions as restrictive for all to authenticated
  using (private.can_see_dataset(dataset_id));
create policy transform_steps_private on public.transform_steps as restrictive for all to authenticated
  using (private.can_see_dataset(dataset_id));
create policy columns_private on public.columns as restrictive for all to authenticated
  using (private.can_see_version(dataset_version_id));
create policy audits_private on public.audits as restrictive for all to authenticated
  using (private.can_see_version(dataset_version_id));
create policy anomalies_private on public.anomalies as restrictive for all to authenticated
  using (private.can_see_audit(audit_id));
create policy dashboard_widgets_private on public.dashboard_widgets as restrictive for all to authenticated
  using (private.can_see_dashboard(dashboard_id));
create policy dashboard_versions_private on public.dashboard_versions as restrictive for all to authenticated
  using (private.can_see_dashboard(dashboard_id));
create policy share_links_private on public.share_links as restrictive for all to authenticated
  using (private.can_see_target(target_type, target_id));

-- Fichiers : organisation/<jeu de données ou rapport>/… suit la visibilité du projet.
create function private.can_see_file(bucket text, path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  part text := split_part(path, '/', 2);
begin
  if part !~ '^[0-9a-fA-F-]{36}$' then return true; end if;
  if bucket = 'datasets' then return private.can_see_dataset(part::uuid); end if;
  if bucket = 'reports' then return private.can_see_target('report', part::uuid); end if;
  return true;
exception when invalid_text_representation then return false;
end;
$$;
create policy private_projects_objects on storage.objects as restrictive
  for all to authenticated using (private.can_see_file(bucket_id, name));

-- 11. Historique d'un projet ----------------------------------------------------------------------------------
-- Le journal complet reste réservé aux administrateurs ; analystes et administrateurs
-- lisent ici ce qui concerne un projet qu'ils peuvent voir.

create function public.project_history(
  project uuid, since timestamptz default null, person uuid default null, max_rows integer default 200)
returns table (created_at timestamptz, user_id uuid, full_name text, action text, entity text, label text)
language sql stable security definer set search_path = '' as $$
  with p as (
    select x.id, x.organization_id from public.projects x
     where x.id = project
       and private.has_org_role(x.organization_id, array['org_admin', 'analyst'])
       and private.can_see_project(x.id)
  ), items as (
    select p.id, null::text as name from p
    union all select d.id, d.name from public.datasets d join p on d.project_id = p.id
    union all select d.id, d.name from public.dashboards d join p on d.project_id = p.id
    union all select r.id, r.name from public.reports r join p on r.project_id = p.id
    union all select i.id, i.name from public.indicators i join p on i.project_id = p.id
    union all select a.id, a.name from public.alerts a join p on a.project_id = p.id
    union all select s.id, s.title from public.stories s join p on s.project_id = p.id
    union all select a.id, a.name from public.automations a join p on a.project_id = p.id
  ), events as (
    select l.created_at, l.user_id, l.action, l.entity, i.name
      from public.activity_log l join p on l.organization_id = p.organization_id
      join items i on i.id = l.entity_id
    union all
    select v.created_at, v.created_by, 'dataset.version_created', 'dataset_versions',
           d.name || ' — version ' || v.version_number || coalesce(' : ' || v.note, '')
      from public.dataset_versions v join public.datasets d on d.id = v.dataset_id join p on d.project_id = p.id
  )
  select e.created_at, e.user_id, f.full_name, e.action, e.entity, e.name
    from events e left join public.profiles f on f.id = e.user_id
   where (since is null or e.created_at >= since) and (person is null or e.user_id = person)
   order by e.created_at desc
   limit least(greatest(max_rows, 1), 5000);
$$;

revoke execute on function public.project_history(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.project_history(uuid, timestamptz, uuid, integer) to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array['is_project_member(uuid)', 'can_see_project(uuid)', 'can_see_dataset(uuid)',
                           'can_see_version(uuid)', 'can_see_audit(uuid)', 'can_see_dashboard(uuid)',
                           'target_project(text, uuid)', 'can_see_target(text, uuid)', 'can_see_file(text, text)'] loop
    execute format('revoke execute on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated, service_role', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migration 20261226090000_connectors_agents.sql
-- ---------------------------------------------------------------------------
-- Connecteurs supplémentaires (identifiants fournis par le client) et agents enrichis.

alter table public.connections drop constraint connections_kind_check;
alter table public.connections add constraint connections_kind_check check (kind in (
  'postgresql', 'mysql', 'sqlserver', 'airtable', 'hubspot', 'slack',
  'google_analytics', 'search_console', 'google_ads', 'meta_ads', 'tableau', 'powerbi',
  'google_drive', 'dropbox', 'onedrive', 'sharepoint', 'bigquery', 'snowflake', 'databricks',
  'salesforce', 'stripe'));

-- Présentation des réponses d'un agent, et faits que l'agent doit connaître.
alter table public.agents
  add column business_context text check (char_length(business_context) <= 8000),
  add column depth  text not null default 'equilibree' check (depth in ('concise', 'equilibree', 'detaillee')),
  add column focus  text not null default 'equilibre' check (focus in ('equilibre', 'graphiques', 'chiffres', 'conseils'));

-- Un document ou une définition peut être réservé à un agent.
alter table public.context_entries
  add column agent_id uuid,
  add constraint context_entries_agent_fk foreign key (agent_id, organization_id)
    references public.agents (id, organization_id) on delete cascade;
create index context_entries_agent_idx on public.context_entries (agent_id, organization_id);

grant insert (business_context, depth, focus), update (business_context, depth, focus) on public.agents to authenticated;
grant insert (agent_id), update (agent_id) on public.context_entries to authenticated;

-- Historique des migrations (compatible avec « supabase db push » ensuite)
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261216230000', 'foundation'),
  ('20261216230100', 'tables'),
  ('20261216230200', 'security_functions'),
  ('20261216230300', 'rls_policies'),
  ('20261216230400', 'storage'),
  ('20261216230500', 'plans'),
  ('20261216230600', 'private_helpers'),
  ('20261217000100', 'invitations_members'),
  ('20261217000200', 'jobs_queue'),
  ('20261218000100', 'anomalies_details'),
  ('20261218000200', 'billing_admin'),
  ('20261218003000', 'kobo_sync'),
  ('20261220000400', 'privacy'),
  ('20261221220001', 'lock_trigger_functions'),
  ('20261224100000', 'alerts_sheets_presentations'),
  ('20261225090000', 'workspace_features'),
  ('20261226090000', 'connectors_agents')
on conflict (version) do nothing;

commit;

select 'YomiReport installé : ' || count(*) || ' tables' as resultat
  from information_schema.tables where table_schema = 'public';
