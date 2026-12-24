-- =============================================================================
-- YomiReport — Outils, récits, tâches, sources, équipe (ajouts du 25/12/2026)
-- =============================================================================

-- 1. Outils ------------------------------------------------------------------
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('audit', 'assistant', 'rapport', 'regle', 'indicateur', 'role', 'outil'));

alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs add constraint jobs_type_check
  check (type in ('import', 'audit', 'transform', 'report', 'kobo_sync', 'mission', 'sheet_sync',
                  'alert_check', 'source_sync', 'automation_run'));

-- 2. Projets privés -----------------------------------------------------------
-- Un projet privé n'est visible que de son créateur, des membres ajoutés et des
-- administrateurs de l'organisation. Les politiques « restrictives » ci-dessous
-- s'ajoutent aux politiques existantes : elles ne donnent aucun droit nouveau.

alter table public.projects
  add column visibility text not null default 'equipe' check (visibility in ('equipe', 'prive'));

create table public.project_members (
  project_id       uuid not null,
  user_id          uuid not null,
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade
);
create index project_members_user_idx on public.project_members (user_id);
create index project_members_org_idx  on public.project_members (organization_id);

create function private.is_project_member(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members m
                  where m.project_id = p and m.user_id = (select auth.uid()));
$$;

create function private.can_see_project(p uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects x
     where x.id = p
       and (x.visibility = 'equipe'
            or x.created_by = (select auth.uid())
            or private.is_project_member(x.id)
            or private.has_org_role(x.organization_id, array['org_admin'])
            or private.is_super_admin()));
$$;

-- Un élément introuvable n'est pas masqué ici : les autres politiques s'en chargent.
create function private.can_see_dataset(d uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_project(x.project_id) from public.datasets x where x.id = d), true);
$$;

create function private.can_see_version(v uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_dataset(x.dataset_id) from public.dataset_versions x where x.id = v), true);
$$;

create function private.can_see_audit(a uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_version(x.dataset_version_id) from public.audits x where x.id = a), true);
$$;

create function private.can_see_dashboard(d uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_project(x.project_id) from public.dashboards x where x.id = d), true);
$$;

create policy projects_private on public.projects as restrictive
  for all to authenticated
  using (visibility = 'equipe'
         or created_by = (select auth.uid())
         or private.is_project_member(id)
         or private.has_org_role(organization_id, array['org_admin'])
         or private.is_super_admin())
  with check (true);

-- 3. Récits de données ----------------------------------------------------------

create table public.stories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  title            text not null check (char_length(title) between 1 and 200),
  intro            text check (char_length(intro) <= 2000),
  chapters         jsonb not null default '[]'::jsonb
                     check (jsonb_typeof(chapters) = 'array' and jsonb_array_length(chapters) <= 12),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

alter table public.share_links drop constraint share_links_target_type_check;
alter table public.share_links
  add constraint share_links_target_type_check check (target_type in ('dashboard', 'report', 'story')),
  add column embed        boolean not null default false,
  add column embed_sites  text[] not null default '{}' check (cardinality(embed_sites) <= 20),
  add column embed_theme  text not null default 'clair' check (embed_theme in ('clair', 'sombre'));

create function private.target_project(kind text, target uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select case kind
    when 'project'   then target
    when 'dashboard' then (select project_id from public.dashboards where id = target)
    when 'report'    then (select project_id from public.reports where id = target)
    when 'story'     then (select project_id from public.stories where id = target)
  end;
$$;

create function private.can_see_target(kind text, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.can_see_project(private.target_project(kind, target)), true);
$$;

-- Versions enregistrées d'un tableau de bord.
create table public.dashboard_versions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  dashboard_id     uuid not null,
  label            text not null check (char_length(label) between 1 and 200),
  snapshot         jsonb not null,
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (dashboard_id, organization_id)
    references public.dashboards (id, organization_id) on delete cascade
);

-- 4. Connexions à d'autres sources --------------------------------------------------
-- Le secret est chiffré par le moteur ; il n'est jamais lisible par un utilisateur.

create table public.connections (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete cascade,
  kind              text not null check (kind in ('postgresql', 'mysql', 'sqlserver', 'airtable', 'hubspot', 'slack')),
  name              text not null check (char_length(name) between 1 and 120),
  config            jsonb not null default '{}'::jsonb,
  secret_encrypted  text not null,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, organization_id)
);

alter table public.datasets drop constraint datasets_source_check;
alter table public.datasets add constraint datasets_source_check
  check (source in ('upload', 'kobo', 'google_sheets', 'connection', 'public'));
alter table public.datasets
  add column connection_id  uuid,
  add column source_config  jsonb,
  add constraint datasets_connection_fk
    foreign key (connection_id, organization_id)
    references public.connections (id, organization_id) on delete set null (connection_id);

-- 5. Contexte métier et agents --------------------------------------------------------

create table public.context_entries (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid,
  kind             text not null check (kind in ('definition', 'regle', 'document')),
  title            text not null check (char_length(title) between 1 and 200),
  body             text not null check (char_length(body) between 1 and 20000),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.agents (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 100),
  description      text check (char_length(description) <= 500),
  instructions     text not null check (char_length(instructions) between 1 and 4000),
  checks           text[] not null default '{}' check (cardinality(checks) <= 10),
  starters         text[] not null default '{}' check (cardinality(starters) <= 8),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id)
);

alter table public.missions
  add column agent_id uuid,
  add constraint missions_agent_fk foreign key (agent_id, organization_id)
    references public.agents (id, organization_id) on delete set null (agent_id);

-- 6. Automatisations : tâches programmées et flux de données ------------------------------

create table public.automations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  kind             text not null default 'tache' check (kind in ('tache', 'flux')),
  name             text not null check (char_length(name) between 1 and 200),
  frequency        text not null default 'manuel' check (frequency in ('manuel', 'jour', 'semaine', 'mois')),
  run_day          smallint check (run_day between 1 and 31),
  steps            jsonb not null
                     check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 12),
  active           boolean not null default true,
  last_run_at      timestamptz,
  last_status      text check (last_status in ('termine', 'echoue', 'partiel')),
  created_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, organization_id),
  check (frequency <> 'semaine' or run_day between 1 and 7),
  check (frequency <> 'mois' or run_day is not null),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.automation_runs (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  automation_id    uuid not null,
  trigger          text not null default 'manuel' check (trigger in ('manuel', 'programme')),
  status           text not null default 'en_attente'
                     check (status in ('en_attente', 'en_cours', 'termine', 'partiel', 'echoue')),
  log              jsonb not null default '[]'::jsonb,
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (automation_id, organization_id)
    references public.automations (id, organization_id) on delete cascade
);

-- 7. Équipe : commentaires, notifications, présence ------------------------------------------

create table public.comments (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  project_id       uuid not null,
  target_type      text not null check (target_type in ('project', 'dashboard', 'report', 'story')),
  target_id        uuid not null,
  parent_id        uuid,
  author_id        uuid default auth.uid() references public.profiles (id) on delete set null,
  body             text not null check (char_length(body) between 1 and 4000),
  mentions         uuid[] not null default '{}' check (cardinality(mentions) <= 20),
  resolved_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (parent_id, organization_id)
    references public.comments (id, organization_id) on delete cascade
);

create table public.notifications (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  user_id          uuid not null,
  project_id       uuid,
  kind             text not null check (kind in ('mention', 'reponse', 'alerte', 'automatisation', 'partage')),
  title            text not null check (char_length(title) <= 200),
  body             text check (char_length(body) <= 1000),
  href             text check (href like '/%' and href not like '//%' and char_length(href) <= 500),
  read_at          timestamptz,
  created_at       timestamptz not null default now(),
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade,
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade
);

create table public.project_presence (
  project_id       uuid not null,
  user_id          uuid not null default auth.uid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  seen_at          timestamptz not null default now(),
  primary key (project_id, user_id),
  foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  foreign key (user_id, organization_id)
    references public.memberships (user_id, organization_id) on delete cascade
);

-- 8. Charte graphique ---------------------------------------------------------------------------

alter table public.organizations
  add column brand_palette text[] not null default '{}'
    check (cardinality(brand_palette) <= 8
           and array_to_string(brand_palette, ',') ~ '^(#[0-9A-Fa-f]{6}(,#[0-9A-Fa-f]{6})*)?$'),
  add column brand_footer text check (char_length(brand_footer) <= 200);
grant update (brand_palette, brand_footer) on public.organizations to authenticated;

-- 9. Index, déclencheurs, droits --------------------------------------------------------------------

create index stories_project_idx            on public.stories (project_id);
create index stories_org_idx                on public.stories (organization_id);
create index dashboard_versions_dash_idx    on public.dashboard_versions (dashboard_id, created_at desc);
create index dashboard_versions_org_idx     on public.dashboard_versions (organization_id);
create index connections_org_idx            on public.connections (organization_id);
create index datasets_connection_idx        on public.datasets (connection_id) where connection_id is not null;
create index context_entries_org_idx        on public.context_entries (organization_id, project_id);
create index agents_org_idx                 on public.agents (organization_id);
create index missions_agent_idx             on public.missions (agent_id) where agent_id is not null;
create index automations_project_idx        on public.automations (project_id);
create index automations_org_idx            on public.automations (organization_id);
create index automation_runs_auto_idx       on public.automation_runs (automation_id, created_at desc);
create index automation_runs_org_idx        on public.automation_runs (organization_id);
create index comments_target_idx            on public.comments (target_type, target_id, created_at);
create index comments_project_idx           on public.comments (project_id);
create index comments_org_idx               on public.comments (organization_id);
create index comments_parent_idx            on public.comments (parent_id) where parent_id is not null;
create index notifications_user_idx         on public.notifications (user_id, organization_id, created_at desc);
create index notifications_project_idx      on public.notifications (project_id);
create index project_presence_org_idx       on public.project_presence (organization_id);
create index project_presence_user_idx      on public.project_presence (user_id);

do $$
declare
  t text;
begin
  foreach t in array array['project_members', 'stories', 'dashboard_versions', 'connections', 'context_entries',
                           'agents', 'automations', 'automation_runs', 'comments', 'notifications', 'project_presence'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create trigger prevent_organization_change before update on public.%I
                    for each row execute function public.prevent_organization_change()', t);
  end loop;
  foreach t in array array['stories', 'connections', 'context_entries', 'agents', 'automations'] loop
    execute format('create trigger set_updated_at before update on public.%I
                    for each row execute function public.set_updated_at()', t);
  end loop;
end;
$$;

-- Récits, contexte : lecture par les membres, écriture par analystes et administrateurs.
grant select, delete on public.stories, public.context_entries, public.agents, public.automations to authenticated;
grant insert (organization_id, project_id, title, intro, chapters), update (title, intro, chapters)
  on public.stories to authenticated;
grant insert (organization_id, project_id, kind, title, body), update (project_id, kind, title, body)
  on public.context_entries to authenticated;
grant insert (organization_id, name, description, instructions, checks, starters),
      update (name, description, instructions, checks, starters)
  on public.agents to authenticated;
-- L'état des exécutions est écrit uniquement par le serveur.
grant insert (organization_id, project_id, kind, name, frequency, run_day, steps, active),
      update (name, frequency, run_day, steps, active)
  on public.automations to authenticated;
grant select on public.automation_runs to authenticated;
grant select, delete on public.dashboard_versions to authenticated;
grant insert (organization_id, dashboard_id, label, snapshot) on public.dashboard_versions to authenticated;
grant select (id, organization_id, kind, name, config, created_by, created_at, updated_at)
  on public.connections to authenticated;
grant select, delete on public.project_members to authenticated;
grant insert (project_id, user_id, organization_id) on public.project_members to authenticated;

create policy stories_select on public.stories
  for select to authenticated using (private.is_member(organization_id));
create policy context_entries_select on public.context_entries
  for select to authenticated using (private.is_member(organization_id));
create policy project_members_select on public.project_members
  for select to authenticated using (private.is_member(organization_id));

do $$
declare
  t text;
begin
  foreach t in array array['stories', 'context_entries', 'project_members', 'agents', 'automations', 'dashboard_versions'] loop
    execute format($p$create policy %1$s_workers on public.%1$I for all to authenticated
      using (private.has_org_role(organization_id, array['org_admin', 'analyst']))
      with check (private.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
  foreach t in array array['automation_runs', 'connections'] loop
    execute format($p$create policy %1$s_select on public.%1$I for select to authenticated
      using (private.has_org_role(organization_id, array['org_admin', 'analyst']))$p$, t);
  end loop;
end;
$$;

-- Commentaires : tous les membres lisent et écrivent en leur nom.
grant select, delete on public.comments to authenticated;
grant insert (organization_id, project_id, target_type, target_id, parent_id, body, mentions), update (resolved_at)
  on public.comments to authenticated;
create policy comments_select on public.comments
  for select to authenticated using (private.is_member(organization_id));
create policy comments_insert on public.comments
  for insert to authenticated
  with check (private.is_member(organization_id) and author_id = (select auth.uid())
              and private.target_project(target_type, target_id) = project_id);
create policy comments_resolve on public.comments
  for update to authenticated
  using (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin', 'analyst']))
  with check (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin', 'analyst']));
create policy comments_delete on public.comments
  for delete to authenticated
  using (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['org_admin']));

-- Notifications : chacun ne voit que les siennes ; elles sont créées par le serveur.
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_own on public.notifications
  for all to authenticated
  using (user_id = (select auth.uid()) and private.is_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_member(organization_id));

grant select, delete on public.project_presence to authenticated;
grant insert (project_id, organization_id, seen_at), update (project_id, organization_id, seen_at)
  on public.project_presence to authenticated;
create policy project_presence_select on public.project_presence
  for select to authenticated using (private.is_member(organization_id));
create policy project_presence_own on public.project_presence
  for all to authenticated
  using (user_id = (select auth.uid()) and private.is_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_member(organization_id));

-- 10. Projets privés : tout ce qui dépend d'un projet suit sa visibilité ---------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['datasets', 'custom_rules', 'recipes', 'indicators', 'dashboards', 'reports', 'missions',
                           'alerts', 'alert_events', 'stories', 'automations', 'automation_runs', 'comments',
                           'project_members', 'project_presence'] loop
    execute format('create policy %1$s_private on public.%1$I as restrictive for all to authenticated
                    using (private.can_see_project(project_id)) with check (private.can_see_project(project_id))', t);
  end loop;
end;
$$;
create policy context_entries_private on public.context_entries as restrictive for all to authenticated
  using (project_id is null or private.can_see_project(project_id))
  with check (project_id is null or private.can_see_project(project_id));
create policy notifications_private on public.notifications as restrictive for all to authenticated
  using (project_id is null or private.can_see_project(project_id));
create policy dataset_versions_private on public.dataset_versions as restrictive for all to authenticated
  using (private.can_see_dataset(dataset_id));
create policy transform_steps_private on public.transform_steps as restrictive for all to authenticated
  using (private.can_see_dataset(dataset_id));
create policy columns_private on public.columns as restrictive for all to authenticated
  using (private.can_see_version(dataset_version_id));
create policy audits_private on public.audits as restrictive for all to authenticated
  using (private.can_see_version(dataset_version_id));
create policy anomalies_private on public.anomalies as restrictive for all to authenticated
  using (private.can_see_audit(audit_id));
create policy dashboard_widgets_private on public.dashboard_widgets as restrictive for all to authenticated
  using (private.can_see_dashboard(dashboard_id));
create policy dashboard_versions_private on public.dashboard_versions as restrictive for all to authenticated
  using (private.can_see_dashboard(dashboard_id));
create policy share_links_private on public.share_links as restrictive for all to authenticated
  using (private.can_see_target(target_type, target_id));

-- Fichiers : organisation/<jeu de données ou rapport>/… suit la visibilité du projet.
create function private.can_see_file(bucket text, path text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  part text := split_part(path, '/', 2);
begin
  if part !~ '^[0-9a-fA-F-]{36}$' then return true; end if;
  if bucket = 'datasets' then return private.can_see_dataset(part::uuid); end if;
  if bucket = 'reports' then return private.can_see_target('report', part::uuid); end if;
  return true;
exception when invalid_text_representation then return false;
end;
$$;
create policy private_projects_objects on storage.objects as restrictive
  for all to authenticated using (private.can_see_file(bucket_id, name));

-- 11. Historique d'un projet ----------------------------------------------------------------------------------
-- Le journal complet reste réservé aux administrateurs ; analystes et administrateurs
-- lisent ici ce qui concerne un projet qu'ils peuvent voir.

create function public.project_history(
  project uuid, since timestamptz default null, person uuid default null, max_rows integer default 200)
returns table (created_at timestamptz, user_id uuid, full_name text, action text, entity text, label text)
language sql stable security definer set search_path = '' as $$
  with p as (
    select x.id, x.organization_id from public.projects x
     where x.id = project
       and private.has_org_role(x.organization_id, array['org_admin', 'analyst'])
       and private.can_see_project(x.id)
  ), items as (
    select p.id, null::text as name from p
    union all select d.id, d.name from public.datasets d join p on d.project_id = p.id
    union all select d.id, d.name from public.dashboards d join p on d.project_id = p.id
    union all select r.id, r.name from public.reports r join p on r.project_id = p.id
    union all select i.id, i.name from public.indicators i join p on i.project_id = p.id
    union all select a.id, a.name from public.alerts a join p on a.project_id = p.id
    union all select s.id, s.title from public.stories s join p on s.project_id = p.id
    union all select a.id, a.name from public.automations a join p on a.project_id = p.id
  ), events as (
    select l.created_at, l.user_id, l.action, l.entity, i.name
      from public.activity_log l join p on l.organization_id = p.organization_id
      join items i on i.id = l.entity_id
    union all
    select v.created_at, v.created_by, 'dataset.version_created', 'dataset_versions',
           d.name || ' — version ' || v.version_number || coalesce(' : ' || v.note, '')
      from public.dataset_versions v join public.datasets d on d.id = v.dataset_id join p on d.project_id = p.id
  )
  select e.created_at, e.user_id, f.full_name, e.action, e.entity, e.name
    from events e left join public.profiles f on f.id = e.user_id
   where (since is null or e.created_at >= since) and (person is null or e.user_id = person)
   order by e.created_at desc
   limit least(greatest(max_rows, 1), 5000);
$$;

revoke execute on function public.project_history(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.project_history(uuid, timestamptz, uuid, integer) to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array['is_project_member(uuid)', 'can_see_project(uuid)', 'can_see_dataset(uuid)',
                           'can_see_version(uuid)', 'can_see_audit(uuid)', 'can_see_dashboard(uuid)',
                           'target_project(text, uuid)', 'can_see_target(text, uuid)', 'can_see_file(text, text)'] loop
    execute format('revoke execute on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated, service_role', f);
  end loop;
end;
$$;
