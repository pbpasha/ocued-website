-- Run after the OcuEd Master Agent Phase 1 migration on staging.
do $$
declare
  t text;
begin
  foreach t in array array['ocued_agent_tasks','ocued_agent_runs','ocued_agent_events','ocued_agent_approvals'] loop
    if not exists (
      select 1 from pg_class c
      where c.oid = format('public.%I', t)::regclass
        and c.relrowsecurity
    ) then
      raise exception 'RLS is not enabled on %', t;
    end if;
    if has_table_privilege('anon', format('public.%I', t), 'select')
       or has_table_privilege('anon', format('public.%I', t), 'insert')
       or has_table_privilege('anon', format('public.%I', t), 'update')
       or has_table_privilege('anon', format('public.%I', t), 'delete') then
      raise exception 'anon has an unexpected privilege on %', t;
    end if;
    if has_table_privilege('authenticated', format('public.%I', t), 'delete') then
      raise exception 'authenticated can delete rows from %', t;
    end if;
    if not exists (
      select 1 from pg_policy p
      where p.polrelid = format('public.%I', t)::regclass
        and p.polname like 'ocued admins %'
    ) then
      raise exception 'Admin-only RLS policy missing on %', t;
    end if;
  end loop;

  if has_table_privilege('authenticated','public.ocued_agent_events','update') then
    raise exception 'Agent events must be append-only';
  end if;
  if not has_table_privilege('authenticated','public.ocued_agent_events','insert') then
    raise exception 'Authenticated admin gateway needs event insert privilege';
  end if;
  if not has_table_privilege('authenticated','public.ocued_agent_tasks','update') then
    raise exception 'Task status updates are not granted';
  end if;
  if not has_table_privilege('authenticated','public.ocued_agent_approvals','update') then
    raise exception 'Approval decisions are not granted';
  end if;
end $$;
