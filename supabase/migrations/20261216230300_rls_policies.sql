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
