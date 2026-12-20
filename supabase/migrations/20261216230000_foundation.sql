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
