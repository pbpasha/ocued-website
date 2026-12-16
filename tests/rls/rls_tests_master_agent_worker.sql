-- Run after 20261216_025_master_agent_resumable_worker.sql on isolated staging.
-- Catalog-only assertions: no task rows are inserted or modified.
do $$
declare
  t text;
  f record;
  v_cfg record;
begin
  foreach t in array array[
    'ocued_agent_tasks','ocued_agent_runs','ocued_agent_events',
    'ocued_agent_approvals','ocued_agent_runtime_config'
  ] loop
    if not exists (
      select 1 from pg_class c
      where c.oid = format('public.%I', t)::regclass and c.relrowsecurity
    ) then raise exception 'RLS is not enabled on %', t; end if;

    if has_table_privilege('anon', format('public.%I', t), 'select')
       or has_table_privilege('anon', format('public.%I', t), 'insert')
       or has_table_privilege('anon', format('public.%I', t), 'update')
       or has_table_privilege('anon', format('public.%I', t), 'delete') then
      raise exception 'anon has an unexpected privilege on %', t;
    end if;
  end loop;

  if has_table_privilege('authenticated','public.ocued_agent_runtime_config','insert')
     or has_table_privilege('authenticated','public.ocued_agent_runtime_config','update')
     or has_table_privilege('authenticated','public.ocued_agent_runtime_config','delete') then
    raise exception 'Authenticated clients must not change runtime safety configuration';
  end if;
  if not has_table_privilege('authenticated','public.ocued_agent_runtime_config','select') then
    raise exception 'Admin status panel cannot read runtime safety configuration';
  end if;

  if has_table_privilege('authenticated','public.ocued_agent_events','update')
     or has_table_privilege('authenticated','public.ocued_agent_events','delete') then
    raise exception 'Agent events must remain append-only';
  end if;
  if has_table_privilege('authenticated','public.ocued_agent_tasks','delete')
     or has_table_privilege('authenticated','public.ocued_agent_runs','delete')
     or has_table_privilege('authenticated','public.ocued_agent_approvals','delete') then
    raise exception 'Authenticated clients must not delete agent control-plane records';
  end if;

  select enabled, kill_switch, max_concurrent_runs, lease_seconds
    into v_cfg from public.ocued_agent_runtime_config where singleton = true;
  if not found or v_cfg.enabled or not v_cfg.kill_switch then
    raise exception 'Runtime must initialize disabled with kill switch engaged';
  end if;
  if v_cfg.max_concurrent_runs not between 1 and 2
     or v_cfg.lease_seconds not between 60 and 900 then
    raise exception 'Runtime safety limits are outside their allowed range';
  end if;

  for f in select * from (values
    ('ocued_agent_claim_next','text, text'),
    ('ocued_agent_heartbeat','uuid, uuid, uuid'),
    ('ocued_agent_finish','uuid, uuid, uuid, text, text, text')
  ) as expected(fn_name, arg_types) loop
    if not exists (
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = f.fn_name
        and oidvectortypes(p.proargtypes) = f.arg_types
        and p.prosecdef
        and has_function_privilege('authenticated', p.oid, 'execute')
        and not has_function_privilege('anon', p.oid, 'execute')
    ) then
      raise exception 'Worker RPC %(%): missing, unsafe, or incorrectly granted', f.fn_name, f.arg_types;
    end if;
  end loop;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.ocued_agent_tasks'::regclass
       and pg_get_constraintdef(oid) ilike '%task_type%'
       and pg_get_constraintdef(oid) ilike '%repository_health%'
       and pg_get_constraintdef(oid) ilike '%student_regression%'
       and pg_get_constraintdef(oid) ilike '%orie_regression%'
  ) then
    raise exception 'Task type allowlist constraint is missing';
  end if;
end $$;
