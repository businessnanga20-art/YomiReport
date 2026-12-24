-- =============================================================================
-- YomiReport — Tests d'isolation entre organisations et de droits par rôle
--
-- Usage : exécuter ce fichier puis  select * from pg_temp.run_security_tests();
-- Tout se passe dans une sous-transaction annulée à la fin : la base n'est
-- jamais modifiée. Fonctionne en local (PGlite) et sur Supabase.
--
-- Acteurs : A = « Organisation A », B = « Organisation B »
--   a_admin (org_admin A), a_analyst (analyst A), a_viewer (viewer A),
--   a_suspended (analyst A, compte suspendu), b_admin (org_admin B),
--   super (super-administrateur), stranger (aucune organisation), anon.
-- =============================================================================

create or replace function pg_temp.run_security_tests()
returns table (ok boolean, test text, detail text)
language plpgsql
as $fn$
declare
  r_ok      boolean[] := '{}';
  r_name    text[]    := '{}';
  r_detail  text[]    := '{}';
  t_ok      boolean;
  t_name    text;
  t_detail  text;
  n         bigint;
  k         bigint;
  v         text;
  t         text;
  new_org   uuid;

  org_a uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  org_b uuid := 'bbbbbbbb-0000-4000-8000-000000000001';

  u_a_admin     uuid := 'aaaaaaaa-1111-4000-8000-000000000001';
  u_a_analyst   uuid := 'aaaaaaaa-1111-4000-8000-000000000002';
  u_a_viewer    uuid := 'aaaaaaaa-1111-4000-8000-000000000003';
  u_a_suspended uuid := 'aaaaaaaa-1111-4000-8000-000000000004';
  u_b_admin     uuid := 'bbbbbbbb-1111-4000-8000-000000000001';
  u_super       uuid := 'cccccccc-1111-4000-8000-000000000001';
  u_stranger    uuid := 'dddddddd-1111-4000-8000-000000000001';

  p_a  uuid := 'aaaaaaaa-2222-4000-8000-000000000001';
  p_b  uuid := 'bbbbbbbb-2222-4000-8000-000000000001';
  ind_b uuid := 'bbbbbbbb-3333-4000-8000-000000000001';
  pay_a uuid;
  pay_c uuid;
  inv   text;

  org_tables text[] := array[
    'memberships', 'invitations', 'projects', 'datasets', 'dataset_versions', 'columns',
    'audits', 'anomalies', 'custom_rules', 'recipes', 'transform_steps', 'indicators', 'alerts', 'alert_events',
    'dashboards', 'dashboard_widgets', 'reports', 'share_links', 'missions',
    'kobo_connections', 'jobs', 'usage_counters', 'subscriptions', 'payments',
    'activity_log', 'ai_usage', 'payment_events', 'subscription_reminders',
    'project_members', 'stories', 'dashboard_versions', 'connections', 'context_entries', 'agents',
    'automations', 'automation_runs', 'comments', 'notifications', 'project_presence'];
begin
  begin -- ---------------------------------------------------------------------
        -- Bloc annulé à la fin (exception volontaire « yomi_rollback »)
        -- ---------------------------------------------------------------------

    -- ===== Préparation (en tant que propriétaire, RLS contourné) ============
    insert into auth.users (id, email) values
      (u_a_admin, 'a.admin@test.test'), (u_a_analyst, 'a.analyst@test.test'),
      (u_a_viewer, 'a.viewer@test.test'), (u_a_suspended, 'a.suspendu@test.test'),
      (u_b_admin, 'b.admin@test.test'), (u_super, 'super@test.test'),
      (u_stranger, 'inconnu@test.test');

    update public.profiles set is_super_admin = true where id = u_super;
    update public.profiles set status = 'suspendu' where id = u_a_suspended;

    insert into public.organizations (id, name, slug) values
      (org_a, 'Organisation A', 'test-org-a'), (org_b, 'Organisation B', 'test-org-b');

    insert into public.memberships (user_id, organization_id, role) values
      (u_a_admin, org_a, 'org_admin'), (u_a_analyst, org_a, 'analyst'),
      (u_a_viewer, org_a, 'viewer'), (u_a_suspended, org_a, 'analyst'),
      (u_b_admin, org_b, 'org_admin');

    -- Prix de la formule Pro (le montant d'un paiement déclaré en dépend).
    update public.plans set price_monthly = 150000, price_quarterly = 400000, price_yearly = 1500000
     where code = 'pro';

    -- Une ligne dans chaque table métier, pour chaque organisation.
    for i in 1..2 loop
      declare
        o   uuid := case i when 1 then org_a else org_b end;
        p   uuid := case i when 1 then p_a else p_b end;
        adm uuid := case i when 1 then u_a_admin else u_b_admin end;
        ds  uuid := gen_random_uuid();
        dv  uuid := gen_random_uuid();
        au  uuid := gen_random_uuid();
        db  uuid := gen_random_uuid();
        ind uuid := case i when 1 then gen_random_uuid() else ind_b end;
        al  uuid := gen_random_uuid();
      begin
        insert into public.projects (id, organization_id, name, created_by) values (p, o, 'Projet', adm);
        insert into public.datasets (id, organization_id, project_id, name, created_by)
          values (ds, o, p, 'ventes.xlsx', adm);
        insert into public.dataset_versions (id, organization_id, dataset_id, version_number, storage_path)
          values (dv, o, ds, 1, o::text || '/' || ds::text || '/v1.parquet');
        insert into public.columns (organization_id, dataset_version_id, name, position, profile)
          values (o, dv, 'telephone', 0, '{"exemples": ["620 00 00 00"]}');
        insert into public.audits (id, organization_id, dataset_version_id, status)
          values (au, o, dv, 'termine');
        insert into public.anomalies (organization_id, audit_id, code, family, severity, examples)
          values (o, au, 'FMT-01', 'FMT', 'importante', '["620 00 00 00"]');
        insert into public.custom_rules (organization_id, project_id, name, definition)
          values (o, p, 'Âge', '{}');
        insert into public.recipes (organization_id, project_id, name) values (o, p, 'Recette');
        insert into public.transform_steps (organization_id, dataset_id, from_version_id, operation, applied_by)
          values (o, ds, dv, 'trim', adm);
        insert into public.indicators (id, organization_id, project_id, name, definition)
          values (ind, o, p, 'CA', '{}');
        insert into public.alerts (id, organization_id, project_id, indicator_id, name, condition, threshold)
          values (al, o, p, ind, 'CA trop bas', 'below', 100);
        insert into public.alert_events (organization_id, project_id, alert_id, message)
          values (o, p, al, 'CA sous le seuil');
        insert into public.dashboards (id, organization_id, project_id, name) values (db, o, p, 'Tableau');
        insert into public.dashboard_widgets (organization_id, dashboard_id, type) values (o, db, 'kpi');
        insert into public.reports (organization_id, project_id, name, type) values (o, p, 'Rapport', 'pdf');
        insert into public.share_links (organization_id, target_type, target_id) values (o, 'dashboard', db);
        insert into public.missions (organization_id, project_id, user_id, question)
          values (o, p, adm, 'Quel est le CA ?');
        insert into public.kobo_connections (organization_id, server_url, api_token_encrypted)
          values (o, 'https://kf.kobotoolbox.org', 'chiffre:secret');
        insert into public.jobs (organization_id, type) values (o, 'audit');
        insert into public.usage_counters (organization_id, period) values (o, '2026-12');
        insert into public.subscriptions (organization_id, plan_code, current_period_end)
          values (o, 'gratuit', now() + interval '14 days');
        insert into public.payments (organization_id, plan_code, period_months, amount, provider_reference)
          values (o, 'pro', 1, 150000, 'TEST-' || i);
        insert into public.activity_log (organization_id, user_id, action) values (o, adm, 'test.fixture');
        insert into public.ai_usage (organization_id, feature, model) values (o, 'audit', 'modele-test');
        insert into public.invitations (organization_id, email, role) values (o, 'invite' || i || '@test.test', 'viewer');
        insert into public.payment_events (provider, event_id, organization_id) values ('agregateur', 'EVT-' || i, o);
        insert into public.subscription_reminders (organization_id, period_end, kind) values (o, now() + interval '7 days', 'j7');
        insert into public.project_members (project_id, user_id, organization_id) values (p, adm, o);
        insert into public.stories (organization_id, project_id, title) values (o, p, 'Récit');
        insert into public.dashboard_versions (organization_id, dashboard_id, label, snapshot) values (o, db, 'V1', '{}');
        insert into public.connections (organization_id, kind, name, secret_encrypted) values (o, 'postgresql', 'Base', 'v1:secret');
        insert into public.context_entries (organization_id, project_id, kind, title, body) values (o, p, 'definition', 'CA', 'Total des ventes');
        insert into public.agents (organization_id, name, instructions) values (o, 'Agent ventes', 'Analyse les ventes');
        insert into public.automations (organization_id, project_id, name, steps) values (o, p, 'Suivi', '[{"type": "alertes"}]');
        insert into public.automation_runs (organization_id, project_id, automation_id)
          select o, p, a.id from public.automations a where a.organization_id = o;
        insert into public.comments (organization_id, project_id, target_type, target_id, author_id, body)
          values (o, p, 'dashboard', db, adm, 'À vérifier');
        insert into public.notifications (organization_id, user_id, project_id, kind, title) values (o, adm, p, 'mention', 'Mention');
        insert into public.project_presence (project_id, user_id, organization_id) values (p, adm, o);
        insert into storage.objects (bucket_id, name) values ('datasets', o::text || '/' || ds::text || '/v1.parquet');
        insert into storage.objects (bucket_id, name) values
          ('datasets', o::text || '/brut.xlsx'), ('reports', o::text || '/rapport.pdf'),
          ('invoices', o::text || '/facture.pdf');
      end;
    end loop;

    select count(*) into n from storage.buckets where id = 'reports' and not public
       and 'application/vnd.openxmlformats-officedocument.presentationml.presentation' = any (allowed_mime_types)
       and 'application/pdf' = any (allowed_mime_types);
    t_name := 'Storage : les rapports PDF et PowerPoint sont acceptés, dans un espace privé'; t_ok := n = 1; t_detail := n || ' espace(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 1. Isolation : B ne voit RIEN de A, dans aucune table ===========
    perform set_config('request.jwt.claims', json_build_object('sub', u_b_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    foreach t in array org_tables loop
      execute format('select count(*) from public.%I where organization_id = $1', t) into n using org_a;
      t_name := format('Isolation : org_admin B ne voit aucune ligne de A dans « %s »', t);
      t_ok := n = 0; t_detail := n || ' ligne(s) visible(s)';
      r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;
    end loop;

    select count(*) into n from public.organizations where id = org_a;
    t_name := 'Isolation : B ne voit pas l''organisation A'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.profiles where id = u_a_admin;
    t_name := 'Isolation : B ne voit pas les profils de A'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.projects set name = 'piraté' where id = p_a;
    get diagnostics n = row_count;
    t_name := 'Isolation : B ne peut pas modifier un projet de A'; t_ok := n = 0; t_detail := n || ' ligne(s) modifiée(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    delete from public.projects where id = p_a;
    get diagnostics n = row_count;
    t_name := 'Isolation : B ne peut pas supprimer un projet de A'; t_ok := n = 0; t_detail := n || ' ligne(s) supprimée(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.alerts set active = false where organization_id = org_a;
    get diagnostics n = row_count;
    t_name := 'Isolation : B ne peut pas modifier une alerte de A'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    delete from public.alerts where organization_id = org_a;
    get diagnostics n = row_count;
    t_name := 'Isolation : B ne peut pas supprimer une alerte de A'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.projects (organization_id, name) values (org_a, 'intrus');
      t_ok := false; t_detail := 'insertion acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Isolation : B ne peut pas créer de projet dans A';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from storage.objects where name like org_a::text || '/%';
    t_name := 'Storage : B ne voit aucun fichier de A'; t_ok := n = 0; t_detail := n || ' fichier(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into storage.objects (bucket_id, name) values ('datasets', org_a::text || '/depot-pirate.csv');
      t_ok := false; t_detail := 'dépôt accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Storage : B ne peut pas déposer de fichier dans le dossier de A';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 2. Utilisateur sans organisation : ne voit rien =================
    perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
    n := 0;
    foreach t in array org_tables loop
      execute format('select count(*) from public.%I', t) into v;
      n := n + v::bigint;
    end loop;
    select n + count(*) into n from public.organizations;
    t_name := 'Isolation : un compte sans organisation ne voit aucune donnée';
    t_ok := n = 0; t_detail := n || ' ligne(s) visible(s) au total';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 3. org_admin A ===================================================
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_admin, 'role', 'authenticated')::text, true);

    select count(*) into n from public.organizations;
    t_name := 'org_admin A voit exactement son organisation'; t_ok := n = 1; t_detail := n || ' organisation(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.profiles set is_super_admin = true where id = u_a_admin;
      t_ok := false; t_detail := 'modification acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Élévation : impossible de se déclarer super-administrateur';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.organizations set status = 'actif' where id = org_a;
      t_ok := false; t_detail := 'modification acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'org_admin ne peut pas modifier le statut de son organisation (réservé super-admin)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.organizations set brand_color = '#4338CA' where id = org_a;
    get diagnostics n = row_count;
    t_name := 'org_admin peut modifier la charte de son organisation'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      delete from public.memberships where user_id = u_a_admin and organization_id = org_a;
      t_ok := false; t_detail := 'suppression acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Le dernier administrateur ne peut pas quitter son organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      select api_token_encrypted into v from public.kobo_connections limit 1;
      t_ok := false; t_detail := 'jeton lisible';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Le jeton KoboToolbox chiffré n''est jamais lisible par un utilisateur';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    insert into public.invitations (organization_id, email, role) values (org_a, 'nouvel.analyste@test.test', 'analyst');
    t_name := 'org_admin peut inviter un membre'; t_ok := true; t_detail := 'invitation créée';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    insert into public.payments (organization_id, plan_code, period_months, amount, provider_reference, phone)
      values (org_a, 'pro', 3, 400000, 'OM-TEST-001', '+224620000000')
      returning id into pay_a;
    t_name := 'org_admin peut déclarer un paiement Orange Money'; t_ok := pay_a is not null; t_detail := 'paiement en attente';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.payments (organization_id, plan_code, period_months, amount, status)
        values (org_a, 'pro', 1, 1, 'confirme');
      t_ok := false; t_detail := 'paiement confirmé par le client';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Un client ne peut pas déclarer un paiement directement « confirmé »';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.payments set status = 'confirme' where id = pay_a;
    get diagnostics n = row_count;
    t_name := 'Un client ne peut pas valider son propre paiement'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.activity_log where organization_id = org_a;
    t_name := 'org_admin consulte le journal d''activité de son organisation'; t_ok := n >= 1; t_detail := n || ' entrée(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.ai_usage;
    t_name := 'org_admin ne voit pas les coûts IA de la plateforme'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 4. analyst A =====================================================
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);

    insert into public.projects (organization_id, name) values (org_a, 'Projet analyste');
    t_name := 'analyst peut créer un projet dans son organisation'; t_ok := true; t_detail := 'projet créé';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.projects (organization_id, name) values (org_b, 'intrus');
      t_ok := false; t_detail := 'insertion acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'analyst ne peut pas créer de projet dans une autre organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.datasets (organization_id, project_id, name) values (org_a, p_b, 'mélange');
      t_ok := false; t_detail := 'rattachement accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Impossible de rattacher un jeu de données de A à un projet de B (clé composite)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.projects set organization_id = org_b where id = p_a;
      t_ok := false; t_detail := 'déplacement accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Impossible de déplacer un projet vers une autre organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.memberships set role = 'org_admin' where user_id = u_a_analyst;
    get diagnostics n = row_count;
    t_name := 'Élévation : un analyst ne peut pas se promouvoir administrateur'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    delete from public.projects where id = p_a;
    get diagnostics n = row_count;
    t_name := 'analyst ne peut pas supprimer un projet (réservé org_admin)'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- Alertes : l'analyste gère les règles, jamais les résultats
    insert into public.alerts (organization_id, project_id, indicator_id, name, condition, threshold)
      select organization_id, project_id, id, 'Alerte analyste', 'below', 10 from public.indicators limit 1;
    get diagnostics n = row_count;
    t_name := 'analyst peut créer une alerte'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.alerts set state = 'declenchee';
      t_ok := false; t_detail := 'accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Un utilisateur ne peut pas écrire l''état d''une alerte (réservé au serveur)'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.alert_events (organization_id, project_id, alert_id, message)
        select organization_id, project_id, id, 'faux' from public.alerts limit 1;
      t_ok := false; t_detail := 'accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Un utilisateur ne peut pas inventer un déclenchement d''alerte'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.alert_events set message = 'faux';
      t_ok := false; t_detail := 'accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Un utilisateur ne peut pas réécrire le message d''un déclenchement'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.alert_events set read_at = now();
    get diagnostics n = row_count;
    t_name := 'analyst peut marquer les déclenchements de son organisation comme lus'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.alerts (organization_id, project_id, indicator_id, name, condition, threshold)
        values (org_a, p_a, ind_b, 'mélange', 'below', 1);
      t_ok := false; t_detail := 'accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Impossible de rattacher une alerte de A à un indicateur de B (clé composite)'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.invitations;
    t_name := 'analyst ne voit pas les invitations'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.datasets;
    t_name := 'analyst voit les jeux de données de son organisation'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      delete from public.transform_steps;
      t_ok := false; t_detail := 'suppression acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'L''historique des corrections ne peut pas être effacé';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.activity_log (organization_id, action) values (org_a, 'faux.evenement');
      t_ok := false; t_detail := 'écriture directe acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Le journal d''activité ne s''écrit pas directement';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform public.log_activity(org_a, 'project.viewed', 'projects', p_a);
    t_name := 'log_activity enregistre une action dans sa propre organisation'; t_ok := true; t_detail := 'ok';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform public.log_activity(org_b, 'faux.evenement');
      t_ok := false; t_detail := 'écriture acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'log_activity refuse d''écrire dans une autre organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.jobs (organization_id, type) values (org_a, 'audit');
      t_ok := false; t_detail := 'insertion acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Les traitements ne sont créés que par le serveur';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.payments (organization_id, plan_code, period_months, amount) values (org_a, 'pro', 1, 150000);
      t_ok := false; t_detail := 'déclaration acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'analyst ne peut pas déclarer de paiement (réservé org_admin)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    insert into storage.objects (bucket_id, name) values ('datasets', org_a::text || '/nouveau.csv');
    t_name := 'Storage : analyst dépose un fichier dans le dossier de son organisation'; t_ok := true; t_detail := 'ok';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 5. viewer A : lecture seule ======================================
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_viewer, 'role', 'authenticated')::text, true);

    select (select count(*) from public.projects) + (select count(*) from public.dashboards)
         + (select count(*) from public.reports) + (select count(*) from public.indicators) into n;
    t_name := 'viewer consulte projets, indicateurs, tableaux de bord et rapports'; t_ok := n >= 4; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select (select count(*) from public.datasets) + (select count(*) from public.columns)
         + (select count(*) from public.anomalies) + (select count(*) from public.missions)
         + (select count(*) from public.jobs) + (select count(*) from public.recipes) into n;
    t_name := 'viewer ne voit pas les données de travail (jeux, colonnes, anomalies, missions…)'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.alerts;
    t_name := 'viewer consulte les alertes de son organisation'; t_ok := n >= 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.alerts (organization_id, project_id, indicator_id, name, condition, threshold)
        select organization_id, project_id, id, 'viewer', 'below', 1 from public.indicators limit 1;
      t_ok := false; t_detail := 'accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'viewer ne peut pas créer d''alerte'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.alert_events set read_at = null;
    get diagnostics n = row_count;
    t_name := 'viewer ne peut pas marquer les déclenchements'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.projects (organization_id, name) values (org_a, 'viewer');
      t_ok := false; t_detail := 'insertion acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'viewer ne peut rien créer';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    n := 0;
    foreach t in array array['projects', 'indicators', 'dashboards', 'dashboard_widgets', 'reports'] loop
      execute format('update public.%I set updated_at = now()', t);
      get diagnostics v = row_count; n := n + v::bigint;
      execute format('delete from public.%I', t);
      get diagnostics v = row_count; n := n + v::bigint;
    end loop;
    t_name := 'viewer ne peut rien modifier ni supprimer'; t_ok := n = 0; t_detail := n || ' ligne(s) touchée(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from storage.objects where bucket_id = 'reports';
    t_name := 'Storage : viewer télécharge les rapports'; t_ok := n = 1; t_detail := n || ' fichier(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from storage.objects where bucket_id = 'datasets';
    t_name := 'Storage : viewer n''accède pas aux fichiers de données'; t_ok := n = 0; t_detail := n || ' fichier(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 6. Compte suspendu ===============================================
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_suspended, 'role', 'authenticated')::text, true);
    select (select count(*) from public.projects) + (select count(*) from public.organizations) into n;
    t_name := 'Un compte suspendu perd immédiatement tout accès'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 7. Super-administrateur : métadonnées seulement ==================
    perform set_config('request.jwt.claims', json_build_object('sub', u_super, 'role', 'authenticated')::text, true);

    select count(*) into n from public.organizations where id in (org_a, org_b);
    t_name := 'super-admin voit toutes les organisations'; t_ok := n = 2; t_detail := n || ' organisation(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.datasets where organization_id in (org_a, org_b);
    t_name := 'super-admin voit les métadonnées des jeux de données'; t_ok := n = 2; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select (select count(*) from public.columns) + (select count(*) from public.anomalies)
         + (select count(*) from public.missions) + (select count(*) from public.recipes)
         + (select count(*) from public.audits) + (select count(*) from public.custom_rules) into n;
    t_name := 'super-admin ne voit jamais le contenu (colonnes, anomalies, missions, recettes…)'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from storage.objects where bucket_id = 'datasets';
    t_name := 'Storage : super-admin n''accède pas aux fichiers des clients'; t_ok := n = 0; t_detail := n || ' fichier(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.payments set status = 'confirme', validated_by = u_super, validated_at = now() where id = pay_a;
    get diagnostics n = row_count;
    t_name := 'super-admin valide un paiement déclaré'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.ai_usage where organization_id in (org_a, org_b);
    t_name := 'super-admin consulte les coûts IA'; t_ok := n = 2; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 8. Visiteur anonyme ==============================================
    perform set_config('request.jwt.claims', '', true);
    set local role anon;

    select count(*) into n from public.plans;
    t_name := 'Visiteur anonyme : voit les formules (page tarifs)'; t_ok := n >= 3; t_detail := n || ' formule(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      select count(*) into n from public.organizations;
      t_ok := false; t_detail := n || ' ligne(s) lisible(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Visiteur anonyme : aucun accès aux organisations';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      select count(*) into n from public.projects;
      t_ok := false; t_detail := n || ' ligne(s) lisible(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Visiteur anonyme : aucun accès aux projets';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform public.create_organization('Organisation anonyme');
      t_ok := false; t_detail := 'création acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Visiteur anonyme : ne peut pas créer d''organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 9. Inscription : création d'organisation =========================
    perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
    set local role authenticated;

    begin
      insert into public.organizations (name, slug) values ('Directe', 'directe');
      t_ok := false; t_detail := 'insertion directe acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Une organisation ne se crée pas par insertion directe';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    new_org := public.create_organization('Coopérative Démo de Kankan');
    select count(*) into n
      from public.organizations o
      join public.memberships m on m.organization_id = o.id and m.user_id = u_stranger and m.role = 'org_admin'
      join public.subscriptions s on s.organization_id = o.id and s.status = 'essai' and s.plan_code = 'gratuit'
     where o.id = new_org and o.slug like 'cooperative-demo-de-kankan-%';
    t_name := 'create_organization : organisation + administrateur + essai Gratuit de 14 jours';
    t_ok := n = 1; t_detail := (select slug from public.organizations where id = new_org);
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    reset role;

    -- ===== 10. Fonctions de contrôle hors de l'API publique ==================
    select count(*) into n
      from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
     where ns.nspname = 'public'
       and p.proname in ('is_super_admin', 'is_member', 'has_org_role', 'shares_organization_with');
    t_name := 'Les fonctions de contrôle RLS ne sont pas exposées dans le schéma public';
    t_ok := n = 0; t_detail := n || ' fonction(s) encore dans public';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    t_ok := not has_function_privilege('anon', 'private.is_member(uuid)', 'execute')
        and not has_schema_privilege('anon', 'private', 'usage');
    t_name := 'Visiteur anonyme : aucun accès au schéma private';
    t_detail := '';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    -- ===== 11. Invitations et liste des membres ============================
    insert into public.invitations (organization_id, email, role, token)
    values (org_a, 'inconnu@test.test', 'viewer', repeat('t', 64));

    perform set_config('request.jwt.claims', '', true);
    set local role anon;
    select count(*) into n from public.get_invitation(repeat('t', 64)) where organization_name = 'Organisation A';
    t_name := 'Invitation : le titulaire du lien voit l''organisation avant connexion';
    t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.get_invitation('jeton-court');
    t_name := 'Invitation : un jeton trop court ne révèle rien';
    t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_b_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform public.accept_invitation(repeat('t', 64));
      t_ok := false; t_detail := 'invitation acceptée par une autre adresse';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Invitation : refusée si l''adresse du compte ne correspond pas';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.organization_members(org_a);
    t_name := 'Membres : B ne voit pas la liste des membres de A';
    t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_stranger, 'role', 'authenticated')::text, true);
    perform public.accept_invitation(repeat('t', 64));
    select count(*) into n from public.memberships
     where user_id = u_stranger and organization_id = org_a and role = 'viewer';
    t_name := 'Invitation : l''invité rejoint l''organisation avec le rôle prévu';
    t_ok := n = 1; t_detail := n || ' adhésion(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform public.accept_invitation(repeat('t', 64));
      t_ok := false; t_detail := 'réutilisation acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Invitation : un lien ne sert qu''une fois';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.organization_members(org_a);
    t_name := 'Membres : un membre de A voit la liste des membres de A';
    t_ok := n >= 5; t_detail := n || ' membre(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;
    reset role;

    -- ===== 12. Abonnements, paiements, réglages de la plateforme (phases 10-11)
    perform set_config('request.jwt.claims', '', true);
    set local role anon;
    select count(*) into n from public.platform_settings where maintenance_mode is not null;
    t_name := 'Réglages plateforme : lisibles sans connexion (mode maintenance)';
    t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;

    update public.platform_settings set maintenance_mode = true;
    get diagnostics n = row_count;
    t_name := 'Réglages plateforme : un org_admin ne peut pas les modifier';
    t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    insert into public.payments (organization_id, plan_code, period_months, amount, provider_reference, phone)
      values (org_a, 'pro', 1, 1, 'OM-TEST-MONTANT', '+224620000001')
      returning id into pay_c;
    select amount::text into v from public.payments where id = pay_c;
    t_name := 'Paiement déclaré : le montant est imposé par le prix de la formule';
    t_ok := v::numeric = 150000; t_detail := 'montant enregistré : ' || v;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.payments (organization_id, plan_code, period_months, amount, provider_reference)
        values (org_a, 'gratuit', 1, 1, 'OM-TEST-GRATUIT');
      t_ok := false; t_detail := 'déclaration acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Paiement déclaré : impossible pour la formule gratuite';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform public.confirm_payment(pay_c);
      t_ok := false; t_detail := 'validation acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'confirm_payment : un client ne peut pas valider son paiement';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform count(*) from public.admin_users();
      t_ok := false; t_detail := 'liste des comptes lisible';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'admin_users : refusé à un org_admin';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from storage.objects where bucket_id = 'invoices';
    t_name := 'Storage : org_admin A voit uniquement ses factures'; t_ok := n = 1; t_detail := n || ' fichier(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into storage.objects (bucket_id, name) values ('invoices', org_a::text || '/fausse-facture.pdf');
      t_ok := false; t_detail := 'dépôt accepté';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Storage : un client ne peut pas déposer de facture';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select sign_in_count into n from public.profiles where id = u_a_admin;
    perform public.record_sign_in();
    select sign_in_count - n into n from public.profiles where id = u_a_admin;
    t_name := 'record_sign_in : compte la connexion de l''utilisateur'; t_ok := n = 1; t_detail := n || ' connexion(s) ajoutée(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);
    select (select count(*) from storage.objects where bucket_id = 'invoices')
         + (select count(*) from public.subscription_reminders) into n;
    t_name := 'analyst ne voit ni les factures ni les rappels d''abonnement'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_super, 'role', 'authenticated')::text, true);

    update public.platform_settings set orange_money_number = '+224 620 00 00 00';
    get diagnostics n = row_count;
    t_name := 'Réglages plateforme : le super-admin les modifie'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select invoice_number into inv from public.confirm_payment(pay_c);
    select count(*) into n from public.subscriptions
     where organization_id = org_a and plan_code = 'pro' and status = 'actif'
       and current_period_end > now() + interval '27 days';
    t_name := 'confirm_payment : abonnement Pro activé et facture numérotée';
    t_ok := n = 1 and inv like 'YR-%'; t_detail := coalesce(inv, 'sans numéro') || ', ' || n || ' abonnement(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      perform public.confirm_payment(pay_c);
      t_ok := false; t_detail := 'double validation acceptée';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'confirm_payment : un paiement n''est validé qu''une fois';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.admin_users() where id in (u_a_admin, u_b_admin);
    t_name := 'admin_users : le super-admin voit les comptes'; t_ok := n = 2; t_detail := n || ' compte(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select (select count(*) from public.admin_usage(now() - interval '1 day', now() + interval '1 day'))
         + (select count(*) from public.admin_ai_usage(now() - interval '1 day', now() + interval '1 day'))
         + (select count(*) from public.admin_storage_usage()) into n;
    t_name := 'Agrégats /admin : utilisation, coûts IA et stockage calculés pour le super-admin';
    t_ok := n >= 4; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.payment_events where organization_id in (org_a, org_b);
    t_name := 'super-admin consulte les notifications de paiement'; t_ok := n = 2; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    reset role;

    -- ===== Agents et contexte (26/12/2026) ===================================
    perform set_config('test.agent_a', (select id::text from public.agents where organization_id = org_a limit 1), true);
    perform set_config('test.agent_b', (select id::text from public.agents where organization_id = org_b limit 1), true);
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      insert into public.context_entries (organization_id, kind, title, body, agent_id)
        values (org_a, 'definition', 'x', 'x', current_setting('test.agent_b')::uuid);
      t_ok := false; t_detail := 'écriture acceptée';
    exception when foreign_key_violation then t_ok := true; t_detail := sqlstate;
      when others then t_ok := false; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Contexte : impossible de le rattacher à l''agent d''une autre organisation';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    update public.agents set depth = 'concise', focus = 'conseils', business_context = 'x' where true;
    get diagnostics n = row_count;
    t_name := 'Agents : les nouveaux réglages ne modifient que ceux de l''organisation'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;
    reset role;

    -- ===== Nouveautés du 25/12/2026 =========================================
    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform secret_encrypted from public.connections;
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Connexion : le secret chiffré n''est pas lisible'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.connections (organization_id, kind, name, secret_encrypted) values (org_a, 'mysql', 'x', 'x');
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Connexion : un utilisateur ne peut pas en créer directement'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.automation_runs (organization_id, project_id, automation_id) select organization_id, project_id, id from public.automations;
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Automatisation : un utilisateur ne peut pas inventer une exécution'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.automations set last_status = 'termine';
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Automatisation : son état est réservé au serveur'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.notifications (organization_id, user_id, kind, title) values (org_a, u_a_admin, 'mention', 'faux');
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Notification : un utilisateur ne peut pas en envoyer'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.comments (organization_id, project_id, target_type, target_id, author_id, body) values (org_a, p_a, 'project', p_a, u_a_admin, 'faux');
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Commentaire : impossible d''écrire au nom d''un autre'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.comments (organization_id, project_id, target_type, target_id, body) values (org_a, p_a, 'project', p_b, 'faux');
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Commentaire : l''élément commenté doit appartenir au projet'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.notifications;
    t_name := 'Notification : chacun ne voit que les siennes'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.project_history(p_a);
    t_name := 'Historique : un analyste voit celui de son projet'; t_ok := n >= 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.project_history(p_b);
    t_name := 'Historique : celui d''une autre organisation est vide'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_viewer, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.comments (organization_id, project_id, target_type, target_id, body) values (org_a, p_a, 'project', p_a, 'Bonjour');
    get diagnostics n = row_count;
    t_name := 'Commentaire : un lecteur peut commenter'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.stories (organization_id, project_id, title) values (org_a, p_a, 'x');
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Récit : un lecteur ne peut pas en créer'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select (select count(*) from public.stories) + (select count(*) from public.connections) + (select count(*) from public.automations) into n;
    t_name := 'Lecteur : voit les récits, pas les connexions ni les automatisations'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.project_history(p_a);
    t_name := 'Historique : réservé aux analystes et administrateurs'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    reset role;
    update public.projects set visibility = 'prive', created_by = u_a_admin where id = p_a;
    delete from public.projects where organization_id = org_a and id <> p_a;
    delete from public.context_entries where organization_id = org_a and project_id is null;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);
    set local role authenticated;
    n := 0;
    foreach t in array array['projects', 'datasets', 'dataset_versions', 'columns', 'audits', 'anomalies', 'custom_rules', 'recipes', 'transform_steps', 'indicators', 'alerts', 'alert_events', 'dashboards', 'dashboard_widgets', 'dashboard_versions', 'reports', 'share_links', 'missions', 'stories', 'context_entries', 'automations', 'automation_runs', 'comments', 'project_members', 'project_presence'] loop
      execute format('select count(*) from public.%I where organization_id = $1', t) into k using org_a;
      t_name := format('Projet privé : invisible pour un analyste non ajouté dans « %s »', t);
      t_ok := k = 0; t_detail := k || ' ligne(s) visible(s)';
      r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;
    end loop;

    select count(*) into n from storage.objects where bucket_id = 'datasets' and name like org_a::text || '/%.parquet';
    t_name := 'Projet privé : ses fichiers sont inaccessibles'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    select count(*) into n from public.project_history(p_a);
    t_name := 'Projet privé : son historique est inaccessible'; t_ok := n = 0; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      insert into public.project_members (project_id, user_id, organization_id) values (p_a, u_a_analyst, org_a);
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Projet privé : on ne s''y ajoute pas soi-même'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    begin
      update public.projects set visibility = 'equipe' where id = p_a;
      get diagnostics n = row_count;
      t_ok := n = 0; t_detail := n || ' ligne(s) écrite(s)';
    exception when others then t_ok := true; t_detail := sqlstate || ' ' || sqlerrm;
    end;
    t_name := 'Projet privé : impossible de le rendre visible'; t_ok := t_ok; t_detail := t_detail;
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_admin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.datasets where project_id = p_a;
    t_name := 'Projet privé : l''administrateur garde l''accès'; t_ok := n >= 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    insert into public.project_members (project_id, user_id, organization_id) values (p_a, u_a_analyst, org_a);
    get diagnostics n = row_count;
    t_name := 'Projet privé : l''administrateur ajoute un membre'; t_ok := n = 1; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    perform set_config('request.jwt.claims', json_build_object('sub', u_a_analyst, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from storage.objects where bucket_id = 'datasets' and name like org_a::text || '/%.parquet';
    select n + count(*) into n from public.columns where organization_id = org_a;
    t_name := 'Projet privé : accessible une fois ajouté (fichiers et colonnes)'; t_ok := n >= 2; t_detail := n || ' ligne(s)';
    r_ok := r_ok || t_ok; r_name := r_name || t_name; r_detail := r_detail || t_detail;

    reset role;

    raise exception 'yomi_rollback';
  exception
    when others then
      if sqlerrm <> 'yomi_rollback' then
        r_ok := r_ok || false;
        r_name := r_name || 'ERREUR INATTENDUE — tests interrompus';
        r_detail := r_detail || (sqlstate || ' ' || sqlerrm);
      end if;
  end;

  reset role;
  return query select * from unnest(r_ok, r_name, r_detail);
end;
$fn$;
