-- OcuEd Master Agent Phase 2A: resumable task leases and hard-disabled runtime gate.
-- This migration adds database primitives only. No worker, scheduler, API provider, or production action is enabled.
begin;

alter table public.ocued_agent_tasks
  add column if not exists task_type text not null default 'repository_health'
    check (task_type in ('repository_health','student_regression','orie_regression','documentation')),
  add column if not exists attempt_count integer not null default 0
    check (attempt_count between 0 and 5),
  add column if not exists max_attempts integer not null default 3
    check (max_attempts between 1 and 5),
  add column if not exists retry_after timestamptz not null default now(),
  add column if not exists claimed_by text,
  add column if not exists claim_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists last_error_code text
    check (last_error_code is null or length(last_error_code) <= 120);

alter table public.ocued_agent_tasks
  drop constraint if exists ocued_agent_tasks_status_check;
alter table public.ocued_agent_tasks
  add constraint ocued_agent_tasks_status_check
  check (status in ('queued','in_progress','blocked','completed','failed','cancelled'));

alter table public.ocued_agent_runs
  add column if not exists worker_id text,
  add column if not exists claim_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz;

create table if not exists public.ocued_agent_runtime_config (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  kill_switch boolean not null default true,
  max_concurrent_runs integer not null default 1 check (max_concurrent_runs between 1 and 2),
  lease_seconds integer not null default 300 check (lease_seconds between 60 and 900),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.ocued_agent_runtime_config(singleton, enabled, kill_switch)
values (true, false, true)
on conflict (singleton) do nothing;

alter table public.ocued_agent_runtime_config enable row level security;
drop policy if exists "ocued admins read runtime config" on public.ocued_agent_runtime_config;
create policy "ocued admins read runtime config" on public.ocued_agent_runtime_config
  for select to authenticated using (public.is_ocued_admin());
revoke all on public.ocued_agent_runtime_config from public, anon, authenticated;
grant select on public.ocued_agent_runtime_config to authenticated;

create index if not exists ocued_agent_tasks_claim_idx
  on public.ocued_agent_tasks(status, retry_after, priority, created_at)
  where status in ('queued','in_progress');
create index if not exists ocued_agent_runs_active_idx
  on public.ocued_agent_runs(status, lease_expires_at)
  where status = 'running';

create or replace function public.ocued_agent_claim_next(
  p_worker_id text,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cfg public.ocued_agent_runtime_config%rowtype;
  v_task public.ocued_agent_tasks%rowtype;
  v_run public.ocued_agent_runs%rowtype;
  v_token uuid;
  v_now timestamptz := clock_timestamp();
  v_lease integer;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception using errcode = '42501', message = 'administrator_required';
  end if;
  if p_worker_id is null or length(btrim(p_worker_id)) not between 1 and 80
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120 then
    raise exception using errcode = '22023', message = 'invalid_claim_arguments';
  end if;

  select * into v_cfg from public.ocued_agent_runtime_config where singleton = true for update;
  if not found or not v_cfg.enabled or v_cfg.kill_switch then
    return jsonb_build_object('claimed', false, 'reason', 'runtime_disabled');
  end if;
  v_lease := v_cfg.lease_seconds;

  -- Idempotent retry after a lost response returns the same active claim.
  select * into v_run from public.ocued_agent_runs
   where idempotency_key = p_idempotency_key and status = 'running'
     and lease_expires_at > v_now and worker_id = p_worker_id
   limit 1;
  if found then
    select * into v_task from public.ocued_agent_tasks
     where id = v_run.task_id and status = 'in_progress'
       and claim_token = v_run.claim_token;
    if found then
      return jsonb_build_object(
        'claimed', true, 'task_id', v_task.id, 'run_id', v_run.id,
        'claim_token', v_run.claim_token, 'task_type', v_task.task_type,
        'title', v_task.title, 'attempt', v_run.attempt,
        'lease_expires_at', v_run.lease_expires_at
      );
    end if;
  end if;

  if exists (select 1 from public.ocued_agent_runs where idempotency_key = p_idempotency_key) then
    return jsonb_build_object('claimed', false, 'reason', 'idempotency_key_already_used');
  end if;

  -- Recover expired leases. Retries are bounded and delayed exponentially (capped at 15 min).
  for v_task in
    select * from public.ocued_agent_tasks
     where status = 'in_progress' and (lease_expires_at is null or lease_expires_at <= v_now)
     for update skip locked
  loop
    update public.ocued_agent_runs
       set status = 'failed', finished_at = v_now,
           error_code = 'lease_expired', summary = 'Worker lease expired; task recovered.'
     where task_id = v_task.id and status = 'running';
    update public.ocued_agent_tasks
       set status = case when attempt_count < max_attempts then 'queued' else 'failed' end,
           retry_after = v_now + make_interval(secs => least(900, 30 * (2 ^ greatest(attempt_count - 1, 0))::integer)),
           claimed_by = null, claim_token = null, lease_expires_at = null,
           heartbeat_at = null, last_error_code = 'lease_expired', updated_at = v_now
     where id = v_task.id;
    insert into public.ocued_agent_events(task_id, actor_kind, event_type, payload)
    values (v_task.id, 'system', 'task.lease_expired',
      jsonb_build_object('attempt_count', v_task.attempt_count, 'max_attempts', v_task.max_attempts));
  end loop;

  if (select count(*) from public.ocued_agent_runs where status = 'running' and lease_expires_at > v_now)
      >= v_cfg.max_concurrent_runs then
    return jsonb_build_object('claimed', false, 'reason', 'concurrency_limit');
  end if;

  select * into v_task from public.ocued_agent_tasks
   where status = 'queued' and retry_after <= v_now and attempt_count < max_attempts
   order by case priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
            created_at, id
   for update skip locked
   limit 1;
  if not found then
    return jsonb_build_object('claimed', false, 'reason', 'queue_empty');
  end if;

  v_token := gen_random_uuid();
  update public.ocued_agent_tasks
     set status = 'in_progress', attempt_count = attempt_count + 1,
         claimed_by = p_worker_id, claim_token = v_token,
         lease_expires_at = v_now + make_interval(secs => v_lease),
         heartbeat_at = v_now, updated_at = v_now
   where id = v_task.id returning * into v_task;

  insert into public.ocued_agent_runs(
    task_id, status, attempt, trigger_source, started_at,
    idempotency_key, worker_id, claim_token, lease_expires_at, heartbeat_at
  ) values (
    v_task.id, 'running', v_task.attempt_count, 'resume', v_now,
    p_idempotency_key, p_worker_id, v_token,
    v_now + make_interval(secs => v_lease), v_now
  ) returning * into v_run;

  insert into public.ocued_agent_events(task_id, run_id, actor_kind, event_type, payload)
  values (v_task.id, v_run.id, 'agent', 'task.claimed',
    jsonb_build_object('worker_id', p_worker_id, 'attempt', v_task.attempt_count,
                       'lease_expires_at', v_run.lease_expires_at));

  return jsonb_build_object(
    'claimed', true, 'task_id', v_task.id, 'run_id', v_run.id,
    'claim_token', v_token, 'task_type', v_task.task_type,
    'title', v_task.title, 'attempt', v_task.attempt_count,
    'lease_expires_at', v_run.lease_expires_at
  );
end;
$$;

create or replace function public.ocued_agent_heartbeat(
  p_task_id uuid, p_run_id uuid, p_claim_token uuid
) returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_lease integer;
  v_expiry timestamptz;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception using errcode = '42501', message = 'administrator_required';
  end if;
  select lease_seconds into v_lease from public.ocued_agent_runtime_config
   where singleton = true and enabled = true and kill_switch = false;
  if not found then
    raise exception using errcode = '55000', message = 'runtime_disabled';
  end if;

  update public.ocued_agent_tasks
     set heartbeat_at = clock_timestamp(),
         lease_expires_at = clock_timestamp() + make_interval(secs => v_lease),
         updated_at = clock_timestamp()
   where id = p_task_id and status = 'in_progress' and claim_token = p_claim_token
     and lease_expires_at > clock_timestamp();
  if not found then
    raise exception using errcode = '55000', message = 'claim_expired_or_invalid';
  end if;
  update public.ocued_agent_runs
     set heartbeat_at = clock_timestamp(),
         lease_expires_at = clock_timestamp() + make_interval(secs => v_lease)
   where id = p_run_id and task_id = p_task_id and status = 'running'
     and claim_token = p_claim_token;
  if not found then
    raise exception using errcode = '55000', message = 'run_not_active';
  end if;
  select lease_expires_at into v_expiry from public.ocued_agent_tasks where id = p_task_id;
  insert into public.ocued_agent_events(task_id, run_id, actor_kind, event_type, payload)
  values (p_task_id, p_run_id, 'agent', 'task.heartbeat', jsonb_build_object('lease_expires_at', v_expiry));
  return v_expiry;
end;
$$;

create or replace function public.ocued_agent_finish(
  p_task_id uuid, p_run_id uuid, p_claim_token uuid,
  p_outcome text, p_summary text default null, p_error_code text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_task public.ocued_agent_tasks%rowtype;
  v_run public.ocued_agent_runs%rowtype;
  v_now timestamptz := clock_timestamp();
  v_task_status text;
  v_run_status text;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception using errcode = '42501', message = 'administrator_required';
  end if;
  if p_outcome is null or p_outcome not in ('succeeded','failed','blocked','cancelled')
     or (p_summary is not null and length(p_summary) > 4000)
     or (p_error_code is not null and length(p_error_code) > 120) then
    raise exception using errcode = '22023', message = 'invalid_finish_arguments';
  end if;

  select * into v_task from public.ocued_agent_tasks
   where id = p_task_id and status = 'in_progress'
     and claim_token = p_claim_token and lease_expires_at > v_now
   for update;
  if not found then
    raise exception using errcode = '55000', message = 'claim_expired_or_invalid';
  end if;
  select * into v_run from public.ocued_agent_runs
   where id = p_run_id and task_id = p_task_id and status = 'running'
     and claim_token = p_claim_token for update;
  if not found then
    raise exception using errcode = '55000', message = 'run_not_active';
  end if;

  v_task_status := case
    when p_outcome = 'succeeded' then 'completed'
    when p_outcome = 'blocked' then 'blocked'
    when p_outcome = 'cancelled' then 'cancelled'
    when v_task.attempt_count < v_task.max_attempts then 'queued'
    else 'failed' end;
  v_run_status := case when p_outcome = 'succeeded' then 'succeeded'
                       when p_outcome = 'cancelled' then 'cancelled' else 'failed' end;

  update public.ocued_agent_runs
     set status = v_run_status, finished_at = v_now,
         summary = p_summary, error_code = case when p_outcome = 'failed' then coalesce(p_error_code,'task_failed') else p_error_code end
   where id = p_run_id;

  update public.ocued_agent_tasks
     set status = v_task_status,
         retry_after = case when p_outcome = 'failed' and v_task_status = 'queued'
           then v_now + make_interval(secs => least(900, 30 * (2 ^ greatest(v_task.attempt_count - 1, 0))::integer))
           else retry_after end,
         claimed_by = null, claim_token = null, lease_expires_at = null,
         heartbeat_at = null,
         last_error_code = case when p_outcome = 'failed' then coalesce(p_error_code,'task_failed') else null end,
         updated_at = v_now
   where id = p_task_id;

  insert into public.ocued_agent_events(task_id, run_id, actor_kind, event_type, payload)
  values (p_task_id, p_run_id, 'agent', 'task.' || p_outcome,
    jsonb_build_object('task_status', v_task_status, 'summary', p_summary,
                       'error_code', p_error_code, 'attempt', v_task.attempt_count));
  return jsonb_build_object('task_id', p_task_id, 'run_id', p_run_id,
                            'task_status', v_task_status, 'run_status', v_run_status);
end;
$$;

revoke all on function public.ocued_agent_claim_next(text,text) from public, anon;
revoke all on function public.ocued_agent_heartbeat(uuid,uuid,uuid) from public, anon;
revoke all on function public.ocued_agent_finish(uuid,uuid,uuid,text,text,text) from public, anon;
grant execute on function public.ocued_agent_claim_next(text,text) to authenticated;
grant execute on function public.ocued_agent_heartbeat(uuid,uuid,uuid) to authenticated;
grant execute on function public.ocued_agent_finish(uuid,uuid,uuid,text,text,text) to authenticated;

comment on table public.ocued_agent_runtime_config is
  'Singleton safety gate. Defaults disabled with kill switch engaged; no authenticated client can change it.';
comment on function public.ocued_agent_claim_next(text,text) is
  'Atomic allowlisted task claim with idempotency, lease recovery, bounded retries and concurrency cap. Admin only.';
comment on function public.ocued_agent_heartbeat(uuid,uuid,uuid) is
  'Extends a valid active task lease; admin only.';
comment on function public.ocued_agent_finish(uuid,uuid,uuid,text,text,text) is
  'Finishes a valid leased run and applies bounded retry policy; admin only.';

commit;
