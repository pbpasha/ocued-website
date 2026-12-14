-- OcuEd deployment step 3: VERIFY (read-only, run after step 2)
-- Reads the system catalogue only. Every row (29) should say PASS. Rows 21-23 check migration 005, rows 24-25 migration 006, rows 26-29 migration 012.
with
pub_fn as (
  select p.oid, p.proname, p.prosecdef, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
),
checks(ord, ok, check_name) as (
  select 1, (select count(*) from unnest(array['thesis_updates','thesis_messages','payments','conferences','quiz_questions','digest_posts',
             'ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references',
             'production_knowledge','production_publications','thesis_selection_cases','production_illustrations','production_illustration_versions','production_research_tables','production_statistical_analyses']) t
             where to_regclass('public.' || t) is not null) = 19, 'all 19 OcuEd tables exist'
  union all select 2, to_regprocedure('public.respond_to_quotation(uuid,boolean,text,numeric)') is not null
             and to_regprocedure('public.respond_to_quotation(uuid,boolean,text)') is null, 'quotation function v2 only'
  union all select 3, to_regprocedure('public.ocued_released_quiz(integer)') is not null and to_regprocedure('public.ocued_check_quiz_answer(uuid,text)') is not null,
             'quiz functions exist'
  union all select 4, to_regprocedure('public.prod_review_version(uuid,text,text,boolean)') is not null, 'production review function exists'
  union all select 5, to_regprocedure('public.ocued_guard_profile()') is not null, 'migration 004 applied'
  union all select 6, not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quiz_questions'
             and ('anon' = any(roles) or 'public' = any(roles))), 'quiz answers not readable by visitors'
  union all select 7, not has_table_privilege('anon', 'public.quiz_questions', 'SELECT'), 'anon has no access to quiz_questions'
  union all select 8, not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'RLS on every public table'
  union all select 9, not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
             and grantee = 'anon' and privilege_type in ('INSERT','UPDATE','DELETE','TRUNCATE')), 'anon cannot write any table'
  union all select 10, not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
             and grantee in ('anon','authenticated') and privilege_type = 'TRUNCATE'), 'no TRUNCATE for API roles'
  union all select 11, not has_table_privilege('authenticated', 'public.profiles', 'DELETE')
             and not has_table_privilege('authenticated', 'public.thesis_requests', 'DELETE'), 'profiles / requests cannot be deleted from the app'
  union all select 12, not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
             and table_name like 'production_%' and grantee = 'anon'), 'visitors have no access to production tables'
  union all select 13, not exists (select 1 from pub_fn where (proname like 'ocued_%' or proname like 'prod_%' or proname = 'respond_to_quotation')
             and prosecdef and not (coalesce(proconfig, '{}') @> array['search_path=""'])), 'OcuEd definer functions use an empty search_path'
  union all select 14, not exists (select 1 from pub_fn where (proname like 'prod_%' or proname = 'respond_to_quotation' or proname = 'ocued_void_payment')
             and has_function_privilege('anon', oid, 'execute')), 'visitors cannot call production / payment / quotation functions'
  union all select 15, not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relforcerowsecurity
             and c.relname in ('payments','ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references','production_knowledge','production_publications','thesis_selection_cases','production_illustrations','production_illustration_versions','production_research_tables','production_statistical_analyses')),
             'OcuEd tables do not FORCE RLS'
  union all select 16, exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and not tgisinternal), 'sign-up trigger still present'
  union all select 17, (select confdeltype from pg_constraint where conrelid = 'public.payments'::regclass and contype = 'f'
             and confrelid = 'public.thesis_requests'::regclass) = 'r', 'deleting a request cannot delete its payments'
  union all select 18, not exists (select 1 from pg_event_trigger where evtname = 'ensure_rls')
             or exists (select 1 from pg_event_trigger where evtname = 'ensure_rls' and evtenabled <> 'D'), 'ensure_rls event trigger still enabled'
  union all select 19, exists (select 1 from pub_fn where proname = 'is_ocued_admin' and prosecdef)
             and exists (select 1 from pub_fn where proname = 'handle_new_user'), 'is_ocued_admin and handle_new_user still present'
  union all select 20, has_table_privilege('authenticated', 'public.thesis_requests', 'SELECT')
             and has_column_privilege('authenticated', 'public.thesis_requests', 'thesis_topic', 'INSERT')
             and has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
             and not has_column_privilege('authenticated', 'public.thesis_requests', 'created_at', 'UPDATE'),
             'website can still read requests, submit requests and save profiles'
  union all select 21, (select count(*) from pg_policies where schemaname = 'public'
             and tablename in ('production_knowledge','production_publications')) = 6
             and not exists (select 1 from pg_policies where schemaname = 'public'
             and tablename in ('production_knowledge','production_publications')
             and (roles <> '{authenticated}' or cmd not in ('SELECT','INSERT','UPDATE')
                  or coalesce(qual, with_check) !~ 'is_ocued_admin\(\)' or coalesce(with_check, qual) !~ 'is_ocued_admin\(\)')),
             '005: Knowledge Base and Publication tables are for administrators only (6 policies)'
  union all select 22, case when to_regclass('public.production_knowledge') is null or to_regclass('public.production_publications') is null then false else
             not has_table_privilege('authenticated', 'public.production_knowledge', 'DELETE')
             and not has_table_privilege('authenticated', 'public.production_publications', 'DELETE')
             and not has_column_privilege('authenticated', 'public.production_knowledge', 'verification_status', 'UPDATE')
             and not has_column_privilege('authenticated', 'public.production_knowledge', 'verification_status', 'INSERT')
             and not has_column_privilege('authenticated', 'public.production_publications', 'status', 'UPDATE')
             and not has_column_privilege('authenticated', 'public.production_publications', 'approved_at', 'INSERT') end,
             '005: no deletes; verification and approval only through their functions'
  union all select 23, (select count(*) from pg_trigger where not tgisinternal and tgname in ('prod_guard_knowledge','prod_guard_publication')
             and tgrelid in (to_regclass('public.production_knowledge'), to_regclass('public.production_publications'))) = 2
             and (select count(*) from pub_fn where proname in ('prod_kb_verify','prod_pub_set_status') and prosecdef) = 2,
             '005: guard triggers and admin-checked functions present'
  union all select 24, (select count(*) from pg_trigger where not tgisinternal and tgenabled <> 'D'
             and ((tgname = 'prod_pub_approval_rules' and tgrelid = to_regclass('public.production_publications'))
               or (tgname = 'prod_reference_note_rule' and tgrelid = to_regclass('public.production_references')))) = 2
             and (select count(*) from pub_fn where proname in ('prod_pub_required_stages','prod_pub_checklist_keys','prod_pub_reference_check',
                  'prod_pub_rules','prod_pub_rules_message','prod_pub_approval_rules','prod_reference_note_rule') and not prosecdef) = 7,
             '006: publication approval rules and reference-note rule in force (2 triggers, 7 functions)'
  union all select 25, case when to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is null then false else
             not has_function_privilege('anon', 'public.prod_pub_rules(uuid,text,text,jsonb,jsonb)', 'EXECUTE')
             and not has_function_privilege('anon', 'public.prod_pub_reference_check(uuid,text)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.prod_pub_approval_rules()', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.prod_reference_note_rule()', 'EXECUTE') end,
             '006: rule functions not callable by visitors; trigger functions not callable from the app'
  union all select 26, (select count(*) from pg_policies where schemaname='public'
             and tablename in ('production_illustrations','production_illustration_versions'))=5
             and not exists (select 1 from pg_policies where schemaname='public'
               and tablename in ('production_illustrations','production_illustration_versions')
               and (roles <> '{authenticated}' or cmd not in ('SELECT','INSERT','UPDATE')
                    or coalesce(qual,with_check) !~ 'is_ocued_admin\(\)' or coalesce(with_check,qual) !~ 'is_ocued_admin\(\)')),
             '012: illustration metadata and versions have admin-only RLS policies'
  union all select 27, not has_table_privilege('anon','public.production_illustrations','SELECT')
             and not has_table_privilege('authenticated','public.production_illustration_versions','UPDATE')
             and not has_table_privilege('authenticated','public.production_illustration_versions','DELETE')
             and not has_column_privilege('authenticated','public.production_illustrations','status','UPDATE')
             and not has_column_privilege('authenticated','public.production_illustrations','current_version_no','UPDATE'),
             '012: no visitor access, version edits or direct status / version-number changes'
  union all select 28, to_regprocedure('public.prod_illustration_set_status(uuid,text,text,boolean)') is not null
             and (select count(*) from pg_trigger where not tgisinternal and tgenabled<>'D'
               and tgname in ('production_illustration_prepare','production_illustration_guard','production_illustration_touch',
                 'production_illustration_audit','production_illustration_version_prepare','production_illustration_version_immutable'))=6
             and not has_function_privilege('anon','public.prod_illustration_set_status(uuid,text,text,boolean)','EXECUTE'),
             '012: immutable versioning, audit triggers and admin-only human approval function exist'
  union all select 29, to_regprocedure('public.prod_illustration_storage_ready()') is not null
             and public.prod_illustration_storage_ready(),
             '012: thesis figures bucket is private and restricted to approved raster image types'
  union all select 30, (select count(*) from pg_policies where schemaname='public'
             and tablename in ('production_research_tables','production_statistical_analyses'))=6
             and not exists (select 1 from pg_policies where schemaname='public'
               and tablename in ('production_research_tables','production_statistical_analyses')
               and (roles <> '{authenticated}' or cmd not in ('SELECT','INSERT','UPDATE')
                    or coalesce(qual,with_check) !~ 'is_ocued_admin\\(\\)' or coalesce(with_check,qual) !~ 'is_ocued_admin\\(\\)')),
             '013: thesis tables and statistical analyses have admin-only RLS policies'
  union all select 31, not has_table_privilege('anon','public.production_research_tables','SELECT')
             and not has_table_privilege('anon','public.production_statistical_analyses','SELECT')
             and not has_table_privilege('authenticated','public.production_research_tables','DELETE')
             and not has_table_privilege('authenticated','public.production_statistical_analyses','DELETE')
             and not has_column_privilege('authenticated','public.production_research_tables','status','UPDATE')
             and not has_column_privilege('authenticated','public.production_statistical_analyses','status','UPDATE'),
             '013: no visitor access, deletes or direct approval-status changes'
  union all select 32, to_regprocedure('public.prod_research_table_set_status(uuid,text,text,boolean)') is not null
             and to_regprocedure('public.prod_stat_analysis_set_status(uuid,text,text,boolean)') is not null
             and not has_function_privilege('anon','public.prod_research_table_set_status(uuid,text,text,boolean)','EXECUTE')
             and not has_function_privilege('anon','public.prod_stat_analysis_set_status(uuid,text,text,boolean)','EXECUTE'),
             '013: human approval functions exist and cannot be called by anonymous users'
  union all select 33, (select count(*) from pg_trigger where not tgisinternal and tgenabled<>'D'
               and tgname in ('production_research_table_prepare','production_research_table_guard','production_research_table_touch','production_research_table_audit',
                 'production_stat_analysis_prepare','production_stat_analysis_guard','production_stat_analysis_touch','production_stat_analysis_audit'))=8,
             '013: automatic numbering, approval reset, touch and audit triggers are enabled'
)
select case when ok then 'PASS' else 'FAIL' end as status, check_name from checks order by ord;
