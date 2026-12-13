-- OcuEd Thesis AI deployment step 1: PREFLIGHT CHECK for migration 005 (read-only)
-- Reads the system catalogue and counts rows. Creates, changes and deletes nothing.
-- Shows no personal data. Every row is PASS, INFO, WARN or STOP.
-- Do not run deploy/thesis_ai/05_deploy.sql if any row says STOP. Send WARN rows to your developer if unsure.
--
-- Where: Supabase Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
-- It is safe to run before and after migration 005 (after it, row 14 says it is already applied).
with
tai_tables(t) as (
  select unnest(array['tai_templates', 'tai_theses', 'tai_chapters', 'tai_sections', 'tai_section_versions', 'tai_reviews'])
),
prereq_fn(sig, from_migration) as (
  values ('public.is_ocued_admin()', 'live'), ('public.ocued_is_api_call()', '002'),
         ('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)', '002'), ('public.ocued_touch_updated_at()', '002'),
         ('public.prod_create_project(uuid)', '003'), ('public.prod_placeholder_count(text)', '003'),
         ('public.prod_stage_keys()', '003'), ('public.prod_immutable()', '003'),
         ('public.prod_review_version(uuid,text,text,boolean)', '003'), ('public.ocued_guard_profile()', '004'),
         ('auth.uid()', 'Supabase'), ('gen_random_uuid()', 'PostgreSQL')
),
prereq_tbl(t) as (
  values ('public.ocued_audit_log'), ('public.production_projects'), ('public.production_stages'),
         ('public.production_versions'), ('public.production_reviews'), ('public.production_references'),
         ('public.thesis_requests'), ('public.admin_users')
),
present as (
  select t, to_regclass('public.' || t) is not null as here,
         exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t
                 and p.policyname = 'ocued admin reads ' || t) as ours
  from tai_tables
),
checks(ord, status, check_name, detail) as (
  select 1, case when current_setting('server_version_num')::int >= 140000 then 'PASS' else 'STOP' end,
         'PostgreSQL 14 or later', current_setting('server_version')
  union all
  select 2, case when not exists (select 1 from prereq_fn where to_regprocedure(sig) is null) then 'PASS' else 'STOP' end,
         'functions migration 005 builds on exist (001-004 deployed)',
         'missing: ' || coalesce((select string_agg(sig || ' (' || from_migration || ')', ', ') from prereq_fn where to_regprocedure(sig) is null), 'none')
  union all
  select 3, case when not exists (select 1 from prereq_tbl where to_regclass(t) is null) then 'PASS' else 'STOP' end,
         'tables migration 005 builds on exist',
         'missing: ' || coalesce((select string_agg(t, ', ') from prereq_tbl where to_regclass(t) is null), 'none')
  union all
  select 4, case when (select p.prosecdef from pg_proc p where p.oid = to_regprocedure('public.is_ocued_admin()')) then 'PASS' else 'WARN' end,
         'is_ocued_admin() is SECURITY DEFINER', 'If WARN: send its definition to your developer'
  union all
  select 5, case when to_regclass('public.admin_users') is not null
                  and (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.admin_users', false, true, '')))[1]::text::int > 0
              then 'PASS' else 'STOP' end,
         'at least one administrator in admin_users',
         case when to_regclass('public.admin_users') is not null
              then (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.admin_users', false, true, '')))[1]::text || ' admin(s)' end
  union all
  select 6, case when to_regprocedure('public.prod_stage_keys()') is not null
                  and (xpath('/row/c/text()', query_to_xml('select array_length(public.prod_stage_keys(), 1) as c', false, true, '')))[1]::text = '8'
              then 'PASS' else 'STOP' end,
         'Thesis Production has its eight stages', null
  union all
  select 7, case when (select count(*) from information_schema.columns where table_schema = 'public'
                        and ((table_name = 'production_projects' and column_name = 'id') or (table_name = 'production_versions' and column_name = 'id')
                             or (table_name = 'thesis_requests' and column_name = 'id'))
                        and data_type = 'uuid') = 3 then 'PASS' else 'STOP' end,
         'production_projects.id, production_versions.id and thesis_requests.id are uuid', null
  union all
  select 8, case when (select count(*) from pg_roles where rolname in ('anon', 'authenticated')) = 2 then 'PASS' else 'STOP' end,
         'Supabase API roles anon and authenticated exist', null
  union all
  select 9, case when not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relforcerowsecurity
                  and c.relname in ('production_projects', 'production_stages', 'production_versions', 'thesis_requests', 'ocued_audit_log'))
              then 'PASS' else 'WARN' end,
         'production tables, thesis_requests and the audit log do not FORCE RLS',
         'If WARN: re-run migration 004 first (Thesis AI functions read these tables as their owner)'
  union all
  select 10, case when not exists (select 1 from present where here and not ours) then 'PASS' else 'STOP' end,
         'no unrelated tables use the Thesis AI names',
         'conflicts: ' || coalesce((select string_agg(t, ', ') from present where here and not ours), 'none')
  union all
  select 11, case when not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'f')
                  and c.relname like 'tai\_%' and c.relname not in (select t from tai_tables)) then 'PASS' else 'WARN' end,
         'no other tai_* tables or views in public',
         (select string_agg(c.relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'f')
           and c.relname like 'tai\_%' and c.relname not in (select t from tai_tables))
  union all
  select 12, case when (select count(*) from present where here) in (0, 6) then 'PASS' else 'STOP' end,
         'Thesis AI tables are either all absent or all present (no partial install)',
         (select count(*) from present where here)::text || ' of 6 present'
  union all
  select 13, case when to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)') is null
                    or not has_function_privilege('authenticated', to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)'), 'execute')
              then 'PASS' else 'WARN' end,
         'the audit writer is not callable by signed-in users (002 hardening in place)', null
  union all
  select 14, 'INFO', 'migration 005 status',
         case (select count(*) from present where here)
           when 0 then 'not applied yet'
           when 6 then 'already applied: re-running 05_deploy.sql is safe and changes no Thesis AI data'
           else 'partially present' end
  union all
  select 15, 'INFO', 'Thesis AI rows',
         case when (select count(*) from present where here) = 6 then
           (select string_agg(t || '=' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, '')))[1]::text, ', ' order by t)
              from tai_tables)
         else 'none (tables not present)' end
  union all
  select 16, 'INFO', 'production projects',
         case when to_regclass('public.production_projects') is not null
              then (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.production_projects', false, true, '')))[1]::text end
  union all
  select 17, 'INFO', 'event triggers',
         (select string_agg(evtname || ' (' || case evtenabled when 'D' then 'disabled' else 'enabled' end || ')', ', ') from pg_event_trigger)
  union all
  select 18, 'INFO', 'snapshot for deploy/99_rollback.sql (schema ocued_backup)',
         case when to_regnamespace('ocued_backup') is not null then 'present' else 'absent' end
)
select status, check_name, coalesce(detail, '') as detail from checks order by ord;
