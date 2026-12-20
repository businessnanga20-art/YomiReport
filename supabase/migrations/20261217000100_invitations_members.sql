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
