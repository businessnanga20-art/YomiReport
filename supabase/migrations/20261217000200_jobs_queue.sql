-- =============================================================================
-- YomiReport — File de traitements (section 14.4)
--
-- Le worker Python (clé service_role) réclame une tâche à la fois avec
-- FOR UPDATE SKIP LOCKED : plusieurs workers peuvent tourner sans doublon.
-- 3 tentatives maximum ; une tâche bloquée (worker arrêté) est relancée.
-- La progression est diffusée aux navigateurs par Supabase Realtime (RLS).
-- =============================================================================

create or replace function public.claim_next_job(job_types text[] default null)
returns setof public.jobs
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.jobs;
begin
  select *
    into j
    from public.jobs
   where status = 'en_attente'
     and (job_types is null or type = any (job_types))
     and coalesce((payload ->> 'not_before')::timestamptz, now()) <= now()
   order by created_at
   for update skip locked
   limit 1;

  if not found then
    return;
  end if;

  update public.jobs
     set status = 'en_cours',
         started_at = now(),
         finished_at = null,
         attempts = attempts + 1,
         progress = 0,
         error = null
   where id = j.id
  returning * into j;

  return next j;
end;
$$;

-- Tâches « en cours » depuis trop longtemps : worker interrompu.
create or replace function public.requeue_stale_jobs(max_minutes integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.jobs
     set status = case when attempts >= 3 then 'echoue' else 'en_attente' end,
         error = case when attempts >= 3
                      then 'Le traitement a été interrompu plusieurs fois. Réessayez ou contactez le support.'
                      else error end,
         finished_at = case when attempts >= 3 then now() else null end
   where status = 'en_cours'
     and started_at < now() - make_interval(mins => max_minutes);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.claim_next_job(text[]) from public, anon, authenticated;
revoke all on function public.requeue_stale_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_next_job(text[]) to service_role;
grant execute on function public.requeue_stale_jobs(integer) to service_role;

create index if not exists jobs_queue_idx on public.jobs (status, created_at) where status = 'en_attente';

-- Progression en temps réel (filtrée par la RLS de jobs : org_admin et analyst).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'jobs') then
    alter publication supabase_realtime add table public.jobs;
  end if;
end;
$$;
