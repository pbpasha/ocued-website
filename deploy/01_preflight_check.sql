-- OcuEd deployment step 1: PREFLIGHT CHECK (read-only)
-- Reads the system catalogue and counts rows. Creates, changes and deletes nothing.
-- Shows no personal data. Every row is PASS, INFO, WARN or STOP.
-- Do not run step 2 if any row says STOP. Send the WARN rows to your developer if unsure.
with
fn as (
  select p.oid, p.prosecdef, p.pronargs, pg_get_functiondef(p.oid) as def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'is_ocued_admin'
),
col as (
  select table_name, column_name, data_type, column_default
  from information_schema.columns where table_schema = 'public'
),
checks(ord, status, check_name, detail) as (
  select 1, case when (select count(*) from fn where pronargs = 0) = 1 then 'PASS' else 'STOP' end,
         'is_ocued_admin() exists with no arguments', (select string_agg(oid::regprocedure::text, ', ') from fn)
  union all
  select 2, case when (select bool_and(prosecdef) from fn) then 'PASS' else 'WARN' end,
         'is_ocued_admin() is SECURITY DEFINER', 'If WARN: 004 keeps SELECT on admin_users for signed-in users'
  union all
  select 3, case when (select bool_or(def ~* 'admin_users') from fn) then 'PASS' else 'WARN' end,
         'is_ocued_admin() reads admin_users', 'If WARN: send the function definition to your developer'
  union all
  select 4, case when (select bool_or(def ~* 'profiles') from fn) then 'STOP' else 'PASS' end,
         'is_ocued_admin() does not read profiles', 'Students can edit their own profile: an admin check based on profiles would be unsafe'
  union all
  select 5, case when (select data_type from col where table_name = 'thesis_requests' and column_name = 'id') = 'uuid' then 'PASS' else 'STOP' end,
         'thesis_requests.id is uuid', (select data_type from col where table_name = 'thesis_requests' and column_name = 'id')
  union all
  select 6, case when (select data_type from col where table_name = 'thesis_requests' and column_name = 'student_id') = 'uuid' then 'PASS' else 'STOP' end,
         'thesis_requests.student_id is uuid', (select data_type from col where table_name = 'thesis_requests' and column_name = 'student_id')
  union all
  select 7, case when (select count(*) from col where table_name = 'thesis_requests' and column_name in
           ('student_id','service_type','thesis_topic','requirements','deadline','status','quotation','created_at')) = 8 then 'PASS' else 'STOP' end,
         'thesis_requests has the columns the app uses',
         'missing: ' || coalesce((select string_agg(c, ', ') from unnest(array['student_id','service_type','thesis_topic','requirements','deadline','status','quotation','created_at']) c
                                   where not exists (select 1 from col where table_name = 'thesis_requests' and column_name = c)), 'none')
  union all
  select 8, case when (select count(*) from col where table_name = 'profiles' and column_name in
           ('id','full_name','email','mobile','course','college','university')) = 7 then 'PASS' else 'WARN' end,
         'profiles has the columns the app uses',
         'missing: ' || coalesce((select string_agg(c, ', ') from unnest(array['id','full_name','email','mobile','course','college','university']) c
                                   where not exists (select 1 from col where table_name = 'profiles' and column_name = c)), 'none')
  union all
  select 9, case when to_regclass('public.admin_users') is not null then 'PASS' else 'WARN' end, 'admin_users table exists', null
  union all
  select 10, case when (select count(*) from public.admin_users) > 0 then 'PASS' else 'STOP' end,
         'at least one administrator in admin_users', (select count(*) from public.admin_users)::text || ' admin(s)'
  union all
  select 11, 'INFO', 'migration objects already present',
         concat_ws(', ',
           case when to_regclass('public.thesis_messages') is not null then '001' end,
           case when to_regclass('public.ocued_audit_log') is not null then '002' end,
           case when to_regclass('public.production_projects') is not null then '003' end,
           case when to_regprocedure('public.ocued_guard_profile()') is not null then '004' end,
           case when to_regclass('public.production_publications') is not null then '005' end,
           case when to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is not null then '006' end,
           case when to_regclass('public.thesis_selection_cases') is not null then '011' end,
           case when to_regclass('public.production_illustrations') is not null then '012' end,
           case when to_regclass('public.production_datasets') is not null then '013' end,
           case when to_regclass('public.production_research_tables') is not null then '014' end,
           case when to_regprocedure('public.prod_create_research_project(text,text,text)') is not null then '015' end,
           case when exists (select 1 from pg_constraint where conname='production_projects_specialty_check' and conrelid=to_regclass('public.production_projects') and pg_get_constraintdef(oid) like '%char_length%') then '016' end,
           case when to_regclass('public.manual_thesis_projects') is not null then '021' end,
           case when to_regprocedure('public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)') is not null and to_regprocedure('public.manual_thesis_reorder_chapter(uuid,uuid,text)') is not null then '022' end,
           case when to_regclass('public.thesis_messages') is null then 'none (fresh install)' end)
  union all
  select 12, case when not exists (select 1 from public.thesis_requests
           where status not in ('submitted','reviewing','quoted','accepted','in_progress','completed','rejected')) then 'PASS' else 'WARN' end,
         'existing request statuses are ones the app knows',
         (select string_agg(distinct status, ', ') from public.thesis_requests
           where status not in ('submitted','reviewing','quoted','accepted','in_progress','completed','rejected'))
  union all
  select 13, case when not exists (select 1 from public.thesis_requests where quotation < 0) then 'PASS' else 'WARN' end,
         'no negative quotations', null
  union all
  select 14, 'INFO', 'status column default', (select column_default from col where table_name = 'thesis_requests' and column_name = 'status')
  union all
  select 15, case when exists (select 1 from pg_class where oid in ('public.profiles'::regclass, 'public.thesis_requests'::regclass) and relforcerowsecurity)
              then 'WARN' else 'PASS' end, 'profiles / thesis_requests do not FORCE row level security', null
  union all
  select 16, case when not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity) then 'PASS' else 'WARN' end,
         'RLS enabled on every public table',
         (select string_agg(c.relname, ', ') from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity)
  union all
  select 17, 'INFO', 'event triggers', (select string_agg(evtname || ' (' || case evtenabled when 'D' then 'disabled' else 'enabled' end || ')', ', ') from pg_event_trigger)
  union all
  select 18, case when current_setting('server_version_num')::int >= 140000 then 'PASS' else 'STOP' end,
         'PostgreSQL 14 or later', current_setting('server_version')
  union all
  select 19, case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('respond_to_quotation','ocued_owns_request','ocued_touch_updated_at')
                and to_regclass('public.thesis_messages') is null) then 'WARN' else 'PASS' end,
         'no leftover OcuEd functions without their tables', null
  union all
  select 20, 'INFO', 'rows', (select count(*) from public.profiles)::text || ' profiles, ' || (select count(*) from public.thesis_requests)::text || ' requests'
  union all
  select 21, 'INFO', 'what the deploy step will do',
         case when to_regclass('public.thesis_messages') is null then 'first OcuEd install: adds migrations 001-006 and 011-022 together'
              when to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is not null and to_regprocedure('public.prod_pub_set_status(uuid,text,text,boolean)') is not null
                then case when to_regclass('public.production_research_tables') is not null and to_regclass('public.production_statistics_runs') is not null and to_regclass('public.production_dataset_variables') is not null and to_regclass('public.production_datasets') is not null and to_regclass('public.production_illustration_versions') is not null and to_regclass('public.production_illustrations') is not null and to_regclass('public.thesis_selection_cases') is not null
                         and to_regprocedure('public.prod_create_research_project(text,text,text)') is not null
                         and to_regclass('public.manual_thesis_projects') is not null
                         and to_regclass('public.manual_thesis_chapters') is not null
                         and to_regclass('public.manual_thesis_chapter_versions') is not null
                         and to_regprocedure('public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)') is not null
                          and to_regprocedure('public.manual_thesis_reorder_chapter(uuid,uuid,text)') is not null
                         and exists (select 1 from pg_constraint where conname='production_projects_specialty_check' and conrelid=to_regclass('public.production_projects') and pg_get_constraintdef(oid) like '%char_length%')
                    then '001-006 and 011-022 already applied: running it again changes nothing'
                    else 'adds any missing migrations 011-022; existing rows are preserved' end
              when to_regclass('public.production_publications') is not null and to_regprocedure('public.prod_pub_set_status(uuid,text,text,boolean)') is not null
                then 'adds migration 006 and any missing migrations 011-022; existing rows are preserved'
              when to_regprocedure('public.ocued_guard_profile()') is not null and to_regclass('public.production_projects') is not null
                then 'adds migrations 005-006 and any missing migrations 011-022; existing data stays as it is'
              else 'completes a partial install: adds whatever of 001-006 and 011-022 is missing' end
  union all
  select 22, case when to_regclass('public.manual_thesis_projects') is not null
                  and to_regclass('public.manual_thesis_documents') is not null
                  and to_regclass('public.manual_thesis_chapters') is not null
                  and to_regclass('public.manual_thesis_chapter_versions') is not null
                  and to_regprocedure('public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)') is not null
                          and to_regprocedure('public.manual_thesis_reorder_chapter(uuid,uuid,text)') is not null
             then 'PASS' else 'INFO' end,
         'Manual Thesis Production schema readiness',
         case when to_regclass('public.manual_thesis_projects') is not null
                    and to_regclass('public.manual_thesis_chapters') is not null
                    and to_regprocedure('public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)') is not null
                          and to_regprocedure('public.manual_thesis_reorder_chapter(uuid,uuid,text)') is not null
              then 'project, chapter and revision tables are present'
              else 'migration 021/022 will add the Manual Thesis Production project and chapter tables' end
)
select status, check_name, coalesce(detail, '') as detail from checks order by ord;
