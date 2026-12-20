-- Détails des anomalies produits par le moteur d'audit (phase 4).
alter table public.anomalies
  add column if not exists title        text,
  add column if not exists row_indices  integer[] not null default '{}',
  add column if not exists safe         boolean not null default false,
  add column if not exists details      jsonb not null default '{}'::jsonb;

create index if not exists anomalies_audit_idx on public.anomalies (audit_id, severity);
create index if not exists audits_version_idx on public.audits (dataset_version_id, created_at desc);
create index if not exists transform_steps_dataset_idx on public.transform_steps (dataset_id, applied_at desc);
