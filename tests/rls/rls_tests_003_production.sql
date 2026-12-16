-- REAL PostgreSQL tests for migration 003 (Thesis Production Engine, admin-only).
-- Runs after rls_tests.sql in the same database: request c1 is 'accepted' by then,
-- c3 is still 'submitted'.

select tests.superuser();
-- helper subquery for the methodology stage of project c1
create or replace function tests.stage(p_key text) returns uuid language sql stable as $$
  select s.id from public.production_stages s join public.production_projects p on p.id = s.project_id
   where p.request_id = tests.id('c1') and s.stage_key = p_key
$$;
grant execute on function tests.stage(text) to authenticated, anon;

-- ---------- students and visitors have no access ----------
select tests.login(tests.id('b1'));
select tests.check('production: student sees no projects, stages, versions, reviews or references',
  tests.count($q$select 1 from public.production_projects$q$) <= 0
  and tests.count($q$select 1 from public.production_stages$q$) <= 0
  and tests.count($q$select 1 from public.production_versions$q$) <= 0
  and tests.count($q$select 1 from public.production_reviews$q$) <= 0
  and tests.count($q$select 1 from public.production_references$q$) <= 0);
select tests.check('production: student cannot start a production project, even for their own request',
  tests.try($q$select public.prod_create_project(tests.id('c1'))$q$) = '42501');
select tests.anon();
select tests.check('production: visitor cannot call production RPCs',
  tests.try($q$select public.prod_create_project(tests.id('c1'))$q$) <> 'OK'
  and tests.try($q$select public.prod_review_version(gen_random_uuid(), 'approved', 'x', true)$q$) <> 'OK');

-- ---------- project creation ----------
select tests.login(tests.id('a1'));
select tests.check('production: cannot start before the quotation is accepted',
  tests.try($q$select public.prod_create_project(tests.id('c3'))$q$) = '22023');
select tests.check('production: admin starts a project for an accepted request',
  tests.try($q$select public.prod_create_project(tests.id('c1'))$q$) = 'OK');
select tests.check('production: project has the eight stages in order',
  tests.val($q$select string_agg(stage_key, ',' order by position) from public.production_stages s
               join public.production_projects p on p.id = s.project_id where p.request_id = tests.id('c1')$q$)
  = 'setup_protocol,question_objectives,literature_review,methodology,sample_size_statistics,results,discussion_conclusion,final_compilation');
select tests.check('production: starting again returns the same project (idempotent)',
  tests.val($q$select public.prod_create_project(tests.id('c1'))::text$q$)
  = tests.val($q$select id::text from public.production_projects where request_id = tests.id('c1')$q$));
select tests.check('production: specialty is fixed to Ophthalmology',
  tests.affected($q$update public.production_projects set specialty = 'Cardiology' where request_id = tests.id('c1')$q$) = -1);

-- ---------- versions, validation and approval ----------

select tests.check('versions: admin saves a manual draft with a placeholder',
  tests.try($q$insert into public.production_versions(stage_id, source, content) values (tests.stage('methodology'), 'manual', 'Design: prospective study. Sample size n = XX [citation needed].')$q$) = 'OK');
select tests.check('versions: server-side validation counts the placeholders and blocks approval',
  tests.val($q$select (validation->>'placeholders') || ':' || (validation->>'has_blocking') || ':' || version_no from public.production_versions where stage_id = tests.stage('methodology')$q$) = '2:true:1');
select tests.check('versions: client cannot fake a clean validation result',
  tests.try($q$insert into public.production_versions(stage_id, source, content, validation) values (tests.stage('methodology'), 'manual', 'Still [TODO]', '{"has_blocking": false, "placeholders": 0}')$q$) = 'OK'
  and tests.val($q$select validation->>'has_blocking' from public.production_versions where stage_id = tests.stage('methodology') and version_no = 2$q$) = 'true');
select tests.check('versions: client-side checks can add a block (unlisted DOI)',
  tests.try($q$insert into public.production_versions(stage_id, source, content, validation) values (tests.stage('results'), 'manual', 'Clean text', '{"checks_blocking": true}')$q$) = 'OK'
  and tests.val($q$select validation->>'has_blocking' from public.production_versions where stage_id = tests.stage('results')$q$) = 'true');
select tests.check('versions: version with placeholders cannot be approved',
  tests.try($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('methodology') and version_no = 1), 'approved', 'checked', true)$q$) = '22023');
select tests.check('versions: stage is drafting once a version exists',
  tests.val($q$select status from public.production_stages where id = tests.stage('methodology')$q$) = 'drafting');
select tests.check('versions: clean manual version gets the next number',
  tests.try($q$insert into public.production_versions(stage_id, source, content) values (tests.stage('methodology'), 'manual', 'Design: prospective observational study in the glaucoma clinic.')$q$) = 'OK'
  and tests.val($q$select max(version_no)::text from public.production_versions where stage_id = tests.stage('methodology')$q$) = '3');
select tests.check('review: approval without the human-review attestation is refused',
  tests.try($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('methodology') and version_no = 3), 'approved', 'ok', false)$q$) = '22023');
select tests.check('review: admin approves with attestation',
  tests.val($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('methodology') and version_no = 3), 'approved', 'Checked design against protocol', true)$q$) = 'approved'
  and tests.val($q$select s.status || ':' || v.version_no from public.production_stages s join public.production_versions v on v.id = s.approved_version_id where s.id = tests.stage('methodology')$q$) = 'approved:3');
select tests.check('review: approver and time recorded',
  tests.val($q$select (approved_by = tests.id('a1') and approved_at is not null)::text from public.production_stages where id = tests.stage('methodology')$q$) = 'true');
select tests.check('review: stage cannot be marked approved by a direct update',
  tests.affected($q$update public.production_stages set status = 'approved', approved_version_id = (select id from public.production_versions where stage_id = tests.stage('methodology') and version_no = 1) where id = tests.stage('literature_review')$q$) = -1);
select tests.check('review: admin may update a stage brief (inputs)',
  tests.affected($q$update public.production_stages set inputs = '{"brief": "Use AGIS staging"}' where id = tests.stage('methodology')$q$) = 1);
select tests.check('versions: versions are immutable (no edit)',
  tests.affected($q$update public.production_versions set content = 'rewritten' where stage_id = tests.stage('methodology')$q$) = -1);
select tests.check('versions: versions are immutable (no delete)',
  tests.affected($q$delete from public.production_versions where stage_id = tests.stage('methodology')$q$) <= 0
  and tests.val($q$select count(*)::text from public.production_versions where stage_id = tests.stage('methodology')$q$) = '3');
select tests.check('review: reviews are immutable',
  tests.affected($q$delete from public.production_reviews$q$) <= 0
  and tests.affected($q$update public.production_reviews set attested = true$q$) <= 0);
select tests.check('versions: a new version after approval reopens the stage (approval cleared)',
  tests.try($q$insert into public.production_versions(stage_id, source, content) values (tests.stage('methodology'), 'manual', 'Revised design with masked graders.')$q$) = 'OK'
  and tests.val($q$select status || ':' || (approved_version_id is null)::text from public.production_stages where id = tests.stage('methodology')$q$) = 'drafting:true');

-- AI-assisted drafts
select tests.check('ai: AI version must name provider and model',
  tests.try($q$insert into public.production_versions(stage_id, source, content) values (tests.stage('literature_review'), 'ai', 'Draft')$q$) <> 'OK');
select tests.check('ai: AI draft saved with provider and model',
  tests.try($q$insert into public.production_versions(stage_id, source, content, ai_provider, ai_model) values (tests.stage('literature_review'), 'ai', 'AI draft of the literature review outline.', 'anthropic', 'claude-opus-5-5')$q$) = 'OK');
select tests.check('ai: AI draft is never approved automatically',
  tests.val($q$select status from public.production_stages where id = tests.stage('literature_review')$q$) = 'drafting');
select tests.check('ai: approving an AI draft requires review notes',
  tests.try($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('literature_review')), 'approved', '', true)$q$) = '22023');
select tests.check('review: sending a stage for review',
  tests.try($q$select public.prod_submit_for_review(tests.stage('literature_review'))$q$) = 'OK'
  and tests.val($q$select status from public.production_stages where id = tests.stage('literature_review')$q$) = 'in_review');
select tests.check('review: requesting changes needs a description',
  tests.try($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('literature_review')), 'changes_requested', '')$q$) = '22023');
select tests.check('review: changes requested recorded on the stage',
  tests.val($q$select public.prod_review_version((select id from public.production_versions where stage_id = tests.stage('literature_review')), 'changes_requested', 'Add 2023 EGS guideline')$q$) = 'changes_requested'
  and tests.val($q$select status from public.production_stages where id = tests.stage('literature_review')$q$) = 'changes_requested');
select tests.check('review: every decision is kept in production_reviews',
  tests.count($q$select 1 from public.production_reviews$q$) = 2);

-- References
select tests.check('references: admin cannot add a reference pre-marked as verified',
  tests.try($q$insert into public.production_references(project_id, citation, verification_status) values ((select id from public.production_projects where request_id = tests.id('c1')), 'Fake et al. 2024', 'verified')$q$) <> 'OK');
select tests.check('references: DOI format is validated',
  tests.try($q$insert into public.production_references(project_id, citation, doi) values ((select id from public.production_projects where request_id = tests.id('c1')), 'Bad DOI ref', 'not-a-doi')$q$) <> 'OK');
select tests.check('references: admin adds a reference (unverified by default)',
  tests.try($q$insert into public.production_references(project_id, citation, doi, pmid) values ((select id from public.production_projects where request_id = tests.id('c1')), 'Example A, et al. Glaucoma trial. Ophthalmology. 2020.', '10.1016/j.ophtha.2020.01.001', '12345678')$q$) = 'OK'
  and tests.val($q$select verification_status from public.production_references$q$) = 'unverified');
select tests.check('references: verification status cannot be changed by a direct update',
  tests.affected($q$update public.production_references set verification_status = 'verified'$q$) = -1);
select tests.check('references: admin verifies through prod_verify_reference()',
  tests.try($q$select public.prod_verify_reference((select id from public.production_references limit 1), 'verified', 'Checked on PubMed')$q$) = 'OK'
  and tests.val($q$select verification_status || ':' || (verified_by = tests.id('a1'))::text from public.production_references$q$) = 'verified:true');
select tests.login(tests.id('b1'));
select tests.check('references: student cannot verify references',
  tests.try($q$select public.prod_verify_reference((select id from public.production_references limit 1), 'rejected')$q$) = '42501');
select tests.check('review: student cannot approve a stage',
  tests.try($q$select public.prod_review_version(gen_random_uuid(), 'approved', 'x', true)$q$) = '42501');

-- ---------- privileges ----------
select tests.superuser();
select tests.check('production grants: anon has no privilege on any production table',
  not exists (select 1 from unnest(array['production_projects','production_stages','production_versions','production_reviews','production_references']) t
              where has_table_privilege('anon', 'public.' || t, 'SELECT') or has_table_privilege('anon', 'public.' || t, 'INSERT')));
select tests.check('production grants: no client DELETE or TRUNCATE on production tables',
  not exists (select 1 from unnest(array['production_projects','production_stages','production_versions','production_reviews','production_references']) t
              where has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE')));
select tests.check('production definer: every prod_* SECURITY DEFINER function pins search_path to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prosecdef and p.proname like 'prod%'
                and not coalesce(p.proconfig, '{}') @> array['search_path=""']));
select tests.check('production: thesis request with a production project cannot be deleted',
  tests.try($q$delete from public.thesis_requests where id = tests.id('c1')$q$) in ('23001','23503'),
  'delete SQLSTATE=' || tests.try($q$delete from public.thesis_requests where id = tests.id('c1')$q$));
