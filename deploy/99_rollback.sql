-- OcuEd EMERGENCY ROLLBACK (only if the deploy must be undone)
--
-- Undoes deploy/02_ocued_deploy.sql (migrations 001-004) and puts back the permissions,
-- policies, triggers and table settings recorded by deploy/00_backup_snapshot.sql.
-- The existing rows in profiles, thesis_requests and admin_users are kept.
--
-- It REFUSES to run when:
--   * the confirmation below is not changed to YES;
--   * there is no snapshot (deploy/00_backup_snapshot.sql was not run before the deploy);
--   * any new OcuEd table holds data (thesis updates, messages, payments, conferences, quiz,
--     digest, thesis production). That data would be lost, so export it first and empty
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
  v_stamp text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS');
  v_new_tables text[] := array['production_references', 'production_reviews', 'production_versions',
    'production_stages', 'production_projects', 'payments', 'thesis_messages', 'thesis_updates',
    'conferences', 'quiz_questions', 'digest_posts'];
begin
  if current_setting('ocued.rollback_confirm', true) is distinct from 'YES' then
    raise exception 'OcuEd rollback: not confirmed. Change NO to YES on the set_config line and run again. Nothing was changed.';
  end if;
  if to_regclass('ocued_backup.table_grants') is null or to_regclass('ocued_backup.column_grants') is null
     or to_regclass('ocued_backup.table_settings') is null or to_regclass('ocued_backup.columns') is null then
    raise exception 'OcuEd rollback: no snapshot in schema ocued_backup. Nothing was changed. Restore from a backup instead (docs/INDEPENDENT_SETUP.md).';
  end if;

  -- >>> module guard (deploy/manifest.txt): refuse while any OcuEd module is installed >>>
  -- Modules (Thesis AI, ORIE, ...) depend on the core and must be rolled back first, newest first,
  -- with their own deploy/9x_<module>_rollback.sql. A module is detected as either
  --   * a public function absent from the snapshot that this rollback does not own
  --     (it owns only ocued_*, prod_* and respond_to_quotation), or
  --   * any object outside the core that depends on a table or function this rollback drops
  --     (foreign key, view, trigger, policy, column default, index, relation).
  -- Checked before anything is changed; the list is kept in a transaction-local setting.
  perform set_config('ocued.rollback_modules', coalesce((
    with core_rel as (
      select c.oid from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relname = any (v_new_tables || array['ocued_audit_log'])),
    core_fn as (
      select p.oid from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
         and (p.proname like 'ocued\_%' or p.proname like 'prod\_%' or p.proname = 'respond_to_quotation')
         and p.oid::regprocedure::text not in (select signature from ocued_backup.functions)),
    core_obj(classid, oid) as (
      select 'pg_class'::regclass, oid from core_rel
      union all select 'pg_type'::regclass, c.reltype from pg_class c where c.oid in (select oid from core_rel)
      union all select 'pg_proc'::regclass, oid from core_fn),
    items(item) as (
      select 'function ' || p.oid::regprocedure::text from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
         and not (p.proname like 'ocued\_%' or p.proname like 'prod\_%' or p.proname = 'respond_to_quotation')
         and p.oid::regprocedure::text not in (select signature from ocued_backup.functions)
      union all
      select case d.classid
        when 'pg_constraint'::regclass then (select 'constraint ' || con.conname || ' on ' || con.conrelid::regclass::text
            from pg_constraint con where con.oid = d.objid and con.conrelid <> 0
              and con.conrelid not in (select oid from core_rel) and con.conname not like 'ocued\_%')
        when 'pg_rewrite'::regclass then (select 'view ' || rw.ev_class::regclass::text
            from pg_rewrite rw where rw.oid = d.objid and rw.ev_class not in (select oid from core_rel))
        when 'pg_trigger'::regclass then (select 'trigger ' || tg.tgname || ' on ' || tg.tgrelid::regclass::text
            from pg_trigger tg where tg.oid = d.objid and tg.tgname not like 'ocued\_%'
              and tg.tgrelid not in (select oid from core_rel))
        when 'pg_policy'::regclass then (select 'policy "' || pol.polname || '" on ' || pol.polrelid::regclass::text
            from pg_policy pol where pol.oid = d.objid and pol.polrelid not in (select oid from core_rel)
              and pol.polname not like 'ocued %')
        when 'pg_attrdef'::regclass then (select 'column default on ' || ad.adrelid::regclass::text
            from pg_attrdef ad where ad.oid = d.objid and ad.adrelid not in (select oid from core_rel))
        when 'pg_class'::regclass then (select 'relation ' || c.oid::regclass::text
            from pg_class c where c.oid = d.objid and c.relkind in ('r', 'p', 'v', 'm', 'f', 'i')
              and c.oid not in (select oid from core_rel)
              and not (c.relkind = 'i' and exists (select 1 from pg_index x where x.indexrelid = c.oid
                                                    and x.indrelid in (select oid from core_rel))))
      end
      from pg_depend d join core_obj o on d.refclassid = o.classid and d.refobjid = o.oid
      where d.deptype in ('n', 'a'))
    select left(string_agg(distinct item, ', '), 800) from items where item is not null), ''), true);
  if current_setting('ocued.rollback_modules', true) <> '' then
    raise exception 'OcuEd rollback: an OcuEd module is still installed (%). Roll back the modules first, newest first (deploy/9x_<module>_rollback.sql), then run this file again. Nothing was changed.',
      current_setting('ocued.rollback_modules', true);
  end if;
  -- <<< module guard <<<

  -- 1. Refuse if a new OcuEd table holds data.
  foreach t in array v_new_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('select count(*) from public.%I', t) into v_rows;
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
  for r in select column_name from information_schema.columns
           where table_schema = 'public' and table_name = 'thesis_requests'
             and column_name in ('quotation_accepted_amount', 'quotation_responded_at')
             and column_name not in (select b.column_name from ocued_backup.columns b where b.table_name = 'thesis_requests') loop
    execute format('alter table public.thesis_requests drop column %I', r.column_name);
  end loop;

  -- 6. Functions OcuEd added (only names OcuEd uses, and only ones absent from the snapshot).
  for r in select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and (p.proname like 'ocued\_%' or p.proname like 'prod\_%' or p.proname = 'respond_to_quotation')
             and p.oid::regprocedure::text not in (select signature from ocued_backup.functions) loop
    execute format('drop function %s', r.sig);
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
