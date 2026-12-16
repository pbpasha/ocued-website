-- OcuEd Master Agent Phase 2A patch: tighten idempotency and lease recovery.
-- Applied after 20261216_025_master_agent_resumable_worker.sql.
begin;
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


commit;
