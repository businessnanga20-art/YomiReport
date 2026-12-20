-- =============================================================================
-- Reproduction minimale de l'environnement Supabase pour tester les migrations
-- en local (PGlite) : rôles, schéma auth, schéma storage, droits par défaut.
-- Utilisé UNIQUEMENT par supabase/tests/run-local.mjs — jamais sur Supabase.
-- =============================================================================

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema if not exists extensions;
create schema auth;
create schema storage;

grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;

-- Comme sur Supabase : les nouvelles tables de public sont ouvertes par défaut
-- à anon/authenticated. Les migrations DOIVENT donc tout révoquer explicitement.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create table auth.users (
  instance_id             uuid,
  id                      uuid primary key,
  aud                     text,
  role                    text,
  email                   text,
  encrypted_password      text,
  email_confirmed_at      timestamptz,
  raw_app_meta_data       jsonb,
  raw_user_meta_data      jsonb,
  confirmation_token      text,
  recovery_token          text,
  email_change_token_new  text,
  email_change            text,
  last_sign_in_at         timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz
);

create table auth.identities (
  id               uuid primary key,
  user_id          uuid references auth.users (id) on delete cascade,
  provider_id      text not null,
  provider         text not null,
  identity_data    jsonb,
  last_sign_in_at  timestamptz,
  created_at       timestamptz,
  updated_at       timestamptz,
  unique (provider_id, provider)
);

-- pgcrypto simulé (le seed hache les mots de passe avec extensions.crypt).
create function extensions.gen_salt(text) returns text language sql as $$ select '$2a$10$stub' $$;
create function extensions.crypt(text, text) returns text language sql as $$ select $2 || md5($1) $$;

-- Même définition que Supabase.
create function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table storage.buckets (
  id                  text primary key,
  name                text not null,
  public              boolean default false,
  file_size_limit     bigint,
  allowed_mime_types  text[]
);

create table storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets (id),
  name       text,
  owner      uuid,
  metadata   jsonb,
  created_at timestamptz default now()
);
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
