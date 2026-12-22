-- OcuEd EMERGENCY ROLLBACK (only if the deploy must be undone)
--
-- Undoes deploy/02_ocued_deploy.sql (the core OcuEd deployment bundle) and puts back the permissions,
-- policies, triggers and table settings recorded by deploy/00_backup_snapshot.sql.
-- The existing rows in profiles, thesis_requests and admin_users are kept.
--
-- It REFUSES to run when:
--   * the confirmation below is not changed to YES;
--   * there is no snapshot (deploy/00_backup_snapshot.sql was not run before the deploy);
--   * any new OcuEd table holds data (thesis updates, messages, payments, conferences, quiz,
--     digest, thesis production, university guidelines). That data would be lost, so export it first and empty
--     the tables yourself; this script will not delete it for you.
-- The audit log and any accepted-quotation amounts are copied into ocued_backup first.
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file.
-- Then change NO to YES on the line below and Run. One transaction: all or nothing.
-- The Dashboard may warn that the query contains destructive operations: that is
-- expected for this file only.

begin;
select set_config('ocued.rollback_confirm', 'NO', true) as confirmation;   -- <- change NO to YES to run

do $$
declare
  t text;
  r record;
  v_rows bigint;
  acl_row record;
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS');
  -- Manual Thesis child tables must be dropped before their parent tables so their
  -- shared ocued_touch_updated_at() triggers are removed before the function cleanup.
  v_new_tables text[] := array['ocued_ai_chat_usage','thesis_brain_items','thesis_brain_settings','thesis_request_details','manual_thesis_qc_reviews','manual_thesis_references','manual_thesis_chapter_versions','manual_thesis_chapters','manual_thesis_documents','manual_thesis_projects',
    'production_statistics_runs','production_dataset_variables','production_datasets','production_research_tables','production_illustration_versions','production_illustrations','thesis_selection_cases','production_publications','production_knowledge','production_references','production_reviews','production_versions',
    'production_stages', 'production_projects', 'payments', 'thesis_messages', 'thesis_updates',
    'thesis_compass_refs', 'thesis_compass_topics', 'conferences', 'quiz_attempts', 'quiz_questions', 'digest_posts', 'university_guidelines'];
begin
  if current_setting('ocued.rollback_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd rollback: not confirmed. Change NO to YES on the set_config line and run again. Nothing was changed.';
  end if;
  if to_regclass('public.orie_providers') is not null or to_regclass('public.orie_conference_sources') is not null then
    raise exception 'OcuEd emergency rollback: ORIE is installed and depends on this. Run deploy/orie/97_orie_rollback.sql first. Nothing was changed.';
  end if;
  if to_regclass('ocued_backup.table_grants') is null or to_regclass('ocued_backup.column_grants') is null
     or to_regclass('ocued_backup.table_settings') is null or to_regclass('ocued_backup.columns') is null then
    raise exception 'OcuEd rollback: no snapshot in schema ocued_backup. Nothing was changed. Restore from a backup instead (docs/INDEPENDENT_SETUP.md).';
  end if;

  -- The private figures bucket must also be empty before rollback.
  if to_regclass('storage.objects') is not null then
    execute 'select count(*) from storage.objects where bucket_id in (''ocued-thesis-figures'',''ocued-thesis-datasets'',''thesis-intake'',''ocued-manual-thesis'')' into v_rows;
    if v_rows > 0 then
      raise exception 'OcuEd rollback: private thesis figures / datasets / intake buckets contain % object(s). Export and empty them first. Nothing was changed.', v_rows;
    end if;
  end if;

  -- 1. Refuse if a new OcuEd table holds data.
  foreach t in array v_new_tables loop
    if to_regclass('public.' || t) is not null then
      -- The OcuEd standard library (migration 050) is shipped data, not user data: it does not block a rollback.
      if t = 'thesis_brain_items' and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'thesis_brain_items' and column_name = 'standard') then
        execute 'select count(*) from public.thesis_brain_items where not standard' into v_rows;
      else
        execute format('select count(*) from public.%I', t) into v_rows;
      end if;
      if v_rows > 0 then
        raise exception 'OcuEd rollback: public.% holds % row(s). Export and empty it first. Nothing was changed.', t, v_rows;
      end if;
    end if;
  end loop;

  -- 2. Keep copies of what would otherwise be lost.
  if to_regclass('public.ocued_audit_log') is not null then
    execute format('create table ocued_backup.%I as select * from public.ocued_audit_log', 'rollback_audit_log_' || v_stamp);
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'thesis_requests'
             and column_name = 'quotation_accepted_amount')
     and not exists (select 1 from ocued_backup.columns where table_name = 'thesis_requests' and column_name = 'quotation_accepted_amount') then
    execute format('create table ocued_backup.%I as select id, quotation_accepted_amount, quotation_responded_at
                    from public.thesis_requests where quotation_accepted_amount is not null or quotation_responded_at is not null',
                   'rollback_quote_responses_' || v_stamp);
  end if;
  execute 'revoke all on all tables in schema ocued_backup from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on all tables in schema ocued_backup from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on all tables in schema ocued_backup from authenticated'; end if;

  -- 3. Triggers OcuEd added to the existing tables.
  for r in select t.tgname, t.tgrelid::regclass::text as rel from pg_trigger t
           where not t.tgisinternal and t.tgname like 'ocued\_%'
             and t.tgrelid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass, 'public.admin_users'::regclass)
             and not exists (select 1 from ocued_backup.triggers b where b.trigger_name = t.tgname and b.table_name = t.tgrelid::regclass::text) loop
    execute format('drop trigger %I on %s', r.tgname, r.rel);
  end loop;

  -- Remove only the empty private image bucket and its policies.
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "ocued admins read thesis figures" on storage.objects';
    execute 'drop policy if exists "ocued admins upload thesis figures" on storage.objects';
    execute 'drop policy if exists "ocued admins read thesis datasets" on storage.objects';
    execute 'drop policy if exists "ocued admins upload thesis datasets" on storage.objects';
    execute 'drop policy if exists "Students upload own thesis intake documents" on storage.objects';
    execute 'drop policy if exists "Students read own thesis intake documents" on storage.objects';
    execute 'drop policy if exists "Students update own thesis intake documents" on storage.objects';
    execute 'drop policy if exists "Students delete own thesis intake documents" on storage.objects';
    execute 'drop policy if exists "manual thesis admin reads private files" on storage.objects';
    execute 'drop policy if exists "manual thesis admin uploads private files" on storage.objects';
    execute 'drop policy if exists "manual thesis admin updates private files" on storage.objects';
    execute 'drop policy if exists "manual thesis admin deletes private files" on storage.objects';
    execute 'drop policy if exists "admins delete thesis intake documents" on storage.objects';
  end if;
  if to_regclass('storage.buckets') is not null then
    execute 'delete from storage.buckets where id in (''ocued-thesis-figures'',''ocued-thesis-datasets'',''thesis-intake'',''ocued-manual-thesis'')';
  end if;

  -- 3b. Trigger added to the existing thesis_requests table by migration 028.
  execute 'drop trigger if exists manual_thesis_request_project on public.thesis_requests';

  -- 4. The new tables (empty, checked above) and the audit log.
  if to_regclass('public.production_stages') is not null then
    -- production_stages <-> production_versions reference each other.
    execute 'alter table public.production_stages drop constraint if exists production_stages_approved_version_fkey';
  end if;
  foreach t in array v_new_tables || array['ocued_audit_log'] loop
    execute format('drop table if exists public.%I', t);
  end loop;

  -- 5. Policies, constraints and columns OcuEd added to the existing tables.
  for r in select p.policyname, p.tablename from pg_policies p
           where p.schemaname = 'public' and p.tablename in ('profiles', 'thesis_requests', 'admin_users')
             and p.policyname like 'ocued %'
             and not exists (select 1 from ocued_backup.policies b where b.table_name = p.tablename and b.policy_name = p.policyname) loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in select c.conname, c.conrelid::regclass::text as rel from pg_constraint c
           where c.conrelid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass, 'public.admin_users'::regclass)
             and c.conname like 'ocued\_%'
             and not exists (select 1 from ocued_backup.constraints b where b.constraint_name = c.conname and b.table_name = c.conrelid::regclass::text) loop
    execute format('alter table %s drop constraint %I', r.rel, r.conname);
  end loop;
  for r in select c.table_name, c.column_name from information_schema.columns c
           where c.table_schema = 'public' and c.table_name in ('profiles', 'thesis_requests', 'admin_users')
             and not exists (select 1 from ocued_backup.columns b where b.table_name = c.table_name and b.column_name = c.column_name) loop
    execute format('alter table public.%I drop column %I', r.table_name, r.column_name);
  end loop;

  -- 6. Functions OcuEd added (only names OcuEd uses, and only ones absent from the snapshot).
  for r in select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and (p.proname like 'ocued\_%' or p.proname like 'prod\_%' or p.proname like 'manual_thesis\_%' or p.proname like 'thesis_compass\_%' or p.proname like 'thesis_brain\_%' or p.proname = 'respond_to_quotation')
             and p.oid::regprocedure::text not in (select signature from ocued_backup.functions) loop
    execute format('drop function %s', r.sig);
  end loop;

  -- 6b. Restore definitions and execute grants for pre-existing functions replaced by migrations.
  for r in
    select b.signature, b.definition, b.acl
    from ocued_backup.functions b
    join pg_proc p on p.oid = to_regprocedure(b.signature)
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and pg_get_functiondef(p.oid) is distinct from b.definition
  loop
    execute r.definition;
    -- Rebuild the function ACL from the pre-deploy snapshot (including PUBLIC).
    execute format('revoke all on function %s from public', r.signature);
    -- The loop target is scalar text (role name), not a record.
    for t in
      select distinct coalesce(grantee.rolname, 'PUBLIC') as role_name
      from pg_proc p
      cross join lateral aclexplode(coalesce(p.proacl, '{}'::aclitem[])) a
      left join pg_roles grantee on grantee.oid = a.grantee
      where p.oid = to_regprocedure(r.signature)
    loop
      if t <> 'PUBLIC' then
        execute format('revoke all on function %s from %I', r.signature, t);
      end if;
    end loop;
    if r.acl is not null then
      for acl_row in
        select coalesce(grantee.rolname, 'PUBLIC') as role_name,
               a.privilege_type, a.is_grantable
        from aclexplode(r.acl) a
        left join pg_roles grantee on grantee.oid = a.grantee
      loop
        execute format('grant %s on function %s to %s%s',
          acl_row.privilege_type, r.signature,
          case when acl_row.role_name = 'PUBLIC' then 'PUBLIC' else quote_ident(acl_row.role_name) end,
          case when acl_row.is_grantable then ' WITH GRANT OPTION' else '' end);
      end loop;
    end if;
  end loop;

  -- 7. Permissions of the API roles on the existing tables, exactly as recorded.
  foreach t in array array['profiles', 'thesis_requests', 'admin_users'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    for r in select a.attname from pg_attribute a
             where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped loop
      execute format('revoke all (%I) on public.%I from anon, authenticated', r.attname, t);
    end loop;
  end loop;
  for r in select * from ocued_backup.table_grants loop
    execute format('grant %s on public.%I to %I', r.privilege, r.table_name, r.grantee);
  end loop;
  for r in select * from ocued_backup.column_grants loop
    execute format('grant %s (%I) on public.%I to %I', r.privilege, r.column_name, r.table_name, r.grantee);
  end loop;

  -- 8. RLS settings as recorded.
  for r in select * from ocued_backup.table_settings loop
    execute format('alter table public.%I %s row level security', r.table_name, case when r.rls then 'enable' else 'disable' end);
    execute format('alter table public.%I %s row level security', r.table_name, case when r.force_rls then 'force' else 'no force' end);
  end loop;

  -- 9. Self-check: anything still different from the snapshot aborts the whole rollback.
  if exists (
       (select table_name, policy_name, cmd, qual, with_check from ocued_backup.policies
         where table_name in ('profiles', 'thesis_requests', 'admin_users')
        except
        select tablename::text, policyname::text, cmd::text, qual::text, with_check::text from pg_policies
         where schemaname = 'public' and tablename in ('profiles', 'thesis_requests', 'admin_users'))
       union all
       (select tablename::text, policyname::text, cmd::text, qual::text, with_check::text from pg_policies
         where schemaname = 'public' and tablename in ('profiles', 'thesis_requests', 'admin_users')
        except
        select table_name, policy_name, cmd, qual, with_check from ocued_backup.policies
         where table_name in ('profiles', 'thesis_requests', 'admin_users'))) then
    raise exception 'OcuEd rollback: policies differ from the snapshot after rollback. Nothing was changed.';
  end if;
  if exists (
       (select c.relname::text, ro.rolname::text, a.privilege_type::text
          from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles ro on ro.oid = a.grantee
         where c.oid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass, 'public.admin_users'::regclass)
           and ro.rolname in ('anon', 'authenticated')
        except select table_name, grantee, privilege from ocued_backup.table_grants)
       union all
       (select table_name, grantee, privilege from ocued_backup.table_grants
        except
        select c.relname::text, ro.rolname::text, a.privilege_type::text
          from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles ro on ro.oid = a.grantee
         where c.oid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass, 'public.admin_users'::regclass)
           and ro.rolname in ('anon', 'authenticated'))) then
    raise exception 'OcuEd rollback: table permissions differ from the snapshot after rollback. Nothing was changed.';
  end if;
  if exists (select 1 from pg_trigger t where not t.tgisinternal
               and t.tgrelid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass, 'public.admin_users'::regclass)
               and not exists (select 1 from ocued_backup.triggers b where b.trigger_name = t.tgname and b.table_name = t.tgrelid::regclass::text))
     or exists (select 1 from ocued_backup.triggers b where b.table_name = 'auth.users'
               and not exists (select 1 from pg_trigger t where t.tgrelid = 'auth.users'::regclass and t.tgname = b.trigger_name)) then
    raise exception 'OcuEd rollback: triggers differ from the snapshot after rollback. Nothing was changed.';
  end if;
end $$;

commit;

select 'ROLLED BACK' as result,
       (select count(*) from public.profiles) as profiles_rows,
       (select count(*) from public.thesis_requests) as thesis_requests_rows,
       (select profiles_rows from ocued_backup.meta) as profiles_rows_at_snapshot,
       (select thesis_requests_rows from ocued_backup.meta) as thesis_requests_rows_at_snapshot;
