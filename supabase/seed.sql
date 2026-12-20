-- =============================================================================
-- YomiReport — Données de démonstration (DÉVELOPPEMENT UNIQUEMENT)
--
-- Ne jamais exécuter sur la base de production.
--
-- Comptes créés (adresses en .test, non routables) :
--   superadmin@yomireport.test   super-administrateur de la plateforme
--   admin@demo.yomireport.test   org_admin  — « Distribution Démo SARL »
--   analyste@demo.yomireport.test analyst
--   lecteur@demo.yomireport.test viewer
--
-- Le mot de passe n'est PAS écrit dans ce fichier. Définissez-le avant l'exécution :
--   set yomi.seed_password = '<mot de passe fort>';
-- Il est conservé localement dans supabase/.seed-credentials.local (ignoré par Git).
-- =============================================================================

do $$
declare
  pwd text := current_setting('yomi.seed_password', true);
  org uuid := '0d000000-0000-4000-8000-000000000001';
  users jsonb := '[
    {"id": "5a000000-0000-4000-8000-000000000001", "email": "superadmin@yomireport.test",    "name": "Super-administrateur"},
    {"id": "5a000000-0000-4000-8000-000000000002", "email": "admin@demo.yomireport.test",    "name": "Aminata Diallo"},
    {"id": "5a000000-0000-4000-8000-000000000003", "email": "analyste@demo.yomireport.test", "name": "Ibrahima Sow"},
    {"id": "5a000000-0000-4000-8000-000000000004", "email": "lecteur@demo.yomireport.test",  "name": "Fatoumata Camara"}
  ]';
  u jsonb;
begin
  if pwd is null or char_length(pwd) < 12 then
    raise exception 'Définissez yomi.seed_password (12 caractères minimum) avant d''exécuter le seed.';
  end if;

  for u in select * from jsonb_array_elements(users) loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values (
      '00000000-0000-0000-0000-000000000000', (u ->> 'id')::uuid, 'authenticated', 'authenticated',
      u ->> 'email', extensions.crypt(pwd, extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}'::jsonb,
      jsonb_build_object('full_name', u ->> 'name'), now(), now(), '', '', '', '')
    on conflict (id) do nothing;

    insert into auth.identities (
      id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), (u ->> 'id')::uuid, u ->> 'id', 'email',
      jsonb_build_object('sub', u ->> 'id', 'email', u ->> 'email', 'email_verified', true),
      now(), now(), now())
    on conflict do nothing;
  end loop;

  update public.profiles set is_super_admin = true
   where id = '5a000000-0000-4000-8000-000000000001';

  insert into public.organizations (id, name, slug, country, default_currency)
  values (org, 'Distribution Démo SARL', 'distribution-demo', 'GN', 'GNF')
  on conflict (id) do nothing;

  insert into public.memberships (user_id, organization_id, role) values
    ('5a000000-0000-4000-8000-000000000002', org, 'org_admin'),
    ('5a000000-0000-4000-8000-000000000003', org, 'analyst'),
    ('5a000000-0000-4000-8000-000000000004', org, 'viewer')
  on conflict (user_id, organization_id) do nothing;

  insert into public.subscriptions (organization_id, plan_code, status, current_period_end)
  -- Organisation de démonstration : formule Équipe active (toutes les fonctions visibles).
  values (org, 'equipe', 'actif', now() + interval '1 year')
  on conflict (organization_id) do nothing;

  insert into public.projects (organization_id, name, description, domain, created_by)
  select org, 'Ventes 2026', 'Suivi des ventes mensuelles par région et par produit.', 'ventes',
         '5a000000-0000-4000-8000-000000000002'
  where not exists (select 1 from public.projects where organization_id = org and name = 'Ventes 2026');
end;
$$;
