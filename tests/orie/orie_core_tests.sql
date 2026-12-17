-- REAL PostgreSQL tests for ORIE migration 007 (research core, ORIE-RVP-001, gates).
-- Runs AFTER the existing suites on the same database (the realistic upgrade path: 001-006 in use with data,
-- then ORIE applied). Project c1 then has every stage approved and two legacy note-only "verified"
-- references: Example A (DOI 10.1016/j.ophtha.2020.01.001, PMID 12345678) and Second B (PMID 23456789).
-- The metadata used below is FICTIONAL test data shaped like the providers' records.

select tests.superuser();
update tests.state set v = 'orie core' where k = 'suite';

-- ---------- helpers ----------
-- The ten checks, all passing, with overrides.
create or replace function tests.rvp(p_over jsonb default '{}'::jsonb) returns jsonb language sql immutable as $$
  select '{"title":{"status":"match"},"authors":{"status":"match"},"journal":{"status":"match"},"year":{"status":"match"},
           "doi":{"status":"match"},"pmid":{"status":"match"},"volume_issue":{"status":"match"},"pages":{"status":"match"},
           "retraction":{"status":"clear"},"correction":{"status":"clear"}}'::jsonb || p_over
$$;
create or replace function tests.md(p_title text, p_doi text, p_pmid text, p_family text default 'Example', p_year int default 2020,
                                    p_journal text default 'Ophthalmology') returns jsonb language sql immutable as $$
  select jsonb_strip_nulls(jsonb_build_object('title', p_title, 'doi', p_doi, 'pmid', p_pmid, 'journal', p_journal, 'year', p_year,
    'authors', jsonb_build_array(jsonb_build_object('family', p_family, 'given', 'A')), 'volume', '127', 'issue', '5', 'pages', '601-609'))
$$;
-- Fingerprint of a (fictional) raw provider response, as the Edge Function sends it.
create or replace function tests.rh(p text) returns text language sql immutable as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;
create or replace function tests.pubid(p_doi text) returns uuid language sql volatile as $$
  select id from public.orie_publications where doi = p_doi
$$;
create or replace function tests.ref(p_citation text) returns uuid language sql volatile as $$
  select id from public.orie_references where original_citation = p_citation order by created_at desc limit 1
$$;
create or replace function tests.rec(p_provider text, p_record text) returns uuid language sql volatile as $$
  select id from public.orie_source_records where provider = p_provider and provider_record_id = p_record order by created_at desc limit 1
$$;
create or replace function tests.last_attempt(p_ref uuid) returns uuid language sql volatile as $$
  select id from public.orie_verification_attempts where reference_id = p_ref order by attempt_no desc limit 1
$$;
-- A properly documented publisher-record check (ORIE-RVP-001 step 6).
create or replace function tests.pubev() returns jsonb language sql immutable as $$
  select '{"checked": true, "url": "https://journal.example.org/article/12345",
           "notes": "Publisher landing page shows the same title, authors, volume and pages; no notices"}'::jsonb
$$;
create or replace function tests.attempt(p_ref uuid, p_pub uuid, p_recs uuid[], p_checks jsonb, p_screened boolean default true,
                                         p_notices jsonb default '[]'::jsonb, p_publisher jsonb default tests.pubev()) returns text language plpgsql as $$
begin
  return tests.try(format('select public.orie_record_attempt(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    p_ref, p_pub, p_recs, '{}'::jsonb, p_checks, '{"doi_resolved": true}'::jsonb, p_publisher, p_screened, p_notices, '[]'::jsonb));
end $$;
create or replace function tests.proposed(p_ref uuid) returns text language sql volatile as $$
  select proposed_outcome from public.orie_verification_attempts where id = tests.last_attempt(p_ref)
$$;
create or replace function tests.eligible_refs() returns text language sql volatile as $$
  select coalesce(string_agg(coalesce(doi, 'PMID ' || pmid), ',' order by citation), '') from public.orie_eligible_project_references(tests.project())
$$;
create or replace function tests.pubx(p_title text) returns uuid language sql volatile as $$
  select id from public.production_publications where title = p_title
$$;
create or replace function tests.approve_x(p_title text) returns text language plpgsql as $$
begin
  if (select status from public.production_publications where title = p_title) = 'draft' then
    perform public.prod_pub_set_status(tests.pubx(p_title), 'ready_for_approval');
  end if;
  return tests.try(format('select public.prod_pub_set_status(%L, %L, %L, true)', tests.pubx(p_title), 'approved', 'Read the whole package'));
end $$;
create or replace function tests.errmsg(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'OK'; exception when others then return sqlerrm; end $$;
grant execute on all functions in schema tests to anon, authenticated;

-- =====================================================================
-- [Catalogue: RLS everywhere, fixed search_path, least privilege]
-- =====================================================================
select tests.check('orie: every orie_ table has RLS enabled (and not forced)',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'orie\_%' and (not c.relrowsecurity or c.relforcerowsecurity)) = 0
  and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'orie\_%') >= 18);
select tests.check('orie: every orie_ function has a fixed empty search_path',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'orie\_%' and not coalesce(p.proconfig @> array['search_path=""'], false)) = 0);
select tests.check('orie: anon has no privilege on any orie_ table',
  (select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_name like 'orie\_%') = 0);
select tests.check('orie: anon can execute only the five HMAC tick-bound scheduler RPCs',
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'orie\_%'
      and has_function_privilege('anon', p.oid, 'execute')
      and p.proname not in ('orie_claim_scheduler_tick','orie_scheduled_due_sources','orie_start_scheduled_scan',
                            'orie_ingest_scheduled_discovery','orie_finish_scheduled_scan',
                            'orie_journal_scan_due','orie_ingest_journal_items','orie_compass_due','orie_compass_store'))
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('orie_claim_scheduler_tick','orie_scheduled_due_sources',
      'orie_start_scheduled_scan','orie_ingest_scheduled_discovery','orie_finish_scheduled_scan')
      and has_function_privilege('anon', p.oid, 'execute')) = 5);
select tests.check('orie: internal helpers and trigger functions are not callable by signed-in users',
  not has_function_privilege('authenticated', 'public.orie_ref_status_internal(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.orie_ref_eligible_internal(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.orie_refresh_publication(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.orie_pub_reference_gate()', 'execute')
  and not has_function_privilege('authenticated', 'public.orie_pub_reference_audit(uuid,text,text)', 'execute'));
select tests.check('orie: no update or delete privilege on the evidence-of-verification tables',
  not has_table_privilege('authenticated', 'public.orie_verification_attempts', 'update')
  and not has_table_privilege('authenticated', 'public.orie_verification_decisions', 'insert')
  and not has_table_privilege('authenticated', 'public.orie_verification_decisions', 'delete')
  and not has_table_privilege('authenticated', 'public.orie_source_records', 'insert')
  and not has_table_privilege('authenticated', 'public.orie_publications', 'update')
  and not has_table_privilege('authenticated', 'public.orie_integrity_notices', 'insert'));
select tests.check('orie: Europe PMC is a discovery source only, not an approved verification authority',
  (select approved_for_verification from public.orie_providers where code = 'europepmc') = false
  and (select count(*) from public.orie_providers where approved_for_verification) = 4);

-- =====================================================================
-- [Anonymous visitors and students]
-- =====================================================================
select tests.anon();
select tests.check('orie: a visitor reads nothing (no privilege)',
  tests.count('select 1 from public.orie_publications') = -1 and tests.count('select 1 from public.orie_references') = -1
  and tests.count('select 1 from public.orie_providers') = -1);
select tests.check('orie: a visitor cannot call any ORIE function',
  tests.try($q$select public.orie_submit_reference('Anon A. Paper. J. 2020.')$q$) = '42501'
  and tests.try($q$select public.orie_eligible_project_references(tests.project())$q$) = '42501');
select tests.login(tests.id('b1'));
select tests.check('orie: a student sees no ORIE rows',
  tests.count('select 1 from public.orie_providers') = 0 and tests.count('select 1 from public.orie_publications') = 0);
select tests.check('orie: a student is refused by every ORIE RPC (before any work is done)',
  tests.try($q$select public.orie_submit_reference('Student S. Paper. J. 2020.')$q$) = '42501'
  and tests.try($q$select public.orie_ingest_record('crossref', '10.1/x', 'https://api.crossref.org/works/10.1/x', now(), '{}', tests.rh('response 1'), 1001)$q$) = '42501'
  and tests.try($q$select public.orie_record_provider_status('pubmed', true)$q$) = '42501'
  and tests.try($q$select public.orie_cached_search(repeat('a', 64))$q$) = '42501'
  and tests.try($q$select public.orie_eligible_project_references(tests.project())$q$) = '42501'
  and tests.try($q$select public.orie_reference_status(gen_random_uuid())$q$) = '42501');
select tests.check('orie: a student cannot write evidence or workspace tables directly',
  tests.try($q$insert into public.orie_topics(subspecialty, name) values ('glaucoma', 'Student topic')$q$) = '42501'
  and tests.try($q$insert into public.orie_research_projects(title) values ('Student project')$q$) = '42501');

-- =====================================================================
-- [Literature: provenance, deduplication, conflicts]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('literature: a Crossref record is stored with its provider, record id, URL and retrieval time',
  tests.try($q$select public.orie_ingest_record('crossref', '10.1016/j.ophtha.2020.01.001', 'https://api.crossref.org/works/10.1016/j.ophtha.2020.01.001',
     now() - interval '1 minute', tests.md('Glaucoma trial of a new drop', '10.1016/j.ophtha.2020.01.001', null), tests.rh('response 2'), 1002)$q$) = 'OK'
  and tests.val($q$select provider || '|' || provider_record_id || '|' || (retrieved_at < now())::text from public.orie_source_records where provider = 'crossref'$q$)
      = 'crossref|10.1016/j.ophtha.2020.01.001|true');
select tests.check('literature: the PubMed record of the same DOI joins the same publication (DOI match), PMID filled in',
  tests.try($q$select public.orie_ingest_record('pubmed', '12345678', 'https://pubmed.ncbi.nlm.nih.gov/12345678/', now(),
     tests.md('Glaucoma trial of a new drop.', '10.1016/j.ophtha.2020.01.001', '12345678'), tests.rh('response 3'), 1003)$q$) = 'OK'
  and tests.count('select 1 from public.orie_publications') = 1
  and tests.val($q$select pmid from public.orie_publications$q$) = '12345678'
  and tests.count($q$select 1 from public.orie_publication_records where matched_by = 'doi'$q$) = 1);
select tests.check('literature: titles that differ only in punctuation agree (no conflict) and the agreed title is kept',
  tests.val($q$select conflicts::text from public.orie_publications$q$) = '{}'
  and tests.val($q$select title from public.orie_publications$q$) like 'Glaucoma trial of a new drop%');
select tests.check('literature: re-ingesting an identical record stores nothing new',
  tests.try($q$select public.orie_ingest_record('pubmed', '12345678', 'https://pubmed.ncbi.nlm.nih.gov/12345678/', now(),
     tests.md('Glaucoma trial of a new drop.', '10.1016/j.ophtha.2020.01.001', '12345678'), tests.rh('response 4'), 1004)$q$) = 'OK'
  and tests.count($q$select 1 from public.orie_source_records where provider = 'pubmed'$q$) = 1);
select tests.check('literature: a Europe PMC record with a different journal name is kept, and the disagreement is listed (not merged)',
  tests.try($q$select public.orie_ingest_record('europepmc', 'MED:12345678', 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:12345678', now(),
     tests.md('Glaucoma trial of a new drop', '10.1016/j.ophtha.2020.01.001', '12345678', 'Example', 2020, 'Ophthalmol'), tests.rh('response 5'), 1005)$q$) = 'OK'
  and tests.count('select 1 from public.orie_publications') = 1
  and tests.val($q$select jsonb_array_length(conflicts -> 'journal')::text from public.orie_publications$q$) = '3'
  and tests.val($q$select coalesce(journal, 'none') from public.orie_publications$q$) = 'none');
select tests.check('literature: same title, author and year but a different DOI is NOT merged',
  tests.try($q$select public.orie_ingest_record('crossref', '10.1016/j.ophtha.2020.99.999', 'https://api.crossref.org/works/10.1016/j.ophtha.2020.99.999', now(),
     tests.md('Glaucoma trial of a new drop', '10.1016/j.ophtha.2020.99.999', null), tests.rh('response 6'), 1006)$q$) = 'OK'
  and tests.count('select 1 from public.orie_publications') = 2);
select tests.check('literature: a record without identifiers joins by exact normalised title + first author + year',
  tests.try($q$select public.orie_ingest_record('crossref', 'no-id-1', 'https://api.crossref.org/works?query=x', now(),
     tests.md('Tonometry comparison study', null, null, 'Second', 2019, 'Eye'), tests.rh('response 7'), 1007)$q$) = 'OK'
  and tests.try($q$select public.orie_ingest_record('pubmed', '23456789', 'https://pubmed.ncbi.nlm.nih.gov/23456789/', now(),
     tests.md('Tonometry comparison study.', null, '23456789', 'Second', 2019, 'Eye'), tests.rh('response 8'), 1008)$q$) = 'OK'
  and tests.count($q$select 1 from public.orie_publication_records where matched_by = 'title_author_year'$q$) = 1
  and tests.count('select 1 from public.orie_publications') = 3);
select tests.check('literature: a record from a host that is not the provider''s is refused',
  tests.try($q$select public.orie_ingest_record('pubmed', '1', 'https://evil.example.org/1', now(), '{}', tests.rh('response 9'), 1009)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('crossref', '1', 'http://api.crossref.org/works/1', now(), '{}', tests.rh('response 10'), 1010)$q$) = '22023');
select tests.check('literature: malformed identifiers and future retrieval times are refused',
  tests.try($q$select public.orie_ingest_record('crossref', 'x', 'https://api.crossref.org/works/x', now(), '{"doi": "not-a-doi"}', tests.rh('response 11'), 1011)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('pubmed', 'x', 'https://pubmed.ncbi.nlm.nih.gov/x', now(), '{"pmid": "12a"}', tests.rh('response 12'), 1012)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('pubmed', 'x', 'https://pubmed.ncbi.nlm.nih.gov/x', now() + interval '1 day', '{}', tests.rh('response 13'), 1013)$q$) = '22023');
select tests.check('literature: the raw response fingerprint and size are stored with the record, separately from the metadata fingerprint',
  tests.val($q$select (response_sha256 = tests.rh('response 2'))::text || '|' || response_bytes || '|' ||
                      (metadata_sha256 = encode(sha256(convert_to(metadata::text, 'UTF8')), 'hex'))::text || '|' || (response_sha256 <> metadata_sha256)::text
                 from public.orie_source_records where provider = 'crossref' and provider_record_id = '10.1016/j.ophtha.2020.01.001'$q$) = 'true|1002|true|true');
select tests.check('literature: a record without a valid raw response fingerprint or size is refused',
  tests.try($q$select public.orie_ingest_record('crossref', 'fp-1', 'https://api.crossref.org/works/fp-1', now(), '{}', null, 100)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('crossref', 'fp-1', 'https://api.crossref.org/works/fp-1', now(), '{}', 'ABC', 100)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('crossref', 'fp-1', 'https://api.crossref.org/works/fp-1', now(), '{}', upper(tests.rh('x')), 100)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('crossref', 'fp-1', 'https://api.crossref.org/works/fp-1', now(), '{}', tests.rh('x'), 0)$q$) = '22023'
  and tests.try($q$select public.orie_ingest_record('crossref', 'fp-1', 'https://api.crossref.org/works/fp-1', now(), '{}', tests.rh('x'), null)$q$) = '22023'
  and tests.count($q$select 1 from public.orie_source_records where provider_record_id = 'fp-1'$q$) = 0);
select tests.check('literature: identical metadata from a later, different response is not stored twice; the first response''s fingerprint is kept',
  tests.val($q$select response_sha256 = tests.rh('response 3') from public.orie_source_records where provider = 'pubmed' and provider_record_id = '12345678'$q$) = 'true'
  and tests.count($q$select 1 from public.orie_source_records where provider = 'pubmed' and provider_record_id = '12345678'$q$) = 1);
select tests.check('literature: stored provider records cannot be changed or deleted, even by an administrator',
  tests.affected($q$update public.orie_source_records set metadata = '{}' $q$) = -1
  and tests.affected($q$delete from public.orie_source_records$q$) = -1);
select tests.superuser();
select tests.check('literature: ... nor by the database owner (immutability trigger)',
  tests.try($q$update public.orie_source_records set metadata = '{}'$q$) = '42501');
select tests.login(tests.id('a1'));
select tests.check('literature: search results are cached; only complete searches are reused',
  tests.try($q$select public.orie_record_search('{"kind":"topic","q":"glaucoma"}', repeat('a', 64), array['pubmed','crossref'], 'complete', '{}', array[tests.pubid('10.1016/j.ophtha.2020.01.001')])$q$) = 'OK'
  and tests.try($q$select public.orie_record_search('{"kind":"topic","q":"cornea"}', repeat('b', 64), array['pubmed'], 'partial', '{"pubmed":{"error":"timeout"}}', '{}')$q$) = 'OK'
  and tests.val($q$select public.orie_cached_search(repeat('a', 64)) ->> 'status'$q$) = 'complete'
  and tests.val($q$select coalesce(public.orie_cached_search(repeat('b', 64))::text, 'none')$q$) = 'none'
  and tests.try($q$select public.orie_record_search('{}', 'short', array['pubmed'], 'complete', '{}', '{}')$q$) <> 'OK'
  and tests.try($q$select public.orie_record_search('{}', repeat('c', 64), array['google'], 'complete', '{}', '{}')$q$) = '22023');
select tests.check('literature: provider status is recorded (failures counted, reset on success)',
  tests.try($q$select public.orie_record_provider_status('crossref', false, 'HTTP 429 rate limited')$q$) = 'OK'
  and tests.try($q$select public.orie_record_provider_status('crossref', false, 'timeout')$q$) = 'OK'
  and tests.val($q$select consecutive_failures || ':' || last_error from public.orie_providers where code = 'crossref'$q$) = '2:timeout'
  and tests.try($q$select public.orie_record_provider_status('crossref', true)$q$) = 'OK'
  and tests.val($q$select consecutive_failures::text from public.orie_providers where code = 'crossref'$q$) = '0');

-- =====================================================================
-- [ORIE-RVP-001: verification attempts and human decisions]
-- =====================================================================
select tests.check('rvp: a reference is submitted with its original citation (audited)',
  tests.try($q$select public.orie_submit_reference('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')$q$) = 'OK'
  and tests.count($q$select 1 from public.ocued_audit_log where action = 'orie_reference_submitted'$q$) = 1);
select tests.check('rvp: an attempt with a check missing, an unknown status or an undocumented "unavailable" is refused',
  tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp() - 'pages') = '22023'
  and tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp('{"pages":{"status":"probably"}}')) = '22023'
  and tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp('{"pages":{"status":"unavailable"}}')) = '22023');
select tests.check('rvp: Europe PMC records are not accepted as verification evidence',
  tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('europepmc', 'MED:12345678')], tests.rvp()) = '22023');
select tests.check('rvp: a matched publication needs one of its own authoritative records',
  tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.99.999')], tests.rvp()) = '22023');
select tests.check('rvp: all ten checks pass and integrity screened → proposed VERIFIED, but NOT verified until a person decides',
  tests.attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001'), tests.rec('pubmed', '12345678')], tests.rvp()) = 'OK'
  and tests.proposed(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')) = 'VERIFIED'
  and tests.val($q$select coalesce(current_outcome, 'none') from public.orie_references where original_citation like 'Example A%'$q$) = 'none'
  and tests.count('select 1 from public.orie_verification_decisions') = 0
  and tests.val($q$select array_length(matched_fields, 1)::text from public.orie_verification_attempts$q$) = '10');
select tests.check('rvp: without integrity screening the best possible outcome is PARTIALLY VERIFIED',
  (select public.orie_rvp_outcome(tests.rvp(), true, false)) = 'PARTIALLY VERIFIED');
select tests.check('rvp: author mismatch → UNVERIFIED; journal mismatch → UNVERIFIED; DOI or PMID mismatch → UNVERIFIED',
  (select public.orie_rvp_outcome(tests.rvp('{"authors":{"status":"mismatch"}}'), true, true)) = 'UNVERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"journal":{"status":"mismatch"}}'), true, true)) = 'UNVERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"doi":{"status":"mismatch"}}'), true, true)) = 'UNVERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"pmid":{"status":"mismatch"}}'), true, true)) = 'UNVERIFIED');
select tests.check('rvp: no title match or no publication found → UNVERIFIED (possible fabricated reference)',
  (select public.orie_rvp_outcome(tests.rvp('{"title":{"status":"mismatch"}}'), true, true)) = 'UNVERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"title":{"status":"unavailable","note":"no record found"}}'), true, true)) = 'UNVERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp(), false, true)) = 'UNVERIFIED');
select tests.check('rvp: a publication-year discrepancy → PARTIALLY VERIFIED (genuine article, detail unconfirmed)',
  (select public.orie_rvp_outcome(tests.rvp('{"year":{"status":"mismatch"}}'), true, true)) = 'PARTIALLY VERIFIED');
select tests.check('rvp: volume / issue or page discrepancies → PARTIALLY VERIFIED',
  (select public.orie_rvp_outcome(tests.rvp('{"volume_issue":{"status":"mismatch"}}'), true, true)) = 'PARTIALLY VERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"pages":{"status":"mismatch"}}'), true, true)) = 'PARTIALLY VERIFIED');
select tests.check('rvp: missing metadata (documented as unavailable) → PARTIALLY VERIFIED',
  (select public.orie_rvp_outcome(tests.rvp('{"pages":{"status":"unavailable","note":"not in any record"}}'), true, true)) = 'PARTIALLY VERIFIED');
select tests.check('rvp: a publication with neither DOI nor PMID can be VERIFIED only when both are documented as not applicable',
  (select public.orie_rvp_outcome(tests.rvp('{"doi":{"status":"not_applicable","note":"1985 article, no DOI"},"pmid":{"status":"not_applicable","note":"journal not indexed"}}'), true, true)) = 'VERIFIED'
  and (select public.orie_rvp_outcome(tests.rvp('{"doi":{"status":"not_applicable","note":"no DOI"},"pmid":{"status":"unavailable","note":"lookup failed"}}'), true, true)) = 'PARTIALLY VERIFIED');
select tests.check('rvp: retraction notice, correction notice and expression of concern → RETRACTED OR CORRECTED',
  (select public.orie_rvp_outcome(tests.rvp('{"retraction":{"status":"notice"}}'), true, true)) = 'RETRACTED OR CORRECTED'
  and (select public.orie_rvp_outcome(tests.rvp('{"correction":{"status":"notice"}}'), true, true)) = 'RETRACTED OR CORRECTED');

select tests.check('rvp: VERIFIED without the reviewer''s attestation is refused',
  tests.try($q$select public.orie_decide(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.last_attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref and PubMed records', false)$q$) = '22023');
select tests.check('rvp: a decision needs a note of at least 10 characters',
  tests.try($q$select public.orie_decide(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.last_attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'ok', true)$q$) = '22023');
select tests.check('rvp: a person records VERIFIED with attestation; reviewer, protocol and audit are stored',
  tests.try($q$select public.orie_decide(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'),
     tests.last_attempt(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref and PubMed records field by field', true, true)$q$) = 'OK'
  and tests.val($q$select outcome || '|' || (reviewer = tests.id('a1'))::text || '|' || protocol_version from public.orie_verification_decisions$q$) = 'VERIFIED|true|ORIE-RVP-001 v1.0'
  and tests.count($q$select 1 from public.ocued_audit_log where action = 'orie_decision'$q$) = 1
  and tests.val($q$select current_outcome from public.orie_references where original_citation like 'Example A%'$q$) = 'VERIFIED');
select tests.check('rvp: decisions and attempts are immutable (no update, no delete, even for the owner)',
  tests.affected('update public.orie_verification_decisions set outcome = ''UNVERIFIED''') = -1
  and tests.affected('delete from public.orie_verification_attempts') = -1);
select tests.superuser();
select tests.check('rvp: ... the database owner cannot rewrite the history either',
  tests.try('update public.orie_verification_decisions set notes = ''rewritten history''') = '42501'
  and tests.try('delete from public.orie_verification_decisions') = '42501');
select tests.login(tests.id('a1'));

-- A second reference: an AI-suggested citation with a wrong year and a page discrepancy.
select public.orie_submit_reference('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789', 'ai_generated');
select tests.check('rvp: an AI-generated reference is flagged and never gets an outcome by itself',
  tests.val($q$select ai_generated::text || ':' || coalesce(current_outcome, 'none') from public.orie_references where origin = 'ai_generated'$q$) = 'true:none');
select tests.attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789'),
  (select publication_id from public.orie_publication_records where source_record_id = tests.rec('pubmed', '23456789')),
  array[tests.rec('pubmed', '23456789')],
  tests.rvp('{"year":{"status":"mismatch","submitted":"2018","authoritative":"2019"},"pages":{"status":"mismatch"},"doi":{"status":"not_applicable","note":"no DOI in any record"}}'));
select tests.check('rvp: year and page discrepancies give PARTIALLY VERIFIED, listing the mismatched fields',
  tests.proposed(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789')) = 'PARTIALLY VERIFIED'
  and tests.val($q$select array_to_string(mismatched_fields, ',') from public.orie_verification_attempts where id = tests.last_attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789'))$q$) = 'year,pages');
select tests.check('rvp: the reviewer cannot raise PARTIALLY VERIFIED to VERIFIED',
  tests.try($q$select public.orie_decide(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789'),
     tests.last_attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789')), 'VERIFIED', 'I am sure it is right', true)$q$) = '22023');
select tests.check('rvp: the reviewer may lower an outcome (PARTIALLY VERIFIED → UNVERIFIED)',
  tests.try($q$select public.orie_decide(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789'),
     tests.last_attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789')), 'UNVERIFIED', 'Year and pages wrong: treat as unverified', false)$q$) = 'OK');
-- The corrected citation, verified properly.
select public.orie_submit_reference('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789');
select tests.attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
  (select publication_id from public.orie_publication_records where source_record_id = tests.rec('pubmed', '23456789')),
  array[tests.rec('pubmed', '23456789')], tests.rvp('{"doi":{"status":"not_applicable","note":"no DOI in any record"}}'));
select tests.check('rvp: a decision must be on the latest attempt',
  tests.attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
    (select publication_id from public.orie_publication_records where source_record_id = tests.rec('pubmed', '23456789')),
    array[tests.rec('pubmed', '23456789')], tests.rvp('{"doi":{"status":"not_applicable","note":"no DOI in any record"}}')) = 'OK'
  and tests.try($q$select public.orie_decide(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
     (select id from public.orie_verification_attempts where reference_id = tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789') and attempt_no = 1),
     'VERIFIED', 'Checked against PubMed', true)$q$) = '22023'
  and tests.try($q$select public.orie_decide(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
     tests.last_attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789')), 'VERIFIED', 'Checked against the PubMed record', true, true)$q$) = 'OK');

-- A third, retracted publication.
select public.orie_ingest_record('crossref', '10.1000/retracted.1', 'https://api.crossref.org/works/10.1000/retracted.1', now(),
  tests.md('A retracted cataract study', '10.1000/retracted.1', null, 'Third', 2017, 'J Cataract'), tests.rh('response 14'), 1014);
select public.orie_submit_reference('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1');
select tests.check('rvp: a retraction must be reported in the retraction check',
  tests.attempt(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1'), tests.pubid('10.1000/retracted.1'),
     array[tests.rec('crossref', '10.1000/retracted.1')], tests.rvp('{"pmid":{"status":"not_applicable","note":"not in PubMed"}}'), true,
     '[{"type":"retraction","url":"https://doi.org/10.1000/retraction.notice","date":"2021-03-01","details":"Retraction notice","source":"crossref"}]') = '22023');
select tests.check('rvp: a retraction notice → RETRACTED OR CORRECTED; the notice URL, date and details are kept',
  tests.attempt(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1'), tests.pubid('10.1000/retracted.1'),
     array[tests.rec('crossref', '10.1000/retracted.1')], tests.rvp('{"pmid":{"status":"not_applicable","note":"not in PubMed"},"retraction":{"status":"notice"}}'), true,
     '[{"type":"retraction","url":"https://doi.org/10.1000/retraction.notice","doi":"10.1000/retraction.notice","date":"2021-03-01","details":"Retraction notice: data fabrication","source":"crossref"}]') = 'OK'
  and tests.proposed(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1')) = 'RETRACTED OR CORRECTED'
  and tests.val($q$select notice_type || '|' || notice_url || '|' || notice_date || '|' || details from public.orie_integrity_notices$q$)
      = 'retraction|https://doi.org/10.1000/retraction.notice|2021-03-01|Retraction notice: data fabrication');
select tests.check('rvp: with a notice found, only RETRACTED OR CORRECTED can be recorded',
  tests.try($q$select public.orie_decide(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1'),
     tests.last_attempt(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1')), 'UNVERIFIED', 'Ignore the notice please', false)$q$) = '22023'
  and tests.try($q$select public.orie_decide(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1'),
     tests.last_attempt(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1')), 'RETRACTED OR CORRECTED', 'Crossref retraction notice confirmed', false)$q$) = 'OK');
select tests.check('rvp: a later attempt cannot hide a recorded notice',
  tests.attempt(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1'), tests.pubid('10.1000/retracted.1'),
     array[tests.rec('crossref', '10.1000/retracted.1')], tests.rvp('{"pmid":{"status":"not_applicable","note":"not in PubMed"}}')) = '22023');
select tests.check('rvp: corrections, errata and expressions of concern are stored as their own notice types',
  tests.try($q$select public.orie_record_integrity_notice(tests.pubid('10.1016/j.ophtha.2020.99.999'), 'expression_of_concern', 'https://journal.example.org/eoc', '2022-01-10', 'Editorial expression of concern')$q$) = 'OK'
  and tests.try($q$select public.orie_record_integrity_notice(tests.pubid('10.1016/j.ophtha.2020.99.999'), 'erratum', 'https://journal.example.org/erratum', '2022-02-10', 'Erratum to table 2')$q$) = 'OK'
  and tests.try($q$select public.orie_record_integrity_notice(tests.pubid('10.1016/j.ophtha.2020.99.999'), 'rumour', 'https://x.example.org', null, 'x')$q$) = '23514'
  and tests.try($q$select public.orie_record_integrity_notice(tests.pubid('10.1016/j.ophtha.2020.99.999'), 'correction', 'http://insecure.example.org', null, 'x')$q$) = '22023');

-- ---------- ORIE-RVP-001 step 6: the publisher-record check is enforced by the database ----------
select public.orie_submit_reference('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001');
select tests.check('publisher: a claimed check without an address, with an http address, or with an IP / malformed host is refused',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "http://journal.example.org/a/1", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://192.168.0.1/a/1", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://user@journal.example.org/a", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a b", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.count($q$select 1 from public.orie_verification_attempts where reference_id = tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')$q$) = 0);
select tests.check('publisher: a claimed check without meaningful notes (missing, too short, one word) is refused',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a/1"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a/1", "notes": "ok, same"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a/1", "notes": "Confirmedconfirmedconfirmed"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a/1", "notes": "                         "}') = '22023');
select tests.check('publisher: "checked" must be the boolean true; unknown fields and an address without a check are refused',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": "true", "url": "https://journal.example.org/a/1", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": 1, "url": "https://journal.example.org/a/1", "notes": "Publisher page shows the same title and authors"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/a/1", "notes": "Publisher page shows the same title and authors", "verified": true}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": false, "url": "https://journal.example.org/a/1"}') = '22023'
  and tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '"checked"') = '22023');
select tests.check('publisher: without publisher evidence all ten checks passing give PARTIALLY VERIFIED at most (stored as not checked)',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{}') = 'OK'
  and tests.proposed(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) = 'PARTIALLY VERIFIED'
  and tests.val($q$select publisher::text from public.orie_verification_attempts where id = tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'))$q$) = '{"checked": false}');
select tests.check('publisher: VERIFIED is refused on an attempt without publisher evidence, even with attestation and the flag',
  tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record field by field', true, true)$q$) = '22023'
  and tests.errmsg($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record field by field', true, true)$q$)
      like '%evidence supports PARTIALLY VERIFIED at most%');
select tests.check('publisher: PARTIALLY VERIFIED and UNVERIFIED remain possible when publisher evidence is unavailable',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": false, "notes": "Publisher site was unreachable during the check"}') = 'OK'
  and tests.val($q$select publisher ->> 'notes' from public.orie_verification_attempts where id = tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'))$q$) = 'Publisher site was unreachable during the check'
  and tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'UNVERIFIED', 'Publisher record unavailable, not confirmed', false)$q$) = 'OK');
-- (separate statements: two decisions in one transaction would share the same decided_at)
select tests.check('publisher: (setup) another attempt without publisher evidence', tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": false}') = 'OK');
select tests.check('publisher: ... and PARTIALLY VERIFIED is recorded on it, which is not eligible',
  true
  and tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'PARTIALLY VERIFIED', 'Crossref matches; publisher page not reachable', false, false)$q$) = 'OK'
  and tests.val($q$select (public.orie_reference_status(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'eligible') || '|' || (public.orie_reference_status(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'reason')$q$) = 'false|outcome is PARTIALLY VERIFIED');
select tests.check('publisher: a properly documented check → proposed VERIFIED; stored address, notes and server time',
  tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{"checked": true, "url": "https://journal.example.org/article/12345", "notes": "  Publisher landing page shows the same title, authors and pages  ", "checked_at": "1999-01-01T00:00:00Z"}') = 'OK'
  and tests.proposed(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) = 'VERIFIED'
  and tests.val($q$select (publisher ->> 'checked') || '|' || (publisher ->> 'url') || '|' || (publisher ->> 'notes') || '|' || ((publisher ->> 'checked_at')::timestamptz > now() - interval '1 minute')::text
                  from public.orie_verification_attempts where id = tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'))$q$)
      = 'true|https://journal.example.org/article/12345|Publisher landing page shows the same title, authors and pages|true');
select tests.check('publisher: on that attempt, VERIFIED still needs the reviewer''s publisher confirmation (flag false or omitted is refused)',
  tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record and publisher page', true, false)$q$) = '22023'
  and tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record and publisher page', true)$q$) = '22023'
  and tests.errmsg($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record and publisher page', true)$q$)
      like '%checked the publisher%');
select tests.check('publisher: with attestation and the publisher confirmation, VERIFIED is recorded and the reference is eligible',
  tests.try($q$select public.orie_decide(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'Compared Crossref record and the publisher page', true, true)$q$) = 'OK'
  and tests.val($q$select (public.orie_reference_status(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'eligible') || '|' || (public.orie_reference_status(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'publisher_checked')$q$) = 'true|true'
  and tests.val($q$select publisher_checked::text from public.orie_verification_decisions where reference_id = tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001') order by decided_at desc limit 1$q$) = 'true');
select tests.superuser();
select tests.check('publisher: even the database owner cannot store VERIFIED without the publisher flag, nor a VERIFIED proposal without evidence',
  tests.try($q$insert into public.orie_verification_decisions(reference_id, attempt_id, outcome, proposed_outcome, protocol_version, reviewer, notes, attested, publisher_checked)
              select tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'VERIFIED', 'ORIE-RVP-001 v1.0', tests.id('a1'), 'forged decision row', true, false$q$) = '23514'
  and tests.try($q$insert into public.orie_verification_attempts(reference_id, attempt_no, protocol_version, checks, proposed_outcome, created_by, publisher)
              select tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), 99, 'ORIE-RVP-001 v1.0', tests.rvp(), 'VERIFIED', tests.id('a1'), '{"checked": true, "url": "https://journal.example.org/a"}'$q$) = '23514');
-- A forged decision that passes the table constraints but sits on an attempt without publisher evidence:
-- the eligibility function itself refuses it (a direct RPC or a table write cannot bypass it).
select tests.login(tests.id('a1'));
select tests.check('publisher: (setup) a new attempt without publisher evidence is recorded by the admin', tests.attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.pubid('10.1016/j.ophtha.2020.01.001'), array[tests.rec('crossref', '10.1016/j.ophtha.2020.01.001')], tests.rvp(), true, '[]', '{}') = 'OK');
select tests.superuser();
select tests.check('publisher: eligibility requires the attempt''s publisher evidence, not only the decision''s flag',
  tests.try($q$insert into public.orie_verification_decisions(reference_id, attempt_id, outcome, proposed_outcome, protocol_version, reviewer, notes, attested, publisher_checked)
              select tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001'), tests.last_attempt(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')), 'VERIFIED', 'VERIFIED', 'ORIE-RVP-001 v1.0', tests.id('a1'), 'forged decision row', true, true$q$) = 'OK'
  and tests.val($q$select (public.orie_ref_status_internal(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'eligible') || '|' || (public.orie_ref_status_internal(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')) ->> 'reason')$q$)
      = 'false|the publisher-record check is missing or incomplete'
  and not public.orie_ref_eligible_internal(tests.ref('Example A. Glaucoma trial of a new drop (publisher check test). Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001')));
select tests.check('publisher: the validator accepts only a complete check',
  public.orie_publisher_evidence_problem(tests.pubev()) is null
  and public.orie_publisher_evidence_problem(null) is not null
  and public.orie_publisher_evidence_problem('{"checked": false}') is not null
  and public.orie_publisher_evidence_problem('{"checked": true, "url": "https://doi.org/10.1016/j.ophtha.2020.01.001", "notes": "Resolved to the publisher page with matching details"}') is null
  and public.orie_publisher_evidence_problem('{"checked": true, "url": "https://localhost/a", "notes": "Resolved to the publisher page with matching details"}') is not null);
select tests.login(tests.id('a1'));

-- =====================================================================
-- [Eligibility: thesis AI receives only ORIE-verified, linked, current references]
-- =====================================================================
select tests.check('thesis: legacy note-only "verified" project references are NOT eligible (nothing linked yet)',
  tests.count($q$select 1 from public.production_references where project_id = tests.project() and verification_status = 'verified'$q$) >= 2
  and tests.eligible_refs() = '');
select tests.check('thesis: linking needs matching identifiers',
  tests.try($q$select public.orie_link_project_reference((select id from public.production_references where pmid = '23456789'),
     tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'))$q$) = '22023');
select tests.check('thesis: an explicitly linked ORIE VERIFIED reference is eligible',
  tests.try($q$select public.orie_link_project_reference((select id from public.production_references where doi = '10.1016/j.ophtha.2020.01.001'),
     tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001'))$q$) = 'OK'
  and tests.eligible_refs() = '10.1016/j.ophtha.2020.01.001');
select tests.check('thesis: a reference linked to a PARTIALLY VERIFIED / UNVERIFIED decision is excluded',
  tests.try($q$select public.orie_link_project_reference((select id from public.production_references where pmid = '23456789'),
     tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789'))$q$) = 'OK'
  and tests.eligible_refs() = '10.1016/j.ophtha.2020.01.001'
  and tests.val($q$select public.orie_reference_status(tests.ref('Second B. Tonometry comparison study. Eye. 2018;33:12-19. PMID: 23456789')) ->> 'reason'$q$) = 'outcome is UNVERIFIED');
select tests.check('thesis: re-linking to the VERIFIED corrected citation makes it eligible',
  tests.try($q$select public.orie_link_project_reference((select id from public.production_references where pmid = '23456789'),
     tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'))$q$) = 'OK'
  and tests.eligible_refs() = '10.1016/j.ophtha.2020.01.001,PMID 23456789');
select tests.check('thesis: a reference with no ORIE decision is excluded',
  (select public.orie_reference_status(tests.ref('Third C. A retracted cataract study. J Cataract. 2017. doi:10.1000/retracted.1')) ->> 'eligible') = 'false');

-- =====================================================================
-- [Publication Studio gate: approval and submission need ORIE-RVP-001 VERIFIED references]
-- =====================================================================

-- A package citing the legacy-verified Unknown-free references; every 006 rule met.
insert into public.production_publications(project_id, title, journal_name, article_type, manuscript, cover_letter, checklist, requirements)
  values (tests.project(), 'ORIE-P1', 'Journal of Glaucoma', 'original_article',
    E'Introduction\nText [1].\n\nReferences\n1. Example A, et al. Glaucoma trial. Ophthalmology. 2020. doi:10.1016/j.ophtha.2020.01.001',
    'Dear Editor', (select jsonb_object_agg(k, true) from unnest(public.prod_pub_checklist_keys()) k),
    '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}');
insert into public.production_publications(project_id, title, journal_name, article_type, manuscript, cover_letter, checklist, requirements)
  values (tests.project(), 'ORIE-P2', 'Eye', 'original_article',
    E'Introduction\nText [1].\n\nReferences\n1. Second B. Tonometry comparison study. Eye. 2019. PMID: 23456789',
    'Dear Editor', (select jsonb_object_agg(k, true) from unnest(public.prod_pub_checklist_keys()) k),
    '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}');
insert into public.production_references(project_id, citation, pmid) values (tests.project(), 'Fourth D. Legacy only paper. Cornea. 2015.', '34567890');
select public.prod_verify_reference((select id from public.production_references where pmid = '34567890'), 'verified', 'Looked it up once');
insert into public.production_publications(project_id, title, journal_name, article_type, manuscript, cover_letter, checklist, requirements)
  values (tests.project(), 'ORIE-P3', 'Cornea', 'original_article',
    E'Introduction\nText [1].\n\nReferences\n1. Fourth D. Legacy only paper. Cornea. 2015. PMID: 34567890',
    'Dear Editor', (select jsonb_object_agg(k, true) from unnest(public.prod_pub_checklist_keys()) k),
    '{"confirmed": true, "instructions_url": "https://journals.example.org/authors"}');

select tests.check('publication: a legacy note-only verified reference cannot pass approval (006 alone would allow it)',
  tests.val($q$select validation ->> 'unmatched_references' from public.production_publications where title = 'ORIE-P3'$q$) = '[]'
  and tests.approve_x('ORIE-P3') = '22023'
  and tests.errmsg(format('select public.prod_pub_set_status(%L, %L, %L, true)', tests.pubx('ORIE-P3'), 'approved', 'Read it'))
      like 'ORIE-RVP-001: approval refused%not ORIE-RVP-001 VERIFIED%'
  and tests.val($q$select status from public.production_publications where title = 'ORIE-P3'$q$) = 'ready_for_approval');
select tests.check('publication: the page can read each entry''s ORIE status and the reason',
  tests.val($q$select public.orie_publication_reference_report(tests.pubx('ORIE-P3')) -> 'entries' -> 0 ->> 'reason'$q$) = 'not linked to an ORIE reference');
select tests.check('publication: a package whose references are all ORIE VERIFIED, current and linked is approved',
  tests.approve_x('ORIE-P1') = 'OK' and tests.approve_x('ORIE-P2') = 'OK');
select tests.check('publication: draft editing stays possible (no gate on draft changes)',
  tests.affected($q$update public.production_publications set manuscript = manuscript || E'\n' where title = 'ORIE-P3'$q$) = 1);

-- A retraction recorded after approval blocks the submission.
select public.orie_record_integrity_notice(tests.pubid('10.1016/j.ophtha.2020.01.001'), 'retraction', 'https://journal.example.org/retraction-1', current_date, 'Retracted by the journal');
select tests.check('publication: a reference retracted after approval blocks recording the submission',
  tests.try(format('select public.prod_pub_set_status(%L, %L, %L)', tests.pubx('ORIE-P1'), 'submitted', 'Portal ID 1')) = '22023'
  and tests.val($q$select status from public.production_publications where title = 'ORIE-P1'$q$) = 'approved');
select tests.check('thesis: the retracted reference is no longer eligible for thesis AI',
  tests.eligible_refs() = 'PMID 23456789'
  and tests.val($q$select public.orie_reference_status(tests.ref('Example A, et al. Glaucoma trial of a new drop. Ophthalmology. 2020;127(5):601-609. doi:10.1016/j.ophtha.2020.01.001')) ->> 'reason'$q$) like 'an integrity notice%'
  and tests.val($q$select current_outcome from public.orie_references where original_citation like 'Example A%'$q$) = 'RETRACTED OR CORRECTED');

-- Stale verification: the decision is older than the protocol's 180 days.
select tests.superuser();
alter table public.orie_verification_decisions disable trigger orie_immutable;
update public.orie_verification_decisions set decided_at = now() - interval '200 days'
 where reference_id = (select id from public.orie_references where original_citation = 'Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789');
alter table public.orie_verification_decisions enable trigger orie_immutable;
select tests.login(tests.id('a1'));
select tests.check('publication: stale verification blocks recording the submission',
  tests.try(format('select public.prod_pub_set_status(%L, %L, %L)', tests.pubx('ORIE-P2'), 'submitted', 'Portal ID 2')) = '22023');
select tests.check('publication: ... and a fresh approval after returning to draft',
  tests.val(format('select public.prod_pub_set_status(%L, %L)', tests.pubx('ORIE-P2'), 'draft')) = 'draft'
  and tests.approve_x('ORIE-P2') = '22023');
select tests.check('thesis: stale verification is excluded, with the reason',
  tests.eligible_refs() = ''
  and tests.val($q$select public.orie_reference_status(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789')) ->> 'reason'$q$) like 'verification is stale%');
select tests.check('publication: re-verifying (new attempt + decision) restores eligibility and approval',
  tests.attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
    (select publication_id from public.orie_publication_records where source_record_id = tests.rec('pubmed', '23456789')),
    array[tests.rec('pubmed', '23456789')], tests.rvp('{"doi":{"status":"not_applicable","note":"no DOI in any record"}}')) = 'OK'
  and tests.eligible_refs() = ''   -- a pending newer attempt is not a decision
  and tests.try($q$select public.orie_decide(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789'),
     tests.last_attempt(tests.ref('Second B. Tonometry comparison study. Eye. 2019;33:12-19. PMID: 23456789')), 'VERIFIED', 'Re-checked PubMed, no notices', true, true)$q$) = 'OK'
  and tests.eligible_refs() = 'PMID 23456789'
  and tests.approve_x('ORIE-P2') = 'OK'
  and tests.val(format('select public.prod_pub_set_status(%L, %L, %L)', tests.pubx('ORIE-P2'), 'submitted', 'Portal ID 2')) = 'submitted');
select tests.check('publication: the gate adds to the 006 rules (P1 passes them; P3 is still refused by ORIE)',
  tests.approve_x('ORIE-P3') = '22023'
  and tests.val($q$select (validation ->> 'rules_blocking')::text from public.production_publications where title = 'ORIE-P1'$q$) = 'false');
select tests.login(tests.id('b1'));
select tests.check('publication: a student cannot read the ORIE report or the eligible list',
  tests.try($q$select public.orie_publication_reference_report(gen_random_uuid())$q$) = '42501');

-- =====================================================================
-- [Evidence library, statements, research workspace]
-- =====================================================================
select tests.login(tests.id('a1'));
select tests.check('evidence: topics and entries are added by administrators; established needs a rationale',
  tests.try($q$insert into public.orie_topics(subspecialty, name) values ('glaucoma', 'IOP-lowering drops')$q$) = 'OK'
  and tests.try($q$insert into public.orie_evidence_entries(publication_id, topic_id, study_design, population, main_findings, evidence_status)
     values ((select publication_id from public.orie_references where original_citation like 'Second B%2019%'),
             (select id from public.orie_topics where name = 'IOP-lowering drops'), 'cross_sectional', 'Adults with glaucoma', 'Agreement between tonometers', 'established')$q$) = '23514'
  and tests.try($q$insert into public.orie_evidence_entries(publication_id, topic_id, study_design, population, main_findings, evidence_status, status_rationale)
     values ((select publication_id from public.orie_references where original_citation like 'Second B%2019%'),
             (select id from public.orie_topics where name = 'IOP-lowering drops'), 'cross_sectional', 'Adults with glaucoma', 'Agreement between tonometers', 'emerging', 'Single cross-sectional study')$q$) = 'OK');
select tests.check('evidence: there is no numeric grade or score column anywhere in ORIE',
  (select count(*) from information_schema.columns where table_name like 'orie\_%' and (column_name like '%score%' or column_name like '%grade%')) = 0);
select tests.check('evidence: quality appraisals are separate, in words, and append-only',
  tests.try($q$insert into public.orie_quality_appraisals(entry_id, tool, judgement) values ((select id from public.orie_evidence_entries limit 1), 'AXIS', 'Small convenience sample; selection bias likely')$q$) = 'OK'
  and tests.affected($q$update public.orie_quality_appraisals set judgement = 'Excellent'$q$) = -1);
select tests.check('statements: a statement starts as a draft and cannot be approved by editing the row',
  tests.try($q$insert into public.orie_statements(statement, certainty_label, status) values ('Rebound and Goldmann tonometry agree in adults', 'emerging', 'approved')$q$) = '42501'
  and tests.try($q$insert into public.orie_statements(statement, certainty_label) values ('Rebound and Goldmann tonometry agree in adults', 'emerging')$q$) = 'OK'
  and tests.val($q$select status from public.orie_statements$q$) = 'draft'
  and tests.affected($q$update public.orie_statements set status = 'approved'$q$) = -1);
select tests.check('statements: approval needs a supporting publication',
  tests.try($q$select public.orie_set_statement_status((select id from public.orie_statements), 'approved', 'Read the supporting study')$q$) = '22023');
select tests.check('statements: a publication without an ORIE VERIFIED reference cannot support an approved statement',
  tests.try($q$insert into public.orie_statement_sources(statement_id, publication_id) values ((select id from public.orie_statements), tests.pubid('10.1016/j.ophtha.2020.99.999'))$q$) = 'OK'
  and tests.try($q$select public.orie_set_statement_status((select id from public.orie_statements), 'approved', 'Read the supporting study')$q$) = '22023');
select tests.check('statements: with a verified supporting publication it is approved by a person (audited)',
  tests.affected($q$delete from public.orie_statement_sources where publication_id = tests.pubid('10.1016/j.ophtha.2020.99.999')$q$) = 1
  and tests.try($q$insert into public.orie_statement_sources(statement_id, publication_id) values ((select id from public.orie_statements), (select publication_id from public.orie_references where original_citation like 'Second B%2019%'))$q$) = 'OK'
  and tests.try($q$select public.orie_set_statement_status((select id from public.orie_statements), 'approved', 'Read the supporting study in full')$q$) = 'OK'
  and tests.val($q$select status || ':' || (approved_by = tests.id('a1'))::text from public.orie_statements$q$) = 'approved:true'
  and tests.count($q$select 1 from public.ocued_audit_log where action = 'orie_statement_approved'$q$) = 1);
select tests.check('statements: editing an approved statement returns it to draft',
  tests.affected($q$update public.orie_statements set statement = 'Rebound and Goldmann tonometry agree closely in adults'$q$) = 1
  and tests.val($q$select status from public.orie_statements$q$) = 'draft');
select tests.check('statements: "established" needs at least two supporting publications',
  tests.affected($q$update public.orie_statements set certainty_label = 'established'$q$) = 1
  and tests.try($q$select public.orie_set_statement_status((select id from public.orie_statements), 'approved', 'Read the supporting study in full')$q$) = '22023');
select tests.check('workspace: a research project with PICO, methods and a linked thesis project',
  tests.try($q$insert into public.orie_research_projects(title, question, question_type, pico, production_project_id)
     values ('Rebound tonometry in children', 'Is rebound tonometry accurate in children?', 'diagnosis',
             '{"population":"children 3-12 y","intervention":"rebound tonometry","comparator":"Goldmann","outcome":"agreement"}', tests.project())$q$) = 'OK');
select tests.check('workspace: literature matrix rows link library publications (one row per publication)',
  tests.try($q$insert into public.orie_matrix_rows(research_project_id, publication_id, design, findings)
     values ((select id from public.orie_research_projects), (select publication_id from public.orie_references where original_citation like 'Second B%2019%'), 'cross-sectional', 'Agreement within 2 mmHg')$q$) = 'OK'
  and tests.try($q$insert into public.orie_matrix_rows(research_project_id, publication_id) values ((select id from public.orie_research_projects), (select publication_id from public.orie_references where original_citation like 'Second B%2019%'))$q$) = '23505');
select tests.check('workspace: a "supported" note must cite library publications; unsupported and uncertain notes are labelled',
  tests.try($q$insert into public.orie_research_notes(research_project_id, kind, body, support) values ((select id from public.orie_research_projects), 'statement', 'Rebound tonometry is accurate', 'supported')$q$) = '23514'
  and tests.try($q$insert into public.orie_research_notes(research_project_id, kind, body, support, publication_ids) values ((select id from public.orie_research_projects), 'statement', 'Rebound tonometry is accurate', 'supported', array[gen_random_uuid()])$q$) = '23503'
  and tests.try($q$insert into public.orie_research_notes(research_project_id, kind, body, support, publication_ids) values ((select id from public.orie_research_projects), 'statement', 'Agreement within 2 mmHg in adults', 'supported', array[(select publication_id from public.orie_references where original_citation like 'Second B%2019%')])$q$) = 'OK'
  and tests.try($q$insert into public.orie_research_notes(research_project_id, kind, body, support) values ((select id from public.orie_research_projects), 'gap', 'No data in children under 3', 'unsupported')$q$) = 'OK');
select tests.check('workspace: notes are kept (no delete)',
  tests.affected($q$delete from public.orie_research_notes$q$) = -1);
select tests.login(tests.id('b1'));
select tests.check('workspace: a student sees none of it',
  tests.count('select 1 from public.orie_research_projects') = 0 and tests.count('select 1 from public.orie_evidence_entries') = 0
  and tests.count('select 1 from public.orie_statements') = 0 and tests.count('select 1 from public.orie_research_notes') = 0);
select tests.superuser();
