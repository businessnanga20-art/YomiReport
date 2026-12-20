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
