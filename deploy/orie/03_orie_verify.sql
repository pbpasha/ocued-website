-- OcuEd ORIE deployment step 3: VERIFY (read-only; run after step 2). Every row should say PASS.
with
f as (select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'orie\_%'),
t as (select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'orie\_%'),
checks(ord, ok, check_name) as (
  select 1, (select count(*) from t) = 29, 'all 29 ORIE tables exist (007: 18, 008: 5, 009: 1, 029: 3, 030: 1, 038: 1)'
  union all select 2, (select relrowsecurity from pg_class where oid = 'public.orie_scheduler_ticks'::regclass)
             and not has_table_privilege('anon', 'public.orie_scheduler_ticks', 'select')
             and not has_table_privilege('authenticated', 'public.orie_scheduler_ticks', 'select')
             and not has_table_privilege('service_role', 'public.orie_scheduler_ticks', 'select'),
             'scheduler tick ledger is RLS-enabled and inaccessible to client roles'
  union all select 3, not exists (select 1 from t where not relrowsecurity or relforcerowsecurity), 'RLS enabled (not forced) on every ORIE table'
  union all select 4, not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and left(table_name, 5) = 'orie_' and grantee in ('anon','service_role')),
             'visitors and service_role have no privilege on any ORIE table'
  union all select 5, not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'orie\_%'
             and (qual is null or qual not like '%is_ocued_admin()%') and (with_check is null or with_check not like '%is_ocued_admin()%')),
             'every ORIE policy requires an administrator'
  union all select 6, not exists (select 1 from f where not coalesce(proconfig @> array['search_path=""'], false)), 'every ORIE function has an empty search_path'
  union all select 7, not exists (select 1 from f where has_function_privilege('anon', oid, 'execute')
             and proname not in ('orie_claim_scheduler_tick','orie_scheduled_due_sources','orie_start_scheduled_scan',
                                 'orie_ingest_scheduled_discovery','orie_finish_scheduled_scan',
                                 'orie_journal_scan_due','orie_ingest_journal_items','orie_compass_due','orie_compass_store')),
             'anonymous callers can execute only the nine HMAC tick-bound scheduler RPCs (conference scan, journal lookup, Thesis Compass references)'
  union all select 8, not has_function_privilege('authenticated', 'public.orie_ref_eligible_internal(uuid)', 'execute')
             and not has_function_privilege('authenticated', 'public.orie_pub_reference_gate()', 'execute')
             and not has_function_privilege('authenticated', 'public.orie_guard_calendar()', 'execute'), 'internal and trigger functions are not callable from the app'
  union all select 9, exists (select 1 from pg_trigger where tgname = 'orie_pub_reference_gate' and tgrelid = 'public.production_publications'::regclass),
             'Publication Studio approval / submission gate (ORIE-RVP-001) is installed'
  union all select 10, exists (select 1 from pg_trigger where tgname = 'orie_guard_calendar' and tgrelid = 'public.conferences'::regclass),
             'calendar consistency trigger is installed'
  union all select 11, to_regprocedure('public.orie_eligible_project_references(uuid)') is not null, 'thesis AI eligibility function exists'
  union all select 12, (select string_agg(code, ',' order by code) from public.orie_providers where approved_for_verification) = 'crossref,pmc,publisher,pubmed'
             and (select not approved_for_verification from public.orie_providers where code = 'europepmc'), 'approved verification sources: Crossref, PubMed, PMC, publisher (Europe PMC discovery only)'
  union all select 13, public.orie_rvp_protocol() = 'ORIE-RVP-001 v1.0', 'protocol version ORIE-RVP-001 v1.0'
  union all select 14, not exists (select 1 from public.orie_conference_sources where enabled and not (is_official and robots_allows is true and terms_allow is true)),
             'no conference source is enabled without attestation and robots / terms review'
  union all select 15, (select count(*) from pg_trigger where tgname = 'orie_immutable' and not tgisinternal) = 7, 'immutable audit history (7 tables)'
  union all select 16, exists (select 1 from pg_constraint where conrelid = 'public.orie_verification_decisions'::regclass and contype = 'c'
                                  and pg_get_constraintdef(oid) like '%attested%publisher_checked%')
             and exists (select 1 from pg_constraint where conrelid = 'public.orie_verification_attempts'::regclass and contype = 'c'
                          and pg_get_constraintdef(oid) like '%orie_publisher_evidence_problem%'),
             'VERIFIED needs the documented publisher-record check (table constraints on attempts and decisions)'
  union all select 17, exists (select 1 from pg_trigger where tgname = 'orie_guard_calendar' and tgrelid = 'public.conferences'::regclass
                                  and (tgtype & 16) <> 0 and (tgtype & 8) <> 0 and cardinality(tgattr::int2[]) = 0),
             'calendar guard fires on every update (all columns) and delete of a calendar row'
  union all select 18, (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'orie_source_records'
                         and column_name in ('response_sha256', 'response_bytes', 'metadata_sha256') and is_nullable = 'NO') = 3,
             'provider records keep the raw response fingerprint and, separately, the parsed metadata fingerprint'
  union all select 19, (select count(*) from public.orie_conference_sources where short_code in ('AIOS','KOS','AAO','APAO','PAAO')
                         and not enabled and not is_official and robots_allows is null and terms_allow is null) = 5,
             'curated starter sources are present but disabled, unattested and policy-unreviewed'
  union all select 20, to_regprocedure('public.orie_claim_scheduler_tick(uuid,bigint,text)') is not null
             and has_function_privilege('anon', 'public.orie_claim_scheduler_tick(uuid,bigint,text)', 'execute')
             and has_function_privilege('anon', 'public.orie_scheduled_due_sources(uuid)', 'execute')
             and has_function_privilege('anon', 'public.orie_start_scheduled_scan(uuid,uuid)', 'execute')
             and has_function_privilege('anon', 'public.orie_ingest_scheduled_discovery(uuid,uuid,jsonb)', 'execute')
             and has_function_privilege('anon', 'public.orie_finish_scheduled_scan(uuid,uuid,text,jsonb,jsonb)', 'execute')
             and not exists (select 1 from f where has_function_privilege('service_role', oid, 'execute'))
             and not has_function_privilege('authenticated', 'public.orie_claim_scheduler_tick(uuid,bigint,text)', 'execute')
             and exists (select 1 from information_schema.columns where table_schema = 'public'
                           and table_name = 'orie_conference_scan_logs' and column_name = 'scheduler_tick_id'),
             'scheduler uses HMAC-verified anon RPCs; service_role has no ORIE function grants'
  union all select 21,
             (select count(*) from information_schema.columns where table_schema='public' and table_name='orie_research_projects'
               and column_name in ('source_selection_case_id','source_request_id','source_assessment_snapshot','source_assessment_imported_at','source_assessment_imported_by')) = 5
             and to_regprocedure('public.orie_import_thesis_selection(uuid)') is not null
             and not has_function_privilege('anon','public.orie_import_thesis_selection(uuid)','execute')
             and has_function_privilege('authenticated','public.orie_import_thesis_selection(uuid)','execute'),
             'approved Thesis Selection handoff is traceable and the import RPC is authenticated-only'
  union all select 22,
             exists (select 1 from pg_trigger where tgname = 'orie_selection_handoff_immutable'
                       and tgrelid = 'public.orie_research_projects'::regclass and not tgisinternal)
             and to_regprocedure('public.orie_selection_handoff_guard()') is not null
             and not has_function_privilege('anon','public.orie_selection_handoff_guard()','execute')
             and not has_function_privilege('service_role','public.orie_selection_handoff_guard()','execute'),
             'selection handoff provenance is immutable and its trigger function is not an API endpoint'
)
select case when ok then 'PASS' else 'FAIL' end as result, ord, check_name from checks order by ord;
