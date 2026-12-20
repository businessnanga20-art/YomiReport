-- =============================================================================
-- YomiReport — Phase 6 · Connexion KoboToolbox
--
-- * kobo_connections : nom d'utilisateur Kobo (affichage) et date de dernière
--   utilisation. Le jeton chiffré (api_token_encrypted) reste invisible pour
--   tous les rôles clients : seul le moteur (service_role) le lit et le déchiffre.
-- * datasets : lien vers la connexion, le formulaire (uid Kobo), le groupe
--   répété éventuel, la recette rejouée automatiquement à chaque mise à jour
--   et la date de dernière synchronisation.
-- =============================================================================

alter table public.kobo_connections
  add column if not exists username      text check (char_length(username) <= 150),
  add column if not exists last_used_at  timestamptz;

-- Clés composites : garantissent que les liens restent dans la même organisation.
alter table public.kobo_connections
  add constraint kobo_connections_id_org_key unique (id, organization_id);
alter table public.recipes
  add constraint recipes_id_org_key unique (id, organization_id);

alter table public.datasets
  add column if not exists kobo_connection_id  uuid,
  add column if not exists kobo_asset_uid      text check (char_length(kobo_asset_uid) <= 100),
  add column if not exists kobo_repeat_group   text check (char_length(kobo_repeat_group) <= 500),
  add column if not exists kobo_recipe_id      uuid,
  add column if not exists kobo_synced_at      timestamptz;

alter table public.datasets
  add constraint datasets_kobo_connection_fk
    foreign key (kobo_connection_id, organization_id)
    references public.kobo_connections (id, organization_id)
    on delete set null (kobo_connection_id),
  add constraint datasets_kobo_recipe_fk
    foreign key (kobo_recipe_id, organization_id)
    references public.recipes (id, organization_id)
    on delete set null (kobo_recipe_id),
  add constraint datasets_kobo_source_check
    check (kobo_asset_uid is null or source = 'kobo');

-- Une seule table par (projet, formulaire, groupe répété).
create unique index if not exists datasets_kobo_table_key
  on public.datasets (project_id, kobo_asset_uid, coalesce(kobo_repeat_group, ''))
  where kobo_asset_uid is not null;
create index if not exists datasets_kobo_connection_idx
  on public.datasets (kobo_connection_id) where kobo_connection_id is not null;

-- Droits : la lecture par colonne exclut toujours le jeton chiffré.
-- (Les écritures sur kobo_connections restent réservées au serveur, service_role.)
revoke select on public.kobo_connections from authenticated;
grant select (id, organization_id, server_url, username, last_used_at, created_by, created_at, updated_at)
  on public.kobo_connections to authenticated;
