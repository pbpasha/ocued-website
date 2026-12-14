-- OcuEd migration 009: HMAC-authenticated, narrowly scoped scheduled ORIE conference scans.
-- No service-role key is used by the scheduler. Cron signs a short-lived tick; the database verifies it
-- with a Vault-held HMAC key and grants the anonymous Edge Function only five tick-bound scan RPCs.
-- No Cron job is created by this migration; scheduling remains an explicit deployment step.
begin;

-- Remove the earlier draft signatures if this migration is being reapplied during development.
drop function if exists public.orie_scheduled_due_sources(int);
drop function if exists public.orie_claim_scheduler_tick(uuid,bigint);

-- Private one-time tick ledger. Client roles have no table privileges or policies.
create table if not exists public.orie_scheduler_ticks (
  tick_id uuid primary key,
  scheduled_at timestamptz not null,
  claimed_at timestamptz not null default now()
);
alter table public.orie_scheduler_ticks enable row level security;
revoke all on table public.orie_scheduler_ticks from public, anon, authenticated, service_role;

-- Bind each scheduled scan log to the tick that started it. Manual scans remain NULL.
alter table public.orie_conference_scan_logs add column if not exists scheduler_tick_id uuid;
create index if not exists orie_scan_logs_scheduler_tick_idx
  on public.orie_conference_scan_logs(scheduler_tick_id) where scheduler_tick_id is not null;

create or replace function public.orie_require_admin() returns void
language plpgsql stable security definer set search_path = '' as $admin$
declare v_tick text;
begin
  -- Anonymous access is permitted only inside a scheduler wrapper that has set a valid, recently
  -- claimed tick ID. Read the role from either legacy or modern PostgREST JWT claim settings. The JSON claims
  -- setting is present on modern PostgREST and is also used by the isolated regression harness.
  if auth.uid() is null and coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  ) = 'anon' then
    v_tick := nullif(current_setting('orie.scheduler_tick_id', true), '');
    if v_tick ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       and exists (select 1 from public.orie_scheduler_ticks
                    where tick_id = v_tick::uuid and claimed_at > now() - interval '15 minutes') then
      return;
    end if;
  end if;
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end $admin$;

-- The Edge Function passes a publishable key as anon, never a service-role key. The DB independently
-- verifies HMAC-SHA256 against the secret held in Supabase Vault, checks freshness, and rejects replays.
create or replace function public.orie_claim_scheduler_tick(
  p_tick_id uuid, p_timestamp bigint, p_signature text
)
returns boolean language plpgsql security definer set search_path = '' as $claim$
declare v_secret text; v_expected bytea; v_supplied bytea; v_diff int;
begin
  if coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  ) is distinct from 'anon' then
    raise exception 'Anonymous scheduler invocation required' using errcode = '42501';
  end if;
  if p_tick_id is null or p_timestamp is null or coalesce(p_signature, '') !~ '^[0-9a-fA-F]{64}$'
     or to_timestamp(p_timestamp) < now() - interval '5 minutes'
     or to_timestamp(p_timestamp) > now() + interval '1 minute' then
    raise exception 'Scheduler signature is invalid or expired' using errcode = '42501';
  end if;
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'orie_scheduler_hmac_secret';
  if coalesce(v_secret, '') = '' then
    raise exception 'Scheduler HMAC secret is not configured in Vault' using errcode = '42501';
  end if;
  v_expected := extensions.hmac(
    convert_to(p_timestamp::text || '.' || p_tick_id::text, 'UTF8'),
    convert_to(v_secret, 'UTF8'), 'sha256');
  v_supplied := decode(p_signature, 'hex');
  -- Compare all 32 bytes rather than relying on a short-circuit bytea equality check.
  select coalesce(bit_or(get_byte(v_expected, i) # get_byte(v_supplied, i)), 1)
    into v_diff from generate_series(0, 31) i;
  if v_diff <> 0 then
    raise exception 'Scheduler signature is invalid' using errcode = '42501';
  end if;
  delete from public.orie_scheduler_ticks where claimed_at < now() - interval '1 day';
  insert into public.orie_scheduler_ticks(tick_id, scheduled_at)
  values (p_tick_id, to_timestamp(p_timestamp))
  on conflict (tick_id) do nothing;
  return found;
end $claim$;

-- Internal selector. Called only through the tick-bound wrapper below.
create or replace function public.orie_scheduled_due_sources_internal()
returns jsonb language plpgsql security definer set search_path = '' as $due$
declare v jsonb;
begin
  perform public.orie_require_admin();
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
       limit 1
    ) x;
  return v;
end $due$;

-- Tick-bound wrappers set a transaction-local capability, then call the existing admin-only scan RPCs.
-- Each HTTP RPC is a separate transaction, so the tick ID must be supplied and checked every time.
create or replace function public.orie_scheduled_due_sources(p_tick_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $wrapper$
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  return public.orie_scheduled_due_sources_internal();
end $wrapper$;

create or replace function public.orie_start_scheduled_scan(p_tick_id uuid, p_source_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $wrapper$
declare v jsonb; v_scan_id uuid;
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  if not exists (
    select 1 from public.orie_conference_sources s
     where s.id = p_source_id and s.enabled and s.is_official and s.robots_allows is true
       and s.terms_allow is true and s.access_method <> 'manual'
       and (s.last_scan_at is null or s.last_scan_at <= now() - s.scan_interval)
  ) then
    raise exception 'Source is not currently due for a scheduled scan' using errcode = '42501';
  end if;
  v := public.orie_start_scan(p_source_id, 'scheduled');
  v_scan_id := (v ->> 'scan_id')::uuid;
  update public.orie_conference_scan_logs set scheduler_tick_id = p_tick_id where id = v_scan_id;
  return v;
end $wrapper$;

create or replace function public.orie_ingest_scheduled_discovery(p_tick_id uuid, p_scan_id uuid, p_item jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $wrapper$
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  if not exists (select 1 from public.orie_conference_scan_logs
                  where id = p_scan_id and scheduler_tick_id = p_tick_id and status = 'running') then
    raise exception 'Scan does not belong to this scheduler tick' using errcode = '42501';
  end if;
  return public.orie_ingest_discovery(p_scan_id, p_item);
end $wrapper$;

create or replace function public.orie_finish_scheduled_scan(
  p_tick_id uuid, p_scan_id uuid, p_status text, p_stats jsonb default '{}'::jsonb, p_errors jsonb default '[]'::jsonb
)
returns void language plpgsql security definer set search_path = '' as $wrapper$
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  if not exists (select 1 from public.orie_conference_scan_logs
                  where id = p_scan_id and scheduler_tick_id = p_tick_id and status = 'running') then
    raise exception 'Scan does not belong to this scheduler tick' using errcode = '42501';
  end if;
  perform public.orie_finish_scan(p_scan_id, p_status, p_stats, p_errors);
end $wrapper$;

-- Remove Supabase's inherited service_role table grants too. ORIE access is through
-- administrator JWTs or the five HMAC tick-bound RPCs, never direct service-role table access.
do $revoke_tables$
declare r record;
begin
  for r in
    select c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and left(c.relname, 5) = 'orie_'
  loop
    execute format('revoke all on table public.%I from service_role', r.relname);
  end loop;
end $revoke_tables$;

-- Remove inherited PUBLIC / anon execute rights from every ORIE function, including
-- immutable helpers that older migrations did not enumerate. Re-grant anon only the
-- five tick-bound RPCs below. Authenticated admin grants from 007/008 remain unchanged.
do $revoke_client_functions$
declare r record;
begin
  for r in
    select p.oid::regprocedure as signature
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and left(p.proname, 5) = 'orie_'
  loop
    execute format('revoke all on function %s from public, anon, service_role', r.signature);
  end loop;
end $revoke_client_functions$;

revoke all on function public.orie_claim_scheduler_tick(uuid,bigint,text) from public, anon, authenticated, service_role;
revoke all on function public.orie_scheduled_due_sources_internal() from public, anon, authenticated, service_role;
revoke all on function public.orie_scheduled_due_sources(uuid) from public, anon, authenticated, service_role;
revoke all on function public.orie_start_scheduled_scan(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function public.orie_ingest_scheduled_discovery(uuid,uuid,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.orie_finish_scheduled_scan(uuid,uuid,text,jsonb,jsonb) from public, anon, authenticated, service_role;

grant execute on function public.orie_claim_scheduler_tick(uuid,bigint,text) to anon;
grant execute on function public.orie_scheduled_due_sources(uuid) to anon;
grant execute on function public.orie_start_scheduled_scan(uuid,uuid) to anon;
grant execute on function public.orie_ingest_scheduled_discovery(uuid,uuid,jsonb) to anon;
grant execute on function public.orie_finish_scheduled_scan(uuid,uuid,text,jsonb,jsonb) to anon;

commit;
