-- REAL PostgreSQL regression tests from the final thesis-production / publication audit.
-- No migration: these check behaviour of 003, 005 and 006 that the website now relies on
-- (the live re-check of an approved package) and edge cases not covered elsewhere.
-- Runs after rls_tests_006: package P2 is submitted; project c1 has every original-article stage
-- approved and the verified reference "Example A, et al. Glaucoma trial…" (DOI 10.1016/j.ophtha.2020.01.001).

select tests.superuser();
create or replace function tests.p4() returns uuid language sql volatile as $$
  select id from public.production_publications where title = 'P4'
$$;
create or replace function tests.ref_a() returns uuid language sql volatile as $$
  select id from public.production_references where project_id = tests.project() and doi = '10.1016/j.ophtha.2020.01.001'
$$;
grant execute on function tests.p4(), tests.ref_a() to authenticated, anon;

select tests.login(tests.id('a1'));
insert into public.production_publications(project_id, title, journal_name, article_type, requirements, manuscript, cover_letter, checklist)
  select project_id, 'P4', journal_name, article_type, requirements, manuscript, cover_letter, checklist
    from public.production_publications where title = 'P2';
select tests.check('audit: (setup) a second package with the same valid content is sent for approval',
  tests.val($q$select public.prod_pub_set_status(tests.p4(), 'ready_for_approval')$q$) = 'ready_for_approval');

-- Review notes and confirmations are checked by the server, not only the page.
select tests.check('audit: approval with blank (whitespace-only) notes is refused by the server',
  tests.try($q$select public.prod_pub_set_status(tests.p4(), 'approved', '   ', true)$q$) = '22023'
  and tests.val($q$select status from public.production_publications where title = 'P4'$q$) = 'ready_for_approval');
select tests.check('audit: a revision request with blank notes is refused by the server',
  tests.try($q$select public.prod_review_version((select v.id from public.production_versions v join public.production_stages s on s.id = v.stage_id
     where s.project_id = tests.project() and s.stage_key = 'results' order by v.version_no desc limit 1), 'changes_requested', '   ', false)$q$) = '22023'
  and tests.val($q$select status from public.production_stages where project_id = tests.project() and stage_key = 'results'$q$) = 'approved');
select tests.check('audit: with notes and attestation the package is approved',
  tests.val($q$select public.prod_pub_set_status(tests.p4(), 'approved', 'Read the whole package', true)$q$) = 'approved');

-- The website re-runs the checks for an approved package (prod_pub_validate + prod_pub_rules).
select tests.check('audit: the live re-check of the approved package passes while nothing has changed',
  not (public.prod_pub_validate(tests.project(), (select manuscript || E'\n' || cover_letter from public.production_publications where title = 'P4')) ->> 'has_blocking')::boolean
  and not (public.prod_pub_rules(tests.project(), 'original_article', (select manuscript from public.production_publications where title = 'P4'),
            (select requirements from public.production_publications where title = 'P4'), (select checklist from public.production_publications where title = 'P4')) ->> 'rules_blocking')::boolean);

-- A reference the package relies on is rejected after approval.
select tests.check('audit: rejecting a project reference needs a note',
  tests.try($q$select public.prod_verify_reference(tests.ref_a(), 'rejected', ' ')$q$) = '22023');
select tests.check('audit: (setup) the reference is rejected with a note',
  tests.try($q$select public.prod_verify_reference(tests.ref_a(), 'rejected', 'Retraction notice found on the journal site')$q$) = 'OK');
select tests.check('audit: a rejected reference is not treated as verified (live re-check flags its DOI and its reference-list entry)',
  (public.prod_pub_validate(tests.project(), (select manuscript from public.production_publications where title = 'P4')) -> 'unverified_dois') ? '10.1016/j.ophtha.2020.01.001'
  and (public.prod_pub_rules(tests.project(), 'original_article', (select manuscript from public.production_publications where title = 'P4'), '{}', '{}') -> 'unmatched_references') ? 'Example A, et al. Glaucoma trial. Ophthalmology. 2020.');
select tests.check('audit: the stale approved package cannot be recorded as submitted (server re-check)',
  tests.try($q$select public.prod_pub_set_status(tests.p4(), 'submitted', 'Journal portal ID X-1')$q$) = '22023'
  and tests.val($q$select status from public.production_publications where title = 'P4'$q$) = 'approved');
select tests.check('audit: it can only go back to draft, and cannot be approved again while the reference is rejected',
  tests.val($q$select public.prod_pub_set_status(tests.p4(), 'draft')$q$) = 'draft'
  and tests.val($q$select public.prod_pub_set_status(tests.p4(), 'ready_for_approval')$q$) = 'ready_for_approval'
  and tests.try($q$select public.prod_pub_set_status(tests.p4(), 'approved', 'Read again', true)$q$) = '22023');
select tests.check('audit: resetting the reference to unverified keeps it blocking (only "verified" counts)',
  tests.try($q$select public.prod_verify_reference(tests.ref_a(), 'unverified', null)$q$) = 'OK'
  and tests.try($q$select public.prod_pub_set_status(tests.p4(), 'approved', 'Read again', true)$q$) = '22023');
select tests.check('audit: verified again with a note, the package can be approved',
  tests.try($q$select public.prod_verify_reference(tests.ref_a(), 'verified', 'PubMed record matches; retraction notice was for another article')$q$) = 'OK'
  and tests.val($q$select public.prod_pub_set_status(tests.p4(), 'approved', 'Read again', true)$q$) = 'approved');

-- The live re-check functions reveal nothing to students and cannot be called by visitors.
select tests.login(tests.id('b1'));
select tests.check('audit: a student learns nothing from prod_pub_validate (RLS hides the references; no package is visible)',
  (public.prod_pub_validate(tests.project(), 'see doi:10.1016/j.ophtha.2020.01.001') -> 'unverified_dois') ? '10.1016/j.ophtha.2020.01.001'
  and tests.count($q$select 1 from public.production_publications$q$) <= 0
  and tests.count($q$select 1 from public.production_references$q$) <= 0);
select tests.check('audit: a student cannot verify or reject a project reference',
  tests.try($q$select public.prod_verify_reference(tests.ref_a(), 'rejected', 'Student note')$q$) = '42501');
select tests.anon();
select tests.check('audit: visitors cannot call prod_pub_validate or prod_pub_set_status',
  tests.try($q$select public.prod_pub_validate(gen_random_uuid(), '')$q$) = '42501'
  and tests.try($q$select public.prod_pub_set_status(gen_random_uuid(), 'approved', 'x', true)$q$) = '42501');
select tests.superuser();
select tests.check('audit: the reference ends verified and the package approved (state left as found by later checks)',
  tests.val($q$select verification_status from public.production_references where id = tests.ref_a()$q$) = 'verified'
  and tests.val($q$select status from public.production_publications where title = 'P4'$q$) = 'approved');
