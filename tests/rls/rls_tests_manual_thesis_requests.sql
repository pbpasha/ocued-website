-- Migration 028: accepted Full Thesis Support requests get a Manual Thesis project automatically.
-- Runs after rls_tests.sql, where student b1 accepted the quotation for request c1 (Full Thesis Support).
select tests.superuser();
select tests.check('requests: the accepted thesis request has exactly one Manual Thesis project',
  tests.count($q$select 1 from public.manual_thesis_projects where request_id = tests.id('c1')$q$) = 1);
select tests.check('requests: the project carries the topic, student and AC-1 chapter outline',
  tests.val($q$select p.title || '|' || coalesce(p.student_name,'') || '|' || p.status || '|' ||
     (select string_agg(c.title, ',' order by c.sort_order) from public.manual_thesis_chapters c where c.project_id = p.id)
     from public.manual_thesis_projects p where p.request_id = tests.id('c1')$q$) =
  'Glaucoma|Student One|in_progress|Introduction,Aims and Objectives,Review of Literature,Materials and Methods,Results,Discussion,Conclusion,Summary,Bibliography,Written Informed Consent Form,Case Sheet Proforma,Annexures',
  tests.val($q$select p.title || '|' || coalesce(p.student_name,'') || '|' || p.status || '|' ||
     (select string_agg(c.title, ',' order by c.sort_order) from public.manual_thesis_chapters c where c.project_id = p.id)
     from public.manual_thesis_projects p where p.request_id = tests.id('c1')$q$));
select tests.check('requests: outline chapters start empty with no revision',
  tests.count($q$select 1 from public.manual_thesis_chapters c join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = tests.id('c1') and (c.version_no <> 0 or c.content_html <> '')$q$) = 0);
select tests.check('requests: a non-thesis request (Statistical Analysis) gets no project',
  tests.count($q$select 1 from public.manual_thesis_projects where request_id = tests.id('c2')$q$) = 0);
select tests.check('requests: a request that is not accepted gets no project',
  tests.count($q$select 1 from public.manual_thesis_projects where request_id = tests.id('c3')$q$) = 0);
update public.thesis_requests set status = 'in_progress' where id = tests.id('c1');
update public.thesis_requests set status = 'completed' where id = tests.id('c1');
select tests.check('requests: later status changes never create a second project',
  tests.count($q$select 1 from public.manual_thesis_projects where request_id = tests.id('c1')$q$) = 1);

-- Studio text is copied once into the matching chapters; the Studio original is unchanged.
insert into public.thesis_requests(id, student_id, service_type, thesis_topic, status, quotation) values
  ('00000000-0000-0000-0000-0000000000c9', tests.id('b2'), 'Full Thesis Support', 'RNFL thickness in papilledema', 'quoted', 9000);
insert into public.production_projects(id, request_id, title) values
  ('00000000-0000-0000-0000-000000000c91', '00000000-0000-0000-0000-0000000000c9', 'RNFL thickness in papilledema');
insert into public.production_stages(id, project_id, stage_key, position) values
  ('00000000-0000-0000-0000-000000000c92', '00000000-0000-0000-0000-000000000c91', 'question_objectives', 2),
  ('00000000-0000-0000-0000-000000000c93', '00000000-0000-0000-0000-000000000c91', 'results', 6),
  ('00000000-0000-0000-0000-000000000c94', '00000000-0000-0000-0000-000000000c91', 'discussion_conclusion', 7);
insert into public.production_versions(stage_id, version_no, source, content) values
  ('00000000-0000-0000-0000-000000000c92', 1, 'manual', E'Aim- To assess RNFL thickness.\nObjectives\nTo measure RNFL thickness.\n•\tTo compare eyes'),
  ('00000000-0000-0000-0000-000000000c93', 1, 'manual', E'Table 1: Age statistics\nParameters\t Value\nAge\t41.93 ± 13.26\n\nThe mean age was calculated.\n\nFigure 9: Age distribution of patients\n'),
  ('00000000-0000-0000-0000-000000000c94', 1, 'manual', E'DISCUSSION\n\nOur results agree with <earlier> reports.\n\nCONCLUSION\n\nOCT is useful.\n');
update public.thesis_requests set status = 'accepted' where id = '00000000-0000-0000-0000-0000000000c9';
select tests.check('requests: Studio objectives are copied with headings and bullet points',
  tests.val($q$select c.content_html from public.manual_thesis_chapters c join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and c.chapter_key = 'aims-and-objectives'$q$)
  = '<p>Aim- To assess RNFL thickness.</p><h2>Objectives</h2><p>To measure RNFL thickness.</p><ul><li>To compare eyes</li></ul>',
  tests.val($q$select c.content_html from public.manual_thesis_chapters c join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and c.chapter_key = 'aims-and-objectives'$q$));
select tests.check('requests: Studio tables become tables with captions and figures become placeholders',
  tests.val($q$select c.content_html from public.manual_thesis_chapters c join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and c.chapter_key = 'results'$q$)
  = '<table><caption>Table 1: Age statistics</caption><thead><tr><th>Parameters</th><th>Value</th></tr></thead><tbody><tr><td>Age</td><td>41.93 ± 13.26</td></tr></tbody></table><p>The mean age was calculated.</p><figure data-manual-placeholder="1"><p>[Figure placeholder: insert image from the Image Gallery]</p><figcaption>Figure 1 — Age distribution of patients</figcaption></figure>',
  tests.val($q$select c.content_html from public.manual_thesis_chapters c join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and c.chapter_key = 'results'$q$));
select tests.check('requests: a combined Discussion/Conclusion stage is split into both chapters, text escaped',
  tests.val($q$select string_agg(c.chapter_key || '=' || c.content_html, ';' order by c.sort_order) from public.manual_thesis_chapters c
     join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and c.chapter_key in ('discussion','conclusion')$q$)
  = 'discussion=<p>Our results agree with &lt;earlier&gt; reports.</p>;conclusion=<p>OCT is useful.</p>');
select tests.check('requests: each copied chapter has revision 1 noting the import',
  tests.count($q$select 1 from public.manual_thesis_chapter_versions v join public.manual_thesis_chapters c on c.id = v.chapter_id
     join public.manual_thesis_projects p on p.id = c.project_id
     where p.request_id = '00000000-0000-0000-0000-0000000000c9' and v.version_no = 1 and v.change_note like 'Imported from Thesis Production Studio%'$q$) = 4);
select tests.check('requests: the Studio original is unchanged',
  tests.count($q$select 1 from public.production_versions where stage_id in ('00000000-0000-0000-0000-000000000c92','00000000-0000-0000-0000-000000000c93','00000000-0000-0000-0000-000000000c94')$q$) = 3);

-- Access: students and visitors see nothing and cannot call the functions.
select tests.login(tests.id('b1'));
select tests.check('requests: the student cannot see the project created for their request',
  tests.count($q$select 1 from public.manual_thesis_projects$q$) = 0);
select tests.check('requests: a student cannot create projects through the internal function',
  tests.try($q$select public.manual_thesis_ensure_project(tests.id('c1'))$q$) <> 'OK');
select tests.check('requests: a student cannot use the administrator action',
  tests.try($q$select public.manual_thesis_project_for_request(tests.id('c1'))$q$) <> 'OK');
select tests.anon();
select tests.check('requests: visitors cannot use the administrator action',
  tests.try($q$select public.manual_thesis_project_for_request(tests.id('c1'))$q$) <> 'OK');
select tests.login(tests.id('a1'));
select tests.check('requests: the administrator action returns the existing project',
  tests.val($q$select (public.manual_thesis_project_for_request(tests.id('c1')) = (select id from public.manual_thesis_projects where request_id = tests.id('c1')))::text$q$) = 'true');
select tests.superuser();
