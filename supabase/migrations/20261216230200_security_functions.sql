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
