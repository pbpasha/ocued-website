-- OcuEd deployment step 3: VERIFY (read-only, run after step 2)
-- Reads the system catalogue only. Every row (43) should say PASS; row 37 checks migration 017, rows 38–40 check migration 021, and rows 41–43 check migration 022. Rows 21-23 check migration 005, rows 24-25 migration 006, rows 26-29 migration 012, rows 30-34 migrations 013-014, row 35 migration 015 and row 36 migration 016.
with
pub_fn as (
  select p.oid, p.proname, p.prosecdef, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
),
checks(ord, ok, check_name) as (
  select 1, (select count(*) from unnest(array['thesis_updates','thesis_messages','payments','conferences','quiz_questions','digest_posts',
             'ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references',
             'production_knowledge','production_publications','thesis_selection_cases','production_illustrations','production_illustration_versions','production_datasets','production_dataset_variables','production_statistics_runs','production_research_tables']) t
             where to_regclass('public.' || t) is not null) = 21, 'all 21 OcuEd tables exist'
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
             and c.relname in ('payments','ocued_audit_log','production_projects','production_stages','production_versions','production_reviews','production_references','production_knowledge','production_publications','thesis_selection_cases','production_illustrations','production_illustration_versions','production_datasets','production_dataset_variables','production_statistics_runs','production_research_tables')),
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
             and tablename in ('production_datasets','production_dataset_variables','production_statistics_runs','production_research_tables'))>=11
             and not exists (select 1 from pg_policies where schemaname='public'
               and tablename in ('production_datasets','production_dataset_variables','production_statistics_runs','production_research_tables')
               and (roles <> '{authenticated}' or cmd not in ('SELECT','INSERT','UPDATE')
                    or coalesce(qual,with_check) !~ 'is_ocued_admin\(\)' or coalesce(with_check,qual) !~ 'is_ocued_admin\(\)')),
             '013-014: dataset, analysis and research-table policies are administrator-only'
  union all select 31, not has_table_privilege('anon','public.production_datasets','SELECT')
             and not has_table_privilege('anon','public.production_dataset_variables','SELECT')
             and not has_table_privilege('anon','public.production_statistics_runs','SELECT')
             and not has_table_privilege('anon','public.production_research_tables','SELECT')
             and not has_table_privilege('authenticated','public.production_statistics_runs','UPDATE')
             and not has_table_privilege('authenticated','public.production_statistics_runs','DELETE')
             and not has_table_privilege('authenticated','public.production_research_tables','DELETE')
             and not has_column_privilege('authenticated','public.production_datasets','status','UPDATE')
             and not has_column_privilege('authenticated','public.production_statistics_runs','review_status','UPDATE')
             and not has_column_privilege('authenticated','public.production_research_tables','status','UPDATE')
             and exists (select 1 from information_schema.columns where table_schema='public' and table_name='production_research_tables' and column_name='aggregate_attested'),
             '013-014: no visitor access, raw output mutation or direct approval-status changes'
  union all select 32, to_regprocedure('public.prod_dataset_set_status(uuid,text)') is not null
             and to_regprocedure('public.prod_statistics_review(uuid,text,text,boolean)') is not null
             and to_regprocedure('public.prod_research_table_set_status(uuid,text,text,boolean)') is not null
             and not has_function_privilege('anon','public.prod_dataset_set_status(uuid,text)','EXECUTE')
             and not has_function_privilege('anon','public.prod_statistics_review(uuid,text,text,boolean)','EXECUTE')
             and not has_function_privilege('anon','public.prod_research_table_set_status(uuid,text,text,boolean)','EXECUTE'),
             '013-014: dataset validation and human approval functions are admin-checked'
  union all select 33, (select count(*) from pg_trigger where not tgisinternal and tgenabled<>'D'
               and tgname in ('production_dataset_prepare','production_dataset_guard','production_dataset_touch','production_dataset_audit',
                 'production_dataset_variable_prepare','production_dataset_variable_guard','production_dataset_variable_audit',
                 'production_statistics_run_prepare','production_research_table_prepare','production_research_table_guard',
                 'production_research_table_touch','production_research_table_audit'))=12,
             '013-014: dataset provenance, dictionary invalidation, table numbering and audit triggers are enabled'
  union all select 34, to_regprocedure('public.prod_statistics_storage_ready()') is not null
             and public.prod_statistics_storage_ready(),
             '013: master-chart bucket is private and restricted to CSV-compatible file types'
  union all select 35, to_regprocedure('public.prod_create_research_project(text,text,text)') is not null
             and (select is_nullable = 'YES' from information_schema.columns where table_schema='public' and table_name='production_projects' and column_name='request_id')
             and (select column_default like '%student_thesis%' from information_schema.columns where table_schema='public' and table_name='production_projects' and column_name='project_origin')
             and not has_function_privilege('anon','public.prod_create_research_project(text,text,text)','EXECUTE'),
             '015: admin-only independent research projects do not require a student request'
  union all select 36, exists (select 1 from pg_constraint where conname='production_projects_specialty_check' and conrelid='public.production_projects'::regclass and pg_get_constraintdef(oid) like '%char_length%'),
             '016: project specialty constraint accepts administrator-selected subspecialties'
  union all select 37, (select count(*) from information_schema.columns where table_schema='public' and table_name='thesis_selection_cases' and column_name in ('proposed_titles','literature_gap','novelty_assessment','inclusion_criteria','exclusion_criteria','statistical_analysis_plan')) = 6
             and exists (select 1 from pg_policies where schemaname='public' and tablename='thesis_selection_cases' and policyname='thesis selection admin access'),
             '017: thesis selection research fields exist and remain protected by admin-only RLS'
  union all select 38, to_regclass('public.manual_thesis_projects') is not null
             and to_regclass('public.manual_thesis_documents') is not null
             and (select relrowsecurity and not relforcerowsecurity from pg_class where oid='public.manual_thesis_projects'::regclass)
             and (select relrowsecurity and not relforcerowsecurity from pg_class where oid='public.manual_thesis_documents'::regclass),
             '021: manual thesis project and document tables exist with RLS enabled'
  union all select 39, exists (select 1 from storage.buckets where id='ocued-manual-thesis' and public=false
             and file_size_limit=20971520),
             '021: manual thesis document bucket is private with a 20 MB upload limit'
  union all select 40, (select count(*) from information_schema.columns where table_schema='public' and table_name='manual_thesis_documents'
             and column_name in ('caption','source_description','source_url','rights_confirmed','consent_confirmed'))=5
             and exists (select 1 from pg_policies where schemaname='public' and tablename='manual_thesis_projects' and policyname='manual thesis admin access projects')
             and exists (select 1 from pg_policies where schemaname='public' and tablename='manual_thesis_documents' and policyname='manual thesis admin access documents'),
             '021: image provenance metadata and administrator-only RLS policies are installed'

  union all select 41, to_regclass('public.manual_thesis_chapters') is not null
             and to_regclass('public.manual_thesis_chapter_versions') is not null
             and (select relrowsecurity and not relforcerowsecurity from pg_class where oid='public.manual_thesis_chapters'::regclass)
             and (select relrowsecurity and not relforcerowsecurity from pg_class where oid='public.manual_thesis_chapter_versions'::regclass),
             '022: chapter and immutable version tables exist with RLS enabled'
  union all select 42, to_regprocedure('public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)') is not null
             and not has_function_privilege('anon','public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)','EXECUTE')
             and exists (select 1 from pg_proc where oid='public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text)'::regprocedure
                         and prosecdef and coalesce(proconfig,'{}') @> array['search_path=""']),
             '022: chapter save function is security-definer with an empty search path and no visitor execution'
  union all select 43, not has_table_privilege('authenticated','public.manual_thesis_chapter_versions','UPDATE')
             and not has_table_privilege('authenticated','public.manual_thesis_chapter_versions','DELETE')
             and exists (select 1 from pg_policies where schemaname='public' and tablename='manual_thesis_chapter_versions'
                         and policyname='manual thesis admin insert chapter versions')
             and exists (select 1 from pg_policies where schemaname='public' and tablename='manual_thesis_chapter_versions'
                         and policyname='manual thesis admin read chapter versions'),
             '022: chapter revision history is append-only for application roles and admin-only'
  union all select 44, to_regprocedure('public.manual_thesis_reorder_chapter(uuid,uuid,text)') is not null
             and not has_function_privilege('anon','public.manual_thesis_reorder_chapter(uuid,uuid,text)','EXECUTE')
             and exists (select 1 from pg_proc where oid='public.manual_thesis_reorder_chapter(uuid,uuid,text)'::regprocedure
                         and prosecdef and coalesce(proconfig,'{}') @> array['search_path=""']),
             '022: chapter reordering is administrator-only and does not create content revisions'
  union all select 45, to_regclass('public.manual_thesis_references') is not null
             and to_regclass('public.manual_thesis_qc_reviews') is not null
             and (select relrowsecurity from pg_class where oid='public.manual_thesis_references'::regclass)
             and (select relrowsecurity from pg_class where oid='public.manual_thesis_qc_reviews'::regclass)
             and exists (select 1 from information_schema.columns where table_schema='public' and table_name='manual_thesis_chapters' and column_name='archived_at')
             and exists (select 1 from pg_trigger where tgrelid='public.manual_thesis_references'::regclass and tgname='manual_thesis_reference_guard'),
             '024: reference library, chapter archiving and quality reviews exist with RLS and verification guard'
  union all select 46, not has_table_privilege('authenticated','public.manual_thesis_references','DELETE')
             and not has_table_privilege('authenticated','public.manual_thesis_qc_reviews','UPDATE')
             and not has_table_privilege('authenticated','public.manual_thesis_qc_reviews','DELETE')
             and not has_table_privilege('anon','public.manual_thesis_references','SELECT')
             and not has_table_privilege('anon','public.manual_thesis_qc_reviews','SELECT'),
             '024: references cannot be deleted; quality reviews are append-only; visitors have no access'

)
select case when ok then 'PASS' else 'FAIL' end as status, check_name from checks order by ord;
