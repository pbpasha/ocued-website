-- Thesis Compass (migration 035): students see only published topics and their PubMed references.
select tests.superuser();
delete from public.thesis_compass_topics;
select tests.login(tests.id('a1'));
insert into public.thesis_compass_topics(id, subspecialty, title, study_design, rationale, pubmed_query)
values ('00000000-0000-4000-8000-0000000c0001', 'Neuro-ophthalmology', 'Peripapillary RNFL thickness on OCT in papilledema and its correlation with Frisen grade',
        'Prospective cross-sectional study', 'OCT is available in most teaching hospitals and grading is reproducible.', 'papilledema[tiab] AND "optical coherence tomography"[tiab]');
select tests.check('compass: a new topic waits for references',
  tests.val($q$select refs_status || '/' || status from public.thesis_compass_topics where id = '00000000-0000-4000-8000-0000000c0001'$q$) = 'pending/draft');
select tests.check('compass: a topic cannot be published before ORIE attaches references',
  tests.try($q$update public.thesis_compass_topics set status = 'published' where id = '00000000-0000-4000-8000-0000000c0001'$q$) = '22023');
select tests.login(tests.id('b1'));
select tests.check('compass: students do not see draft topics',
  tests.count($q$select 1 from public.thesis_compass_topics$q$) = 0);
select tests.check('compass: students cannot add or change topics',
  tests.try($q$insert into public.thesis_compass_topics(subspecialty, title, pubmed_query) values ('Glaucoma', 'A student-made topic title here', 'x[tiab]')$q$) <> 'OK');
update public.thesis_compass_topics set title = 'changed by a student title';
select tests.superuser();
select tests.check('compass: a student update changes nothing',
  tests.val($q$select title from public.thesis_compass_topics where id = '00000000-0000-4000-8000-0000000c0001'$q$) like 'Peripapillary%');
select tests.login(tests.id('b1'));
select tests.check('compass: students cannot add references',
  tests.try($q$insert into public.thesis_compass_refs(topic_id, pmid, title, url) values ('00000000-0000-4000-8000-0000000c0001', '1', 'Fake paper title', 'https://pubmed.ncbi.nlm.nih.gov/1/')$q$) <> 'OK');
-- ORIE attaches references (simulated here as the database owner; the tick-bound path is tested with ORIE).
select tests.superuser();
insert into public.thesis_compass_refs(topic_id, pmid, title, journal, pub_year, url, position) values
  ('00000000-0000-4000-8000-0000000c0001', '20660833', 'Optical coherence tomography of the papilledema', 'IOVS', 2010, 'https://pubmed.ncbi.nlm.nih.gov/20660833/', 1),
  ('00000000-0000-4000-8000-0000000c0001', '24647009', 'OCT in idiopathic intracranial hypertension', 'IOVS', 2014, 'https://pubmed.ncbi.nlm.nih.gov/24647009/', 2);
update public.thesis_compass_topics set refs_status = 'found', refs_checked_at = now() where id = '00000000-0000-4000-8000-0000000c0001';
select tests.login(tests.id('a1'));
select tests.check('compass: the administrator publishes a topic with references',
  tests.try($q$update public.thesis_compass_topics set status = 'published' where id = '00000000-0000-4000-8000-0000000c0001'$q$) = 'OK');
select tests.login(tests.id('b1'));
select tests.check('compass: students see the published topic and its two references',
  tests.count($q$select 1 from public.thesis_compass_topics where status = 'published'$q$) = 1
  and tests.count($q$select 1 from public.thesis_compass_refs$q$) = 2);
select tests.anon();
select tests.check('compass: visitors who are not signed in see nothing',
  tests.try($q$select 1 from public.thesis_compass_topics$q$) <> 'OK' or tests.count($q$select 1 from public.thesis_compass_topics$q$) = 0);
select tests.login(tests.id('a1'));
update public.thesis_compass_topics set pubmed_query = 'papilloedema[tiab] AND OCT[tiab]' where id = '00000000-0000-4000-8000-0000000c0001';
select tests.check('compass: changing the search takes the topic off the student list until it is checked again',
  tests.val($q$select refs_status || '/' || status from public.thesis_compass_topics where id = '00000000-0000-4000-8000-0000000c0001'$q$) = 'pending/draft');
select tests.superuser();
delete from public.thesis_compass_topics;
