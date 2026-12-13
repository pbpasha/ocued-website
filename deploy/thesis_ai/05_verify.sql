-- OcuEd Thesis AI deployment step 3: VERIFY migration 005 (read-only, run after 05_deploy.sql)
-- Reads the system catalogue only (and runs two pure validation functions). Every row should say PASS.
-- Also run deploy/03_verify_deploy.sql: it must still show PASS for every 001-004 check.
with
tai_tables(t) as (
  select unnest(array['tai_templates', 'tai_theses', 'tai_chapters', 'tai_sections', 'tai_section_versions', 'tai_reviews'])
),
rpcs(sig) as (
  values ('public.tai_create_template(text,text,jsonb,jsonb,text)'), ('public.tai_update_template(uuid,text,jsonb,jsonb,text)'),
         ('public.tai_activate_template(uuid)'), ('public.tai_retire_template(uuid)'),
         ('public.tai_create_thesis(uuid,uuid,text)'), ('public.tai_update_thesis(uuid,text,text)'),
         ('public.tai_add_chapter(uuid,text,text,text,text)'), ('public.tai_add_section(uuid,text,text,text,integer)'),
         ('public.tai_update_chapter(uuid,text,text)'), ('public.tai_update_section(uuid,text,text,integer)'),
         ('public.tai_move_item(text,uuid,text)'), ('public.tai_set_item_archived(text,uuid,boolean)'),
         ('public.tai_save_section_version(uuid,text)'), ('public.tai_import_stage_version(uuid,uuid)'),
         ('public.tai_submit_section(uuid)'), ('public.tai_review_version(uuid,text,text,boolean)')
),
validators(sig) as (values ('public.tai_valid_key(text)'), ('public.tai_structure_problem(jsonb)')),
internals(sig) as (
  values ('public.tai_require_admin()'), ('public.tai_assert_editable(uuid)'), ('public.tai_clean_text(text,integer)'),
         ('public.tai_guard_api_write()'), ('public.tai_protect_template()'), ('public.tai_protect_thesis()'),
         ('public.tai_protect_structure()'), ('public.tai_prepare_version()'), ('public.tai_audit()')
),
tai_fn as (
  select p.oid, p.proname, p.oid::regprocedure::text as sig, p.prosecdef, p.proconfig
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'tai\_%'
),
trg as (
  select c.relname as tbl, t.tgname, p.proname as fn, t.tgtype
  from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
  where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
),
fk as (
  select conrelid::regclass::text as tbl, conname, confdeltype, pg_get_constraintdef(oid) as def
  from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and conrelid::regclass::text like 'tai\_%'
),
checks(ord, ok, check_name) as (
  select 1, (select count(*) from tai_tables where to_regclass('public.' || t) is not null) = 6, 'all 6 Thesis AI tables exist'
  union all select 2, (select count(*) from pg_class c join tai_tables x on x.t = c.relname
             where c.relnamespace = 'public'::regnamespace and c.relrowsecurity and not c.relforcerowsecurity) = 6,
             'RLS enabled (not forced) on every Thesis AI table'
  union all select 3, (select count(*) from pg_policies where schemaname = 'public' and tablename like 'tai\_%') = 6
             and not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'tai\_%'
                             and (cmd <> 'SELECT' or roles <> '{authenticated}' or qual not like '%is_ocued_admin()%' or with_check is not null)),
             'exactly one policy per table: administrators may read; no write policies'
  union all select 4, not exists (select 1 from tai_tables where to_regclass('public.' || t) is not null
             and (has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                  or has_any_column_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,REFERENCES'))),
             'visitors (anon) have no privilege on any Thesis AI table'
  union all select 5, not exists (select 1 from tai_tables where to_regclass('public.' || t) is not null
             and (has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                  or has_any_column_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,REFERENCES')))
             and (select count(*) from tai_tables where to_regclass('public.' || t) is not null
                  and has_table_privilege('authenticated', 'public.' || t, 'SELECT')) = 6,
             'signed-in users may only SELECT (filtered to admins by RLS); no direct writes'
  union all select 6, not exists (select 1 from rpcs where to_regprocedure(sig) is null), 'all 16 Thesis AI functions exist'
  union all select 7, not exists (select 1 from rpcs r join pg_proc p on p.oid = to_regprocedure(r.sig) where not p.prosecdef)
             and not exists (select 1 from rpcs where to_regprocedure(sig) is null),
             'every Thesis AI function runs as SECURITY DEFINER'
  union all select 8, not exists (select 1 from tai_fn where prosecdef and not (coalesce(proconfig, '{}') @> array['search_path=""'])),
             'every Thesis AI SECURITY DEFINER function uses an empty search_path'
  union all select 9, not exists (select 1 from tai_fn where has_function_privilege('anon', oid, 'execute')),
             'visitors (anon) cannot call any Thesis AI function'
  union all select 10, (select count(*) from tai_fn where has_function_privilege('authenticated', oid, 'execute')) = 18
             and not exists (select 1 from rpcs where to_regprocedure(sig) is null
                             or not has_function_privilege('authenticated', to_regprocedure(sig), 'execute'))
             and not exists (select 1 from validators where to_regprocedure(sig) is null
                             or not has_function_privilege('authenticated', to_regprocedure(sig), 'execute')),
             'signed-in users can call exactly the 16 functions and 2 validators (each checks admin rights itself)'
  union all select 11, not exists (select 1 from internals where to_regprocedure(sig) is null
             or has_function_privilege('authenticated', to_regprocedure(sig), 'execute')),
             'internal helpers and trigger functions exist and are not callable by signed-in users'
  union all select 12, (select count(*) from trg where fn = 'tai_guard_api_write' and tbl in (select t from tai_tables)) = 6
             and (select count(*) from trg where fn = 'tai_audit' and tbl in (select t from tai_tables)) = 6,
             'every Thesis AI table has the API-write guard and the audit trigger'
  union all select 13, exists (select 1 from trg where tbl = 'tai_templates' and fn = 'tai_protect_template')
             and exists (select 1 from trg where tbl = 'tai_theses' and fn = 'tai_protect_thesis')
             and exists (select 1 from trg where tbl = 'tai_chapters' and fn = 'tai_protect_structure')
             and exists (select 1 from trg where tbl = 'tai_sections' and fn = 'tai_protect_structure'),
             'templates frozen once active; theses, chapters and sections never deleted'
  union all select 14, exists (select 1 from trg where tbl = 'tai_section_versions' and fn = 'tai_prepare_version')
             and (select prosecdef from tai_fn where proname = 'tai_prepare_version'),
             'every version is numbered, validated and stamped by the server (tai_prepare_version)'
  union all select 15, exists (select 1 from trg where tbl = 'tai_section_versions' and fn = 'prod_immutable')
             and exists (select 1 from trg where tbl = 'tai_reviews' and fn = 'prod_immutable'),
             'section versions and reviews are immutable'
  union all select 16, exists (select 1 from fk where tbl = 'tai_sections' and conname = 'tai_sections_approved_version_fkey'
             and def like 'FOREIGN KEY (approved_version_id, id) REFERENCES tai_section_versions(id, section_id)%'),
             'an approved version must belong to the section it approves'
  union all select 17, exists (select 1 from fk where tbl = 'tai_reviews' and conname = 'tai_reviews_version_section_fkey'
             and def like 'FOREIGN KEY (version_id, section_id) REFERENCES tai_section_versions(id, section_id)%'),
             'a review must refer to a version of its own section'
  union all select 18, (select count(*) from fk) >= 9 and not exists (select 1 from fk where confdeltype <> 'r'),
             'every Thesis AI foreign key is ON DELETE RESTRICT (nothing cascades)'
  union all select 19, exists (select 1 from fk where tbl = 'tai_theses' and def like '%REFERENCES production_projects(id)%')
             and exists (select 1 from pg_constraint where conrelid = to_regclass('public.tai_theses') and contype = 'u'
                         and pg_get_constraintdef(oid) = 'UNIQUE (production_project_id)'),
             'one thesis per production project'
  union all select 20, exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'tai_templates'
             and indexname = 'tai_templates_one_active_idx' and indexdef like 'CREATE UNIQUE INDEX%WHERE (status = ''active''::text)'),
             'at most one active template per university code'
  union all select 21, exists (select 1 from pg_constraint where conname = 'tai_reviews_attest_chk')
             and exists (select 1 from pg_constraint where conname = 'tai_sections_approval_chk')
             and exists (select 1 from pg_constraint where conname = 'tai_chapters_archive_chk')
             and exists (select 1 from pg_constraint where conname = 'tai_sections_archive_chk'),
             'approval needs attestation; required university items cannot be archived'
  union all select 22, (select prosrc from pg_proc where oid = to_regprocedure('public.tai_assert_editable(uuid)')) like '%v_status <> ''active''%',
             'only active theses can change (on hold, completed and archived are read-only)'
  union all select 23, to_regprocedure('public.tai_structure_problem(jsonb)') is not null
             and (xpath('/row/c/text()', query_to_xml($q$select (public.tai_structure_problem('[]'::jsonb) is not null
                    and public.tai_structure_problem('[{"key":"a","title":"A","sections":[{"key":"b","title":"B"}]}]'::jsonb) is null) as c$q$,
                    false, true, '')))[1]::text = 'true',
             'the template structure validator accepts valid and refuses invalid structures'
  union all select 24, not exists (select 1 from trg where fn like 'tai\_%' and tbl not like 'tai\_%'),
             'no trigger was added to any existing table'
  union all select 25, not exists (select 1 from pg_policies where schemaname = 'public' and tablename not like 'tai\_%'
             and (coalesce(qual, '') || coalesce(with_check, '')) like '%tai\_%'),
             'no existing policy was changed to refer to Thesis AI objects'
  union all select 26, to_regprocedure('public.prod_create_project(uuid)') is not null and array_length(public.prod_stage_keys(), 1) = 8
             and to_regprocedure('public.prod_review_version(uuid,text,text,boolean)') is not null,
             'Thesis Production (migration 003) still present with its eight stages'
)
select case when ok then 'PASS' else 'FAIL' end as status, check_name from checks order by ord;
