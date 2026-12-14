-- OcuEd migration 009: narrowly scoped scheduled ORIE conference scans.
-- The scheduler uses a dedicated Edge Function secret plus a server-only service-role client.
-- Only the tick-claim RPC, due-source selector and three scan RPCs are granted to service_role.
-- No scheduler job is created by this migration; scheduling remains an explicit deployment step.
begin;

-- Permit the server-side scheduler identity through the shared admin guard. This does NOT grant
-- service_role access to other ORIE RPCs: their EXECUTE grants remain limited to authenticated.
create or replace function public.orie_require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if current_setting('request.jwt.claim.role', true) = 'service_role' then
    return;
  end if;
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end $$;

-- One-time tick ledger. Request headers in pg_net are retained until delivery, so the HMAC
-- signature is short-lived and tick IDs are claimed once in the database to prevent replay.
create table if not exists public.orie_scheduler_ticks (
  tick_id uuid primary key,
  scheduled_at timestamptz not null,
  claimed_at timestamptz not null default now()
);
alter table public.orie_scheduler_ticks enable row level security;
revoke all on table public.orie_scheduler_ticks from public, anon, authenticated, service_role;

create or replace function public.orie_claim_scheduler_tick(p_tick_id uuid, p_timestamp bigint)
returns boolean language plpgsql security definer set search_path = '' as $claim$
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Scheduler identity required' using errcode = '42501';
  end if;
  if p_tick_id is null or p_timestamp is null
     or to_timestamp(p_timestamp) < now() - interval '5 minutes'
     or to_timestamp(p_timestamp) > now() + interval '1 minute' then
    raise exception 'Scheduler tick is outside the accepted time window' using errcode = '22023';
  end if;
  delete from public.orie_scheduler_ticks where claimed_at < now() - interval '1 day';
  insert into public.orie_scheduler_ticks(tick_id, scheduled_at)
  values (p_tick_id, to_timestamp(p_timestamp))
  on conflict (tick_id) do nothing;
  return found;
end $claim$;

-- Return only due, already-attested and policy-reviewed sources. The Edge Function imposes
-- a small per-invocation limit; orie_start_scan independently re-checks all eligibility and rate limits.
create or replace function public.orie_scheduled_due_sources(p_limit int default 3)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Scheduler identity required' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.last_scan_at nulls first, x.name), '[]'::jsonb)
    into v
    from (
      select id, name, base_url, feed_url, scan_urls, allowed_hosts, access_method, last_content_hash, last_scan_at
        from public.orie_conference_sources s
       where s.enabled and s.is_official and s.robots_allows is true and s.terms_allow is true
         and s.access_method <> 'manual'
         and (s.last_scan_at is null or s.last_scan_at <= now() - s.scan_interval)
         and not exists (
           select 1 from public.orie_conference_scan_logs l
            where l.source_id = s.id and l.status = 'running' and l.started_at > now() - interval '15 minutes'
         )
       order by s.last_scan_at nulls first, s.name
       limit greatest(1, least(coalesce(p_limit, 3), 3))
    ) x;
  return v;
end $$;

-- Supabase projects may grant service_role EXECUTE on newly created functions by default.
-- Remove that inherited access from every ORIE RPC, then add back only the scheduler's five entry points.
do $scheduler$
declare r record;
begin
  for r in
    select p.oid::regprocedure as signature
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and left(p.proname, 5) = 'orie_'
  loop
    execute format('revoke all on function %s from service_role', r.signature);
  end loop;
end $scheduler$;

revoke all on function public.orie_scheduled_due_sources(int) from public, anon, authenticated, service_role;
revoke all on function public.orie_claim_scheduler_tick(uuid,bigint) from public, anon, authenticated, service_role;
grant execute on function public.orie_scheduled_due_sources(int) to service_role;
grant execute on function public.orie_claim_scheduler_tick(uuid,bigint) to service_role;

-- These are the only existing scan RPCs the scheduler can invoke. The database still validates
-- the source, rate limits, evidence, item caps, and scan state on every call.
grant execute on function public.orie_start_scan(uuid,text) to service_role;
grant execute on function public.orie_ingest_discovery(uuid,jsonb) to service_role;
grant execute on function public.orie_finish_scan(uuid,text,jsonb,jsonb) to service_role;
-- Explicitly document the narrow boundary: publication / verification remain unavailable to the scheduler.
revoke all on function public.orie_publish_conference(uuid) from service_role;

commit;
