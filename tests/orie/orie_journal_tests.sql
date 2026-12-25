-- ORIE journal updates (migration 029): scheduler stores PubMed metadata; only an admin publishes to students.
select tests.superuser();
delete from public.orie_journal_items; delete from public.orie_journal_scans;
update public.orie_journal_settings set auto_publish = false where id; -- approval mode first
insert into public.orie_scheduler_ticks(tick_id, scheduled_at, claimed_at) values
  ('00000000-0000-4000-8000-00000000a001', now(), now()),
  ('00000000-0000-4000-8000-00000000a002', now() - interval '2 hours', now() - interval '1 hour')
on conflict do nothing;

-- Without a valid claimed tick, anonymous callers are refused.
select tests.anon();
select tests.check('journals: anonymous caller without a claimed tick cannot store articles',
  tests.try($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a002', '[]'::jsonb)$q$) <> 'OK');
select tests.check('journals: anonymous caller cannot read candidates',
  tests.try($q$select 1 from public.orie_journal_items$q$) <> 'OK');

-- With a freshly claimed tick (the signed scheduler run) the lookup is due and results are stored.
select tests.check('journals: a lookup is due when none succeeded in the last 20 hours',
  tests.val($q$select public.orie_journal_scan_due('00000000-0000-4000-8000-00000000a001')::text$q$) = 'true');
select tests.check('journals: scheduler stores valid articles and skips malformed ones',
  tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[
    {"pmid":"39976940","doi":"10.1001/jamaophthalmol.2024.6555","title":"Semaglutide and Nonarteritic Anterior Ischemic Optic Neuropathy","journal":"JAMA Ophthalmology","pub_date":"2025-04-01","authors":"Cai CX, Hribar M, Baxter S, et al.","pub_types":["Journal Article","Multicenter Study"]},
    {"pmid":"36786791","doi":"bad doi","title":"Effect of Low-Concentration Atropine Eyedrops vs Placebo on Myopia Incidence in Children","journal":"JAMA","pub_date":"2023-02-14","pub_types":["Randomized Controlled Trial"]},
    {"pmid":"not-a-pmid","title":"Broken record"},
    {"pmid":"12345","title":"x"}
  ]'::jsonb)::text$q$) = '2');
select tests.check('journals: the same article is never stored twice',
  tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[{"pmid":"39976940","title":"Semaglutide and Nonarteritic Anterior Ischemic Optic Neuropathy"}]'::jsonb)::text$q$) = '0');
select tests.check('journals: after a successful lookup the next one is not due for 20 hours',
  tests.val($q$select public.orie_journal_scan_due('00000000-0000-4000-8000-00000000a001')::text$q$) = 'false');
select tests.superuser();
select tests.check('journals: an invalid DOI is dropped, the PubMed link is built from the PMID',
  (select doi is null and url = 'https://pubmed.ncbi.nlm.nih.gov/36786791/' from public.orie_journal_items where pmid = '36786791'));

-- Students cannot see or publish; administrators can.
select tests.login(tests.id('b1'));
select tests.check('journals: students cannot read candidates', tests.count($q$select 1 from public.orie_journal_items$q$) = 0);
select tests.check('journals: students cannot publish',
  tests.try($q$select public.orie_publish_journal_item((select id from public.orie_journal_items limit 1))$q$) <> 'OK');
select tests.check('journals: students cannot dismiss',
  tests.try($q$select public.orie_dismiss_journal_item((select id from public.orie_journal_items limit 1))$q$) <> 'OK');
select tests.check('journals: students cannot use the scheduler functions',
  tests.try($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[]'::jsonb)$q$) <> 'OK');
select tests.superuser();
select tests.login(tests.id('a1'));
select tests.check('journals: administrator sees new candidates', tests.count($q$select 1 from public.orie_journal_items where status = 'new'$q$) = 2);
select tests.check('journals: administrator publishes a candidate with a note',
  tests.try($q$select public.orie_publish_journal_item((select id from public.orie_journal_items where pmid = '39976940'), 'Large network study; risk smaller than first reported.')$q$) = 'OK');
select tests.check('journals: publishing again is harmless and returns the same post',
  tests.val($q$select (public.orie_publish_journal_item((select id from public.orie_journal_items where pmid = '39976940')) = (select digest_post_id from public.orie_journal_items where pmid = '39976940'))::text$q$) = 'true');
select tests.check('journals: administrator dismisses a candidate',
  tests.try($q$select public.orie_dismiss_journal_item((select id from public.orie_journal_items where pmid = '36786791'))$q$) = 'OK');
select tests.check('journals: a published article cannot be dismissed',
  tests.try($q$select public.orie_dismiss_journal_item((select id from public.orie_journal_items where pmid = '39976940'))$q$) <> 'OK');
select tests.superuser();
select tests.check('journals: the published article is a public Journal Highlight with citation, link and note',
  (select category = 'Journal Highlights' and published and source = 'https://pubmed.ncbi.nlm.nih.gov/39976940/'
          and body like 'JAMA Ophthalmology · 01 Apr 2025 · Journal Article, Multicenter Study%' and body like '%DOI: 10.1001/jamaophthalmol.2024.6555%'
          and body like '%Why it matters: Large network study%'
     from public.digest_posts where id = (select digest_post_id from public.orie_journal_items where pmid = '39976940')));
select tests.login(tests.id('b1'));
select tests.check('journals: students see the published highlight and not the dismissed one',
  tests.count($q$select 1 from public.digest_posts where category = 'Journal Highlights' and source like 'https://pubmed.ncbi.nlm.nih.gov/%'$q$) = 1);
select tests.superuser();

-- Automatic mode (default on): strongest evidence publishes itself; other articles wait; admin can remove.
select tests.check('journals: automatic publishing is on by default', (select column_default = 'true' from information_schema.columns where table_name = 'orie_journal_settings' and column_name = 'auto_publish'));
select tests.login(tests.id('b1'));
select tests.check('journals: students cannot switch automatic publishing', tests.try($q$select public.orie_set_journal_auto_publish(true)$q$) <> 'OK');
select tests.check('journals: students cannot remove a published article',
  tests.try($q$select public.orie_unpublish_journal_item((select id from public.orie_journal_items where pmid = '39976940'))$q$) <> 'OK');
select tests.check('journals: students cannot call the internal publisher', tests.try($q$select public.orie__journal_publish(gen_random_uuid(), null, null)$q$) <> 'OK');
select tests.superuser();
select tests.login(tests.id('a1'));
select tests.check('journals: administrator switches automatic publishing on', tests.try($q$select public.orie_set_journal_auto_publish(true)$q$) = 'OK');
select tests.superuser();
delete from public.orie_journal_scans;
select tests.anon();
select tests.check('journals: in automatic mode all three articles are stored',
  tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[
    {"pmid":"40000001","title":"Faricimab versus aflibercept in diabetic macular oedema: a randomised trial","journal":"Ophthalmology","pub_date":"2026-12-01","pub_types":["Journal Article","Randomized Controlled Trial"]},
    {"pmid":"40000002","title":"Placental dysfunction and multiorgan injury in preterm infants","journal":"La Clinica terapeutica","pub_date":"2026-12-01","pub_types":["Journal Article","Systematic Review","Meta-Analysis"]},
    {"pmid":"40000003","title":"Systematic review of dry eye disease management","journal":"Cornea","pub_date":"2026-12-01","pub_types":["Journal Article","Review"]}
  ]'::jsonb)::text$q$) = '3');
select tests.superuser();
select tests.check('journals: articles in eye journals publish automatically; one from a general journal waits for approval',
  (select status from public.orie_journal_items where pmid = '40000001') = 'published' and (select status from public.orie_journal_items where pmid = '40000003') = 'published'
  and (select status from public.orie_journal_items where pmid = '40000002') = 'new'
  and (select items_auto_published from public.orie_journal_scans order by id desc limit 1) = 2);
select tests.login(tests.id('a1'));
select tests.check('journals: administrator removes an automatically published article',
  tests.try($q$select public.orie_unpublish_journal_item((select id from public.orie_journal_items where pmid = '40000001'))$q$) = 'OK');
select tests.superuser();
select tests.check('journals: the removed article is hidden from students',
  (select not published from public.digest_posts where id = (select digest_post_id from public.orie_journal_items where pmid = '40000001'))
  and (select status from public.orie_journal_items where pmid = '40000001') = 'dismissed');

-- Daily release (migration 053): a few eye-journal articles a day, strongest evidence first, the rest on later days.
delete from public.orie_journal_items; delete from public.orie_journal_scans;
select tests.check('journals: the daily limit is 5 by default', (select daily_limit = 5 from public.orie_journal_settings where id));
select tests.anon();
select tests.check('journals: anonymous callers cannot call the daily release', tests.try($q$select public.orie__journal_release_daily()$q$) <> 'OK');
select tests.check('journals: eight eye articles, one old one and one general article are stored',
  tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001',
    (select jsonb_agg(jsonb_build_object('pmid', (41000000 + n)::text, 'title', 'Daily article number ' || n,
       'journal', case when n = 10 then 'La Clinica terapeutica' else 'Cornea' end,
       'pub_date', to_char(current_date - case when n = 9 then 200 else n end, 'YYYY-MM-DD'),
       'pub_types', case when n = 8 then '["Randomized Controlled Trial"]'::jsonb else '["Journal Article"]'::jsonb end)) from generate_series(1, 10) n))::text$q$) = '10');
select tests.superuser();
select tests.check('journals: exactly five are released, the trial and the newest first',
  (select array_agg(pmid order by pmid) from public.orie_journal_items where status = 'published') = array['41000001','41000002','41000003','41000004','41000008']);
select tests.anon();
select tests.check('journals: a second lookup on the same day runs', tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[{"pmid":"41000005","title":"Daily article number 5","pub_types":["Meta-Analysis"]}]'::jsonb)::text$q$) = '0');
select tests.superuser();
select tests.check('journals: and releases nothing more that day', (select count(*) = 5 from public.orie_journal_items where status = 'published'));
select tests.check('journals: a waiting article receives the label PubMed added later', (select pub_types = array['Meta-Analysis'] from public.orie_journal_items where pmid = '41000005'));
update public.orie_journal_items set reviewed_at = reviewed_at - interval '1 day' where status = 'published';
select tests.anon();
select tests.check('journals: next day, a failed PubMed lookup is recorded', tests.val($q$select public.orie_ingest_journal_items('00000000-0000-4000-8000-00000000a001', '[]'::jsonb, 'timeout')::text$q$) = '0');
select tests.superuser();
select tests.check('journals: and students still get the waiting eye articles, not the old or the general one',
  (select array_agg(pmid order by pmid) from public.orie_journal_items where status = 'new') = array['41000009','41000010']
  and (select status = 'failed' and items_auto_published = 3 from public.orie_journal_scans order by id desc limit 1));
update public.orie_journal_settings set auto_publish = false where id;
update public.orie_journal_items set journal = 'Cornea' where pmid = '41000010';
select tests.check('journals: with automatic publishing off nothing is released', public.orie__journal_release_daily() = 0);
update public.orie_journal_settings set auto_publish = true where id;

-- No approval for general journals (migration 054): an eye title is enough; unrelated papers are never released.
delete from public.orie_journal_items; delete from public.orie_journal_scans;
insert into public.orie_journal_items(pmid, title, journal, pub_date, pub_types, url)
select (42000000 + n)::text, t, 'La Clinica terapeutica', current_date - n::int, array['Meta-Analysis'], 'https://pubmed.ncbi.nlm.nih.gov/' || (42000000 + n) || '/'
  from unnest(array['Physical activity and diabetic retinopathy: a meta-analysis', 'Low-level light therapy for dry eye disease',
    'Gait-focused physiotherapy in Parkinson disease', 'Topical tretinoin for keratinocyte lesions: a meta-analysis', 'Abstract Supplement: Biomarkers']) with ordinality x(t, n);
select tests.check('journals: eye articles from general journals are released without approval', public.orie__journal_release_daily() = 2);
select tests.check('journals: unrelated papers are not released',
  (select array_agg(pmid order by pmid) from public.orie_journal_items where status = 'new') = array['42000003','42000004','42000005']);
select tests.anon();
select tests.check('journals: anonymous callers cannot call the eye-article rule', tests.try($q$select public.orie__journal_is_eye_article('Cornea', 'x')$q$) <> 'OK');
select tests.superuser();
