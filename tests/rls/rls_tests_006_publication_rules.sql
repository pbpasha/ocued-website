-- REAL PostgreSQL tests for migration 006 (server-side publication approval rules, reference notes).
-- Runs after rls_tests_005: project c1 has every original-article stage approved and one verified
-- reference (Example A, et al. Glaucoma trial. Ophthalmology. 2020. / DOI 10.1016/j.ophtha.2020.01.001 /
-- PMID 12345678). The 005 package is frozen (submitted), so these tests use a new package "P2".

select tests.superuser();
create or replace function tests.pub2() returns uuid language sql volatile as $$
  select id from public.production_publications where title = 'P2'
$$;
-- volatile: each call sees the changes made earlier in the same test statement.
create or replace function tests.v2(p_key text) returns text language sql volatile as $$
  select (validation -> p_key)::text from public.production_publications where title = 'P2'
$$;
create or replace function tests.msg2() returns text language sql volatile as $$
  select public.prod_pub_rules_message(validation) from public.production_publications where title = 'P2'
$$;
-- Sends P2 for approval (from draft) and tries to approve it; returns the SQLSTATE or OK.
create or replace function tests.approve2() returns text language plpgsql as $$
begin
  if (select status from public.production_publications where title = 'P2') = 'draft' then
    perform public.prod_pub_set_status(tests.pub2(), 'ready_for_approval');
  end if;
  return tests.try($q$select public.prod_pub_set_status(tests.pub2(), 'approved', 'Read the whole package', true)$q$);
end $$;
grant execute on function tests.pub2(), tests.v2(text), tests.msg2(), tests.approve2() to authenticated, anon;
select tests.login(tests.id('a1'));

-- ---------- reference verification needs a note ----------
insert into public.production_references(project_id, citation, pmid)
  values (tests.project(), 'Second B, et al. Tonometry comparison study. Eye. 2019.', '23456789');
select tests.check('references: verifying a project reference without a note is refused',
  tests.try($q$select public.prod_verify_reference((select id from public.production_references where pmid = '23456789'), 'verified')$q$) = '22023'
  and tests.try($q$select public.prod_verify_reference((select id from public.production_references where pmid = '23456789'), 'verified', 'ok')$q$) = '22023'
  and tests.val($q$select verification_status from public.production_references where pmid = '23456789'$q$) = 'unverified');
select tests.check('references: rejecting a project reference without a note is refused',
  tests.try($q$select public.prod_verify_reference((select id from public.production_references where pmid = '23456789'), 'rejected', '  ')$q$) = '22023');
select tests.check('references: verifying with a note works',
  tests.try($q$select public.prod_verify_reference((select id from public.production_references where pmid = '23456789'), 'verified', 'PubMed record: checked')$q$) = 'OK'
  and tests.val($q$select verification_status from public.production_references where pmid = '23456789'$q$) = 'verified');
select tests.check('references: a project reference still cannot be edited from the app (correct it by adding a new one)',
  tests.affected($q$update public.production_references set citation = 'Changed citation text here' where pmid = '23456789'$q$) = -1);

-- ---------- the package and its saved server check ----------
select tests.check('publication 006: admin creates package P2 (clean text, no checklist, requirements not confirmed)',
  tests.try($q$insert into public.production_publications(project_id, title, journal_name, article_type, manuscript, cover_letter)
     values (tests.project(), 'P2', 'Journal of Glaucoma', 'original_article',
       E'Introduction\nText.\n\nReferences\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001', 'Dear Editor')$q$) = 'OK'
  and tests.v2('reference_list') = 'true' and tests.v2('unmatched_references') = '[]' and tests.v2('unapproved_stages') = '[]'
  and jsonb_array_length(tests.v2('checklist_open')::jsonb) = 12 and tests.v2('requirements_confirmed') = 'false' and tests.v2('has_blocking') = 'true');
select tests.check('publication 006: approval refused while the author checklist is incomplete (server-side)',
  tests.approve2() = '22023' and tests.msg2() like '%12 submission checklist item(s) not confirmed%');
select tests.check('publication 006: one open checklist item still blocks approval',
  tests.affected($q$update public.production_publications set checklist = (select jsonb_object_agg(k, k <> 'ethics') from unnest(public.prod_pub_checklist_keys()) k) where title = 'P2'$q$) = 1
  and tests.v2('checklist_open') = '["ethics"]' and tests.approve2() = '22023');
select tests.check('publication 006: a checklist value other than true does not count',
  tests.affected($q$update public.production_publications set checklist = (select jsonb_object_agg(k, case when k = 'ethics' then '"yes"'::jsonb else 'true'::jsonb end) from unnest(public.prod_pub_checklist_keys()) k) where title = 'P2'$q$) = 1
  and tests.v2('checklist_open') = '["ethics"]');
select tests.check('publication 006: approval refused while journal requirements are not confirmed by an administrator',
  tests.affected($q$update public.production_publications set checklist = (select jsonb_object_agg(k, true) from unnest(public.prod_pub_checklist_keys()) k) where title = 'P2'$q$) = 1
  and tests.v2('checklist_open') = '[]' and tests.approve2() = '22023' and tests.msg2() like '%journal requirements not confirmed%');
select tests.check('publication 006: editing requirements returns the package to draft',
  tests.affected($q$update public.production_publications set requirements = '{"confirmed": true, "word_limit": 3000}' where title = 'P2'$q$) = 1
  and tests.val($q$select status from public.production_publications where title = 'P2'$q$) = 'draft');
select tests.check('publication 006: confirmation without the author-instructions address is not enough',
  tests.v2('requirements_confirmed') = 'false' and tests.approve2() = '22023');

-- ---------- references in the manuscript ----------
select tests.check('publication 006: a manuscript without a reference list is blocked',
  tests.affected($q$update public.production_publications set requirements = '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}',
     manuscript = E'Introduction\nIOP fell (doi:10.1016/j.ophtha.2020.01.001).' where title = 'P2'$q$) = 1
  and tests.v2('reference_list') = 'false' and tests.approve2() = '22023' and tests.msg2() like '%no reference list%');
select tests.check('publication 006: a reference entry without DOI / PMID that is not a verified project reference is blocked',
  tests.affected($q$update public.production_publications set manuscript = E'Introduction\nText [1,2].\n\nReferences\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020.\n2. Unknown C. A paper nobody verified. Some Journal. 2018.' where title = 'P2'$q$) = 1
  and tests.v2('reference_entries') = '2' and jsonb_array_length(tests.v2('unmatched_references')::jsonb) = 1
  and tests.approve2() = '22023' and tests.msg2() like '%1 reference(s) do not match a verified project reference%');
select tests.check('publication 006: an unverified project reference in the list is blocked',
  tests.try($q$insert into public.production_references(project_id, citation) values (tests.project(), 'Unknown C. A paper nobody verified. Some Journal. 2018.')$q$) = 'OK'
  and tests.affected($q$update public.production_publications set title = 'P2' where title = 'P2'$q$) = 1
  and jsonb_array_length(tests.v2('unmatched_references')::jsonb) = 1 and tests.approve2() = '22023');
select tests.check('publication 006: entries match verified references by full citation text, by PMID or by DOI (wrapped lines joined)',
  tests.affected($q$update public.production_publications set manuscript = E'Introduction\nText [1-3].\n\nReferences\n1. Example A, et al. Glaucoma trial.\n   Ophthalmology. 2020.\n2. Second B. Tonometry. PMID: 23456789\n3. A. Trial. doi:10.1016/J.OPHTHA.2020.01.001.\n\nTable 1. Baseline characteristics' where title = 'P2'$q$) = 1
  and tests.v2('reference_entries') = '3' and tests.v2('unmatched_references') = '[]' and tests.v2('reference_list') = 'true');

-- ---------- every stage the article type is built from must be approved ----------
insert into public.production_versions(stage_id, source, content)
  select id, 'manual', 'Results reopened for a correction' from public.production_stages
   where project_id = tests.project() and stage_key = 'results';
select tests.check('publication 006: approval refused while a stage the article is built from is not approved',
  tests.val($q$select status from public.production_stages where project_id = tests.project() and stage_key = 'results'$q$) = 'drafting'
  and tests.approve2() = '22023' and tests.v2('unapproved_stages') = '["results"]' and tests.msg2() like '%thesis stages not approved: results%');
select tests.check('publication 006: stage requirements follow the article type (a letter needs only the discussion)',
  (select public.prod_pub_required_stages('letter')) = array['discussion_conclusion']
  and (select public.prod_pub_required_stages('case_report')) = array['literature_review','results','discussion_conclusion']
  and cardinality(public.prod_pub_required_stages('original_article')) = 6);
select public.prod_review_version((select id from public.production_versions v where v.stage_id =
  (select id from public.production_stages where project_id = tests.project() and stage_key = 'results') order by version_no desc limit 1),
  'approved', 'Checked the corrected results', true);
select tests.check('publication 006: with every rule met, the administrator approves (attestation and notes still required)',
  tests.val($q$select validation->>'has_blocking' from public.production_publications where title = 'P2'$q$) is not null
  and tests.approve2() = 'OK'
  and tests.val($q$select status || ':' || (approved_by = tests.id('a1'))::text from public.production_publications where title = 'P2'$q$) = 'approved:true');

-- ---------- after approval ----------
select tests.check('publication 006: changing the checklist of an approved package returns it to draft',
  tests.affected($q$update public.production_publications set checklist = checklist || '{"ethics": false}' where title = 'P2'$q$) = 1
  and tests.val($q$select status || ':' || coalesce(approved_at::text, 'none') from public.production_publications where title = 'P2'$q$) = 'draft:none');
select tests.check('publication 006: (setup) checklist restored and package approved again',
  tests.affected($q$update public.production_publications set checklist = checklist || '{"ethics": true}' where title = 'P2'$q$) = 1
  and tests.approve2() = 'OK');
insert into public.production_versions(stage_id, source, content)
  select id, 'manual', 'Discussion reopened after the package was approved' from public.production_stages
   where project_id = tests.project() and stage_key = 'discussion_conclusion';
select tests.check('publication 006: recording a submission is refused when a stage changed after approval',
  tests.try($q$select public.prod_pub_set_status(tests.pub2(), 'submitted', 'Portal ID JG-1')$q$) = '22023'
  and tests.val($q$select status from public.production_publications where title = 'P2'$q$) = 'approved');
select tests.check('publication 006: returned to draft, it cannot be approved again until the stage is re-approved',
  tests.val($q$select public.prod_pub_set_status(tests.pub2(), 'draft')$q$) = 'draft' and tests.approve2() = '22023');
select public.prod_review_version((select id from public.production_versions v where v.stage_id =
  (select id from public.production_stages where project_id = tests.project() and stage_key = 'discussion_conclusion') order by version_no desc limit 1),
  'approved', 'Checked the revised discussion', true);
select tests.check('publication 006: after re-approval it is approved and recorded as submitted, then frozen',
  tests.approve2() = 'OK'
  and tests.val($q$select public.prod_pub_set_status(tests.pub2(), 'submitted', 'Portal ID JG-1')$q$) = 'submitted'
  and tests.affected($q$update public.production_publications set checklist = '{}' where title = 'P2'$q$) = -1);

-- ---------- the rules hold below the website too ----------
select tests.superuser();
insert into public.production_publications(project_id, title, journal_name, manuscript, cover_letter, status)
  values (tests.project(), 'P3', 'Eye', 'No references', 'Dear Editor', 'ready_for_approval');
select tests.check('publication 006: even a direct database update cannot approve a package that breaks the rules',
  tests.affected($q$update public.production_publications set status = 'approved', approved_at = now() where title = 'P3'$q$) = -1);

-- ---------- students and visitors ----------
select tests.login(tests.id('b1'));
select tests.check('publication 006: a student learns nothing from the rule functions (RLS hides every stage and reference)',
  (select jsonb_array_length(public.prod_pub_rules(tests.project(), 'original_article', E'References\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020.', '{}', '{}') -> 'unapproved_stages')) = 6
  and (select jsonb_array_length(public.prod_pub_reference_check(tests.project(), E'References\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020.') -> 'unmatched_references')) = 1
  and tests.count($q$select 1 from public.production_publications$q$) <= 0);
select tests.check('publication 006: a student cannot approve or submit packages',
  tests.try($q$select public.prod_pub_set_status(tests.pub2(), 'approved', 'x', true)$q$) = '42501');
select tests.anon();
select tests.check('publication 006: visitors cannot call the rule functions',
  tests.try($q$select public.prod_pub_rules(gen_random_uuid(), 'letter', '', '{}', '{}')$q$) = '42501'
  and tests.try($q$select public.prod_pub_reference_check(gen_random_uuid(), '')$q$) = '42501'
  and tests.try($q$select public.prod_pub_required_stages('letter')$q$) = '42501');
select tests.superuser();
select tests.check('publication 006: trigger functions cannot be called by API roles',
  not has_function_privilege('authenticated', 'public.prod_pub_approval_rules()', 'execute')
  and not has_function_privilege('authenticated', 'public.prod_reference_note_rule()', 'execute')
  and not has_function_privilege('anon', 'public.prod_pub_rules_message(jsonb)', 'execute'));
select tests.check('publication 006: none of the new functions is SECURITY DEFINER (they run with the caller''s RLS)',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
     and proname in ('prod_pub_required_stages','prod_pub_checklist_keys','prod_pub_reference_check','prod_pub_rules','prod_pub_rules_message','prod_pub_approval_rules','prod_reference_note_rule')));
