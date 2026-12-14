-- Administrator-only, traceable Thesis Selection -> ORIE handoff.
-- Runs after core migrations and ORIE migrations on the same populated test database.

select tests.superuser();
update public.thesis_requests
   set status = 'accepted'
 where id = tests.id('c1');

insert into public.thesis_selection_cases(
  id, request_id, proposed_titles, research_question, pico, objectives,
  suggested_design, study_population, feasibility, sample_size_notes, recommendation, decision,
  statistical_analysis_plan, literature_gap, novelty_assessment,
  inclusion_criteria, exclusion_criteria
) values
(
  tests.id('e1'), tests.id('c1'),
  '["Agreement of two anterior segment imaging devices"]'::jsonb,
  'Do device A and device B show clinically acceptable agreement?',
  '{"population":"adults","intervention":"device A","comparison":"device B","outcome":"agreement"}'::jsonb,
  '["Compare mean measurements","Estimate limits of agreement"]'::jsonb,
  'Prospective cross-sectional agreement study',
  'Adults attending the ophthalmology clinic',
  '{"clinical":"available","sample_access":"clinic register","time":"six months","resources":"available","ethics":"submit for approval"}'::jsonb,
  'Calculate sample size from expected limits of agreement.',
  'Proceed after supervisor and ethics review.',
  'recommended',
  'Bland–Altman analysis with 95% limits of agreement; assess proportional bias.',
  'Local evidence comparing these devices is limited.',
  'Adds local agreement data in the intended clinical population.',
  'Adults able to complete both measurements.',
  'Prior ocular surgery or inability to complete measurements.'
),
(
  tests.id('e2'), tests.id('c3'),
  '["Draft retinal imaging project"]'::jsonb,
  'A draft question awaiting review.',
  '{"population":"adults"}'::jsonb,
  '[]'::jsonb,
  'Cross-sectional study',
  'Adults',
  '{}'::jsonb,
  '',
  'Awaiting administrator review.',
  'recommended',
  '',
  '',
  '',
  '',
  ''
);

select tests.login(tests.id('a1'));
select tests.check(
  'handoff: administrator imports recommended assessment with traceable provenance',
  tests.val($q$select public.orie_import_thesis_selection(tests.id('e1'))::text$q$) =
    tests.val($q$select id::text from public.orie_research_projects where source_selection_case_id = tests.id('e1')$q$)
  and tests.count($q$select 1 from public.orie_research_projects
                    where source_selection_case_id = tests.id('e1')
                      and source_request_id = tests.id('c1')
                      and source_assessment_snapshot ->> 'decision' = 'recommended'
                      and source_assessment_snapshot ->> 'request_status_at_import' = 'accepted'
                      and pico ->> 'P' = 'adults'
                      and statistics_plan like '%Bland%'
                      and statistics_plan like '%Calculate sample size%'
                      and source_assessment_snapshot ->> 'sample_size_notes' like '%Calculate sample size%'
                      and gaps like '%Local evidence%'$q$) = 1
  and tests.count($q$select 1 from public.ocued_audit_log
                    where table_name = 'orie_research_projects'
                      and action = 'thesis_selection_import'
                      and new_row ->> 'source_selection_case_id' = tests.id('e1')::text
                      and new_row ->> 'source_request_id' = tests.id('c1')::text$q$) = 1,
  'The import maps the approved selection into ORIE and stores the assessment snapshot.'
);

select tests.check(
  'handoff: import is idempotent and creates one ORIE project per assessment',
  tests.val($q$select public.orie_import_thesis_selection(tests.id('e1'))::text$q$) =
    tests.val($q$select id::text from public.orie_research_projects where source_selection_case_id = tests.id('e1')$q$)
  and tests.count($q$select 1 from public.orie_research_projects where source_selection_case_id = tests.id('e1')$q$) = 1
);

select tests.check(
  'handoff: accepted student request is linked to all eight Thesis Production stages',
  tests.count($q$select 1
                from public.orie_research_projects o
                join public.production_projects p on p.id = o.production_project_id
               where o.source_selection_case_id = tests.id('e1')
                 and p.request_id = tests.id('c1')
                 and (select count(*) from public.production_stages s where s.project_id = p.id) = 8$q$) = 1
);

select tests.check(
  'handoff: recommended assessment before quotation acceptance does not bypass production gate',
  tests.val($q$select public.orie_import_thesis_selection(tests.id('e2'))::text$q$) =
    tests.val($q$select id::text from public.orie_research_projects where source_selection_case_id = tests.id('e2')$q$)
  and tests.count($q$select 1 from public.orie_research_projects
                   where source_selection_case_id = tests.id('e2') and production_project_id is null$q$) = 1
  and tests.count($q$select 1 from public.production_projects where request_id = tests.id('c3')$q$) = 1
  and tests.val($q$select id::text from public.production_projects where request_id = tests.id('c3')$q$) = '00000000-0000-0000-0000-000000000103',
  'import=' || tests.val($q$select public.orie_import_thesis_selection(tests.id('e2'))::text$q$)
  || '; project=' || tests.val($q$select id::text from public.orie_research_projects where source_selection_case_id = tests.id('e2')$q$)
  || '; null-production=' || tests.count($q$select 1 from public.orie_research_projects where source_selection_case_id = tests.id('e2') and production_project_id is null$q$)::text
  || '; existing-production-project=' || tests.val($q$select id::text from public.production_projects where request_id = tests.id('c3')$q$)
);

select tests.check(
  'handoff: assessment provenance cannot be changed after import',
  tests.try($q$update public.orie_research_projects
                set source_assessment_snapshot = '{}'::jsonb
              where source_selection_case_id = tests.id('e1')$q$) = '42501'
);

select tests.login(tests.id('b1'));
select tests.check(
  'handoff: student cannot import a Thesis Selection assessment',
  tests.try($q$select public.orie_import_thesis_selection(tests.id('e1'))$q$) = '42501'
);
select tests.check(
  'handoff: student cannot read ORIE projects or source assessment snapshots',
  tests.count($q$select id, source_assessment_snapshot from public.orie_research_projects$q$) = 0
);

select tests.anon();
select tests.check(
  'handoff: anonymous visitor cannot execute the import RPC',
  tests.try($q$select public.orie_import_thesis_selection(tests.id('e1'))$q$) = '42501'
);

select tests.superuser();
