-- ORIE Conference Intelligence (migration 008): security, workflow, scanning and calendar tests.
-- Ported from the Phase 1 draft tests (63 checks, all kept, adapted where 008 deliberately differs from the
-- draft: no new columns on public.conferences; enabling a source also needs the robots.txt/terms review)
-- and extended with the scan, evidence, change-detection, duplicate and host-validation tests.
-- Runs after seed.sql and the core suites (admin a1, students b1/b2), as the real anon / authenticated roles.
select tests.superuser();
update tests.state set v = 'orie conference' where k = 'suite';

-- Fixtures (database owner). Names, hosts and dates are fictitious test data.
insert into public.orie_conference_sources(id, short_code, name, organisation, scope, base_url, allowed_hosts, access_method)
values ('00000000-0000-0000-0000-0000000000a5', 'TESTSOC', 'Test Society events page', 'Test Ophthalmological Society',
        'national', 'https://events.example.org/', array['events.example.org'], 'jsonld');
insert into public.orie_conferences(id, name, organiser, start_date, end_date, city, official_website, primary_source_id)
values ('00000000-0000-0000-0000-0000000000a6', 'Test Society 12th Annual Conference 2027', 'Test Ophthalmological Society',
        current_date + 60, current_date + 62, 'Testpur', 'https://events.example.org/2027',
        '00000000-0000-0000-0000-0000000000a5');
insert into public.orie_conference_scan_logs(id, source_id, trigger_kind, status)
values ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000a5', 'test', 'succeeded');
insert into public.orie_conference_discoveries(source_id, scan_log_id, source_url, extraction_method, name, start_date,
  content_hash, fingerprint, conference_id)
values ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000a7', 'https://events.example.org/2027',
        'jsonld', 'Test Society 12th Annual Conference 2027', current_date + 60, 'h1', 'f1',
        '00000000-0000-0000-0000-0000000000a6');

-- ===================== curated starter registry =====================
select tests.check('registry: eight curated ophthalmology source candidates are present but remain disabled and untrusted',
  tests.count($q$select 1 from public.orie_conference_sources where short_code in ('AIOS','KOS','TNOA','VRSI','YOSI','AAO','APAO','PAAO')$q$) = 8
  and tests.count($q$select 1 from public.orie_conference_sources where short_code in ('AIOS','KOS','TNOA','VRSI','YOSI','AAO','APAO','PAAO')
    and not enabled and not is_official and robots_allows is null and terms_allow is null$q$) = 8
  and tests.count($q$select 1 from public.orie_conference_sources where short_code in ('AIOS','KOS','TNOA','VRSI','YOSI','AAO','APAO','PAAO')
    and cardinality(allowed_hosts) = 1 and base_url ~ '^https://' and access_method = 'html'$q$) = 8
  and tests.val($q$select count(*)::text from public.orie_conference_sources where short_code in ('TNOA','VRSI','YOSI') and enabled = false and is_official = false$q$) = '3');

-- ===================== helpers =====================
select tests.check('dedupe: years, ordinals and filler words removed',
  public.orie_dedupe_key('AIOS 85th Annual Conference 2027', 2027) = 'aios|2027',
  public.orie_dedupe_key('AIOS 85th Annual Conference 2027', 2027));
select tests.check('dedupe: punctuation and case ignored',
  public.orie_dedupe_key('A.I.O.S. — Annual Conference', 2027) = public.orie_dedupe_key('a i o s conference', 2027));
select tests.check('dedupe: different years stay different',
  public.orie_dedupe_key('KSOS Conference', 2027) <> public.orie_dedupe_key('KSOS Conference', 2028));
select tests.check('dedupe: generated key stored on records',
  (select dedupe_key from public.orie_conferences where id = tests.id('a6')) = 'test society|' || extract(year from current_date + 60)::text,
  (select dedupe_key from public.orie_conferences where id = tests.id('a6')));
select tests.check('dates: valid dates give no issues',
  cardinality(public.orie_date_issues(current_date + 10, current_date + 12, current_date + 5, current_date + 1, current_date)) = 0);
select tests.check('dates: end before start, deadline after end, ended, missing start detected',
  public.orie_date_issues(current_date - 5, current_date - 9, current_date, null, current_date)
    @> array['end_before_start', 'registration_after_end', 'already_ended']
  and public.orie_date_issues(null, null, null, null, current_date) = array['start_date_missing']);
select tests.check('dates: abstract deadline after start and > 3 years ahead detected',
  public.orie_date_issues(current_date + 1200, null, null, current_date + 1300, current_date)
    @> array['abstract_after_start', 'start_more_than_3_years_ahead']);

-- ===================== visitors =====================
select tests.anon();
select tests.check('anon: cannot read any orie table',
  tests.count($q$select 1 from public.orie_conference_sources$q$) = -1
  and tests.count($q$select 1 from public.orie_conferences$q$) = -1
  and tests.count($q$select 1 from public.orie_conference_discoveries$q$) = -1
  and tests.count($q$select 1 from public.orie_conference_scan_logs$q$) = -1
  and tests.count($q$select 1 from public.orie_conference_change_logs$q$) = -1);
select tests.check('anon: scheduler wrappers refuse an unclaimed tick',
  tests.try($q$select public.orie_scheduled_due_sources(gen_random_uuid())$q$) = '42501'
  and tests.try($q$select public.orie_start_scheduled_scan(gen_random_uuid(), tests.id('a5'))$q$) = '42501');
select tests.check('anon: cannot call workflow RPCs',
  tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = '42501'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'verification')$q$) = '42501');
select tests.check('anon: still sees exactly the published seed conference (unchanged behaviour)',
  tests.count($q$select 1 from public.conferences$q$) = 1);

-- ===================== students =====================
select tests.login(tests.id('b1'));
select tests.check('student: sees no sources, records, discoveries, scans or changes',
  tests.count($q$select 1 from public.orie_conference_sources$q$) = 0
  and tests.count($q$select 1 from public.orie_conferences$q$) = 0
  and tests.count($q$select 1 from public.orie_conference_discoveries$q$) = 0
  and tests.count($q$select 1 from public.orie_conference_scan_logs$q$) = 0
  and tests.count($q$select 1 from public.orie_conference_change_logs$q$) = 0);
select tests.check('student: cannot insert a record',
  tests.try($q$insert into public.orie_conferences(name) values ('Spam conference')$q$) <> 'OK');
select tests.check('student: cannot change a record',
  tests.affected($q$update public.orie_conferences set name = 'x'$q$) <= 0);
select tests.check('student: cannot change admin-only HTML extraction rules',
  tests.try($q$update public.orie_conference_sources set html_extraction_rules = '[{"field":"name","selector":".event-title"}]'::jsonb where id = tests.id('a5')$q$) = '42501');

select tests.check('student: cannot add a source',
  tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('EVIL','e','e','national','https://evil.example','{evil.example}','html')$q$) <> 'OK');
select tests.check('student: workflow RPCs refused (42501)',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'verification')$q$) = '42501'
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = '42501'
  and tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'x')$q$) = '42501'
  and tests.try($q$select public.orie_attest_source(tests.id('a5'), 'looks official to me')$q$) = '42501');

-- ===================== administrators =====================
select tests.login(tests.id('a1'));
select tests.check('admin: reads records, sources and discoveries',
  tests.count($q$select 1 from public.orie_conferences where id = tests.id('a6')$q$) = 1
  and tests.count($q$select 1 from public.orie_conference_sources where id = tests.id('a5')$q$) = 1
  and tests.count($q$select 1 from public.orie_conference_discoveries where conference_id = tests.id('a6')$q$) = 1);
select tests.check('admin: cannot set status directly (column privilege)',
  tests.try($q$update public.orie_conferences set status = 'published' where id = tests.id('a6')$q$) = '42501');
select tests.check('admin: cannot set approval or calendar link directly',
  tests.try($q$update public.orie_conferences set approved_by = auth.uid() where id = tests.id('a6')$q$) = '42501'
  and tests.try($q$update public.orie_conferences set conference_id = gen_random_uuid() where id = tests.id('a6')$q$) = '42501'
  and tests.try($q$update public.orie_conferences set official_source_verified = true where id = tests.id('a6')$q$) = '42501');
select tests.check('admin: cannot insert a record that is already approved',
  tests.try($q$insert into public.orie_conferences(name, status) values ('Shortcut', 'approved')$q$) = '42501');
select tests.check('admin: cannot write discoveries, scan logs or change logs directly',
  tests.try($q$insert into public.orie_conference_change_logs(conference_id, change_type, detected_by) values (tests.id('a6'), 'note', 'admin')$q$) = '42501'
  and tests.try($q$delete from public.orie_conference_discoveries$q$) = '42501'
  and tests.try($q$update public.orie_conference_scan_logs set status = 'failed'$q$) = '42501');
select tests.check('admin: HTML extraction rules accept bounded allowed fields and reject unsafe selectors',
  tests.try($q$update public.orie_conference_sources set html_extraction_rules = '[{"field":"name","selector":".event-title"},{"field":"start_date","selector":"time","attribute":"datetime"}]'::jsonb where id = tests.id('a5')$q$) = 'OK'
  and tests.try($q$update public.orie_conference_sources set html_extraction_rules = '[{"field":"name","selector":"div > script"}]'::jsonb where id = tests.id('a5')$q$) = '23514'
  and tests.try($q$update public.orie_conference_sources set html_extraction_rules = '[{"field":"secret","selector":".x"}]'::jsonb where id = tests.id('a5')$q$) = '23514');

select tests.check('admin: cannot mark a source official without the attestation RPC',
  tests.try($q$update public.orie_conference_sources set is_official = true$q$) = '42501');
select tests.check('admin: cannot enable an unattested source',
  tests.try($q$update public.orie_conference_sources set enabled = true where id = tests.id('a5')$q$) = '23514');
select tests.check('admin: attestation needs evidence',
  tests.try($q$select public.orie_attest_source(tests.id('a5'), 'ok')$q$) = '22023');
select tests.check('admin: attested but robots.txt / terms not reviewed -> still cannot enable',
  tests.try($q$select public.orie_attest_source(tests.id('a5'), 'Linked from the society''s own homepage footer')$q$) = 'OK'
  and tests.try($q$update public.orie_conference_sources set enabled = true where id = tests.id('a5')$q$) = '23514');
select tests.check('admin: the policy review needs notes; a robots.txt disallow keeps the source disabled',
  tests.try($q$select public.orie_review_source_policy(tests.id('a5'), true, 'ok', true, 'ok')$q$) = '22023'
  and tests.try($q$select public.orie_review_source_policy(tests.id('a5'), false, 'Disallow: /events for all agents', true, 'Terms permit non-commercial listing')$q$) = 'OK'
  and tests.try($q$update public.orie_conference_sources set enabled = true where id = tests.id('a5')$q$) = '23514');
select tests.check('admin: attest, review robots.txt and terms, then enable the source',
  tests.try($q$select public.orie_review_source_policy(tests.id('a5'), true, 'robots.txt allows /events (checked by hand)', true, 'Terms permit linking and listing of event facts')$q$) = 'OK'
  and tests.try($q$update public.orie_conference_sources set enabled = true where id = tests.id('a5')$q$) = 'OK');

-- Workflow: no skipping steps.
select tests.check('workflow: discovered -> approved refused',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'approved')$q$) = '22023');
select tests.check('workflow: discovered -> published refused (RPC and publish)',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'published')$q$) = '22023'
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = '22023');
select tests.check('workflow: discovered -> verification',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'verification')$q$) = 'OK');
select tests.check('workflow: pending approval refused before verification checklist',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'pending_approval')$q$) = '22023');
select tests.check('workflow: verify, then pending approval',
  tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'Dates match the society page')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'pending_approval')$q$) = 'OK');
select tests.check('workflow: publish refused while only pending approval',
  tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = '22023');
-- Note: a state read in the SAME statement as tests.try() sees the statement's starting
-- snapshot, so every call and its read-back are separate statements below.
select tests.check('workflow: approve',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'approved')$q$) = 'OK');
select tests.check('workflow: approval records the approver',
  (select status || '/' || approved_by::text from public.orie_conferences where id = tests.id('a6')) = 'approved/' || tests.id('a1')::text);
select tests.check('workflow: edit facts of an approved record',
  tests.try($q$update public.orie_conferences set end_date = current_date + 63 where id = tests.id('a6')$q$) = 'OK');
select tests.check('workflow: the edit sends it back to verification and clears approval',
  (select status || '/' || dates_verified::text || '/' || coalesce(approved_by::text, 'none')
     from public.orie_conferences where id = tests.id('a6')) = 'verification/false/none');
select tests.check('workflow: the edit is in the change history',
  tests.count($q$select 1 from public.orie_conference_change_logs where conference_id = tests.id('a6') and field_name = 'end_date' and detected_by = 'admin'$q$) = 1);
select tests.check('workflow: re-verify, re-approve',
  tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'Rechecked')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'pending_approval')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'approved')$q$) = 'OK');

select tests.anon();
select tests.check('visitors: approved but unpublished record is not on the public calendar',
  tests.count($q$select 1 from public.conferences where name like 'Test Society%'$q$) = 0);

select tests.login(tests.id('a1'));
select tests.check('publish: approved record can be published',
  tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = 'OK');
select tests.check('publish: record published and copied into the calendar''s existing columns (core table not altered)',
  (select o.status = 'published' and c.published and c.website = 'https://events.example.org/2027' and c.city = 'Testpur'
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6'))
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'conferences'
                   and column_name in ('organiser', 'venue', 'abstract_deadline', 'source_url', 'registration_url', 'subspecialties', 'last_verified_at')));

select tests.anon();
select tests.check('visitors: published record now visible on the public calendar',
  tests.count($q$select 1 from public.conferences where name like 'Test Society%'$q$) = 1);

select tests.login(tests.id('a1'));
select tests.check('published: edit facts after publication',
  tests.try($q$update public.orie_conferences set city = 'Elsewhere' where id = tests.id('a6')$q$) = 'OK');
select tests.check('published: calendar keeps the approved values; re-sync flagged; re-publish refused until re-verified',
  (select o.sync_required and not o.dates_verified and o.status = 'published' and c.city = 'Testpur'
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6'))
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = '22023');
select tests.check('calendar guard: the changed but unverified ORIE value cannot be written to the calendar directly',
  tests.try($q$update public.conferences set city = 'Elsewhere' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.val($q$select city from public.conferences where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = 'Testpur');
select tests.check('published: re-verify then re-publish',
  tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'City corrected on official page')$q$) = 'OK'
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = 'OK');
select tests.check('published: re-publish synced the calendar',
  (select c.city = 'Elsewhere' and not o.sync_required
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6')));
-- Direct edits of the facts of a linked, published calendar row (Update Conferences page or API) are refused.
create temp table cal_before as select name, city, state, start_date, end_date, registration_deadline, fees, website, published
  from public.conferences where id = (select conference_id from public.orie_conferences where id = tests.id('a6'));
grant select on cal_before to authenticated;
select tests.check('calendar guard: a direct update of the name of a linked published conference is refused',
  tests.try($q$update public.conferences set name = 'Renamed outside ORIE' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.check('calendar guard: direct updates of the start date, end date or registration deadline are refused',
  tests.try($q$update public.conferences set start_date = start_date + 1 where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set end_date = end_date + 7 where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set registration_deadline = coalesce(registration_deadline, current_date) + 3 where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.check('calendar guard: direct updates of the fees or the website are refused (also when cleared)',
  tests.try($q$update public.conferences set fees = 'Free for everyone' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set fees = '' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set website = 'https://phishing.example.com/' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set website = null where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.check('calendar guard: city and state are protected, and the id of a linked row cannot change',
  tests.try($q$update public.conferences set city = 'Nowhere', state = 'XX' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$update public.conferences set id = gen_random_uuid() where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.check('calendar guard: a bulk update of every conference is refused as a whole (linked row included)',
  tests.try($q$update public.conferences set fees = 'Changed in bulk'$q$) = '42501');
select tests.check('calendar guard: after every refused edit the calendar still shows exactly the verified values',
  (select (c.name, c.city, c.state, c.start_date, c.end_date, c.registration_deadline, c.fees, c.website, c.published)
          is not distinct from (b.name, b.city, b.state, b.start_date, b.end_date, b.registration_deadline, b.fees, b.website, b.published)
     from public.conferences c, cal_before b where c.id = (select conference_id from public.orie_conferences where id = tests.id('a6'))));
select tests.check('calendar guard: a non-factual field (admin notes) of a linked row can still be edited',
  tests.affected($q$update public.conferences set notes = 'Shown on the noticeboard too' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = 1);
select tests.check('calendar guard: there is no bypass setting (a session setting does not unlock the facts)',
  tests.try($q$select set_config('ocued.orie_sync', 'on', true), set_config('orie.bypass', 'true', true);
               update public.conferences set name = 'Renamed with a setting' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.superuser();
select tests.check('calendar guard: even the database owner cannot edit the facts of a linked published row',
  tests.try($q$update public.conferences set name = 'Owner rename' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501');
select tests.login(tests.id('a1'));
select tests.check('calendar guard: the ORIE publish workflow still synchronises approved values (edit, verify, publish)',
  tests.try($q$update public.orie_conferences set fees_text = 'INR 4000 (members), INR 6000 (others)' where id = tests.id('a6')$q$) = 'OK'
  and tests.try($q$update public.conferences set fees = 'INR 4000 (members), INR 6000 (others)' where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = '42501'
  and tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'Fees confirmed on the official page')$q$) = 'OK'
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = 'OK'
  and tests.val($q$select fees from public.conferences where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = 'INR 4000 (members), INR 6000 (others)');
drop table cal_before;
select tests.check('manual page: unpublish the linked calendar row',
  tests.try($q$update public.conferences set published = false where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = 'OK');
select tests.check('manual page: ...which moves the record back to approved',
  (select status from public.orie_conferences where id = tests.id('a6')) = 'approved');
select tests.check('manual page: re-publish the approved linked row',
  tests.try($q$update public.conferences set published = true where id = (select conference_id from public.orie_conferences where id = tests.id('a6'))$q$) = 'OK');
select tests.check('manual page: ...which marks the record published',
  (select status from public.orie_conferences where id = tests.id('a6')) = 'published');
select tests.check('workflow: archive needs a reason',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'archived')$q$) = '22023');
select tests.check('workflow: archive with a reason',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'archived', 'Conference cancelled by organiser')$q$) = 'OK');
select tests.check('workflow: archiving a published record hides its calendar row',
  (select not c.published and o.status = 'archived'
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6')));
select tests.check('workflow: status history logged for every step',
  tests.count($q$select 1 from public.orie_conference_change_logs where conference_id = tests.id('a6') and change_type = 'status_change'$q$) = 7,
  'rows=' || tests.count($q$select 1 from public.orie_conference_change_logs where conference_id = tests.id('a6') and change_type = 'status_change'$q$));
select tests.check('workflow: an archived record can be restored to discovered',
  tests.try($q$select public.orie_set_conference_status(tests.id('a6'), 'discovered')$q$) = 'OK');

-- A second record that is NOT approved: the manual page must not be able to publish its calendar row.
select tests.superuser();
insert into public.conferences(id, name, start_date, published)
values ('00000000-0000-0000-0000-0000000000a8', 'Linked draft', current_date + 90, false);
insert into public.orie_conferences(id, name, start_date, conference_id)
values ('00000000-0000-0000-0000-0000000000a9', 'Linked draft', current_date + 90, '00000000-0000-0000-0000-0000000000a8');
select tests.login(tests.id('a1'));
select tests.check('manual page: cannot publish a calendar row linked to an unapproved ORIE record',
  tests.try($q$update public.conferences set published = true where id = tests.id('a8')$q$) = '42501');
select tests.check('manual page: unlinked manual conferences publish and unpublish exactly as before',
  tests.try($q$insert into public.conferences(name, start_date, published) values ('Manual entry', current_date + 20, false)$q$) = 'OK'
  and tests.affected($q$update public.conferences set published = true where name = 'Manual entry'$q$) = 1
  and tests.affected($q$update public.conferences set name = 'Manual entry', city = 'Pune', state = 'MH', start_date = current_date + 21,
        end_date = current_date + 23, registration_deadline = current_date + 10, fees = 'INR 500', website = 'https://manual.example.org/'
        where name = 'Manual entry'$q$) = 1
  and tests.val($q$select city || '|' || fees || '|' || website || '|' || (start_date - current_date) from public.conferences where name = 'Manual entry'$q$)
      = 'Pune|INR 500|https://manual.example.org/|21'
  and tests.affected($q$update public.conferences set name = 'Manual entry (edited)' where name = 'Manual entry'$q$) = 1
  and tests.affected($q$update public.conferences set name = 'Manual entry' where name = 'Manual entry (edited)'$q$) = 1
  and tests.affected($q$update public.conferences set published = false where name = 'Manual entry'$q$) = 1
  and tests.affected($q$delete from public.conferences where name = 'Manual entry'$q$) = 1);
select tests.check('reject: needs a reason; rejected records can be reopened',
  tests.try($q$select public.orie_set_conference_status(tests.id('a9'), 'rejected')$q$) = '22023'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a9'), 'rejected', 'Not an ophthalmology meeting')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.id('a9'), 'discovered')$q$) = 'OK');
-- Deleting a published, linked calendar row in Update Conferences.
select tests.superuser();
insert into public.conferences(id, name, start_date, published)
values ('00000000-0000-0000-0000-0000000000aa', 'Linked published', current_date + 100, true);
insert into public.orie_conferences(id, name, start_date, conference_id)
values ('00000000-0000-0000-0000-0000000000ab', 'Linked published', current_date + 100, '00000000-0000-0000-0000-0000000000aa');
update public.orie_conferences set status = 'published' where id = '00000000-0000-0000-0000-0000000000ab';
select tests.login(tests.id('a1'));
select tests.check('manual page: deleting a published linked calendar row is still allowed',
  tests.affected($q$delete from public.conferences where id = tests.id('aa')$q$) = 1);
select tests.check('manual page: ...and returns the ORIE record to approved, unlinked, with a history entry',
  (select status = 'approved' and conference_id is null from public.orie_conferences where id = tests.id('ab'))
  and tests.count($q$select 1 from public.orie_conference_change_logs where conference_id = tests.id('ab') and change_type = 'unpublish'$q$) = 1);

select tests.check('audit: publish and status changes written to ocued_audit_log',
  tests.count($q$select 1 from public.ocued_audit_log where table_name = 'orie_conferences'$q$) >= 8);

select tests.superuser();
select tests.check('rls: enabled on every orie table, not forced',
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname like 'orie\_%' and relkind = 'r'
     and relname in ('orie_conference_sources', 'orie_conference_scan_logs', 'orie_conferences', 'orie_conference_discoveries', 'orie_conference_change_logs')
     and relrowsecurity and not relforcerowsecurity) = 5);
select tests.check('privileges: anon has no privilege on any orie table',
  not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_name like 'orie\_%'));
select tests.check('privileges: every SECURITY DEFINER orie function has a fixed search_path',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%' and prosecdef
     and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%')));
select tests.check('privileges: anon can execute only the five HMAC tick-bound scheduler RPCs',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\\_%'
      and has_function_privilege('anon', oid, 'execute')
      and proname not in ('orie_claim_scheduler_tick','orie_scheduled_due_sources','orie_start_scheduled_scan',
                          'orie_ingest_scheduled_discovery','orie_finish_scheduled_scan')));

-- =====================================================================
-- 008 additions: host validation, policy review, scanning, evidence, change detection, duplicates
-- =====================================================================
create or replace function tests.scan(p_code text) returns uuid language sql volatile as $$
  select l.id from public.orie_conference_scan_logs l join public.orie_conference_sources s on s.id = l.source_id
   where s.short_code = p_code order by l.started_at desc limit 1
$$;
-- An extracted item: every field in p_fields gets evidence unless listed in p_no_evidence.
create or replace function tests.item(p_url text, p_fields jsonb, p_no_evidence text[] default '{}', p_method text default 'jsonld',
                                      p_hash text default repeat('a', 64)) returns jsonb language sql immutable as $$
  select jsonb_build_object('source_url', p_url, 'fetched_at', now(), 'extraction_method', p_method, 'extractor_version', 'test-1',
    'content_hash', p_hash, 'fields', p_fields,
    'evidence', (select coalesce(jsonb_object_agg(key, jsonb_build_object('snippet', 'Page text: ' || (value #>> '{}'), 'locator', 'script[type=ld+json] #0')), '{}')
                   from jsonb_each(p_fields) where not key = any(p_no_evidence)))
$$;
create or replace function tests.ingest(p_code text, p_item jsonb) returns jsonb language plpgsql volatile as $$
begin return public.orie_ingest_discovery(tests.scan(p_code), p_item); end $$;
create or replace function tests.conf(p_name text) returns uuid language sql volatile as $$
  select id from public.orie_conferences where name = p_name order by created_at limit 1
$$;
grant execute on all functions in schema tests to anon, authenticated;

select tests.login(tests.id('a1'));
select tests.check('hosts: IP literals, localhost and local names are refused as allowed hosts',
  tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('IP4', 'x x', 'x x', 'national', 'https://127.0.0.1/', '{127.0.0.1}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('IP6', 'x x', 'x x', 'national', 'https://[::1]/', '{::1}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('LOC', 'x x', 'x x', 'national', 'https://localhost/', '{localhost}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('INT', 'x x', 'x x', 'national', 'https://events.corp.internal/', '{events.corp.internal}', 'html')$q$) = '22023');
select tests.check('hosts: every source URL must be https on an allowed host, without user info or port',
  tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('OFF', 'x x', 'x x', 'national', 'https://other.example.org/', '{events.example.net}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('USR', 'x x', 'x x', 'national', 'https://user@events.example.net/', '{events.example.net}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('PRT', 'x x', 'x x', 'national', 'https://events.example.net:8443/', '{events.example.net}', 'html')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method, scan_urls) values ('SCN', 'x x', 'x x', 'national', 'https://events.example.net/', '{events.example.net}', 'html', '{https://evil.example.com/list}')$q$) = '22023'
  and tests.try($q$insert into public.orie_conference_sources(short_code, name, organisation, scope, base_url, allowed_hosts, access_method) values ('OK2', 'Second test source', 'Second Society', 'state', 'https://Events.Example.NET/', '{EVENTS.EXAMPLE.NET, events.example.net}', 'ical')$q$) = 'OK'
  and tests.val($q$select array_to_string(allowed_hosts, ',') || ':' || enabled::text from public.orie_conference_sources where short_code = 'OK2'$q$) = 'events.example.net:false');
select tests.check('sources: a new source is disabled and cannot be scanned',
  tests.try($q$select public.orie_start_scan((select id from public.orie_conference_sources where short_code = 'OK2'))$q$) = '42501');
select public.orie_attest_source((select id from public.orie_conference_sources where short_code = 'OK2'), 'Listed on the society''s official site footer');
select public.orie_review_source_policy((select id from public.orie_conference_sources where short_code = 'OK2'), true, 'robots.txt allows the calendar file', true, 'Terms allow listing event dates');
update public.orie_conference_sources set enabled = true where short_code = 'OK2';
select tests.check('sources: changing a source''s URLs disables it and clears the attestation and reviews',
  tests.val($q$select enabled::text from public.orie_conference_sources where short_code = 'OK2'$q$) = 'true'
  and tests.affected($q$update public.orie_conference_sources set scan_urls = '{https://events.example.net/calendar.ics}' where short_code = 'OK2'$q$) = 1
  and tests.val($q$select enabled::text || is_official::text || coalesce(robots_allows::text, 'null') || coalesce(terms_allow::text, 'null') from public.orie_conference_sources where short_code = 'OK2'$q$) = 'falsefalsenullnull');
select tests.check('sources: cannot be deleted (history refers to them); retired by disabling',
  tests.try($q$delete from public.orie_conference_sources where short_code = 'OK2'$q$) = '42501');

-- The draft fixture's scan log is from "now": move it back so the 10-minute rate limit does not apply.
select tests.superuser();
update public.orie_conference_scan_logs set started_at = now() - interval '1 day', finished_at = now() - interval '1 day' where id = tests.id('a7');
select tests.login(tests.id('b1'));
select tests.check('scan: a student cannot start, feed or finish a scan',
  tests.try($q$select public.orie_start_scan(tests.id('a5'))$q$) = '42501'
  and tests.try($q$select public.orie_ingest_discovery(gen_random_uuid(), '{}')$q$) = '42501'
  and tests.try($q$select public.orie_finish_scan(gen_random_uuid(), 'failed')$q$) = '42501');
select tests.login(tests.id('a1'));
select tests.check('scan: an enabled, attested, reviewed source starts a scan and returns its allowlist',
  tests.val($q$select public.orie_start_scan(tests.id('a5')) -> 'allowed_hosts' ->> 0$q$) = 'events.example.org'
  and tests.val($q$select status from public.orie_conference_scan_logs where id = tests.scan('TESTSOC')$q$) = 'running');
select tests.check('scan: a second scan of the same source within 10 minutes is refused (rate limit)',
  tests.try($q$select public.orie_start_scan(tests.id('a5'))$q$) = '54000');
select tests.check('ingest: items from another host, over http, AI-extracted, without a SHA-256 or without an evidenced name are refused',
  tests.try($q$select tests.ingest('TESTSOC', tests.item('https://evil.example.com/x', '{"name":"Fake Eye Meet 2027"}'))$q$) = '22023'
  and tests.try($q$select tests.ingest('TESTSOC', tests.item('http://events.example.org/x', '{"name":"Fake Eye Meet 2027"}'))$q$) = '22023'
  and tests.try($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/x', '{"name":"Fake Eye Meet 2027"}', '{}', 'ai_assisted'))$q$) = '22023'
  and tests.try($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/x', '{"name":"Fake Eye Meet 2027"}', '{}', 'jsonld', 'abc'))$q$) = '22023'
  and tests.try($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/x', '{"name":"Fake Eye Meet 2027"}', '{name}'))$q$) = '22023');
select tests.check('ingest: a new conference is created as "discovered"; fields without evidence, invalid dates and unknown fields are dropped',
  tests.val(format($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/glaucoma-2027',
       jsonb_build_object('name', 'Glaucoma Society Annual Meeting 2027', 'start_date', %L, 'end_date', %L, 'registration_deadline', '2027-13-45',
                          'city', 'Testnagar', 'organizer_email', 'x@example.org', 'official_website', 'https://events.example.org/glaucoma-2027'),
       '{end_date}')) ->> 'dropped_fields'$q$, (current_date + 120)::text, (current_date + 122)::text))
    = '["end_date:no_evidence", "organizer_email:unknown_field", "registration_deadline:invalid_date"]');
select tests.check('ingest: the record holds only evidenced values, with scanner provenance per field, never published',
  tests.val($q$select status || '|' || origin || '|' || coalesce(end_date::text, 'null') || '|' || city || '|' || (field_provenance -> 'start_date' ->> 'by') || '|' || (conference_id is null)::text
               from public.orie_conferences where name = 'Glaucoma Society Annual Meeting 2027'$q$) = 'discovered|discovered|null|Testnagar|scanner|true'
  and tests.val($q$select (evidence -> 'start_date' ->> 'snippet' is not null)::text || (evidence ? 'end_date')::text from public.orie_conference_discoveries where name = 'Glaucoma Society Annual Meeting 2027'$q$) = 'truefalse');
select tests.check('ingest: the same page with the same facts again is "unchanged" (no new discovery)',
  tests.val(format($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/glaucoma-2027',
       jsonb_build_object('name', 'Glaucoma Society Annual Meeting 2027', 'start_date', %L, 'end_date', %L, 'registration_deadline', '2027-13-45',
                          'city', 'Testnagar', 'organizer_email', 'x@example.org', 'official_website', 'https://events.example.org/glaucoma-2027'),
       '{end_date}')) ->> 'unchanged'$q$, (current_date + 120)::text, (current_date + 122)::text)) = 'true'
  and tests.count($q$select 1 from public.orie_conference_discoveries where name = 'Glaucoma Society Annual Meeting 2027'$q$) = 1);
select tests.check('change detection: a changed date at the source is matched to the record and becomes a PENDING change (record untouched)',
  tests.val(format($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/glaucoma-2027',
       jsonb_build_object('name', 'Glaucoma Society Annual Meeting 2027', 'start_date', %L, 'city', 'Testnagar',
                          'official_website', 'https://events.example.org/glaucoma-2027'))) ->> 'pending_changes'$q$, (current_date + 121)::text)) = '1'
  and tests.val($q$select start_date - current_date from public.orie_conferences where name = 'Glaucoma Society Annual Meeting 2027'$q$) = '120'
  and tests.count($q$select 1 from public.orie_conferences where name = 'Glaucoma Society Annual Meeting 2027'$q$) = 1);
select public.orie_set_conference_status(tests.conf('Glaucoma Society Annual Meeting 2027'), 'verification');
select public.orie_verify_conference(tests.conf('Glaucoma Society Annual Meeting 2027'), true, true, 'Checked on the society page');
select tests.check('change detection: approval is refused while a detected change is pending',
  tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Annual Meeting 2027'), 'pending_approval')$q$) = '22023');
select tests.check('change detection: accepting applies the value, logs it and requires the dates to be verified again',
  tests.try($q$select public.orie_review_change((select id from public.orie_conference_change_logs where review_status = 'pending' and conference_id = tests.conf('Glaucoma Society Annual Meeting 2027')), true, 'Society moved the start by a day')$q$) = 'OK'
  and tests.val($q$select (start_date - current_date)::text || '|' || dates_verified::text || '|' || (field_provenance -> 'start_date' ->> 'by') from public.orie_conferences where id = tests.conf('Glaucoma Society Annual Meeting 2027')$q$) = '121|false|scanner'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Annual Meeting 2027'), 'pending_approval')$q$) = '22023');
select tests.check('change detection: a reviewed change cannot be reviewed again',
  tests.try($q$select public.orie_review_change((select id from public.orie_conference_change_logs where review_status = 'accepted' and conference_id = tests.conf('Glaucoma Society Annual Meeting 2027')), false)$q$) = 'P0002');
select tests.check('workflow: re-verified -> pending approval -> approved; still not on the calendar until published',
  tests.try($q$select public.orie_verify_conference(tests.conf('Glaucoma Society Annual Meeting 2027'), true, true, 'Rechecked the new date')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Annual Meeting 2027'), 'pending_approval')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Annual Meeting 2027'), 'approved')$q$) = 'OK'
  and tests.count($q$select 1 from public.conferences where name = 'Glaucoma Society Annual Meeting 2027'$q$) = 0);

-- A manual calendar entry and the same meeting found by the scanner.
select tests.superuser();
insert into public.conferences(name, city, start_date, published) values ('Cornea Club Meeting', 'Manualpur', current_date + 200, true);
select tests.login(tests.id('a1'));
select tests.check('duplicates: a discovery matching a manual calendar entry is flagged, never merged',
  tests.val(format($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/cornea',
       jsonb_build_object('name', 'Cornea Club Meeting', 'start_date', %L, 'official_website', 'https://events.example.org/cornea'))) ->> 'match_status'$q$, (current_date + 200)::text)) = 'possible_duplicate'
  and tests.val($q$select (possible_calendar_duplicate is not null)::text from public.orie_conferences where name = 'Cornea Club Meeting'$q$) = 'true'
  and tests.val($q$select city || '|' || published::text from public.conferences where name = 'Cornea Club Meeting'$q$) = 'Manualpur|true');
select public.orie_set_conference_status(tests.conf('Cornea Club Meeting'), 'verification');
select public.orie_verify_conference(tests.conf('Cornea Club Meeting'), true, true, 'Checked the club page');
select tests.check('duplicates: approval is refused until a person resolves the possible duplicate',
  tests.try($q$select public.orie_set_conference_status(tests.conf('Cornea Club Meeting'), 'pending_approval')$q$) = '22023');
select tests.check('duplicates: resolving needs a reason; adopting links the existing calendar entry',
  tests.try($q$select public.orie_resolve_duplicate(tests.conf('Cornea Club Meeting'), 'adopt_calendar', '')$q$) = '22023'
  and tests.try($q$select public.orie_resolve_duplicate(tests.conf('Cornea Club Meeting'), 'adopt_calendar', 'Same meeting as the manual entry')$q$) = 'OK'
  and tests.val($q$select origin || '|' || (conference_id = (select id from public.conferences where name = 'Cornea Club Meeting'))::text from public.orie_conferences where name = 'Cornea Club Meeting'$q$) = 'adopted|true'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Cornea Club Meeting'), 'pending_approval')$q$) = 'OK');
select tests.check('duplicates: a record marked as a duplicate of another ORIE record can never be approved',
  tests.try($q$insert into public.orie_conferences(name, start_date, official_website) values ('Glaucoma Society Meeting 2027 (copy)', current_date + 121, 'https://events.example.org/g')$q$) = 'OK'
  and tests.try($q$select public.orie_resolve_duplicate(tests.conf('Glaucoma Society Meeting 2027 (copy)'), 'duplicate_of', 'Same as the scanned record', tests.conf('Glaucoma Society Annual Meeting 2027'))$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Meeting 2027 (copy)'), 'verification')$q$) = 'OK'
  and tests.try($q$select public.orie_verify_conference(tests.conf('Glaucoma Society Meeting 2027 (copy)'), true, true, 'x')$q$) = 'OK'
  and tests.try($q$select public.orie_set_conference_status(tests.conf('Glaucoma Society Meeting 2027 (copy)'), 'pending_approval')$q$) = '22023');
select tests.check('manual records: created through the API they are always manual drafts',
  tests.val($q$select origin || '|' || (field_provenance -> '*' ->> 'by') || '|' || (created_by = tests.id('a1'))::text from public.orie_conferences where name = 'Glaucoma Society Meeting 2027 (copy)'$q$) = 'manual|admin|true'
  and tests.try($q$insert into public.orie_conferences(name, status) values ('Shortcut 2', 'approved')$q$) = '42501');

select tests.check('history: discoveries are immutable and change logs append-only (even for the owner)',
  tests.affected($q$update public.orie_conference_discoveries set city = 'x'$q$) = -1);
select tests.superuser();
select tests.check('history: ... the database owner cannot edit a discovery or rewrite the change log',
  tests.try($q$update public.orie_conference_discoveries set city = 'x'$q$) = '42501'
  and tests.try($q$delete from public.orie_conference_change_logs$q$) = '42501'
  and tests.try($q$update public.orie_conference_change_logs set note = 'rewritten' where review_status <> 'pending'$q$) = '42501');
select tests.login(tests.id('a1'));
select tests.check('scan: finishing records the result and resets the failure count; later items are refused',
  tests.try($q$select public.orie_finish_scan(tests.scan('TESTSOC'), 'succeeded', jsonb_build_object('urls_fetched', 3, 'bytes_fetched', 12345, 'items_found', 4, 'content_hash', repeat('b', 64)), '[]')$q$) = 'OK'
  and tests.val($q$select status || '|' || urls_fetched || '|' || discoveries_created || '|' || discoveries_unchanged from public.orie_conference_scan_logs where id = tests.scan('TESTSOC')$q$) = 'succeeded|3|3|1'
  and tests.val($q$select last_content_hash = repeat('b', 64) and consecutive_failures = 0 from public.orie_conference_sources where short_code = 'TESTSOC'$q$) = 'true'
  and tests.try($q$select tests.ingest('TESTSOC', tests.item('https://events.example.org/late', '{"name":"Late Eye Meet 2027"}'))$q$) = '22023'
  and tests.try($q$select public.orie_finish_scan(tests.scan('TESTSOC'), 'failed')$q$) = '22023');
-- Five failed scans in a row disable a source.
select tests.superuser();
select tests.check('scan: a scan log can never record AI use (AI is off in ORIE)',
  tests.try($q$insert into public.orie_conference_scan_logs(source_id, trigger_kind, status, ai_used) values (tests.id('a5'), 'test', 'failed', true)$q$) = '23514');
update public.orie_conference_sources set is_official = true, robots_allows = true, terms_allow = true, enabled = true where short_code = 'OK2';
insert into public.orie_conference_scan_logs(source_id, trigger_kind, status, started_at)
  select id, 'scheduled', 'running', now() - (g || ' hours')::interval from public.orie_conference_sources, generate_series(1, 5) g where short_code = 'OK2';
select tests.login(tests.id('a1'));
select tests.check('scan: five consecutive failures disable the source automatically',
  tests.try($q$select public.orie_finish_scan(l.id, 'failed', '{}', '[{"code":"timeout"}]') from public.orie_conference_scan_logs l join public.orie_conference_sources s on s.id = l.source_id where s.short_code = 'OK2' order by l.started_at$q$) = 'OK'
  and tests.val($q$select consecutive_failures || '|' || enabled::text from public.orie_conference_sources where short_code = 'OK2'$q$) = '5|false');
select tests.anon();
select tests.check('student calendar: visitors see only published calendar rows (the seed and the manual Cornea Club entry)',
  tests.count($q$select 1 from public.conferences$q$) = 2
  and tests.count($q$select 1 from public.conferences where name like 'Glaucoma Society%'$q$) = 0);
select tests.superuser();

-- Scheduled scanner boundary (migration 009): only HMAC-verified, tick-bound anonymous RPCs are exposed.
select tests.superuser();
select tests.check('scheduler: only the five tick-bound RPCs are executable by anon',
  has_function_privilege('anon', 'public.orie_claim_scheduler_tick(uuid,bigint,text)', 'EXECUTE')
  and has_function_privilege('anon', 'public.orie_scheduled_due_sources(uuid)', 'EXECUTE')
  and has_function_privilege('anon', 'public.orie_start_scheduled_scan(uuid,uuid)', 'EXECUTE')
  and has_function_privilege('anon', 'public.orie_ingest_scheduled_discovery(uuid,uuid,jsonb)', 'EXECUTE')
  and has_function_privilege('anon', 'public.orie_finish_scheduled_scan(uuid,uuid,text,jsonb,jsonb)', 'EXECUTE')
  and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and left(p.proname, 5) = 'orie_'
                     and has_function_privilege('anon', p.oid, 'EXECUTE')
                     and p.proname not in ('orie_claim_scheduler_tick','orie_scheduled_due_sources','orie_start_scheduled_scan',
                                           'orie_ingest_scheduled_discovery','orie_finish_scheduled_scan')));
select tests.check('scheduler: authenticated and service_role cannot execute scheduler or other ORIE RPCs',
  not has_function_privilege('authenticated', 'public.orie_claim_scheduler_tick(uuid,bigint,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.orie_start_scheduled_scan(uuid,uuid)', 'EXECUTE')
  and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and left(p.proname, 5) = 'orie_'
                     and has_function_privilege('service_role', p.oid, 'EXECUTE')));
select tests.check('scheduler: tick ledger is not directly readable by any client role',
  not has_table_privilege('anon', 'public.orie_scheduler_ticks', 'select')
  and not has_table_privilege('authenticated', 'public.orie_scheduler_ticks', 'select')
  and not has_table_privilege('service_role', 'public.orie_scheduler_ticks', 'select')
  and not exists (select 1 from information_schema.role_table_grants where table_schema = 'public'
                   and left(table_name, 5) = 'orie_' and grantee = 'service_role'));

select set_config('request.jwt.claim.role', 'anon', false);
select tests.check('scheduler: a valid HMAC tick can be claimed once but not replayed',
  (with tick as (
     select '00000000-0000-4000-8000-000000000099'::uuid as id,
            floor(extract(epoch from now()))::bigint as ts,
            'a-long-test-hmac-secret-value-with-more-than-32-bytes'::text as secret
   )
   select public.orie_claim_scheduler_tick(id, ts,
            encode(extensions.hmac(convert_to(ts::text || '.' || id::text, 'UTF8'),
                                   convert_to(secret, 'UTF8'), 'sha256'), 'hex'))
      and not public.orie_claim_scheduler_tick(id, ts,
            encode(extensions.hmac(convert_to(ts::text || '.' || id::text, 'UTF8'),
                                   convert_to(secret, 'UTF8'), 'sha256'), 'hex'))
     from tick));
-- Modern PostgREST may expose the role only through request.jwt.claims.
select set_config('request.jwt.claim.role', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select tests.check('scheduler: modern claims-only JWT can claim and use a tick',
  (with tick as (
     select '00000000-0000-4000-8000-000000000097'::uuid as id,
            floor(extract(epoch from now()))::bigint as ts,
            'a-long-test-hmac-secret-value-with-more-than-32-bytes'::text as secret
   )
   select public.orie_claim_scheduler_tick(id, ts,
            encode(extensions.hmac(convert_to(ts::text || '.' || id::text, 'UTF8'),
                                   convert_to(secret, 'UTF8'), 'sha256'), 'hex'))
          and jsonb_typeof(public.orie_scheduled_due_sources(id)) = 'array'
     from tick));
select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claim.role', 'anon', false);
select tests.check('scheduler: scan logs carry the tick binding column',
  exists (select 1 from information_schema.columns where table_schema = 'public'
           and table_name = 'orie_conference_scan_logs' and column_name = 'scheduler_tick_id'));
-- Exercise the denial as the actual anon database role, not only as the owner with an anon JWT claim.
select tests.anon();
select tests.check('scheduler: anonymous due-source wrapper fails without a claimed tick',
  tests.try($q$select public.orie_scheduled_due_sources('00000000-0000-4000-8000-000000000098')$q$) = '42501');
select tests.superuser();
select set_config('request.jwt.claim.role', 'anon', false);
select tests.check('scheduler: a claimed tick cannot ingest into an unrelated manual/test scan',
  tests.try($q$select public.orie_ingest_scheduled_discovery(
    '00000000-0000-4000-8000-000000000099',
    '00000000-0000-0000-0000-0000000000a7', '{}'::jsonb)$q$) = '42501');
select tests.check('scheduler: claimed tick permits only bounded due-source selection',
  jsonb_typeof(public.orie_scheduled_due_sources('00000000-0000-4000-8000-000000000099')) = 'array');
select set_config('request.jwt.claim.role', '', false);
