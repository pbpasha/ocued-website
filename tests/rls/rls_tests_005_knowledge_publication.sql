-- REAL PostgreSQL tests for migration 005 (Knowledge Base + Publication Studio, admin-only).
-- Runs after rls_tests_003_production.sql: project c1 exists (its methodology stage was
-- reopened by a later version) and it has one verified reference (DOI 10.1016/j.ophtha.2020.01.001, PMID 12345678).

select tests.superuser();
create or replace function tests.project() returns uuid language sql stable as $$
  select id from public.production_projects where request_id = tests.id('c1')
$$;
create or replace function tests.pub() returns uuid language sql stable as $$
  select id from public.production_publications order by created_at limit 1
$$;
create or replace function tests.kb() returns uuid language sql stable as $$
  select id from public.production_knowledge order by created_at limit 1
$$;
grant execute on function tests.project(), tests.pub(), tests.kb() to authenticated, anon;

-- ---------- rejected requests never enter production ----------
update public.thesis_requests set status = 'rejected' where id = tests.id('c3');
select tests.login(tests.id('a1'));
select tests.check('production: a rejected request cannot start a production project',
  tests.try($q$select public.prod_create_project(tests.id('c3'))$q$) = '22023'
  and tests.count($q$select 1 from public.production_projects where request_id = tests.id('c3')$q$) = 0);

-- ---------- Knowledge Base ----------
select tests.check('knowledge: admin cannot add an entry pre-marked as verified',
  tests.try($q$insert into public.production_knowledge(title, body, citation, verification_status) values ('Fake', 'x', 'Fake et al. 2024', 'verified')$q$) <> 'OK');
select tests.check('knowledge: admin adds an entry (unverified by default)',
  tests.try($q$insert into public.production_knowledge(title, subspecialty, entry_type, body, tags, citation, doi) values ('Primary open-angle glaucoma: target IOP', 'glaucoma', 'clinical_summary', 'Lowering IOP slows progression.', '{glaucoma,iop}', 'Example A, et al. Glaucoma trial. Ophthalmology. 2020.', '10.1016/j.ophtha.2020.01.001')$q$) = 'OK'
  and tests.val($q$select verification_status from public.production_knowledge$q$) = 'unverified');
select tests.check('knowledge: subspecialty and DOI formats are validated',
  tests.try($q$insert into public.production_knowledge(title, subspecialty, body, citation) values ('Bad', 'cardiology', 'x', 'Some citation')$q$) <> 'OK'
  and tests.try($q$insert into public.production_knowledge(title, body, citation, doi) values ('Bad DOI', 'x', 'Some citation', 'nope')$q$) <> 'OK');
select tests.check('knowledge: verification cannot be set by a direct update',
  tests.affected($q$update public.production_knowledge set verification_status = 'verified'$q$) = -1);
select tests.check('knowledge: verifying needs a method and a note',
  tests.try($q$select public.prod_kb_verify(tests.kb(), 'verified', null, 'Checked')$q$) = '22023'
  and tests.try($q$select public.prod_kb_verify(tests.kb(), 'verified', 'pubmed', '')$q$) = '22023');
select tests.check('knowledge: admin verifies through prod_kb_verify()',
  tests.try($q$select public.prod_kb_verify(tests.kb(), 'verified', 'pubmed', 'Checked the abstract on PubMed')$q$) = 'OK'
  and tests.val($q$select verification_status || ':' || verification_method || ':' || (verified_by = tests.id('a1'))::text from public.production_knowledge$q$) = 'verified:pubmed:true');
select tests.check('knowledge: editing tags keeps the verification',
  tests.affected($q$update public.production_knowledge set tags = '{glaucoma,iop,target}'$q$) = 1
  and tests.val($q$select verification_status from public.production_knowledge$q$) = 'verified');
select tests.check('knowledge: editing the source makes the entry unverified again',
  tests.affected($q$update public.production_knowledge set citation = 'Example A, et al. Glaucoma trial. Ophthalmology. 2021.'$q$) = 1
  and tests.val($q$select verification_status || ':' || coalesce(verification_method, '-') from public.production_knowledge$q$) = 'unverified:-');
select tests.check('knowledge: entries cannot be deleted from the app',
  tests.affected($q$delete from public.production_knowledge$q$) = -1);

-- ---------- Publication Studio ----------
select tests.check('publication: package starts as a draft even if the client sends another status',
  tests.try($q$insert into public.production_publications(project_id, title, journal_name, status) values (tests.project(), 'T', 'Some journal', 'approved')$q$) <> 'OK');
select tests.check('publication: admin creates a draft package',
  tests.try($q$insert into public.production_publications(project_id, title, journal_name, article_type, manuscript) values (tests.project(), 'Glaucoma outcomes', 'Indian Journal of Ophthalmology', 'original_article', 'Methods ... (doi:10.1016/j.ophtha.2020.01.001). PMID: 12345678. Unknown 10.9999/fake.123 and [citation needed].')$q$) = 'OK'
  and tests.val($q$select status from public.production_publications$q$) = 'draft');
select tests.check('publication: server flags placeholders and DOIs not in the verified references',
  tests.val($q$select (validation->>'placeholders') || ':' || (validation->'unverified_dois'->>0) || ':' || jsonb_array_length(validation->'unverified_pmids') || ':' || (validation->>'has_blocking') from public.production_publications$q$)
  = '1:10.9999/fake.123:0:true');
select tests.check('publication: status cannot be changed by a direct update',
  tests.affected($q$update public.production_publications set status = 'approved', approved_at = now()$q$) = -1);
select tests.check('publication: cannot send for approval without a cover letter',
  tests.try($q$select public.prod_pub_set_status(tests.pub(), 'ready_for_approval')$q$) = '22023');
select tests.check('publication: draft with a cover letter goes to ready_for_approval',
  tests.affected($q$update public.production_publications set cover_letter = 'Dear Editor, ...'$q$) = 1
  and tests.val($q$select public.prod_pub_set_status(tests.pub(), 'ready_for_approval')$q$) = 'ready_for_approval');
select tests.check('publication: placeholders / unverified DOIs block approval',
  tests.try($q$select public.prod_pub_set_status(tests.pub(), 'approved', 'Checked everything', true)$q$) = '22023');
-- (The clean package also meets migration 006: reference list, full checklist, confirmed requirements.)
select tests.check('publication: editing a package awaiting approval returns it to draft; placeholders and unknown DOIs resolved',
  tests.affected($q$update public.production_publications set manuscript = E'Methods ... (doi:10.1016/j.ophtha.2020.01.001). PMID: 12345678.\n\nReferences\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001',
     checklist = (select jsonb_object_agg(k, true) from unnest(array['ethics','consent','authorship','coi','funding','guideline','registration','title_page','blinded','figures','identifiable','instructions']) k),
     requirements = '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}'$q$) = 1
  and tests.val($q$select status || ':' || (validation->>'placeholders') || ':' || jsonb_array_length(validation->'unverified_dois') || ':' || jsonb_array_length(validation->'unverified_pmids') from public.production_publications$q$) = 'draft:0:0:0');
select tests.check('publication: approval needs attestation and notes',
  tests.val($q$select public.prod_pub_set_status(tests.pub(), 'ready_for_approval')$q$) = 'ready_for_approval'
  and tests.try($q$select public.prod_pub_set_status(tests.pub(), 'approved', 'Checked', false)$q$) = '22023'
  and tests.try($q$select public.prod_pub_set_status(tests.pub(), 'approved', '', true)$q$) = '22023');
select tests.check('publication: approval refused while the project has no approved thesis content',
  tests.val($q$select count(*)::text from public.production_stages where project_id = tests.project() and status = 'approved'$q$) = '0'
  and tests.try($q$select public.prod_pub_set_status(tests.pub(), 'approved', 'Read the whole manuscript', true)$q$) = '22023');
select tests.check('publication: (setup) a stage of the project is approved by review',
  tests.val($q$select public.prod_review_version((select v.id from public.production_versions v join public.production_stages s on s.id = v.stage_id
     where s.project_id = tests.project() and s.stage_key = 'methodology' order by v.version_no desc limit 1), 'approved', 'Checked the revised design', true)$q$) = 'approved');
-- (setup for 006; literal lists so this file also runs on a database with 005 only) the other stages an original article is built from get a clean version, approved by review.
insert into public.production_versions(stage_id, source, content)
  select s.id, 'manual', 'Approved text for ' || s.stage_key from public.production_stages s
   where s.project_id = tests.project() and s.status <> 'approved'
     and s.stage_key = any (array['question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion']);
select public.prod_review_version(v.id, 'approved', 'Checked against the protocol', true)
  from public.production_stages s
  join lateral (select id from public.production_versions where stage_id = s.id order by version_no desc limit 1) v on true
 where s.project_id = tests.project() and s.status <> 'approved' and s.stage_key = any (array['question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion']);
select tests.check('publication: (setup) every stage an original article is built from is approved',
  tests.val($q$select count(*)::text from public.production_stages where project_id = tests.project() and status = 'approved'
     and stage_key = any (array['question_objectives','literature_review','methodology','sample_size_statistics','results','discussion_conclusion'])$q$) = '6');
select tests.check('publication: admin approves a clean package with attestation',
  tests.val($q$select public.prod_pub_set_status(tests.pub(), 'approved', 'Read the whole manuscript and checked each reference', true)$q$) = 'approved'
  and tests.val($q$select (approved_by = tests.id('a1'))::text from public.production_publications$q$) = 'true');
select tests.check('publication: editing an approved package removes the approval',
  tests.affected($q$update public.production_publications set cover_letter = 'Dear Editor, revised.'$q$) = 1
  and tests.val($q$select status || ':' || coalesce(approved_at::text, 'none') from public.production_publications$q$) = 'draft:none');
select tests.check('publication: only an approved package can be recorded as submitted',
  tests.try($q$select public.prod_pub_set_status(tests.pub(), 'submitted', 'MS-123')$q$) = '22023');
select tests.check('publication: approved package is recorded as submitted by a person, then frozen',
  tests.val($q$select public.prod_pub_set_status(tests.pub(), 'ready_for_approval')$q$) = 'ready_for_approval'
  and tests.val($q$select public.prod_pub_set_status(tests.pub(), 'approved', 'Re-checked', true)$q$) = 'approved'
  and tests.val($q$select public.prod_pub_set_status(tests.pub(), 'submitted', 'Submitted on the journal portal, ID IJO-123')$q$) = 'submitted'
  and tests.affected($q$update public.production_publications set manuscript = 'changed'$q$) = -1);
select tests.check('publication: packages cannot be deleted from the app',
  tests.affected($q$delete from public.production_publications$q$) = -1);

-- ---------- students and visitors ----------
select tests.login(tests.id('b1'));
select tests.check('knowledge/publication: student sees nothing',
  tests.count($q$select 1 from public.production_knowledge$q$) <= 0
  and tests.count($q$select 1 from public.production_publications$q$) <= 0);
select tests.check('knowledge/publication: student cannot add entries or packages, or call the RPCs',
  tests.try($q$insert into public.production_knowledge(title, body, citation) values ('Student entry', 'x', 'Some citation')$q$) <> 'OK'
  and tests.try($q$insert into public.production_publications(project_id, title, journal_name) values (tests.project(), 'T', 'J')$q$) <> 'OK'
  and tests.try($q$select public.prod_kb_verify(gen_random_uuid(), 'verified', 'pubmed', 'x')$q$) = '42501'
  and tests.try($q$select public.prod_pub_set_status(gen_random_uuid(), 'approved', 'x', true)$q$) = '42501');
select tests.anon();
select tests.check('knowledge/publication: visitor cannot read or call anything',
  tests.count($q$select 1 from public.production_knowledge$q$) < 0
  and tests.count($q$select 1 from public.production_publications$q$) < 0
  and tests.try($q$select public.prod_pub_set_status(gen_random_uuid(), 'approved', 'x', true)$q$) <> 'OK');

select tests.superuser();
select tests.check('knowledge/publication grants: anon has no privilege; no client DELETE or TRUNCATE',
  not exists (select 1 from unnest(array['production_knowledge','production_publications']) t
              where has_table_privilege('anon', 'public.' || t, 'SELECT') or has_table_privilege('anon', 'public.' || t, 'INSERT')
                 or has_table_privilege('authenticated', 'public.' || t, 'DELETE') or has_table_privilege('authenticated', 'public.' || t, 'TRUNCATE')));
select tests.check('knowledge/publication: RLS enabled on both tables',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.production_knowledge'::regclass, 'public.production_publications'::regclass)));
select tests.check('knowledge/publication definer functions pin search_path to empty',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prosecdef and p.proname in ('prod_kb_verify','prod_pub_set_status')
                and not coalesce(p.proconfig, '{}') @> array['search_path=""']));
update public.thesis_requests set status = 'submitted' where id = tests.id('c3');
