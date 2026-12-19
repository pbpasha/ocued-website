-- ORIE conference automation (migration 030): a new conference from an enabled, attested official calendar is
-- published automatically when every check passes; anything doubtful waits for an administrator.
select tests.superuser();
update tests.state set v = 'orie conference automation' where k = 'suite';
insert into public.orie_conference_sources(id, short_code, name, organisation, scope, country, base_url, allowed_hosts, access_method)
values ('00000000-0000-4000-8000-0000000000c1', 'AUTOSOC', 'Auto Society calendar', 'Auto Ophthalmological Society',
        'state', 'India', 'https://calendar.example.org/events', array['calendar.example.org'], 'html');
update public.orie_conference_sources
   set is_official = true, official_evidence = 'Official society calendar (test fixture)', official_verified_by = tests.id('a1'),
       official_verified_at = now(), robots_allows = true, terms_allow = true, policy_reviewed_by = tests.id('a1'),
       policy_reviewed_at = now(), enabled = true
 where id = '00000000-0000-4000-8000-0000000000c1';
insert into public.orie_scheduler_ticks(tick_id, scheduled_at, claimed_at) values
  ('00000000-0000-4000-8000-0000000000c2', now(), now()) on conflict do nothing;
update public.orie_conference_settings set auto_publish = true where id;

create temporary table auto_scan(scan_id uuid) on commit preserve rows;
grant all on auto_scan to anon;
select tests.anon();
insert into auto_scan select (public.orie_start_scheduled_scan('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c1') ->> 'scan_id')::uuid;
select tests.check('auto: the scheduler opens a scan on the attested source', (select count(*) from auto_scan where scan_id is not null) = 1);

select tests.check('auto: a complete future conference from the official calendar is stored',
  tests.val(format($q$select (public.orie_ingest_scheduled_discovery('00000000-0000-4000-8000-0000000000c2', %L, jsonb_build_object(
    'source_url', 'https://calendar.example.org/events', 'extraction_method', 'html_rules', 'extractor_version', 'orie-conf-1.2',
    'content_hash', repeat('a', 64),
    'fields', jsonb_build_object('name', 'AUTOSOCCON Annual Conference', 'start_date', (current_date + 90)::text, 'end_date', (current_date + 92)::text, 'city', 'Autopur'),
    'evidence', jsonb_build_object('name', jsonb_build_object('snippet', 'AUTOSOCCON Annual Conference', 'locator', 'line 1'),
       'start_date', jsonb_build_object('snippet', 'from ...', 'locator', 'line 2'), 'end_date', jsonb_build_object('snippet', 'from ...', 'locator', 'line 2'),
       'city', jsonb_build_object('snippet', 'Autopur', 'locator', 'line 3'))
  )) ->> 'auto_published')$q$, (select scan_id from auto_scan))) = 'true');
select tests.check('auto: a conference that already started is stored but waits for review',
  tests.val(format($q$select coalesce(public.orie_ingest_scheduled_discovery('00000000-0000-4000-8000-0000000000c2', %L, jsonb_build_object(
    'source_url', 'https://calendar.example.org/events', 'extraction_method', 'html_rules', 'content_hash', repeat('b', 64),
    'fields', jsonb_build_object('name', 'Past Autosoc Meeting', 'start_date', (current_date - 3)::text, 'end_date', (current_date + 1)::text),
    'evidence', jsonb_build_object('name', jsonb_build_object('snippet', 'Past Autosoc Meeting'), 'start_date', jsonb_build_object('snippet', 'x'), 'end_date', jsonb_build_object('snippet', 'x'))
  )) ->> 'auto_published', 'no')$q$, (select scan_id from auto_scan))) = 'no');
select tests.check('auto: a listing without an end date waits for review',
  tests.val(format($q$select coalesce(public.orie_ingest_scheduled_discovery('00000000-0000-4000-8000-0000000000c2', %L, jsonb_build_object(
    'source_url', 'https://calendar.example.org/events', 'extraction_method', 'html_rules', 'content_hash', repeat('c', 64),
    'fields', jsonb_build_object('name', 'Undated Autosoc Workshop', 'start_date', (current_date + 40)::text),
    'evidence', jsonb_build_object('name', jsonb_build_object('snippet', 'Undated Autosoc Workshop'), 'start_date', jsonb_build_object('snippet', 'x'))
  )) ->> 'auto_published', 'no')$q$, (select scan_id from auto_scan))) = 'no');

select tests.superuser();
select tests.check('auto: the published conference is on the student calendar with the official link',
  (select published and city = 'Autopur' and website = 'https://calendar.example.org/events' from public.conferences where name = 'AUTOSOCCON Annual Conference')
  and (select status = 'published' and official_source_verified and dates_verified and verification_notes like 'Checked automatically by ORIE%'
         from public.orie_conferences where name = 'AUTOSOCCON Annual Conference'));
select tests.check('auto: doubtful listings stay discovered and off the student calendar',
  (select count(*) from public.orie_conferences where name in ('Past Autosoc Meeting', 'Undated Autosoc Workshop') and status = 'discovered') = 2
  and not exists (select 1 from public.conferences where name in ('Past Autosoc Meeting', 'Undated Autosoc Workshop')));
select tests.login(tests.id('b1'));
select tests.check('auto: students see the automatically published conference',
  tests.count($q$select 1 from public.conferences where name = 'AUTOSOCCON Annual Conference' and published$q$) = 1);
select tests.check('auto: students cannot switch automatic publishing', tests.try($q$select public.orie_set_conference_auto_publish(false)$q$) <> 'OK');
select tests.check('auto: students cannot call the internal publisher',
  tests.try($q$select public.orie__conference_autopublish(gen_random_uuid(), gen_random_uuid())$q$) <> 'OK');
select tests.superuser();
select tests.anon();
select tests.check('auto: visitors cannot call the internal publisher',
  tests.try($q$select public.orie__conference_autopublish(gen_random_uuid(), gen_random_uuid())$q$) <> 'OK');
select tests.superuser();

-- The administrator can take it down and can switch automation off.
select tests.login(tests.id('a1'));
select tests.check('auto: administrator unpublishes an automatically published conference',
  tests.try($q$select public.orie_set_conference_status((select id from public.orie_conferences where name = 'AUTOSOCCON Annual Conference'), 'archived', 'Not relevant for residents')$q$) = 'OK');
select tests.check('auto: administrator switches automatic publishing off', tests.try($q$select public.orie_set_conference_auto_publish(false)$q$) = 'OK');
select tests.superuser();
select tests.check('auto: the archived conference is hidden from students',
  (select not published from public.conferences where name = 'AUTOSOCCON Annual Conference'));
select tests.anon();
select tests.check('auto: with automation off a complete conference waits for review',
  tests.val(format($q$select coalesce(public.orie_ingest_scheduled_discovery('00000000-0000-4000-8000-0000000000c2', %L, jsonb_build_object(
    'source_url', 'https://calendar.example.org/events', 'extraction_method', 'html_rules', 'content_hash', repeat('d', 64),
    'fields', jsonb_build_object('name', 'Second Autosoc Congress', 'start_date', (current_date + 120)::text, 'end_date', (current_date + 121)::text),
    'evidence', jsonb_build_object('name', jsonb_build_object('snippet', 'Second Autosoc Congress'), 'start_date', jsonb_build_object('snippet', 'x'), 'end_date', jsonb_build_object('snippet', 'x'))
  )) ->> 'auto_published', 'no')$q$, (select scan_id from auto_scan))) = 'no');
select tests.superuser();
update public.orie_conference_settings set auto_publish = true, updated_by = null where id;

-- Migration 052: India only. The same calendar marked as outside India is never published automatically.
select tests.superuser();
update public.orie_conference_sources set country = 'Spain' where id = '00000000-0000-4000-8000-0000000000c1';
select tests.check('auto: a calendar outside India is never published automatically (India only)',
  public.orie__conference_autopublish((select id from public.orie_conferences limit 1), '00000000-0000-4000-8000-0000000000c1') = false);
update public.orie_conference_sources set country = 'India' where id = '00000000-0000-4000-8000-0000000000c1';
