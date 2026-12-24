-- Connecteurs supplémentaires (identifiants fournis par le client) et agents enrichis.

alter table public.connections drop constraint connections_kind_check;
alter table public.connections add constraint connections_kind_check check (kind in (
  'postgresql', 'mysql', 'sqlserver', 'airtable', 'hubspot', 'slack',
  'google_analytics', 'search_console', 'google_ads', 'meta_ads', 'tableau', 'powerbi',
  'google_drive', 'dropbox', 'onedrive', 'sharepoint', 'bigquery', 'snowflake', 'databricks',
  'salesforce', 'stripe'));

-- Présentation des réponses d'un agent, et faits que l'agent doit connaître.
alter table public.agents
  add column business_context text check (char_length(business_context) <= 8000),
  add column depth  text not null default 'equilibree' check (depth in ('concise', 'equilibree', 'detaillee')),
  add column focus  text not null default 'equilibre' check (focus in ('equilibre', 'graphiques', 'chiffres', 'conseils'));

-- Un document ou une définition peut être réservé à un agent.
alter table public.context_entries
  add column agent_id uuid,
  add constraint context_entries_agent_fk foreign key (agent_id, organization_id)
    references public.agents (id, organization_id) on delete cascade;
create index context_entries_agent_idx on public.context_entries (agent_id, organization_id);

grant insert (business_context, depth, focus), update (business_context, depth, focus) on public.agents to authenticated;
grant insert (agent_id), update (agent_id) on public.context_entries to authenticated;
