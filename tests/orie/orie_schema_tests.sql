-- ORIE Conference Intelligence draft schema: security and workflow tests.
-- Runs after seed.sql (admin a1, students b1/b2). Statements under test run as the
-- real anon / authenticated roles. tests.id() comes from tests/rls/rls_tests.sql.
select tests.superuser();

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
  tests.count($q$select 1 from public.orie_conferences$q$) = 1
  and tests.count($q$select 1 from public.orie_conference_sources$q$) = 1
  and tests.count($q$select 1 from public.orie_conference_discoveries$q$) = 1);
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
select tests.check('admin: cannot mark a source official without the attestation RPC',
  tests.try($q$update public.orie_conference_sources set is_official = true$q$) = '42501');
select tests.check('admin: cannot enable an unattested source',
  tests.try($q$update public.orie_conference_sources set enabled = true where id = tests.id('a5')$q$) = '23514');
select tests.check('admin: attestation needs evidence',
  tests.try($q$select public.orie_attest_source(tests.id('a5'), 'ok')$q$) = '22023');
select tests.check('admin: attest then enable source',
  tests.try($q$select public.orie_attest_source(tests.id('a5'), 'Linked from the society''s own homepage footer')$q$) = 'OK'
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
select tests.check('publish: record published and copied into public.conferences with the new fields',
  (select o.status = 'published' and c.published and c.website = 'https://events.example.org/2027'
          and c.organiser = 'Test Ophthalmological Society' and c.source_url is null
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6')));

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
select tests.check('published: re-verify then re-publish',
  tests.try($q$select public.orie_verify_conference(tests.id('a6'), true, true, 'City corrected on official page')$q$) = 'OK'
  and tests.try($q$select public.orie_publish_conference(tests.id('a6'))$q$) = 'OK');
select tests.check('published: re-publish synced the calendar',
  (select c.city = 'Elsewhere' and not o.sync_required
     from public.conferences c join public.orie_conferences o on o.conference_id = c.id where o.id = tests.id('a6')));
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
     and relrowsecurity and not relforcerowsecurity) = 5);
select tests.check('privileges: anon has no privilege on any orie table',
  not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_name like 'orie\_%'));
select tests.check('privileges: every SECURITY DEFINER orie function has a fixed search_path',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%' and prosecdef
     and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%')));
select tests.check('privileges: anon cannot execute any orie function',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'orie\_%'
     and has_function_privilege('anon', oid, 'execute')));
