-- REAL PostgreSQL tests for migration 005 (Thesis AI Generator foundation, admin-only).
-- Runs after rls_tests.sql, rls_tests_003_production.sql and rls_tests_004_live.sql in the same database:
-- c1 (student b1) and c2 (student b2) are 'accepted' by then, c3 is still 'submitted'; c1 already has a
-- production project from the 003 tests. The template used here (code TESTUNI) is fictional:
-- migration 005 seeds no university rules.
select tests.superuser();
select (to_regclass('public.tai_theses') is not null) as tai_present,
       (select v from tests.state where k = 'suite') = 'deploy file' as tai_deploy_mode \gset
\if :tai_present
\else
\if :tai_deploy_mode
\echo 'rls_tests_005: migration 005 is not part of this deploy file; Thesis AI tests skipped in this mode'
\else
select tests.check('005: migration 005 is applied', false, 'public.tai_theses does not exist');
\endif
\quit
\endif

-- ---------- lookup helpers (SECURITY DEFINER: work whichever role is active) ----------
create or replace function tests.tai_tpl(p_version int) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.tai_templates where code = 'TESTUNI' and version = p_version
$$;
create or replace function tests.tai_thesis(p_req text) returns uuid language sql stable security definer set search_path = '' as $$
  select t.id from public.tai_theses t join public.production_projects p on p.id = t.production_project_id
   where p.request_id = tests.id(p_req)
$$;
create or replace function tests.tai_ch(p_req text, p_ch text) returns uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.tai_chapters c where c.thesis_id = tests.tai_thesis(p_req) and c.key = p_ch
$$;
create or replace function tests.tai_sec(p_req text, p_ch text, p_sec text) returns uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.tai_sections s where s.chapter_id = tests.tai_ch(p_req, p_ch) and s.key = p_sec
$$;
create or replace function tests.tai_ver(p_req text, p_ch text, p_sec text, p_no int) returns uuid language sql stable security definer set search_path = '' as $$
  select v.id from public.tai_section_versions v where v.section_id = tests.tai_sec(p_req, p_ch, p_sec) and v.version_no = p_no
$$;
-- Value of a query run with owner rights (bypasses RLS): for checking state after a role was refused.
create or replace function tests.owner_val(p_sql text) returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  execute p_sql into v;
  return v;
exception when others then
  return 'ERROR:' || sqlstate;
end $$;
grant execute on function tests.tai_tpl(int), tests.tai_thesis(text), tests.tai_ch(text, text), tests.tai_sec(text, text, text),
  tests.tai_ver(text, text, text, int), tests.owner_val(text) to anon, authenticated;

create table if not exists tests.tai_fixture (k text primary key, v jsonb);
insert into tests.tai_fixture values ('structure', $j$[
  {"key": "introduction", "title": "Introduction", "required": true, "source_stage_key": "setup_protocol",
   "guidance": "Fictional test guidance.",
   "sections": [{"key": "background", "title": "Background", "required": true, "word_target": 800},
                {"key": "rationale", "title": "Rationale"}]},
  {"key": "methods", "title": "Materials and Methods", "required": true, "source_stage_key": "methodology",
   "sections": [{"key": "design", "title": "Study design", "required": true}]},
  {"key": "annexures", "title": "Annexures", "sections": [{"key": "proforma", "title": "Case proforma"}]}
]$j$) on conflict (k) do update set v = excluded.v;
grant usage on schema tests to anon, authenticated;
grant select on tests.tai_fixture to anon, authenticated;

-- =====================================================================
-- [Schema, RLS and privileges]
-- =====================================================================
select tests.check('005: migration seeds no university template (RGUHS waits for the official guidelines)',
  (select count(*) from public.tai_templates) = 0);
select tests.check('005: RLS enabled and not forced on all six Thesis AI tables',
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
     and relname in ('tai_templates','tai_theses','tai_chapters','tai_sections','tai_section_versions','tai_reviews')
     and relrowsecurity and not relforcerowsecurity) = 6);
select tests.check('005: anon has no privilege at all on Thesis AI tables',
  not exists (select 1 from unnest(array['tai_templates','tai_theses','tai_chapters','tai_sections','tai_section_versions','tai_reviews']) t
              where has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                 or has_any_column_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE')));
select tests.check('005: signed-in users hold SELECT only (no table or column write privilege)',
  not exists (select 1 from unnest(array['tai_templates','tai_theses','tai_chapters','tai_sections','tai_section_versions','tai_reviews']) t
              where has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                 or has_any_column_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE'))
  and (select bool_and(has_table_privilege('authenticated', 'public.' || t, 'SELECT'))
         from unnest(array['tai_templates','tai_theses','tai_chapters','tai_sections','tai_section_versions','tai_reviews']) t));
select tests.check('005: only admin SELECT policies exist (no insert/update/delete/all policies)',
  (select count(*) from pg_policies where schemaname = 'public' and tablename like 'tai\_%') = 6
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'tai\_%'
                  and (cmd <> 'SELECT' or qual not like '%is_ocued_admin()%')));
select tests.check('005: every tai_* SECURITY DEFINER function pins search_path to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prosecdef and p.proname like 'tai\_%'
                and not coalesce(p.proconfig, '{}') @> array['search_path=""']));
select tests.check('005: anon cannot execute any tai_* function',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'tai\_%' and has_function_privilege('anon', p.oid, 'execute')));
select tests.check('005: internal helpers and trigger functions are not callable by signed-in users',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname in ('tai_require_admin','tai_assert_editable','tai_clean_text','tai_guard_api_write',
                    'tai_protect_template','tai_protect_thesis','tai_protect_structure','tai_prepare_version','tai_audit')
                and has_function_privilege('authenticated', p.oid, 'execute')));
select tests.check('005: no trigger was added to any pre-existing table',
  not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_class c on c.oid = t.tgrelid
              where p.proname like 'tai\_%' and c.relname not like 'tai\_%'));
select tests.check('005: Thesis Production stage catalogue unchanged (8 stages)',
  array_length(public.prod_stage_keys(), 1) = 8);

-- =====================================================================
-- [Templates]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('templates: structure must be an array of chapters',
  tests.try($q$select public.tai_create_template('TESTUNI', 'Test University', '{"key":"x"}')$q$) = '22023');
select tests.check('templates: repeated chapter keys refused',
  tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"a","title":"A","sections":[{"key":"s","title":"S"}]},{"key":"a","title":"B","sections":[{"key":"s","title":"S"}]}]')$q$) = '22023');
select tests.check('templates: invalid key, missing sections, unknown field, bad stage and bad word target refused',
  tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"Bad Key","title":"A","sections":[{"key":"s","title":"S"}]}]')$q$) = '22023'
  and tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"a","title":"A","sections":[]}]')$q$) = '22023'
  and tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"a","title":"A","oops":1,"sections":[{"key":"s","title":"S"}]}]')$q$) = '22023'
  and tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"a","title":"A","source_stage_key":"nope","sections":[{"key":"s","title":"S"}]}]')$q$) = '22023'
  and tests.try($q$select public.tai_create_template('TESTUNI', 'T', '[{"key":"a","title":"A","sections":[{"key":"s","title":"S","word_target":1.5}]}]')$q$) = '22023');
select tests.check('templates: invalid code refused',
  tests.try($q$select public.tai_create_template('x', 'T', (select v from tests.tai_fixture where k = 'structure'))$q$) = '22023');
select tests.check('templates: admin creates a draft (version 1)',
  tests.try($q$select public.tai_create_template('testuni', 'Test University (fictional)', (select v from tests.tai_fixture where k = 'structure'), '{"citation_style":"test"}', 'Test fixture only')$q$) = 'OK'
  and tests.val($q$select code || ':' || version || ':' || status || ':' || (created_by = tests.id('a1'))::text from public.tai_templates$q$) = 'TESTUNI:1:draft:true');
select tests.check('templates: admin cannot insert or update a template directly',
  tests.try($q$insert into public.tai_templates(code, version, name, structure) values ('FORGED', 1, 'x', (select v from tests.tai_fixture where k = 'structure'))$q$) = '42501'
  and tests.affected($q$update public.tai_templates set status = 'active'$q$) = -1);
select tests.check('thesis: a draft template cannot be used',
  tests.try($q$select public.tai_create_thesis(tests.id('c1'), tests.tai_tpl(1))$q$) = '22023');
select tests.check('templates: a draft can be edited',
  tests.try($q$select public.tai_update_template(tests.tai_tpl(1), 'Test University v1', (select v from tests.tai_fixture where k = 'structure'), '{"citation_style":"test"}', 'Test fixture only')$q$) = 'OK');
select tests.check('templates: admin activates the draft',
  tests.try($q$select public.tai_activate_template(tests.tai_tpl(1))$q$) = 'OK'
  and tests.val($q$select status || ':' || (activated_by = tests.id('a1'))::text from public.tai_templates where id = tests.tai_tpl(1)$q$) = 'active:true');
select tests.check('templates: an active template cannot be edited or activated again',
  tests.try($q$select public.tai_update_template(tests.tai_tpl(1), 'Changed', (select v from tests.tai_fixture where k = 'structure'))$q$) = '22023'
  and tests.try($q$select public.tai_activate_template(tests.tai_tpl(1))$q$) = '22023');
select tests.superuser();
select tests.check('templates: an active template is frozen even for the database owner',
  tests.try($q$update public.tai_templates set structure = '[{"key":"x","title":"X","sections":[{"key":"s","title":"S"}]}]' where code = 'TESTUNI'$q$) = '42501'
  and tests.try($q$update public.tai_templates set name = 'Renamed' where code = 'TESTUNI'$q$) = '42501'
  and tests.try($q$delete from public.tai_templates where code = 'TESTUNI'$q$) = '42501'
  and tests.try($q$update public.tai_templates set status = 'draft', activated_at = null, activated_by = null where code = 'TESTUNI'$q$) <> 'OK');
select tests.check('templates: the check constraint refuses an invalid structure even from the owner',
  tests.try($q$insert into public.tai_templates(code, version, name, structure) values ('OWNERTEST', 1, 'x', '[]')$q$) = '23514');

-- =====================================================================
-- [Thesis creation: reuses prod_create_project()]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('thesis: cannot start before the quotation is accepted (prod_create_project rule)',
  tests.try($q$select public.tai_create_thesis(tests.id('c3'), tests.tai_tpl(1))$q$) = '22023'
  and tests.owner_val($q$select count(*)::text from public.production_projects where request_id = '00000000-0000-0000-0000-0000000000c3'$q$) = '0');
select tests.check('thesis: admin creates a thesis for an accepted request with an existing production project',
  tests.try($q$select public.tai_create_thesis(tests.id('c1'), tests.tai_tpl(1), 'Glaucoma thesis')$q$) = 'OK'
  and tests.val($q$select (t.production_project_id = p.id)::text || ':' || t.working_title || ':' || t.status
                   from public.tai_theses t join public.production_projects p on p.request_id = tests.id('c1')$q$) = 'true:Glaucoma thesis:active');
select tests.check('thesis: the existing production project is reused (still one project, still eight stages)',
  tests.count($q$select 1 from public.production_projects where request_id = tests.id('c1')$q$) = 1
  and tests.count($q$select 1 from public.production_stages s join public.production_projects p on p.id = s.project_id where p.request_id = tests.id('c1')$q$) = 8);
select tests.check('thesis: creating again returns the same thesis (idempotent)',
  tests.val($q$select public.tai_create_thesis(tests.id('c1'), tests.tai_tpl(1))::text$q$) = tests.tai_thesis('c1')::text
  and tests.count($q$select 1 from public.tai_theses$q$) = 1);
select tests.check('thesis: chapters and sections are created from the template in order',
  tests.val($q$select string_agg(c.key || '(' || c.position || ',' || c.required || ',' || c.origin || ')', ' ' order by c.position)
                 from public.tai_chapters c where c.thesis_id = tests.tai_thesis('c1')$q$)
    = 'introduction(1,true,template) methods(2,true,template) annexures(3,false,template)'
  and tests.val($q$select string_agg(s.key || ':' || s.status || ':' || coalesce(s.word_target::text, '-'), ' ' order by s.position)
                   from public.tai_sections s where s.chapter_id = tests.tai_ch('c1', 'introduction')$q$)
    = 'background:not_started:800 rationale:not_started:-'
  and tests.val($q$select source_stage_key from public.tai_chapters where id = tests.tai_ch('c1', 'methods')$q$) = 'methodology');
select tests.check('thesis: creating a thesis also starts the production project when none exists (c2)',
  tests.try($q$select public.tai_create_thesis(tests.id('c2'), tests.tai_tpl(1))$q$) = 'OK'
  and tests.count($q$select 1 from public.production_stages s join public.production_projects p on p.id = s.project_id where p.request_id = tests.id('c2')$q$) = 8
  and tests.val($q$select working_title from public.tai_theses where id = tests.tai_thesis('c2')$q$) = 'Cornea');
select tests.check('thesis: template snapshot recorded at creation',
  tests.val($q$select (template_snapshot -> 'structure' = (select structure from public.tai_templates where id = tests.tai_tpl(1)))::text
                       || ':' || (template_snapshot ->> 'code') || ':' || (template_snapshot ->> 'version')
                  from public.tai_theses where id = tests.tai_thesis('c1')$q$) = 'true:TESTUNI:1');
select tests.check('thesis: admin cannot write theses, chapters or sections directly',
  tests.affected($q$update public.tai_theses set status = 'completed'$q$) = -1
  and tests.affected($q$update public.tai_chapters set title = 'x'$q$) = -1
  and tests.affected($q$update public.tai_sections set status = 'approved'$q$) = -1
  and tests.try($q$insert into public.tai_chapters(thesis_id, position, key, title, origin) values (tests.tai_thesis('c1'), 9, 'x', 'x', 'custom')$q$) = '42501');
select tests.superuser();
select tests.check('thesis: project, template and snapshot are fixed, and theses are never deleted (even for the owner)',
  tests.try($q$update public.tai_theses set template_snapshot = '{}' where id = tests.tai_thesis('c1')$q$) = '42501'
  and tests.try($q$update public.tai_theses set production_project_id = (select id from public.production_projects where request_id = tests.id('c2')) where id = tests.tai_thesis('c1')$q$) = '42501'
  and tests.try($q$delete from public.tai_theses where id = tests.tai_thesis('c1')$q$) = '42501');
select tests.check('thesis: a production project with a thesis cannot be deleted',
  tests.try($q$delete from public.production_projects where request_id = tests.id('c1')$q$) = '23503');

-- New template version: existing theses keep their snapshot.
select tests.login(tests.id('a1'));
select tests.check('templates: a new version is created as draft version 2 and activation retires version 1',
  tests.try($q$select public.tai_create_template('TESTUNI', 'Test University v2', '[{"key":"only","title":"Only chapter","required":true,"sections":[{"key":"s","title":"S","required":true}]}]')$q$) = 'OK'
  and tests.try($q$select public.tai_activate_template(tests.tai_tpl(2))$q$) = 'OK'
  and tests.val($q$select string_agg(version || ':' || status, ' ' order by version) from public.tai_templates where code = 'TESTUNI'$q$) = '1:retired 2:active'
  and tests.count($q$select 1 from public.tai_templates where code = 'TESTUNI' and status = 'active'$q$) = 1);
select tests.check('templates: a retired template cannot be reactivated or used',
  tests.try($q$select public.tai_activate_template(tests.tai_tpl(1))$q$) = '22023'
  and tests.try($q$select public.tai_retire_template(tests.tai_tpl(1))$q$) = '22023');
select tests.check('thesis: existing thesis keeps its original structure after a new template version',
  tests.count($q$select 1 from public.tai_chapters where thesis_id = tests.tai_thesis('c1')$q$) = 3
  and tests.val($q$select template_snapshot ->> 'version' from public.tai_theses where id = tests.tai_thesis('c1')$q$) = '1');

-- =====================================================================
-- [Students and visitors]
-- =====================================================================
select tests.login(tests.id('b1'));
select tests.check('student: sees no templates, theses, chapters, sections, versions or reviews (even for own request)',
  tests.count($q$select 1 from public.tai_templates$q$) = 0 and tests.count($q$select 1 from public.tai_theses$q$) = 0
  and tests.count($q$select 1 from public.tai_chapters$q$) = 0 and tests.count($q$select 1 from public.tai_sections$q$) = 0
  and tests.count($q$select 1 from public.tai_section_versions$q$) = 0 and tests.count($q$select 1 from public.tai_reviews$q$) = 0);
select tests.check('student: cannot call any Thesis AI function',
  tests.try($q$select public.tai_create_template('HACK', 'x', (select v from tests.tai_fixture where k = 'structure'))$q$) = '42501'
  and tests.try($q$select public.tai_activate_template(tests.tai_tpl(1))$q$) = '42501'
  and tests.try($q$select public.tai_create_thesis(tests.id('c1'), tests.tai_tpl(2))$q$) = '42501'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), 'x', 'completed')$q$) = '42501'
  and tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'hack', 'Hack')$q$) = '42501'
  and tests.try($q$select public.tai_add_section(tests.tai_ch('c1', 'methods'), 'hack', 'Hack')$q$) = '42501'
  and tests.try($q$select public.tai_update_section(tests.tai_sec('c1', 'methods', 'design'), 'x')$q$) = '42501'
  and tests.try($q$select public.tai_move_item('chapter', tests.tai_ch('c1', 'methods'), 'up')$q$) = '42501'
  and tests.try($q$select public.tai_set_item_archived('chapter', tests.tai_ch('c1', 'annexures'), true)$q$) = '42501'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), 'student text')$q$) = '42501'
  and tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'methods', 'design'))$q$) = '42501'
  and tests.try($q$select public.tai_review_version(gen_random_uuid(), 'approved', 'x', true)$q$) = '42501');
select tests.check('student: cannot insert a section version directly',
  tests.try($q$insert into public.tai_section_versions(section_id, source, content) values (tests.tai_sec('c1', 'methods', 'design'), 'manual', 'forged')$q$) = '42501');
select tests.check('student: nothing was written by the refused calls',
  tests.owner_val($q$select count(*)::text from public.tai_section_versions$q$) = '0'
  and tests.owner_val($q$select count(*)::text from public.tai_chapters where key = 'hack'$q$) = '0'
  and tests.owner_val($q$select count(*)::text from public.tai_templates where code = 'HACK'$q$) = '0');
select tests.anon();
select tests.check('visitor: cannot read Thesis AI tables or call its functions',
  tests.count($q$select 1 from public.tai_theses$q$) <= 0 and tests.count($q$select 1 from public.tai_templates$q$) <= 0
  and tests.try($q$select public.tai_create_thesis(tests.id('c1'), tests.tai_tpl(2))$q$) <> 'OK'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), 'x')$q$) <> 'OK'
  and tests.try($q$select public.tai_review_version(gen_random_uuid(), 'approved', 'x', true)$q$) <> 'OK');

-- =====================================================================
-- [Structure management]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('structure: admin adds a custom chapter at the end',
  tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'acknowledgements', 'Acknowledgements')$q$) = 'OK'
  and tests.val($q$select position || ':' || origin || ':' || required from public.tai_chapters where id = tests.tai_ch('c1', 'acknowledgements')$q$) = '4:custom:false');
select tests.check('structure: duplicate or invalid keys and empty titles refused',
  tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'methods', 'Again')$q$) = '22023'
  and tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'Bad-Key', 'X')$q$) = '22023'
  and tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'empty', '   ')$q$) = '22023');
select tests.check('structure: admin adds a custom section',
  tests.try($q$select public.tai_add_section(tests.tai_ch('c1', 'methods'), 'ethics', 'Ethical approval', null, 300)$q$) = 'OK'
  and tests.val($q$select position || ':' || origin || ':' || word_target from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'ethics')$q$) = '2:custom:300');
select tests.check('structure: a required university heading keeps its title',
  tests.try($q$select public.tai_update_chapter(tests.tai_ch('c1', 'methods'), 'Methods (renamed)')$q$) = '22023'
  and tests.try($q$select public.tai_update_section(tests.tai_sec('c1', 'methods', 'design'), 'Design (renamed)')$q$) = '22023');
select tests.check('structure: guidance and custom titles can be changed',
  tests.try($q$select public.tai_update_chapter(tests.tai_ch('c1', 'methods'), null, 'Follow the guide''s format')$q$) = 'OK'
  and tests.try($q$select public.tai_update_chapter(tests.tai_ch('c1', 'acknowledgements'), 'Acknowledgement')$q$) = 'OK'
  and tests.val($q$select title from public.tai_chapters where id = tests.tai_ch('c1', 'acknowledgements')$q$) = 'Acknowledgement');
select tests.check('structure: moving a chapter up swaps it with its neighbour',
  tests.try($q$select public.tai_move_item('chapter', tests.tai_ch('c1', 'acknowledgements'), 'up')$q$) = 'OK'
  and tests.val($q$select string_agg(key, ',' order by position) from public.tai_chapters where thesis_id = tests.tai_thesis('c1')$q$)
      = 'introduction,methods,acknowledgements,annexures');
select tests.check('structure: moving the first chapter up changes nothing',
  tests.try($q$select public.tai_move_item('chapter', tests.tai_ch('c1', 'introduction'), 'up')$q$) = 'OK'
  and tests.val($q$select string_agg(key || position, ',' order by position) from public.tai_chapters where thesis_id = tests.tai_thesis('c1')$q$)
      = 'introduction1,methods2,acknowledgements3,annexures4');
select tests.check('structure: moving a section down and back',
  tests.try($q$select public.tai_move_item('section', tests.tai_sec('c1', 'methods', 'design'), 'down')$q$) = 'OK'
  and tests.val($q$select string_agg(key, ',' order by position) from public.tai_sections where chapter_id = tests.tai_ch('c1', 'methods')$q$) = 'ethics,design'
  and tests.try($q$select public.tai_move_item('section', tests.tai_sec('c1', 'methods', 'design'), 'up')$q$) = 'OK'
  and tests.val($q$select string_agg(key, ',' order by position) from public.tai_sections where chapter_id = tests.tai_ch('c1', 'methods')$q$) = 'design,ethics');
select tests.check('structure: required university items cannot be archived',
  tests.try($q$select public.tai_set_item_archived('chapter', tests.tai_ch('c1', 'methods'), true)$q$) = '22023'
  and tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'design'), true)$q$) = '22023');
select tests.check('structure: optional items can be archived and restored',
  tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'ethics'), true)$q$) = 'OK'
  and tests.val($q$select archived::text from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'ethics')$q$) = 'true'
  and tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'ethics'), false)$q$) = 'OK');
select tests.superuser();
select tests.check('structure: chapters and sections are never deleted; key, origin and required are fixed (even for the owner)',
  tests.try($q$delete from public.tai_chapters where id = tests.tai_ch('c1', 'acknowledgements')$q$) = '42501'
  and tests.try($q$delete from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'ethics')$q$) = '42501'
  and tests.try($q$update public.tai_chapters set required = false where id = tests.tai_ch('c1', 'methods')$q$) = '42501'
  and tests.try($q$update public.tai_sections set key = 'renamed' where id = tests.tai_sec('c1', 'methods', 'design')$q$) = '42501'
  and tests.try($q$update public.tai_sections set chapter_id = tests.tai_ch('c1', 'introduction') where id = tests.tai_sec('c1', 'methods', 'ethics')$q$) = '42501');

-- =====================================================================
-- [Section versions: server-side creation only]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('versions: admin cannot insert a version directly (no bypass of numbering, validation or audit)',
  tests.try($q$insert into public.tai_section_versions(section_id, source, content, version_no, validation) values (tests.tai_sec('c1', 'methods', 'design'), 'manual', 'forged', 7, '{"has_blocking": false}')$q$) = '42501');
select tests.check('versions: empty content refused',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), '   ')$q$) = '22023');
select tests.check('versions: admin saves version 1 through the function; placeholders are counted and block approval',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), 'Prospective study. Sample size n = XX [citation needed].')$q$) = 'OK'
  and tests.val($q$select version_no || ':' || source || ':' || content_format || ':' || (validation ->> 'placeholders') || ':' || (validation ->> 'has_blocking') || ':' || (created_by = tests.id('a1'))::text
                   from public.tai_section_versions where section_id = tests.tai_sec('c1', 'methods', 'design')$q$) = '1:manual:markdown:2:true:true');
select tests.check('versions: the section is drafting once a version exists',
  tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'drafting');
select tests.check('versions: the next version gets the next number',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), 'Prospective observational study in the glaucoma clinic.')$q$) = 'OK'
  and tests.val($q$select string_agg(version_no || ':' || (validation ->> 'has_blocking'), ',' order by version_no)
                   from public.tai_section_versions where section_id = tests.tai_sec('c1', 'methods', 'design')$q$) = '1:true,2:false');
select tests.check('versions: every version is recorded in the audit log (without its content)',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_section_versions' and action = 'insert'$q$) = 2
  and tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_section_versions' and new_row ? 'content'$q$) = 0
  and tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_section_versions' and actor = tests.id('a1')$q$) = 2);
select tests.check('versions: versions are immutable for admins (no edit, no delete)',
  tests.affected($q$update public.tai_section_versions set content = 'rewritten'$q$) = -1
  and tests.affected($q$delete from public.tai_section_versions$q$) <= 0
  and tests.count($q$select 1 from public.tai_section_versions$q$) = 2);
select tests.check('versions: an archived section cannot receive versions',
  tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'ethics'), true)$q$) = 'OK'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'ethics'), 'text')$q$) = '22023'
  and tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'ethics'), false)$q$) = 'OK');
select tests.superuser();
select tests.check('versions: immutable even for the database owner',
  tests.try($q$update public.tai_section_versions set content = 'rewritten'$q$) = '42501'
  and tests.try($q$delete from public.tai_section_versions$q$) = '42501');
select tests.check('versions: even an owner-level insert is numbered, validated and audited by the server',
  tests.try($q$insert into public.tai_section_versions(section_id, source, content, version_no, validation, created_at)
               values (tests.tai_sec('c1', 'introduction', 'rationale'), 'manual', 'Owner text [TODO]', 99, '{"has_blocking": false, "placeholders": 0}', '2000-01-01')$q$) = 'OK'
  and tests.val($q$select version_no || ':' || (validation ->> 'has_blocking') || ':' || (created_at > now() - interval '1 hour')::text
                   from public.tai_section_versions where section_id = tests.tai_sec('c1', 'introduction', 'rationale')$q$) = '1:true:true'
  and tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_section_versions'
                     and row_id = tests.tai_ver('c1', 'introduction', 'rationale', 1)$q$) = 1);

-- =====================================================================
-- [Review and approval]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('review: a decision before the section is sent for review is refused',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 2), 'approved', 'checked', true)$q$) = '22023');
select tests.check('review: admin sends the section for review',
  tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'methods', 'design'))$q$) = 'OK'
  and tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'in_review');
select tests.check('review: a section already in review cannot be sent again; a section without versions cannot be sent',
  tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'methods', 'design'))$q$) = '22023'
  and tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'introduction', 'background'))$q$) = '22023');
select tests.check('review: only the latest version can be reviewed',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 1), 'changes_requested', 'old version')$q$) = '22023');
select tests.check('review: invalid decision refused',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 2), 'approve', 'x', true)$q$) = '22023');
select tests.check('review: approval without the human-review attestation is refused',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 2), 'approved', 'checked', false)$q$) = '22023');
select tests.check('review: admin approves the latest version with attestation',
  tests.val($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 2), 'approved', 'Checked against protocol', true)$q$) = 'approved'
  and tests.val($q$select s.status || ':' || v.version_no || ':' || (s.approved_by = tests.id('a1') and s.approved_at is not null)::text
                   from public.tai_sections s join public.tai_section_versions v on v.id = s.approved_version_id
                  where s.id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'approved:2:true');
select tests.check('review: an approved section cannot be reviewed again until a new version is sent',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 2), 'changes_requested', 'again')$q$) = '22023');
-- placeholders block approval
select tests.check('review: a version with placeholders cannot be approved',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'introduction', 'background'), 'Glaucoma prevalence is [data needed: local prevalence].')$q$) = 'OK'
  and tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'introduction', 'background'))$q$) = 'OK'
  and tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'introduction', 'background', 1), 'approved', 'checked', true)$q$) = '22023');
select tests.check('review: requesting changes needs a description',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'introduction', 'background', 1), 'changes_requested', '  ')$q$) = '22023');
select tests.check('review: changes requested recorded on the section',
  tests.val($q$select public.tai_review_version(tests.tai_ver('c1', 'introduction', 'background', 1), 'changes_requested', 'Add the local prevalence figure')$q$) = 'changes_requested'
  and tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c1', 'introduction', 'background')$q$) = 'changes_requested');
select tests.check('review: a new version after approval reopens the section and clears the approval',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'design'), 'Prospective observational study with masked graders.')$q$) = 'OK'
  and tests.val($q$select status || ':' || (approved_version_id is null and approved_by is null and approved_at is null)::text
                   from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'drafting:true');
select tests.check('review: every decision is kept, and earlier approvals stay in the history',
  tests.val($q$select string_agg(decision, ',' order by created_at) from public.tai_reviews$q$) = 'approved,changes_requested'
  and tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_reviews' and action = 'insert'$q$) = 2);
select tests.check('review: reviews are immutable for admins',
  tests.affected($q$update public.tai_reviews set attested = false$q$) = -1
  and tests.affected($q$delete from public.tai_reviews$q$) <= 0
  and tests.count($q$select 1 from public.tai_reviews$q$) = 2);
select tests.superuser();
select tests.check('review: reviews are immutable even for the database owner',
  tests.try($q$update public.tai_reviews set notes = 'rewritten'$q$) = '42501'
  and tests.try($q$delete from public.tai_reviews$q$) = '42501');
select tests.check('review: an approved version must belong to the section being approved (owner-level forgery refused)',
  tests.try($q$update public.tai_sections set status = 'approved', approved_version_id = tests.tai_ver('c1', 'methods', 'design', 2),
                 approved_by = tests.id('a1'), approved_at = now() where id = tests.tai_sec('c1', 'introduction', 'rationale')$q$) = '23503');
select tests.check('review: a review must reference a version of its own section (owner-level forgery refused)',
  tests.try($q$insert into public.tai_reviews(section_id, version_id, decision, notes, attested, reviewer)
               values (tests.tai_sec('c1', 'introduction', 'rationale'), tests.tai_ver('c1', 'methods', 'design', 2), 'approved', 'x', true, tests.id('a1'))$q$) = '23503');
select tests.check('review: an approval record without attestation is refused by the table itself',
  tests.try($q$insert into public.tai_reviews(section_id, version_id, decision, notes, attested, reviewer)
               values (tests.tai_sec('c1', 'methods', 'design'), tests.tai_ver('c1', 'methods', 'design', 2), 'approved', 'x', false, tests.id('a1'))$q$) = '23514');
select tests.login(tests.id('b1'));
select tests.check('review: student cannot approve a section, even with a real version id',
  tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 3), 'approved', 'x', true)$q$) = '42501'
  and tests.owner_val($q$select s.status from public.tai_sections s where s.id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'drafting');

-- =====================================================================
-- [Import approved Thesis Production text]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('import: a stage version that is not approved cannot be imported',
  tests.try($q$select public.tai_import_stage_version(tests.tai_sec('c1', 'introduction', 'rationale'),
               (select v.id from public.production_versions v where v.stage_id = tests.stage('methodology') order by v.version_no desc limit 1))$q$) = '22023');
-- approve the setup_protocol stage of c1's production project through the unchanged 003 workflow
select tests.try($q$insert into public.production_versions(stage_id, source, content) values (tests.stage('setup_protocol'), 'manual', 'Protocol: rationale for studying glaucoma progression.')$q$);
select tests.try($q$select public.prod_submit_for_review(tests.stage('setup_protocol'))$q$);
select tests.check('import: Thesis Production 003 approval still works unchanged',
  tests.val($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('setup_protocol') order by version_no desc limit 1), 'approved', 'Checked', true)$q$) = 'approved');
select tests.check('import: the approved stage version is imported as a new section version',
  tests.try($q$select public.tai_import_stage_version(tests.tai_sec('c1', 'introduction', 'rationale'),
               (select approved_version_id from public.production_stages where id = tests.stage('setup_protocol')))$q$) = 'OK'
  and tests.val($q$select v.version_no || ':' || v.source || ':' || (v.content = pv.content)::text || ':' || (v.source_stage_version_id = pv.id)::text
                   from public.tai_section_versions v join public.production_versions pv on pv.id = v.source_stage_version_id
                  where v.section_id = tests.tai_sec('c1', 'introduction', 'rationale')$q$) = '2:stage_import:true:true');
select tests.check('import: a stage of another project cannot be imported',
  tests.try($q$select public.tai_import_stage_version(tests.tai_sec('c2', 'introduction', 'rationale'),
               (select approved_version_id from public.production_stages where id = tests.stage('setup_protocol')))$q$) = '22023');
select tests.check('import: approving imported text needs review notes',
  tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'introduction', 'rationale'))$q$) = 'OK'
  and tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'introduction', 'rationale', 2), 'approved', '', true)$q$) = '22023'
  and tests.val($q$select public.tai_review_version(tests.tai_ver('c1', 'introduction', 'rationale', 2), 'approved', 'Checked imported protocol text', true)$q$) = 'approved');
select tests.check('import: the source column cannot claim an import without its source version',
  tests.owner_val($q$select count(*)::text from public.tai_section_versions where (source = 'stage_import') <> (source_stage_version_id is not null)$q$) = '0');

-- =====================================================================
-- [Thesis status]
-- =====================================================================
select tests.check('status: invalid status and empty title refused',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c2'), null, 'done')$q$) = '22023'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c2'), '  ')$q$) = '22023');
select tests.check('status: a thesis with unapproved sections cannot be marked completed',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), null, 'completed')$q$) = '22023');
-- c2: approve the required sections, archive the optional ones, then complete.
select tests.try($q$select public.tai_save_section_version(tests.tai_sec('c2', 'introduction', 'background'), 'Corneal disease background.')$q$);
select tests.try($q$select public.tai_submit_section(tests.tai_sec('c2', 'introduction', 'background'))$q$);
select tests.try($q$select public.tai_review_version(tests.tai_ver('c2', 'introduction', 'background', 1), 'approved', null, true)$q$);
select tests.try($q$select public.tai_save_section_version(tests.tai_sec('c2', 'methods', 'design'), 'Cross-sectional study.')$q$);
select tests.try($q$select public.tai_submit_section(tests.tai_sec('c2', 'methods', 'design'))$q$);
select tests.try($q$select public.tai_review_version(tests.tai_ver('c2', 'methods', 'design', 1), 'approved', null, true)$q$);
select tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c2', 'introduction', 'rationale'), true)$q$);
select tests.try($q$select public.tai_set_item_archived('chapter', tests.tai_ch('c2', 'annexures'), true)$q$);
select tests.check('status: a thesis is completed once every active section is approved',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c2'), null, 'completed')$q$) = 'OK'
  and tests.val($q$select status from public.tai_theses where id = tests.tai_thesis('c2')$q$) = 'completed');
select tests.check('status: a completed thesis accepts no new versions, structure changes or reviews',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c2', 'methods', 'design'), 'late change')$q$) = '22023'
  and tests.try($q$select public.tai_add_section(tests.tai_ch('c2', 'methods'), 'late', 'Late')$q$) = '22023'
  and tests.try($q$select public.tai_move_item('chapter', tests.tai_ch('c2', 'methods'), 'up')$q$) = '22023'
  and tests.try($q$select public.tai_set_item_archived('chapter', tests.tai_ch('c2', 'annexures'), false)$q$) = '22023');
select tests.check('status: a completed thesis can be set back to active and edited again',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c2'), null, 'active')$q$) = 'OK'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c2', 'methods', 'design'), 'Revised design.')$q$) = 'OK'
  and tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c2', 'methods', 'design')$q$) = 'drafting');
-- On hold: the whole thesis is read-only until reactivated (c1; the design section is put in review first).
select tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'methods', 'design'))$q$);
select tests.check('on hold: admin puts an active thesis on hold',
  tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'in_review'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), null, 'on_hold')$q$) = 'OK'
  and tests.val($q$select status from public.tai_theses where id = tests.tai_thesis('c1')$q$) = 'on_hold');
select tests.check('on hold: no new versions or imports',
  tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'ethics'), 'on hold text')$q$) = '22023'
  and tests.try($q$select public.tai_import_stage_version(tests.tai_sec('c1', 'methods', 'ethics'),
                 (select approved_version_id from public.production_stages where id = tests.stage('setup_protocol')))$q$) = '22023');
select tests.check('on hold: no structure changes (add, edit, move, archive, restore)',
  tests.try($q$select public.tai_add_chapter(tests.tai_thesis('c1'), 'onhold', 'On hold')$q$) = '22023'
  and tests.try($q$select public.tai_add_section(tests.tai_ch('c1', 'methods'), 'onhold', 'On hold')$q$) = '22023'
  and tests.try($q$select public.tai_update_chapter(tests.tai_ch('c1', 'acknowledgements'), 'Renamed while on hold')$q$) = '22023'
  and tests.try($q$select public.tai_update_section(tests.tai_sec('c1', 'methods', 'ethics'), null, 'guidance', 400)$q$) = '22023'
  and tests.try($q$select public.tai_move_item('chapter', tests.tai_ch('c1', 'acknowledgements'), 'down')$q$) = '22023'
  and tests.try($q$select public.tai_set_item_archived('section', tests.tai_sec('c1', 'methods', 'ethics'), true)$q$) = '22023'
  and tests.try($q$select public.tai_set_item_archived('chapter', tests.tai_ch('c1', 'annexures'), true)$q$) = '22023');
select tests.check('on hold: no submission and no review decision (approve or request changes)',
  tests.try($q$select public.tai_submit_section(tests.tai_sec('c1', 'introduction', 'background'))$q$) = '22023'
  and tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 3), 'approved', 'checked', true)$q$) = '22023'
  and tests.try($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 3), 'changes_requested', 'later')$q$) = '22023');
select tests.check('on hold: the working title cannot be changed',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), 'Renamed while on hold')$q$) = '22023'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), 'Renamed while on hold', 'on_hold')$q$) = '22023');
select tests.check('on hold: nothing changed while on hold',
  tests.val($q$select count(*)::text || ':' || max(version_no)::text from public.tai_section_versions where section_id = tests.tai_sec('c1', 'methods', 'design')$q$) = '3:3'
  and tests.count($q$select 1 from public.tai_section_versions where section_id = tests.tai_sec('c1', 'methods', 'ethics')$q$) = 0
  and tests.val($q$select status from public.tai_sections where id = tests.tai_sec('c1', 'methods', 'design')$q$) = 'in_review'
  and tests.count($q$select 1 from public.tai_chapters where thesis_id = tests.tai_thesis('c1')$q$) = 4
  and tests.val($q$select string_agg(key, ',' order by position) from public.tai_chapters where thesis_id = tests.tai_thesis('c1')$q$) = 'introduction,methods,acknowledgements,annexures'
  and tests.val($q$select working_title from public.tai_theses where id = tests.tai_thesis('c1')$q$) = 'Glaucoma thesis');
select tests.check('on hold: reactivation (with an optional new title) makes the thesis editable again',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), 'Glaucoma progression thesis', 'active')$q$) = 'OK'
  and tests.val($q$select status || ':' || working_title from public.tai_theses where id = tests.tai_thesis('c1')$q$) = 'active:Glaucoma progression thesis'
  and tests.val($q$select public.tai_review_version(tests.tai_ver('c1', 'methods', 'design', 3), 'changes_requested', 'Add the grading protocol')$q$) = 'changes_requested'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'ethics'), 'Ethics committee approval obtained.')$q$) = 'OK');
select tests.check('on hold: an archived thesis is read-only as well',
  tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), null, 'archived')$q$) = 'OK'
  and tests.try($q$select public.tai_save_section_version(tests.tai_sec('c1', 'methods', 'ethics'), 'x')$q$) = '22023'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), 'x')$q$) = '22023'
  and tests.try($q$select public.tai_update_thesis(tests.tai_thesis('c1'), null, 'active')$q$) = 'OK');
select tests.check('status: thesis status changes are recorded in the audit log',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_theses' and action = 'update'
                 and new_row ->> 'status' = 'completed'$q$) = 1);
select tests.check('status: template activation is recorded in the audit log',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'tai_templates' and action = 'update'
                 and new_row ->> 'status' = 'active'$q$) = 2);

-- =====================================================================
-- [Existing workflows unchanged]
-- =====================================================================
select tests.superuser();
select tests.check('regression: no existing policy refers to Thesis AI objects',
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename not like 'tai\_%'
              and (coalesce(qual, '') || coalesce(with_check, '')) like '%tai\_%'));
select tests.check('regression: production tables still admin-only and student-free',
  not exists (select 1 from unnest(array['production_projects','production_stages','production_versions','production_reviews','production_references']) t
              where has_table_privilege('anon', 'public.' || t, 'SELECT')));
select tests.check('regression: students still read their own thesis request',
  (select count(*) from public.thesis_requests where student_id = tests.id('b1')) >= 1);
select tests.login(tests.id('b1'));
select tests.check('regression: student still sees own requests and none of the production data',
  tests.count($q$select 1 from public.thesis_requests where student_id = tests.id('b1')$q$) >= 1
  and tests.count($q$select 1 from public.production_projects$q$) <= 0);
select tests.superuser();
