-- Thesis Compass references (migration 036): only a signed scheduler tick can attach PubMed references.
select tests.superuser();
delete from public.thesis_compass_topics;
insert into public.orie_scheduler_ticks(tick_id, scheduled_at, claimed_at) values
  ('00000000-0000-4000-8000-00000000c101', now(), now()),
  ('00000000-0000-4000-8000-00000000c102', now() - interval '2 hours', now() - interval '1 hour')
on conflict do nothing;
insert into public.thesis_compass_topics(id, subspecialty, title, pubmed_query) values
  ('00000000-0000-4000-8000-0000000c0011', 'Glaucoma', 'Central corneal thickness and IOP measured by NCT and Goldmann tonometry', 'cct[tiab] AND tonometry[tiab]'),
  ('00000000-0000-4000-8000-0000000c0012', 'Glaucoma', 'A rare topic with almost no published papers at all', 'zzzz[tiab]');
select tests.anon();
select tests.check('compass refs: an expired tick cannot list or store',
  tests.try($q$select * from public.orie_compass_due('00000000-0000-4000-8000-00000000c102')$q$) <> 'OK'
  and tests.try($q$select public.orie_compass_store('00000000-0000-4000-8000-00000000c102', '00000000-0000-4000-8000-0000000c0011', '[]'::jsonb)$q$) <> 'OK');
select tests.check('compass refs: the scheduler lists topics waiting for references',
  tests.count($q$select 1 from public.orie_compass_due('00000000-0000-4000-8000-00000000c101')$q$) = 2);
select tests.check('compass refs: two or more real papers mark the topic as found',
  tests.val($q$select public.orie_compass_store('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c0011', '[
    {"pmid":"11111111","title":"CCT and Goldmann applanation tonometry in Indian eyes","journal":"Indian J Ophthalmol","pub_date":"2015-03-01","doi":"10.4103/0301-4738.1"},
    {"pmid":"22222222","title":"Non-contact versus Goldmann tonometry: agreement study","journal":"J Glaucoma","pub_date":"2019"},
    {"pmid":"bad","title":"Broken record"}]'::jsonb)$q$) = 'found');
select tests.check('compass refs: one paper is not enough (flagged as insufficient)',
  tests.val($q$select public.orie_compass_store('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c0012', '[{"pmid":"33333333","title":"The only paper found here"}]'::jsonb)$q$) = 'insufficient');
select tests.check('compass refs: more than three references are refused',
  tests.try($q$select public.orie_compass_store('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-0000000c0011', '[{"pmid":"1","title":"aaaaa"},{"pmid":"2","title":"bbbbb"},{"pmid":"3","title":"ccccc"},{"pmid":"4","title":"ddddd"}]'::jsonb)$q$) <> 'OK');
select tests.superuser();
select tests.check('compass refs: stored with PubMed links, malformed ones skipped, year parsed',
  (select count(*) = 2 and bool_and(url like 'https://pubmed.ncbi.nlm.nih.gov/%') and max(pub_year) = 2019 from public.thesis_compass_refs where topic_id = '00000000-0000-4000-8000-0000000c0011'));
select tests.check('compass refs: nothing is published automatically',
  not exists (select 1 from public.thesis_compass_topics where status = 'published'));
delete from public.thesis_compass_topics;
