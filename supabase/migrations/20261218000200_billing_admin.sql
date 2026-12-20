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
