-- OcuEd migration 007: ORIE — Ophthalmology Research Intelligence Engine, research core (ADMIN-ONLY)
-- ------------------------------------------------------------------
-- Apply after 001-006. One transaction; safe to re-run. Creates ORIE-owned objects only (prefix orie_),
-- plus ONE ORIE-owned trigger on public.production_publications (orie_pub_reference_gate). It does not
-- change or remove any existing table, column, row, policy, permission or function. Removed exactly by
-- deploy/orie/97_orie_rollback.sql (no CASCADE; refuses while ORIE data exists).
--
-- What it adds
--   Literature    orie_providers, orie_searches (also the result cache), orie_source_records (one stored
--                 copy per provider record, never edited), orie_publications (deduplicated by DOI, PMID,
--                 PMCID or exact normalised title + first author + year; conflicting values are listed
--                 per source, never merged), orie_publication_records.
--   Verification  ORIE-RVP-001 v1.0 (docs/orie/ORIE-RVP-001.md): orie_references (submitted citations),
--                 orie_verification_attempts (the ten checks, immutable), orie_verification_decisions
--                 (human decisions, immutable), orie_integrity_notices (retractions, corrections, errata,
--                 expressions of concern), orie_project_references (explicit link from a Thesis Production
--                 project reference to an ORIE reference).
--   Evidence      orie_topics, orie_evidence_entries, orie_quality_appraisals (append-only, no scores),
--                 orie_statements + orie_statement_sources (human-approved statements, each linked to
--                 verified publications).
--   Workspace     orie_research_projects (question, PICO, methods), orie_matrix_rows, orie_research_notes.
--   Gates         orie_reference_status() / orie_reference_eligible(): the ONE definition of "usable";
--                 orie_eligible_project_references(): what thesis AI may cite (Edge Function);
--                 orie_pub_reference_gate: Publication Studio approval / submission refused unless every
--                 cited reference is ORIE-RVP-001 VERIFIED, current and free of integrity notices.
--
-- Rules enforced here (not only in the browser)
--   * Every orie_ table: RLS on, administrators only; anon and students have no privilege at all.
--   * Nothing is ever VERIFIED automatically. The server derives the proposed outcome from the ten checks;
--     a person may confirm it or choose a lower outcome, never a higher one. VERIFIED needs the
--     reviewer's identity, a note and an attestation. AI-generated references follow the same rule.
--   * Attempts and decisions cannot be changed or deleted (even through definer functions).
--   * Bibliographic authenticity (RVP), study quality (appraisals) and evidence synthesis (entries and
--     statements) are separate records. A VERIFIED reference does not make evidence "established".
begin;

do $$
begin
  if to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is null
     or to_regclass('public.production_references') is null then
    raise exception 'OcuEd ORIE 007: apply migrations 001-006 first';
  end if;
end $$;

-- ====================================================================
-- 1. Shared helpers (pure)
-- ====================================================================
create or replace function public.orie_rvp_protocol() returns text
language sql immutable set search_path = '' as $$ select 'ORIE-RVP-001 v1.0' $$;

-- A VERIFIED decision older than this is stale and must be re-verified (re-screened for integrity notices).
create or replace function public.orie_rvp_max_age() returns interval
language sql immutable set search_path = '' as $$ select interval '180 days' $$;

-- Lower case, letters and digits only, single spaces.
create or replace function public.orie_norm_text(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(trim(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]+', ' ', 'g')), '')
$$;
create or replace function public.orie_norm_doi(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(lower(regexp_replace(regexp_replace(trim(coalesce(p, '')), '^(https?://(dx\.)?doi\.org/|doi:\s*)', '', 'i'), '\.+$', '')), '')
$$;

create or replace function public.orie_rvp_check_keys() returns text[]
language sql immutable set search_path = '' as $$
  select array['title','authors','journal','year','doi','pmid','volume_issue','pages','retraction','correction']
$$;

-- Validates the ten checks of an attempt. Returns null when valid, otherwise the problem.
create or replace function public.orie_rvp_checks_problem(p_checks jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v jsonb;
  s text;
begin
  if p_checks is null or jsonb_typeof(p_checks) <> 'object' then return 'checks must be an object'; end if;
  for k in select jsonb_object_keys(p_checks) loop
    if not k = any(public.orie_rvp_check_keys()) then return 'unknown check: ' || k; end if;
  end loop;
  foreach k in array public.orie_rvp_check_keys() loop
    v := p_checks -> k;
    if v is null or jsonb_typeof(v) <> 'object' then return 'check missing: ' || k; end if;
    s := v ->> 'status';
    if k in ('retraction','correction') then
      if s is null or s not in ('clear','notice','unavailable') then return 'invalid status for ' || k; end if;
    else
      if s is null or s not in ('match','mismatch','unavailable','not_applicable') then return 'invalid status for ' || k; end if;
    end if;
    -- "Not applicable" and "unavailable" must be documented.
    if s in ('not_applicable','unavailable') and char_length(trim(coalesce(v ->> 'note', ''))) < 3 then
      return 'explain why ' || k || ' is ' || s;
    end if;
    if pg_column_size(v) > 20000 then return 'check too large: ' || k; end if;
  end loop;
  return null;
end $$;

-- ORIE-RVP-001 v1.0 step 6: the publisher-record check. Returns null when the evidence documents a completed check:
--   {"checked": true, "url": "https://<publisher host>/...", "notes": "<what the publisher record showed>"}
-- (plus "checked_at", set by the server). The address must be an https URL with a real host name (no user name,
-- no IP literal, no spaces); the notes at least 20 characters and three words. Anything else is the problem text.
create or replace function public.orie_publisher_evidence_problem(p jsonb) returns text
language plpgsql immutable set search_path = '' as $$
declare
  k text;
  v_url text;
  v_notes text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return 'publisher evidence is missing'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('checked','url','notes','checked_at') then return 'unknown publisher evidence field: ' || k; end if;
  end loop;
  if (p -> 'checked') is distinct from 'true'::jsonb then return 'the publisher record was not checked'; end if;
  if jsonb_typeof(p -> 'url') is distinct from 'string' then return 'the publisher record address is missing'; end if;
  v_url := p ->> 'url';
  if char_length(v_url) > 1000
     or v_url !~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?(/[^[:space:]]*)?$' then
    return 'the publisher record address must be a valid https address';
  end if;
  if jsonb_typeof(p -> 'notes') is distinct from 'string' then return 'describe what the publisher record showed'; end if;
  v_notes := trim(p ->> 'notes');
  if char_length(v_notes) < 20 or char_length(v_notes) > 1000
     or (select count(*) from regexp_matches(v_notes, '[[:alnum:]]+', 'g')) < 3 then
    return 'describe what the publisher record showed (at least 20 characters and three words)';
  end if;
  if p ? 'checked_at' and jsonb_typeof(p -> 'checked_at') <> 'string' then return 'invalid publisher check time'; end if;
  return null;
end $$;

-- ORIE-RVP-001 v1.0 §5: the outcome the evidence supports. A reviewer can confirm or lower it.
create or replace function public.orie_rvp_outcome(p_checks jsonb, p_has_publication boolean, p_integrity_screened boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare
  st text[];
  s text;
  major text[] := array['title','authors','journal','doi','pmid'];
  k text;
begin
  if public.orie_rvp_checks_problem(p_checks) is not null then return 'UNVERIFIED'; end if;
  if p_checks -> 'retraction' ->> 'status' = 'notice' or p_checks -> 'correction' ->> 'status' = 'notice' then
    return 'RETRACTED OR CORRECTED';
  end if;
  if not coalesce(p_has_publication, false) then return 'UNVERIFIED'; end if;
  if p_checks -> 'title' ->> 'status' <> 'match' then return 'UNVERIFIED'; end if;          -- no reliable match
  foreach k in array major loop
    if p_checks -> k ->> 'status' = 'mismatch' then return 'UNVERIFIED'; end if;          -- major discrepancy
  end loop;
  -- From here the publication is genuine; anything unconfirmed makes it PARTIALLY VERIFIED.
  if not coalesce(p_integrity_screened, false) then return 'PARTIALLY VERIFIED'; end if;
  select array_agg(p_checks -> x ->> 'status') into st from unnest(public.orie_rvp_check_keys()) x;
  foreach s in array st loop
    if s in ('mismatch','unavailable') then return 'PARTIALLY VERIFIED'; end if;
  end loop;
  -- DOI / PMID checked where applicable: at least one matched, unless neither exists (documented).
  if not (p_checks -> 'doi' ->> 'status' = 'match' or p_checks -> 'pmid' ->> 'status' = 'match'
          or (p_checks -> 'doi' ->> 'status' = 'not_applicable' and p_checks -> 'pmid' ->> 'status' = 'not_applicable')) then
    return 'PARTIALLY VERIFIED';
  end if;
  return 'VERIFIED';
end $$;

create or replace function public.orie_outcome_rank(p text) returns int
language sql immutable set search_path = '' as $$
  select case p when 'VERIFIED' then 3 when 'PARTIALLY VERIFIED' then 2 when 'UNVERIFIED' then 1
                when 'RETRACTED OR CORRECTED' then 0 end
$$;

-- Rows that must never change once written.
create or replace function public.orie_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% records are immutable (ORIE-RVP-001 audit history)', tg_table_name using errcode = '42501';
end $$;

-- ====================================================================
-- 2. Literature intelligence
-- ====================================================================
create table if not exists public.orie_providers (
  code text primary key check (code in ('pubmed','crossref','europepmc','pmc','publisher')),
  name text not null,
  role text not null check (role in ('discovery','verification','discovery_and_verification')),
  approved_for_verification boolean not null,     -- ORIE-RVP-001 §3: changing this needs a protocol update
  enabled boolean not null default true,
  allowed_hosts text[] not null,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  consecutive_failures int not null default 0 check (consecutive_failures >= 0),
  updated_at timestamptz not null default now()
);
insert into public.orie_providers(code, name, role, approved_for_verification, allowed_hosts) values
  ('pubmed', 'PubMed (NCBI E-utilities)', 'discovery_and_verification', true, array['eutils.ncbi.nlm.nih.gov','pubmed.ncbi.nlm.nih.gov']),
  ('crossref', 'Crossref REST API', 'discovery_and_verification', true, array['api.crossref.org','doi.org']),
  ('europepmc', 'Europe PMC REST API', 'discovery', false, array['www.ebi.ac.uk','europepmc.org']),
  ('pmc', 'PubMed Central (NCBI ID converter)', 'verification', true, array['www.ncbi.nlm.nih.gov','pmc.ncbi.nlm.nih.gov']),
  ('publisher', 'Publisher record (DOI resolution)', 'verification', true, array['doi.org'])
on conflict (code) do nothing;

create table if not exists public.orie_searches (
  id uuid primary key default gen_random_uuid(),
  query jsonb not null check (jsonb_typeof(query) = 'object' and pg_column_size(query) <= 4000),
  query_key text not null check (query_key ~ '^[0-9a-f]{64}$'),
  providers text[] not null check (cardinality(providers) between 1 and 3),
  status text not null check (status in ('complete','partial','failed')),
  provider_results jsonb not null default '{}'::jsonb check (jsonb_typeof(provider_results) = 'object' and pg_column_size(provider_results) <= 20000),
  publication_ids uuid[] not null default '{}' check (cardinality(publication_ids) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists orie_searches_key_idx on public.orie_searches(query_key, created_at desc);

create table if not exists public.orie_source_records (
  id uuid primary key default gen_random_uuid(),
  provider text not null references public.orie_providers(code),
  provider_record_id text not null check (char_length(provider_record_id) between 1 and 300),
  source_url text not null check (source_url ~* '^https://[^/\s]+(/\S*)?$' and char_length(source_url) <= 1000),
  retrieved_at timestamptz not null,
  -- Two different fingerprints, never confused:
  --   response_sha256 / response_bytes: SHA-256 and size of the exact bytes of the provider's HTTP response body
  --     this record was parsed from (computed by safeFetch in the Edge Function; the body itself is not stored).
  --     For a search, that response may list several records: they share the fingerprint.
  --   metadata_sha256: SHA-256 of the parsed metadata JSON as stored below (computed here); used to store each
  --     distinct version of a provider record once.
  response_sha256 text not null check (response_sha256 ~ '^[0-9a-f]{64}$'),
  response_bytes int not null check (response_bytes between 1 and 10000000),
  metadata_sha256 text not null check (metadata_sha256 ~ '^[0-9a-f]{64}$'),
  metadata jsonb not null check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 200000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (provider, provider_record_id, metadata_sha256)
);

create table if not exists public.orie_publications (
  id uuid primary key default gen_random_uuid(),
  doi text unique check (doi is null or doi ~ '^10\.\d{4,9}/\S+$'),
  pmid text unique check (pmid is null or pmid ~ '^\d{1,9}$'),
  pmcid text unique check (pmcid is null or pmcid ~ '^PMC\d{1,10}$'),
  title text,                 -- only when every source agrees; otherwise null and listed in conflicts
  title_norm text,
  first_author text,
  journal text,
  year int check (year is null or year between 1800 and 2200),
  conflicts jsonb not null default '{}'::jsonb,   -- field -> [{provider, record_id, value}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists orie_publications_title_idx on public.orie_publications(title_norm);

create table if not exists public.orie_publication_records (
  publication_id uuid not null references public.orie_publications(id) on delete restrict,
  source_record_id uuid not null unique references public.orie_source_records(id) on delete restrict,
  matched_by text not null check (matched_by in ('doi','pmid','pmcid','title_author_year','new')),
  created_at timestamptz not null default now(),
  primary key (publication_id, source_record_id)
);

-- ====================================================================
-- 3. Reference verification (ORIE-RVP-001)
-- ====================================================================
create table if not exists public.orie_references (
  id uuid primary key default gen_random_uuid(),
  original_citation text not null check (char_length(original_citation) between 5 and 2000),
  normalized_citation text check (normalized_citation is null or char_length(normalized_citation) <= 2000),
  parsed jsonb not null default '{}'::jsonb check (jsonb_typeof(parsed) = 'object' and pg_column_size(parsed) <= 20000),
  origin text not null default 'manual' check (origin in ('manual','ai_generated','thesis','publication','search')),
  ai_generated boolean not null default false,
  publication_id uuid references public.orie_publications(id) on delete restrict,
  current_outcome text check (current_outcome is null or current_outcome in ('VERIFIED','PARTIALLY VERIFIED','UNVERIFIED','RETRACTED OR CORRECTED')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (origin <> 'ai_generated' or ai_generated)
);

create table if not exists public.orie_verification_attempts (
  id uuid primary key default gen_random_uuid(),
  reference_id uuid not null references public.orie_references(id) on delete restrict,
  attempt_no int not null,
  protocol_version text not null,
  publication_id uuid references public.orie_publications(id) on delete restrict,
  source_record_ids uuid[] not null default '{}',
  extracted jsonb not null default '{}'::jsonb check (jsonb_typeof(extracted) = 'object' and pg_column_size(extracted) <= 20000),
  checks jsonb not null,
  identifiers jsonb not null default '{}'::jsonb check (jsonb_typeof(identifiers) = 'object' and pg_column_size(identifiers) <= 20000),
  publisher jsonb not null default '{}'::jsonb check (jsonb_typeof(publisher) = 'object' and pg_column_size(publisher) <= 20000),
  integrity_screened boolean not null default false,
  integrity_screened_at timestamptz,
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and pg_column_size(steps) <= 50000),
  matched_fields text[] not null default '{}',
  mismatched_fields text[] not null default '{}',
  proposed_outcome text not null check (proposed_outcome in ('VERIFIED','PARTIALLY VERIFIED','UNVERIFIED','RETRACTED OR CORRECTED')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (reference_id, attempt_no),
  check (not integrity_screened or integrity_screened_at is not null),
  -- VERIFIED is never proposed without a documented publisher-record check (step 6).
  check (proposed_outcome <> 'VERIFIED' or public.orie_publisher_evidence_problem(publisher) is null)
);

create table if not exists public.orie_verification_decisions (
  id uuid primary key default gen_random_uuid(),
  reference_id uuid not null references public.orie_references(id) on delete restrict,
  attempt_id uuid not null references public.orie_verification_attempts(id) on delete restrict,
  outcome text not null check (outcome in ('VERIFIED','PARTIALLY VERIFIED','UNVERIFIED','RETRACTED OR CORRECTED')),
  proposed_outcome text not null,
  protocol_version text not null,
  reviewer uuid not null,
  notes text not null check (char_length(notes) between 10 and 5000),
  attested boolean not null,
  publisher_checked boolean not null default false,
  decided_at timestamptz not null default now(),
  check (outcome <> 'VERIFIED' or (attested and publisher_checked))
);
create index if not exists orie_decisions_ref_idx on public.orie_verification_decisions(reference_id, decided_at desc);

create table if not exists public.orie_integrity_notices (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.orie_publications(id) on delete restrict,
  notice_type text not null check (notice_type in ('retraction','correction','erratum','expression_of_concern')),
  notice_url text check (notice_url is null or (notice_url ~* '^https://\S+$' and char_length(notice_url) <= 1000)),
  notice_doi text check (notice_doi is null or notice_doi ~ '^10\.\d{4,9}/\S+$'),
  notice_date date,
  details text not null check (char_length(details) between 3 and 2000),
  source text not null check (source in ('crossref','pubmed','pmc','publisher','manual')),
  attempt_id uuid references public.orie_verification_attempts(id) on delete restrict,
  recorded_by uuid not null,
  recorded_at timestamptz not null default now()
);
create unique index if not exists orie_notices_uniq on public.orie_integrity_notices
  (publication_id, notice_type, coalesce(notice_doi, ''), coalesce(notice_url, ''));

create table if not exists public.orie_project_references (
  project_reference_id uuid primary key references public.production_references(id) on delete restrict,
  reference_id uuid not null references public.orie_references(id) on delete restrict,
  linked_by uuid not null,
  linked_at timestamptz not null default now()
);

-- ====================================================================
-- 4. Evidence library
-- ====================================================================
create table if not exists public.orie_topics (
  id uuid primary key default gen_random_uuid(),
  subspecialty text not null check (subspecialty in
    ('general','cornea','cataract','glaucoma','retina','uvea','neuro_ophthalmology','paediatric',
     'oculoplasty','refractive','community','research_methods')),
  name text not null check (char_length(name) between 2 and 200),
  parent_id uuid references public.orie_topics(id) on delete restrict,
  description text check (description is null or char_length(description) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index if not exists orie_topics_uniq on public.orie_topics(subspecialty, lower(name), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.orie_evidence_entries (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.orie_publications(id) on delete restrict,
  topic_id uuid references public.orie_topics(id) on delete restrict,
  study_design text not null default 'other' check (study_design in
    ('randomised_trial','non_randomised_trial','cohort','case_control','cross_sectional','case_series','case_report',
     'systematic_review','meta_analysis','diagnostic_accuracy','qualitative','guideline','narrative_review','laboratory','other')),
  population text check (population is null or char_length(population) <= 2000),
  intervention text check (intervention is null or char_length(intervention) <= 2000),
  comparator text check (comparator is null or char_length(comparator) <= 2000),
  outcomes text check (outcomes is null or char_length(outcomes) <= 4000),
  main_findings text check (main_findings is null or char_length(main_findings) <= 6000),
  limitations text check (limitations is null or char_length(limitations) <= 4000),
  conflicting_findings text check (conflicting_findings is null or char_length(conflicting_findings) <= 4000),
  evidence_status text not null default 'insufficient' check (evidence_status in ('established','emerging','conflicting','insufficient','unsupported')),
  status_rationale text check (status_rationale is null or char_length(status_rationale) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (evidence_status in ('insufficient','unsupported') or char_length(trim(coalesce(status_rationale, ''))) >= 10)
);
create index if not exists orie_evidence_topic_idx on public.orie_evidence_entries(topic_id, created_at desc);

create table if not exists public.orie_quality_appraisals (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null references public.orie_evidence_entries(id) on delete restrict,
  tool text not null check (char_length(tool) between 2 and 100),           -- e.g. RoB 2, ROBINS-I, NOS, QUADAS-2, CASP
  judgement text not null check (char_length(judgement) between 3 and 4000), -- the appraiser's words; no scores
  appraised_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.orie_statements (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.orie_topics(id) on delete restrict,
  statement text not null check (char_length(statement) between 10 and 4000),
  certainty_label text not null default 'insufficient' check (certainty_label in ('established','emerging','conflicting','insufficient','unsupported')),
  status text not null default 'draft' check (status in ('draft','approved','withdrawn')),
  approved_by uuid,
  approved_at timestamptz,
  approval_notes text check (approval_notes is null or char_length(approval_notes) <= 4000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'approved') = (approved_at is not null))
);
create table if not exists public.orie_statement_sources (
  statement_id uuid not null references public.orie_statements(id) on delete restrict,
  publication_id uuid not null references public.orie_publications(id) on delete restrict,
  relation text not null default 'supports' check (relation in ('supports','contradicts','context')),
  created_at timestamptz not null default now(),
  primary key (statement_id, publication_id)
);

-- ====================================================================
-- 5. Research workspace
-- ====================================================================
create table if not exists public.orie_research_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 300),
  question text check (question is null or char_length(question) <= 2000),
  question_type text not null default 'other' check (question_type in
    ('therapy','diagnosis','prognosis','aetiology','prevalence','qualitative','methodology','other')),
  pico jsonb not null default '{}'::jsonb check (jsonb_typeof(pico) = 'object' and pg_column_size(pico) <= 20000),
  design_plan text check (design_plan is null or char_length(design_plan) <= 8000),
  methodology_notes text check (methodology_notes is null or char_length(methodology_notes) <= 8000),
  statistics_plan text check (statistics_plan is null or char_length(statistics_plan) <= 8000),
  gaps text check (gaps is null or char_length(gaps) <= 8000),
  production_project_id uuid references public.production_projects(id) on delete restrict,
  status text not null default 'active' check (status in ('active','archived')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orie_matrix_rows (
  id uuid primary key default gen_random_uuid(),
  research_project_id uuid not null references public.orie_research_projects(id) on delete restrict,
  publication_id uuid not null references public.orie_publications(id) on delete restrict,
  design text check (design is null or char_length(design) <= 300),
  population text check (population is null or char_length(population) <= 2000),
  intervention text check (intervention is null or char_length(intervention) <= 2000),
  comparator text check (comparator is null or char_length(comparator) <= 2000),
  outcomes text check (outcomes is null or char_length(outcomes) <= 2000),
  findings text check (findings is null or char_length(findings) <= 4000),
  limitations text check (limitations is null or char_length(limitations) <= 4000),
  notes text check (notes is null or char_length(notes) <= 4000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (research_project_id, publication_id)
);

create table if not exists public.orie_research_notes (
  id uuid primary key default gen_random_uuid(),
  research_project_id uuid not null references public.orie_research_projects(id) on delete restrict,
  kind text not null default 'note' check (kind in ('statement','gap','method','note')),
  body text not null check (char_length(body) between 1 and 8000),
  support text not null default 'uncertain' check (support in ('supported','uncertain','unsupported')),
  publication_ids uuid[] not null default '{}' check (cardinality(publication_ids) <= 50),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (support <> 'supported' or cardinality(publication_ids) > 0),
  check (kind <> 'statement' or support <> 'supported' or cardinality(publication_ids) > 0)
);

-- ====================================================================
-- 6. Triggers
-- ====================================================================
do $$
declare t text;
begin
  foreach t in array array['orie_source_records','orie_verification_attempts','orie_verification_decisions',
                           'orie_integrity_notices','orie_quality_appraisals','orie_searches'] loop
    execute format('drop trigger if exists orie_immutable on public.%I', t);
    execute format('create trigger orie_immutable before update or delete on public.%I for each row execute function public.orie_immutable()', t);
  end loop;
  foreach t in array array['orie_providers','orie_publications','orie_evidence_entries','orie_statements',
                           'orie_research_projects','orie_matrix_rows'] loop
    execute format('drop trigger if exists orie_touch on public.%I', t);
    execute format('create trigger orie_touch before update on public.%I for each row execute function public.ocued_touch_updated_at()', t);
  end loop;
end $$;

-- Research notes: every listed publication must exist (arrays cannot have foreign keys).
create or replace function public.orie_note_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and public.ocued_is_api_call() then
    raise exception 'Research notes are kept; add a new note instead' using errcode = '42501';
  end if;
  if tg_op <> 'DELETE' and exists (select 1 from unnest(new.publication_ids) p
                                    where not exists (select 1 from public.orie_publications x where x.id = p)) then
    raise exception 'A note can only cite publications in the ORIE library' using errcode = '23503';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists orie_note_guard on public.orie_research_notes;
create trigger orie_note_guard before insert or update or delete on public.orie_research_notes
  for each row execute function public.orie_note_guard();

-- Statements: status only through orie_set_statement_status(); any edit of an approved statement re-opens it.
create or replace function public.orie_statement_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() then
    if tg_op = 'DELETE' then raise exception 'Statements are kept; withdraw instead' using errcode = '42501'; end if;
    if tg_op = 'INSERT' then
      new.status := 'draft'; new.approved_by := null; new.approved_at := null; new.approval_notes := null;
      new.created_by := auth.uid();
    elsif (new.status, new.approved_by, new.approved_at, new.approval_notes, new.created_by)
          is distinct from (old.status, old.approved_by, old.approved_at, old.approval_notes, old.created_by) then
      raise exception 'Use orie_set_statement_status() to approve or withdraw a statement' using errcode = '42501';
    elsif (new.statement, new.certainty_label, new.topic_id) is distinct from (old.statement, old.certainty_label, old.topic_id)
          and old.status = 'approved' then
      new.status := 'draft'; new.approved_by := null; new.approved_at := null; new.approval_notes := null;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists orie_statement_guard on public.orie_statements;
create trigger orie_statement_guard before insert or update or delete on public.orie_statements
  for each row execute function public.orie_statement_guard();

-- A source added to or removed from an approved statement re-opens it.
create or replace function public.orie_statement_source_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.orie_statements set status = 'draft', approved_by = null, approved_at = null, approval_notes = null
   where id = coalesce(new.statement_id, old.statement_id) and status = 'approved';
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists orie_statement_source_guard on public.orie_statement_sources;
create trigger orie_statement_source_guard after insert or delete on public.orie_statement_sources
  for each row execute function public.orie_statement_source_guard();

-- ====================================================================
-- 7. Literature RPCs (called by the orie-literature Edge Function with the admin's own JWT)
-- ====================================================================
create or replace function public.orie_require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end $$;

create or replace function public.orie_cached_search(p_query_key text, p_max_age_minutes int default 1440)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.orie_require_admin();
  select to_jsonb(s) into v from public.orie_searches s
   where s.query_key = p_query_key and s.status = 'complete'
     and s.created_at > now() - make_interval(mins => greatest(1, least(coalesce(p_max_age_minutes, 1440), 10080)))
   order by s.created_at desc limit 1;
  return v;
end $$;

create or replace function public.orie_record_search(p_query jsonb, p_query_key text, p_providers text[], p_status text,
                                                     p_provider_results jsonb, p_publication_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.orie_require_admin();
  if exists (select 1 from unnest(p_providers) p where p not in ('pubmed','crossref','europepmc')) then
    raise exception 'Unknown literature provider' using errcode = '22023';
  end if;
  insert into public.orie_searches(query, query_key, providers, status, provider_results, publication_ids)
  values (p_query, p_query_key, p_providers, p_status, coalesce(p_provider_results, '{}'), coalesce(p_publication_ids, '{}'))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.orie_record_provider_status(p_provider text, p_ok boolean, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  update public.orie_providers set
    last_success_at = case when p_ok then now() else last_success_at end,
    last_failure_at = case when p_ok then last_failure_at else now() end,
    last_error = case when p_ok then null else left(coalesce(p_error, 'failed'), 500) end,
    consecutive_failures = case when p_ok then 0 else consecutive_failures + 1 end
   where code = p_provider;
  if not found then raise exception 'Unknown provider' using errcode = '22023'; end if;
end $$;

-- Recomputes a publication's agreed fields and its conflicts from every linked source record.
create or replace function public.orie_refresh_publication(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f text;
  v_agreed jsonb := '{}'::jsonb;
  v_conf jsonb := '{}'::jsonb;
  v_vals jsonb;
  v_n int;
begin
  foreach f in array array['title','journal','year','doi','pmid','pmcid','first_author'] loop
    select jsonb_agg(jsonb_build_object('provider', r.provider, 'record_id', r.provider_record_id, 'value', val) order by r.provider, r.provider_record_id),
           count(distinct case f when 'doi' then public.orie_norm_doi(val) when 'year' then val
                                  else coalesce(public.orie_norm_text(val), val) end)
      into v_vals, v_n
      from public.orie_publication_records pr
      join public.orie_source_records r on r.id = pr.source_record_id
      cross join lateral (select case f when 'first_author' then r.metadata -> 'authors' -> 0 ->> 'family'
                                        else r.metadata ->> f end as val) x
     where pr.publication_id = p_id and val is not null and val <> '';
    if v_n = 1 then v_agreed := v_agreed || jsonb_build_object(f, v_vals -> 0 -> 'value');
    elsif v_n > 1 then v_conf := v_conf || jsonb_build_object(f, v_vals);
    end if;
  end loop;
  update public.orie_publications set
    title = v_agreed ->> 'title',
    title_norm = public.orie_norm_text(v_agreed ->> 'title'),
    journal = v_agreed ->> 'journal',
    year = case when v_agreed ->> 'year' ~ '^\d{4}$' then (v_agreed ->> 'year')::int end,
    first_author = v_agreed ->> 'first_author',
    -- identifiers are set at creation / matching; a conflicting identifier is only listed (and kept)
    conflicts = v_conf || case when conflicts ? 'identifier_conflict'
                               then jsonb_build_object('identifier_conflict', conflicts -> 'identifier_conflict') else '{}'::jsonb end
   where id = p_id;
end $$;

-- Stores one provider record (never edited) and links it to a deduplicated publication.
-- p_response_sha256 / p_response_bytes: fingerprint of the raw HTTP response the record was parsed from (required).
-- A record whose parsed metadata is identical to one already stored is not stored again: the existing row (with
-- the fingerprint of the response it was first retrieved from) is kept; the search keeps its own responses'
-- fingerprints in orie_searches.provider_results.
-- Matching order (conservative): DOI, PMID, PMCID, then exact normalised title + first author + year.
-- If identifiers point to different publications, the record is linked to the first match and the
-- disagreement is listed in that publication's conflicts; nothing is merged.
create or replace function public.orie_ingest_record(p_provider text, p_record_id text, p_url text,
                                                     p_retrieved_at timestamptz, p_metadata jsonb,
                                                     p_response_sha256 text, p_response_bytes int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_prov record;
  v_host text := lower(substring(coalesce(p_url, '') from '^https://([^/:?#]+)'));
  v_hash text;
  v_rec uuid;
  v_pub uuid;
  v_by text;
  v_doi text := public.orie_norm_doi(p_metadata ->> 'doi');
  v_pmid text := nullif(p_metadata ->> 'pmid', '');
  v_pmcid text := nullif(upper(p_metadata ->> 'pmcid'), '');
  v_title text := public.orie_norm_text(p_metadata ->> 'title');
  v_author text := public.orie_norm_text(p_metadata -> 'authors' -> 0 ->> 'family');
  v_year text := p_metadata ->> 'year';
  v_other uuid;
begin
  perform public.orie_require_admin();
  select * into v_prov from public.orie_providers where code = p_provider;
  if not found then raise exception 'Unknown provider' using errcode = '22023'; end if;
  if v_host is null or not v_host = any(v_prov.allowed_hosts) then
    raise exception 'Source URL host is not an allowed host of %', p_provider using errcode = '22023';
  end if;
  if p_metadata is null or jsonb_typeof(p_metadata) <> 'object' then raise exception 'metadata must be an object' using errcode = '22023'; end if;
  if v_doi is not null and v_doi !~ '^10\.\d{4,9}/\S+$' then raise exception 'Malformed DOI' using errcode = '22023'; end if;
  if v_pmid is not null and v_pmid !~ '^\d{1,9}$' then raise exception 'Malformed PMID' using errcode = '22023'; end if;
  if v_pmcid is not null and v_pmcid !~ '^PMC\d{1,10}$' then raise exception 'Malformed PMCID' using errcode = '22023'; end if;
  if p_retrieved_at is null or p_retrieved_at > now() + interval '5 minutes' then raise exception 'Invalid retrieval time' using errcode = '22023'; end if;
  if coalesce(p_response_sha256, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'The raw response fingerprint (SHA-256, 64 lowercase hex characters) is required' using errcode = '22023';
  end if;
  if p_response_bytes is null or p_response_bytes not between 1 and 10000000 then
    raise exception 'Invalid raw response size' using errcode = '22023';
  end if;
  v_hash := encode(sha256(convert_to(p_metadata::text, 'UTF8')), 'hex');   -- fingerprint of the parsed metadata
  insert into public.orie_source_records(provider, provider_record_id, source_url, retrieved_at,
                                         response_sha256, response_bytes, metadata_sha256, metadata)
  values (p_provider, p_record_id, p_url, p_retrieved_at, p_response_sha256, p_response_bytes, v_hash, p_metadata)
  on conflict (provider, provider_record_id, metadata_sha256) do nothing
  returning id into v_rec;
  if v_rec is null then   -- identical record already stored: return its publication
    select pr.publication_id into v_pub from public.orie_source_records r
      join public.orie_publication_records pr on pr.source_record_id = r.id
     where r.provider = p_provider and r.provider_record_id = p_record_id and r.metadata_sha256 = v_hash;
    return v_pub;
  end if;

  if v_doi is not null then select id into v_pub from public.orie_publications where doi = v_doi; v_by := 'doi'; end if;
  if v_pub is null and v_pmid is not null then select id into v_pub from public.orie_publications where pmid = v_pmid; v_by := 'pmid'; end if;
  if v_pub is null and v_pmcid is not null then select id into v_pub from public.orie_publications where pmcid = v_pmcid; v_by := 'pmcid'; end if;
  if v_pub is null and v_title is not null and v_author is not null and v_year ~ '^\d{4}$' then
    select p.id into v_pub from public.orie_publications p
     where p.title_norm = v_title and public.orie_norm_text(p.first_author) = v_author and p.year = v_year::int
       and (p.doi is null or v_doi is null) and (p.pmid is null or v_pmid is null)
     limit 1;
    v_by := 'title_author_year';
  end if;
  if v_pub is null then
    insert into public.orie_publications(doi, pmid, pmcid) values (v_doi, v_pmid, v_pmcid) returning id into v_pub;
    v_by := 'new';
  else
    -- Fill identifiers the publication lacks, unless another publication already holds them.
    if v_doi is not null and not exists (select 1 from public.orie_publications where doi = v_doi) then
      update public.orie_publications set doi = v_doi where id = v_pub and doi is null;
    end if;
    if v_pmid is not null and not exists (select 1 from public.orie_publications where pmid = v_pmid) then
      update public.orie_publications set pmid = v_pmid where id = v_pub and pmid is null;
    end if;
    if v_pmcid is not null and not exists (select 1 from public.orie_publications where pmcid = v_pmcid) then
      update public.orie_publications set pmcid = v_pmcid where id = v_pub and pmcid is null;
    end if;
  end if;
  insert into public.orie_publication_records(publication_id, source_record_id, matched_by) values (v_pub, v_rec, v_by);
  perform public.orie_refresh_publication(v_pub);
  -- An identifier that belongs to a different publication is a conflict to resolve by a person.
  select id into v_other from public.orie_publications
   where id <> v_pub and ((v_doi is not null and doi = v_doi) or (v_pmid is not null and pmid = v_pmid)) limit 1;
  if v_other is not null then
    update public.orie_publications set conflicts = conflicts || jsonb_build_object('identifier_conflict',
      coalesce(conflicts -> 'identifier_conflict', '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('provider', p_provider, 'record_id', p_record_id, 'other_publication', v_other)))
     where id = v_pub;
  end if;
  return v_pub;
end $$;

-- ====================================================================
-- 8. Verification RPCs
-- ====================================================================
create or replace function public.orie_submit_reference(p_citation text, p_origin text default 'manual', p_parsed jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.orie_require_admin();
  if p_origin not in ('manual','ai_generated','thesis','publication','search') then
    raise exception 'Unknown origin' using errcode = '22023';
  end if;
  insert into public.orie_references(original_citation, normalized_citation, parsed, origin, ai_generated)
  values (trim(p_citation), public.orie_norm_text(p_citation), coalesce(p_parsed, '{}'), p_origin, p_origin = 'ai_generated')
  returning id into v_id;
  perform public.ocued_audit_write('orie_references', v_id, 'orie_reference_submitted', null,
    jsonb_build_object('origin', p_origin, 'citation', left(p_citation, 300)));
  return v_id;
end $$;

-- Records one verification attempt. The server validates the ten checks and derives the proposed outcome,
-- the matched / mismatched fields, and stores integrity notices found during screening.
create or replace function public.orie_record_attempt(p_reference_id uuid, p_publication_id uuid, p_source_record_ids uuid[],
                                                      p_extracted jsonb, p_checks jsonb, p_identifiers jsonb, p_publisher jsonb,
                                                      p_integrity_screened boolean, p_notices jsonb, p_steps jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_problem text := public.orie_rvp_checks_problem(p_checks);
  v_no int;
  v_id uuid;
  v_outcome text;
  v_publisher jsonb;
  n jsonb;
begin
  perform public.orie_require_admin();
  perform 1 from public.orie_references where id = p_reference_id for update;
  if not found then raise exception 'Reference not found' using errcode = 'P0002'; end if;
  if v_problem is not null then raise exception 'ORIE-RVP-001: %', v_problem using errcode = '22023'; end if;
  if p_publication_id is not null and not exists (select 1 from public.orie_publications where id = p_publication_id) then
    raise exception 'Publication not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from unnest(coalesce(p_source_record_ids, '{}')) s
              where not exists (select 1 from public.orie_source_records r
                                 join public.orie_providers pv on pv.code = r.provider
                                where r.id = s and pv.approved_for_verification)) then
    raise exception 'ORIE-RVP-001: evidence must come from approved verification sources (Crossref, PubMed, PMC, publisher)' using errcode = '22023';
  end if;
  if p_publication_id is not null and not exists (select 1 from unnest(coalesce(p_source_record_ids, '{}')) s
              join public.orie_publication_records pr on pr.source_record_id = s and pr.publication_id = p_publication_id) then
    raise exception 'ORIE-RVP-001: a matched publication needs at least one authoritative record of that publication' using errcode = '22023';
  end if;
  if p_notices is not null and jsonb_typeof(p_notices) <> 'array' then raise exception 'notices must be an array' using errcode = '22023'; end if;
  -- A notice found makes the matching check a notice, whatever the caller sent.
  if jsonb_array_length(coalesce(p_notices, '[]')) > 0 and p_publication_id is null then
    raise exception 'ORIE-RVP-001: an integrity notice must belong to the matched publication' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_notices, '[]')) x where x ->> 'type' = 'retraction')
     and p_checks -> 'retraction' ->> 'status' <> 'notice' then
    raise exception 'ORIE-RVP-001: a retraction notice was supplied but the retraction check is not "notice"' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_notices, '[]')) x where x ->> 'type' in ('correction','erratum','expression_of_concern'))
     and p_checks -> 'correction' ->> 'status' <> 'notice' then
    raise exception 'ORIE-RVP-001: a correction / erratum / expression of concern was supplied but the correction check is not "notice"' using errcode = '22023';
  end if;
  -- Previously recorded notices for the publication count too.
  if p_publication_id is not null and exists (select 1 from public.orie_integrity_notices where publication_id = p_publication_id)
     and not (p_checks -> 'retraction' ->> 'status' = 'notice' or p_checks -> 'correction' ->> 'status' = 'notice') then
    raise exception 'ORIE-RVP-001: this publication has a recorded integrity notice; the screening must report it' using errcode = '22023';
  end if;
  -- Step 6, publisher record. A claimed check must be fully documented; no claim is stored as "not checked".
  if p_publisher is not null and jsonb_typeof(p_publisher) <> 'object' then
    raise exception 'ORIE-RVP-001: publisher evidence must be an object' using errcode = '22023';
  end if;
  if coalesce(p_publisher, '{}'::jsonb) ? 'checked' and (p_publisher -> 'checked') is distinct from 'false'::jsonb then
    if public.orie_publisher_evidence_problem(p_publisher - 'checked_at') is not null then
      raise exception 'ORIE-RVP-001 publisher check: %', public.orie_publisher_evidence_problem(p_publisher - 'checked_at') using errcode = '22023';
    end if;
    v_publisher := jsonb_build_object('checked', true, 'url', p_publisher ->> 'url', 'notes', trim(p_publisher ->> 'notes'),
                                      'checked_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
  else
    if coalesce(p_publisher, '{}'::jsonb) - 'checked' - 'notes' <> '{}'::jsonb then
      raise exception 'ORIE-RVP-001: an address was given but the publisher check is not marked as done' using errcode = '22023';
    end if;
    v_publisher := jsonb_strip_nulls(jsonb_build_object('checked', false, 'notes', nullif(left(trim(coalesce(p_publisher ->> 'notes', '')), 1000), '')));
  end if;
  select coalesce(max(attempt_no), 0) + 1 into v_no from public.orie_verification_attempts where reference_id = p_reference_id;
  v_outcome := public.orie_rvp_outcome(p_checks, p_publication_id is not null, coalesce(p_integrity_screened, false));
  -- Without a documented publisher-record check the evidence supports PARTIALLY VERIFIED at most.
  if v_outcome = 'VERIFIED' and public.orie_publisher_evidence_problem(v_publisher) is not null then
    v_outcome := 'PARTIALLY VERIFIED';
  end if;
  insert into public.orie_verification_attempts(reference_id, attempt_no, protocol_version, publication_id, source_record_ids,
      extracted, checks, identifiers, publisher, integrity_screened, integrity_screened_at, steps,
      matched_fields, mismatched_fields, proposed_outcome, created_by)
  values (p_reference_id, v_no, public.orie_rvp_protocol(), p_publication_id, coalesce(p_source_record_ids, '{}'),
      coalesce(p_extracted, '{}'), p_checks, coalesce(p_identifiers, '{}'), v_publisher,
      coalesce(p_integrity_screened, false), case when p_integrity_screened then now() end, coalesce(p_steps, '[]'),
      array(select k from unnest(public.orie_rvp_check_keys()) k where p_checks -> k ->> 'status' in ('match','clear')),
      array(select k from unnest(public.orie_rvp_check_keys()) k where p_checks -> k ->> 'status' in ('mismatch','notice')),
      v_outcome, auth.uid())
  returning id into v_id;
  for n in select * from jsonb_array_elements(coalesce(p_notices, '[]')) loop
    insert into public.orie_integrity_notices(publication_id, notice_type, notice_url, notice_doi, notice_date, details, source, attempt_id, recorded_by)
    values (p_publication_id, n ->> 'type', nullif(n ->> 'url', ''), public.orie_norm_doi(n ->> 'doi'),
            case when n ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$' then (n ->> 'date')::date end,
            coalesce(nullif(left(n ->> 'details', 2000), ''), n ->> 'type'), coalesce(n ->> 'source', 'manual'), v_id, auth.uid())
    on conflict do nothing;
  end loop;
  update public.orie_references set publication_id = coalesce(p_publication_id, publication_id) where id = p_reference_id;
  perform public.ocued_audit_write('orie_verification_attempts', v_id, 'orie_attempt_recorded', null,
    jsonb_build_object('reference_id', p_reference_id, 'attempt_no', v_no, 'proposed_outcome', v_outcome,
                       'publisher_checked', (v_publisher -> 'checked') = 'true'::jsonb));
  return v_id;
end $$;

-- A person records the decision. VERIFIED only when the latest attempt's evidence supports it,
-- with attestation; a reviewer may lower the outcome, never raise it.
create or replace function public.orie_decide(p_reference_id uuid, p_attempt_id uuid, p_outcome text, p_notes text,
                                              p_attest boolean default false, p_publisher_checked boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  a record;
  v_latest uuid;
  v_id uuid;
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  perform public.orie_require_admin();
  select * into a from public.orie_verification_attempts where id = p_attempt_id and reference_id = p_reference_id;
  if not found then raise exception 'Attempt not found for this reference' using errcode = 'P0002'; end if;
  select id into v_latest from public.orie_verification_attempts where reference_id = p_reference_id order by attempt_no desc limit 1;
  if v_latest <> p_attempt_id then raise exception 'Decide on the latest verification attempt' using errcode = '22023'; end if;
  if p_outcome not in ('VERIFIED','PARTIALLY VERIFIED','UNVERIFIED','RETRACTED OR CORRECTED') then
    raise exception 'Unknown outcome' using errcode = '22023';
  end if;
  if v_notes is null or char_length(v_notes) < 10 then
    raise exception 'Record what you checked (at least 10 characters)' using errcode = '22023';
  end if;
  if a.proposed_outcome = 'RETRACTED OR CORRECTED' and p_outcome <> 'RETRACTED OR CORRECTED' then
    raise exception 'An integrity notice was found: the outcome must be RETRACTED OR CORRECTED' using errcode = '22023';
  end if;
  if p_outcome = 'RETRACTED OR CORRECTED' and a.proposed_outcome <> 'RETRACTED OR CORRECTED' then
    raise exception 'Record the notice in a new attempt first (its URL, date and details)' using errcode = '22023';
  end if;
  if public.orie_outcome_rank(p_outcome) > public.orie_outcome_rank(a.proposed_outcome) then
    raise exception 'The evidence supports % at most', a.proposed_outcome using errcode = '22023';
  end if;
  if p_outcome = 'VERIFIED' then
    if not coalesce(p_attest, false) then
      raise exception 'VERIFIED requires confirming that you reviewed the authoritative records yourself' using errcode = '22023';
    end if;
    if not coalesce(p_publisher_checked, false) then
      raise exception 'VERIFIED requires confirming that you checked the publisher''s record' using errcode = '22023';
    end if;
    if public.orie_publisher_evidence_problem(a.publisher) is not null then
      raise exception 'VERIFIED requires the attempt''s publisher-record evidence: %', public.orie_publisher_evidence_problem(a.publisher)
        using errcode = '22023';
    end if;
    if a.created_at < now() - public.orie_rvp_max_age() then
      raise exception 'This attempt is too old; run a new verification' using errcode = '22023';
    end if;
  end if;
  insert into public.orie_verification_decisions(reference_id, attempt_id, outcome, proposed_outcome, protocol_version,
      reviewer, notes, attested, publisher_checked)
  values (p_reference_id, p_attempt_id, p_outcome, a.proposed_outcome, public.orie_rvp_protocol(), auth.uid(),
      left(v_notes, 5000), coalesce(p_attest, false), coalesce(p_publisher_checked, false))
  returning id into v_id;
  update public.orie_references set current_outcome = p_outcome where id = p_reference_id;
  perform public.ocued_audit_write('orie_verification_decisions', v_id, 'orie_decision', null,
    jsonb_build_object('reference_id', p_reference_id, 'outcome', p_outcome, 'proposed', a.proposed_outcome,
                       'publisher_checked', coalesce(p_publisher_checked, false)));
  return v_id;
end $$;

-- A notice found outside an attempt (e.g. a journal's retraction announcement), checked by a person.
create or replace function public.orie_record_integrity_notice(p_publication_id uuid, p_type text, p_url text, p_date date, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.orie_require_admin();
  if not exists (select 1 from public.orie_publications where id = p_publication_id) then
    raise exception 'Publication not found' using errcode = 'P0002';
  end if;
  if coalesce(p_url, '') !~* '^https://\S+$' then raise exception 'Give the notice''s https address' using errcode = '22023'; end if;
  insert into public.orie_integrity_notices(publication_id, notice_type, notice_url, notice_date, details, source, recorded_by)
  values (p_publication_id, p_type, p_url, p_date, p_details, 'manual', auth.uid()) returning id into v_id;
  update public.orie_references r set current_outcome = 'RETRACTED OR CORRECTED' where r.publication_id = p_publication_id;
  perform public.ocued_audit_write('orie_integrity_notices', v_id, 'orie_notice_recorded', null,
    jsonb_build_object('publication_id', p_publication_id, 'type', p_type, 'url', p_url));
  return v_id;
end $$;

-- ====================================================================
-- 9. Eligibility: the ONE definition of "usable in thesis and publication workflows"
-- ====================================================================
-- Internal (not callable through the API): also used by the Publication Studio trigger, whoever runs it.
create or replace function public.orie_ref_status_internal(p_reference_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  d record;
  a record;
  v_latest_attempt uuid;
  v_notice boolean;
begin
  select * into d from public.orie_verification_decisions where reference_id = p_reference_id order by decided_at desc, id desc limit 1;
  if not found then return jsonb_build_object('eligible', false, 'reason', 'no ORIE-RVP-001 decision'); end if;
  select * into a from public.orie_verification_attempts where id = d.attempt_id;
  select id into v_latest_attempt from public.orie_verification_attempts where reference_id = p_reference_id order by attempt_no desc limit 1;
  select exists (select 1 from public.orie_integrity_notices n where n.publication_id = a.publication_id) into v_notice;
  return jsonb_build_object('outcome', d.outcome, 'decided_at', d.decided_at, 'reviewer', d.reviewer,
    'protocol_version', d.protocol_version, 'publication_id', a.publication_id,
    'publisher_checked', d.publisher_checked and public.orie_publisher_evidence_problem(a.publisher) is null,
    'eligible', d.outcome = 'VERIFIED' and d.attested and d.reviewer is not null
                and d.publisher_checked and public.orie_publisher_evidence_problem(a.publisher) is null
                and d.protocol_version = public.orie_rvp_protocol()
                and a.proposed_outcome = 'VERIFIED' and a.integrity_screened and a.publication_id is not null
                and public.orie_rvp_checks_problem(a.checks) is null
                and v_latest_attempt = a.id and not v_notice
                and d.decided_at >= now() - public.orie_rvp_max_age(),
    'reason', case
      when d.outcome <> 'VERIFIED' then 'outcome is ' || d.outcome
      when v_notice then 'an integrity notice (retraction, correction, erratum or expression of concern) is recorded'
      when v_latest_attempt <> a.id then 'a newer verification attempt is awaiting a decision'
      when d.decided_at < now() - public.orie_rvp_max_age() then 'verification is stale (older than ' || public.orie_rvp_max_age()::text || ')'
      when d.protocol_version <> public.orie_rvp_protocol() then 'decided under another protocol version'
      when not (d.publisher_checked and public.orie_publisher_evidence_problem(a.publisher) is null)
        then 'the publisher-record check is missing or incomplete'
      when not (d.attested and a.integrity_screened and a.publication_id is not null and a.proposed_outcome = 'VERIFIED') then 'verification evidence is incomplete'
      else null end);
end $$;

create or replace function public.orie_ref_eligible_internal(p_reference_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((public.orie_ref_status_internal(p_reference_id) ->> 'eligible')::boolean, false)
$$;

-- API versions: administrators only.
create or replace function public.orie_reference_status(p_reference_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  return public.orie_ref_status_internal(p_reference_id);
end $$;
create or replace function public.orie_reference_eligible(p_reference_id uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  return public.orie_ref_eligible_internal(p_reference_id);
end $$;

-- Link a Thesis Production project reference to an ORIE reference. Identifiers must agree.
create or replace function public.orie_link_project_reference(p_project_reference_id uuid, p_reference_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  pr record;
  pub record;
begin
  perform public.orie_require_admin();
  select * into pr from public.production_references where id = p_project_reference_id;
  if not found then raise exception 'Project reference not found' using errcode = 'P0002'; end if;
  select p.* into pub from public.orie_references r left join public.orie_publications p on p.id = r.publication_id where r.id = p_reference_id;
  if not found then raise exception 'ORIE reference not found' using errcode = 'P0002'; end if;
  if pub.id is null then raise exception 'Verify the ORIE reference (match a publication) before linking it' using errcode = '22023'; end if;
  if (pr.doi is not null and pub.doi is not null and public.orie_norm_doi(pr.doi) <> pub.doi)
     or (pr.pmid is not null and pub.pmid is not null and pr.pmid <> pub.pmid) then
    raise exception 'The project reference''s DOI / PMID does not match the ORIE publication' using errcode = '22023';
  end if;
  if pr.doi is null and pr.pmid is null then
    raise exception 'The project reference needs its DOI or PMID to be linked' using errcode = '22023';
  end if;
  if (pr.doi is not null and pub.doi is null) or (pr.pmid is not null and pub.pmid is null and pr.doi is null) then
    raise exception 'The ORIE publication has no matching identifier for this project reference' using errcode = '22023';
  end if;
  insert into public.orie_project_references(project_reference_id, reference_id, linked_by)
  values (p_project_reference_id, p_reference_id, auth.uid())
  on conflict (project_reference_id) do update set reference_id = excluded.reference_id, linked_by = excluded.linked_by, linked_at = now();
  perform public.ocued_audit_write('orie_project_references', p_project_reference_id, 'orie_reference_linked', null,
    jsonb_build_object('reference_id', p_reference_id, 'project_id', pr.project_id));
end $$;

-- What thesis AI may cite: only project references explicitly linked to an ORIE reference that is
-- eligible now. Legacy note-only "verified" status is NOT used. Called by thesis-ai-draft (fails closed).
create or replace function public.orie_eligible_project_references(p_project_id uuid)
returns table(project_reference_id uuid, citation text, doi text, pmid text, url text, orie_reference_id uuid, decided_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  return query
    select pr.id, pr.citation, pr.doi, pr.pmid, pr.url, l.reference_id,
           (public.orie_ref_status_internal(l.reference_id) ->> 'decided_at')::timestamptz
      from public.production_references pr
      join public.orie_project_references l on l.project_reference_id = pr.id
     where pr.project_id = p_project_id
       and pr.verification_status <> 'rejected'
       and public.orie_ref_eligible_internal(l.reference_id)
     order by pr.created_at;
end $$;

-- ====================================================================
-- 10. Publication Studio gate (ORIE-owned; removed with ORIE)
-- ====================================================================
-- The manuscript's reference-list entries (same reading as migration 006's prod_pub_reference_check).
create or replace function public.orie_pub_reference_entries(p_manuscript text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_lines text[] := regexp_split_to_array(replace(coalesce(p_manuscript, ''), E'\r', ''), E'\n');
  v_n int := coalesce(array_length(v_lines, 1), 0);
  v_start int;
  v_entries text[] := '{}';
  v_line text;
  v_m text[];
  v_prev_blank boolean := true;
begin
  for i in reverse v_n .. 1 loop
    if v_lines[i] ~* '^\s*(references|reference list|bibliography)\s*:?\s*$' then v_start := i; exit; end if;
  end loop;
  if v_start is null then return null; end if;
  for i in v_start + 1 .. v_n loop
    v_line := trim(v_lines[i]);
    if v_line = '' then v_prev_blank := true; continue; end if;
    exit when v_line ~* '^(tables?|figures?|figure legends?|appendix|appendices|supplementary)\M';
    v_m := regexp_match(v_line, '^\[?(\d{1,3})[\].)]?\s+(.+)$');
    if v_m is not null then v_entries := v_entries || v_m[2];
    elsif v_prev_blank or cardinality(v_entries) = 0 then v_entries := v_entries || v_line;
    else v_entries[cardinality(v_entries)] := v_entries[cardinality(v_entries)] || ' ' || v_line;
    end if;
    v_prev_blank := false;
  end loop;
  return v_entries;
end $$;

-- Per-entry ORIE status of a package's references. Every entry, and every DOI / PMID anywhere in the text,
-- must belong to a project reference linked to an ORIE reference that is eligible now.
create or replace function public.orie_pub_reference_audit(p_project_id uuid, p_text text, p_manuscript text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_entries text[] := public.orie_pub_reference_entries(p_manuscript);
  v_refs jsonb;
  v_entry text;
  v_norm text;
  v_rows jsonb := '[]'::jsonb;
  v_ok boolean;
  v_reason text;
  v_bad int := 0;
  v_ids text[] := '{}';
  v_x text;
begin
  -- The project's references with their ORIE eligibility, evaluated once.
  select coalesce(jsonb_agg(jsonb_build_object(
           'citation', pr.citation, 'doi', public.orie_norm_doi(pr.doi), 'pmid', pr.pmid,
           'eligible', coalesce(l.reference_id is not null and public.orie_ref_eligible_internal(l.reference_id), false),
           'reason', case when l.reference_id is null then 'not linked to an ORIE reference'
                          else public.orie_ref_status_internal(l.reference_id) ->> 'reason' end)), '[]'::jsonb)
    into v_refs
    from public.production_references pr
    left join public.orie_project_references l on l.project_reference_id = pr.id
   where pr.project_id = p_project_id and pr.verification_status <> 'rejected';
  foreach v_entry in array coalesce(v_entries, '{}') loop
    v_norm := lower(regexp_replace(v_entry, '[^[:alnum:]]+', '', 'g'));
    select bool_or(t.eligible), string_agg(distinct t.reason, '; ') filter (where not t.eligible)
      into v_ok, v_reason
      from jsonb_to_recordset(v_refs) as t(citation text, doi text, pmid text, eligible boolean, reason text)
     where (t.doi is not null and position(t.doi in lower(v_entry)) > 0)
        or (t.pmid is not null and v_entry ~* ('PMID:?\s*' || t.pmid || '([^0-9]|$)'))
        or (char_length(lower(regexp_replace(t.citation, '[^[:alnum:]]+', '', 'g'))) >= 20
            and position(lower(regexp_replace(t.citation, '[^[:alnum:]]+', '', 'g')) in v_norm) > 0);
    if not coalesce(v_ok, false) then v_bad := v_bad + 1; end if;
    v_rows := v_rows || jsonb_build_object('entry', left(v_entry, 160), 'eligible', coalesce(v_ok, false),
      'reason', case when v_ok then null when v_ok is null then 'no matching project reference' else v_reason end);
  end loop;
  -- Identifiers anywhere in the text.
  for v_x in select distinct lower(regexp_replace(m[1], '\.+$', '')) from regexp_matches(coalesce(p_text, ''), '(10\.\d{4,9}/[^\s"''<>\]),;]+)', 'g') m loop
    if not exists (select 1 from jsonb_to_recordset(v_refs) as t(doi text, eligible boolean) where t.doi = v_x and t.eligible) then
      v_ids := v_ids || ('DOI ' || v_x);
    end if;
  end loop;
  for v_x in select distinct m[1] from regexp_matches(coalesce(p_text, ''), 'PMID:?\s*(\d{1,9})', 'gi') m loop
    if not exists (select 1 from jsonb_to_recordset(v_refs) as t(pmid text, eligible boolean) where t.pmid = v_x and t.eligible) then
      v_ids := v_ids || ('PMID ' || v_x);
    end if;
  end loop;
  return jsonb_build_object('protocol', public.orie_rvp_protocol(),
    'reference_list', v_entries is not null and cardinality(v_entries) > 0,
    'entries', v_rows, 'ineligible_entries', v_bad, 'ineligible_identifiers', to_jsonb(v_ids),
    'blocking', v_entries is null or cardinality(v_entries) = 0 or v_bad > 0 or cardinality(v_ids) > 0,
    'checked_at', now());
end $$;

-- For the page: the ORIE status of a package's references.
create or replace function public.orie_publication_reference_report(p_publication_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p record;
begin
  perform public.orie_require_admin();
  select * into p from public.production_publications where id = p_publication_id;
  if not found then raise exception 'Publication package not found' using errcode = 'P0002'; end if;
  return public.orie_pub_reference_audit(p.project_id, p.manuscript || E'\n' || p.cover_letter, p.manuscript);
end $$;

-- Approval and submission are refused unless every cited reference passes ORIE-RVP-001 now.
-- Draft editing and the other transitions are unaffected.
create or replace function public.orie_pub_reference_gate() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if tg_op = 'UPDATE' and new.status in ('approved','submitted') and new.status is distinct from old.status then
    v := public.orie_pub_reference_audit(new.project_id, new.manuscript || E'\n' || new.cover_letter, new.manuscript);
    if (v ->> 'blocking')::boolean then
      raise exception 'ORIE-RVP-001: % refused: %', case new.status when 'approved' then 'approval' else 'submission' end,
        concat_ws('; ',
          case when not (v ->> 'reference_list')::boolean then 'no reference list' end,
          case when (v ->> 'ineligible_entries')::int > 0 then (v ->> 'ineligible_entries') || ' reference(s) not ORIE-RVP-001 VERIFIED, current and free of integrity notices' end,
          case when jsonb_array_length(v -> 'ineligible_identifiers') > 0 then 'identifiers not ORIE-verified: ' ||
            (select string_agg(x, ', ') from jsonb_array_elements_text(v -> 'ineligible_identifiers') x) end)
        using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orie_pub_reference_gate on public.production_publications;
create trigger orie_pub_reference_gate before update on public.production_publications
  for each row execute function public.orie_pub_reference_gate();

-- ====================================================================
-- 11. Statements
-- ====================================================================
create or replace function public.orie_set_statement_status(p_id uuid, p_status text, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_notes text := nullif(trim(coalesce(p_notes, '')), '');
begin
  perform public.orie_require_admin();
  select * into s from public.orie_statements where id = p_id for update;
  if not found then raise exception 'Statement not found' using errcode = 'P0002'; end if;
  if p_status = 'approved' then
    if v_notes is null or char_length(v_notes) < 10 then
      raise exception 'Record what you checked before approving (at least 10 characters)' using errcode = '22023';
    end if;
    if not exists (select 1 from public.orie_statement_sources where statement_id = p_id and relation = 'supports') then
      raise exception 'A statement needs at least one supporting publication' using errcode = '22023';
    end if;
    -- Every cited publication must have a reference that passes ORIE-RVP-001 now.
    if exists (select 1 from public.orie_statement_sources ss where ss.statement_id = p_id
                and not exists (select 1 from public.orie_references r where r.publication_id = ss.publication_id
                                and public.orie_ref_eligible_internal(r.id))) then
      raise exception 'Every cited publication must be ORIE-RVP-001 VERIFIED (current, no integrity notice)' using errcode = '22023';
    end if;
    if s.certainty_label = 'established' and (select count(*) from public.orie_statement_sources where statement_id = p_id and relation = 'supports') < 2 then
      raise exception 'Label a statement "established" only with at least two supporting publications' using errcode = '22023';
    end if;
    update public.orie_statements set status = 'approved', approved_by = auth.uid(), approved_at = now(), approval_notes = v_notes where id = p_id;
  elsif p_status in ('draft','withdrawn') then
    if p_status = 'withdrawn' and v_notes is null then raise exception 'Say why the statement is withdrawn' using errcode = '22023'; end if;
    update public.orie_statements set status = p_status, approved_by = null, approved_at = null, approval_notes = v_notes where id = p_id;
  else
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  perform public.ocued_audit_write('orie_statements', p_id, 'orie_statement_' || p_status, null, jsonb_build_object('notes', v_notes));
end $$;

-- ====================================================================
-- 12. RLS and privileges: administrators only
-- ====================================================================
do $$
declare t text;
begin
  foreach t in array array['orie_providers','orie_searches','orie_source_records','orie_publications','orie_publication_records',
                           'orie_references','orie_verification_attempts','orie_verification_decisions','orie_integrity_notices',
                           'orie_project_references','orie_topics','orie_evidence_entries','orie_quality_appraisals',
                           'orie_statements','orie_statement_sources','orie_research_projects','orie_matrix_rows','orie_research_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I no force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "orie admin reads %1$s" on public.%1$I', t);
    execute format('create policy "orie admin reads %1$s" on public.%1$I for select to authenticated using (public.is_ocued_admin())', t);
  end loop;
  -- Directly editable content (admins only): evidence, appraisals, statements, workspace.
  foreach t in array array['orie_topics','orie_evidence_entries','orie_quality_appraisals','orie_statements',
                           'orie_statement_sources','orie_research_projects','orie_matrix_rows','orie_research_notes'] loop
    execute format('drop policy if exists "orie admin adds %1$s" on public.%1$I', t);
    execute format('create policy "orie admin adds %1$s" on public.%1$I for insert to authenticated with check (public.is_ocued_admin())', t);
  end loop;
  foreach t in array array['orie_topics','orie_evidence_entries','orie_statements','orie_research_projects','orie_matrix_rows'] loop
    execute format('drop policy if exists "orie admin edits %1$s" on public.%1$I', t);
    execute format('create policy "orie admin edits %1$s" on public.%1$I for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin())', t);
  end loop;
  execute 'drop policy if exists "orie admin removes orie_statement_sources" on public.orie_statement_sources';
  execute 'create policy "orie admin removes orie_statement_sources" on public.orie_statement_sources for delete to authenticated using (public.is_ocued_admin())';
  execute 'drop policy if exists "orie admin removes orie_matrix_rows" on public.orie_matrix_rows';
  execute 'create policy "orie admin removes orie_matrix_rows" on public.orie_matrix_rows for delete to authenticated using (public.is_ocued_admin())';
end $$;

grant insert (subspecialty, name, parent_id, description) on public.orie_topics to authenticated;
grant update (name, description) on public.orie_topics to authenticated;
grant insert (publication_id, topic_id, study_design, population, intervention, comparator, outcomes, main_findings,
              limitations, conflicting_findings, evidence_status, status_rationale) on public.orie_evidence_entries to authenticated;
grant update (topic_id, study_design, population, intervention, comparator, outcomes, main_findings,
              limitations, conflicting_findings, evidence_status, status_rationale) on public.orie_evidence_entries to authenticated;
grant insert (entry_id, tool, judgement) on public.orie_quality_appraisals to authenticated;
grant insert (topic_id, statement, certainty_label) on public.orie_statements to authenticated;
grant update (topic_id, statement, certainty_label) on public.orie_statements to authenticated;
grant insert (statement_id, publication_id, relation), delete on public.orie_statement_sources to authenticated;
grant insert (title, question, question_type, pico, design_plan, methodology_notes, statistics_plan, gaps, production_project_id)
  on public.orie_research_projects to authenticated;
grant update (title, question, question_type, pico, design_plan, methodology_notes, statistics_plan, gaps, production_project_id, status)
  on public.orie_research_projects to authenticated;
grant insert (research_project_id, publication_id, design, population, intervention, comparator, outcomes, findings, limitations, notes),
      delete on public.orie_matrix_rows to authenticated;
grant update (design, population, intervention, comparator, outcomes, findings, limitations, notes) on public.orie_matrix_rows to authenticated;
grant insert (research_project_id, kind, body, support, publication_ids) on public.orie_research_notes to authenticated;

-- Functions: internal helpers and trigger functions are not callable from the API; RPCs need a login
-- (and check is_ocued_admin() themselves).
do $$
declare f text;
begin
  foreach f in array array[
    'public.orie_immutable()', 'public.orie_note_guard()', 'public.orie_statement_guard()', 'public.orie_statement_source_guard()',
    'public.orie_refresh_publication(uuid)', 'public.orie_pub_reference_gate()', 'public.orie_pub_reference_audit(uuid,text,text)',
    'public.orie_ref_status_internal(uuid)', 'public.orie_ref_eligible_internal(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.orie_rvp_protocol()', 'public.orie_rvp_max_age()', 'public.orie_norm_text(text)', 'public.orie_norm_doi(text)',
    'public.orie_rvp_check_keys()', 'public.orie_rvp_checks_problem(jsonb)', 'public.orie_publisher_evidence_problem(jsonb)',
    'public.orie_rvp_outcome(jsonb,boolean,boolean)',
    'public.orie_outcome_rank(text)', 'public.orie_pub_reference_entries(text)', 'public.orie_require_admin()',
    'public.orie_cached_search(text,integer)', 'public.orie_record_search(jsonb,text,text[],text,jsonb,uuid[])',
    'public.orie_record_provider_status(text,boolean,text)', 'public.orie_ingest_record(text,text,text,timestamptz,jsonb,text,integer)',
    'public.orie_submit_reference(text,text,jsonb)',
    'public.orie_record_attempt(uuid,uuid,uuid[],jsonb,jsonb,jsonb,jsonb,boolean,jsonb,jsonb)',
    'public.orie_decide(uuid,uuid,text,text,boolean,boolean)', 'public.orie_record_integrity_notice(uuid,text,text,date,text)',
    'public.orie_reference_status(uuid)', 'public.orie_reference_eligible(uuid)', 'public.orie_link_project_reference(uuid,uuid)',
    'public.orie_eligible_project_references(uuid)', 'public.orie_publication_reference_report(uuid)',
    'public.orie_set_statement_status(uuid,text,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
