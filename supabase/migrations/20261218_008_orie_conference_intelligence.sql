-- OcuEd migration 008: ORIE Conference Intelligence (ADMIN-ONLY)
-- ------------------------------------------------------------------
-- Apply after 007. One transaction; safe to re-run. Built from the reviewed Phase 1 draft
-- (docs/orie/orie_conference_intelligence.draft.sql, docs/ORIE_CONFERENCE_INTELLIGENCE.md) with these
-- deliberate changes:
--   * public.conferences is NOT altered (no new columns). The draft added 7 nullable columns; that would make
--     the core calendar depend on ORIE and make an ORIE rollback destroy calendar data. Publication maps to
--     the calendar's existing columns; organiser, venue and abstract deadline stay in the ORIE record.
--   * Sources need, before they can be enabled: an official-source attestation, a robots.txt review that
--     allows the scan, and a terms-of-use review. Changing a source's URLs or hosts clears all three.
--   * Host allowlists are validated: DNS names only (no IP literals, no localhost / .local / .internal /
--     .arpa names), and every base/feed/scan URL must be https:// on an allowed host, without user info
--     or a port.
--   * Scans go through orie_start_scan / orie_ingest_discovery / orie_finish_scan (called by the
--     orie-conference-scan Edge Function with the admin's own JWT). A discovered fact is stored only with
--     its evidence (snippet + locator); fields without evidence are dropped and reported.
--   * Change detection: a discovery that matches an existing record never changes it; each differing
--     field becomes a PENDING change for a person to accept or dismiss.
--   * Possible duplicates of manual calendar entries are flagged and block approval until resolved.
--   * Discoveries are immutable; change logs are append-only (only the review fields of a pending change
--     can be set, once); history foreign keys are ON DELETE RESTRICT (no cascades).
--   * AI-assisted extraction is refused (AI is off in ORIE v1; see docs/orie/ARCHITECTURE.md).
-- Owned objects: orie_conference_* tables, orie_conferences, the functions below, and ONE trigger on
-- public.conferences (orie_guard_calendar). Removed by deploy/orie/97_orie_rollback.sql (no CASCADE).
-- Manual conference management (Update Conferences) and the student calendar work exactly as before.
begin;

do $$
begin
  if to_regprocedure('public.orie_require_admin()') is null or to_regclass('public.conferences') is null then
    raise exception 'OcuEd ORIE 008: apply migrations 001-007 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Helpers (pure)
-- ---------------------------------------------------------------------------
-- Duplicate key: normalised name without years, ordinals and filler words, plus the edition year.
-- 'AIOS 85th Annual Conference 2027' -> 'aios|2027'.
create or replace function public.orie_dedupe_key(p_name text, p_year int)
returns text language sql immutable set search_path = '' as $$
  select nullif(trim(regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', ' ', 'g'),
             '\m((19|20)[0-9]{2}|[0-9]+(st|nd|rd|th)|annual|conference|congress|meeting|the|of|and|for|in)\M', ' ', 'g'),
           '\s+', ' ', 'g')), '') || '|' || coalesce(p_year::text, '?')
$$;

-- Date checks. Returns issue codes; empty array = valid.
create or replace function public.orie_date_issues(p_start date, p_end date, p_registration date,
  p_abstract date, p_today date)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(code order by code), '{}') from (
    select 'start_date_missing' as code where p_start is null
    union all select 'end_before_start' where p_end < p_start
    union all select 'registration_after_end' where p_registration > coalesce(p_end, p_start)
    union all select 'abstract_after_start' where p_abstract > p_start
    union all select 'already_ended' where coalesce(p_end, p_start) < p_today
    union all select 'start_more_than_3_years_ahead' where p_start > p_today + interval '3 years'
    union all select 'longer_than_14_days' where p_end > p_start + 14
  ) issues
$$;

-- A public DNS host name: letters/digits/hyphens in dot-separated labels, at least two labels, a
-- top-level label with a letter (so no IPv4 literal), never an IPv6 literal, never a local name.
create or replace function public.orie_host_ok(p_host text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    p_host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
    and char_length(p_host) <= 253
    and p_host !~ '(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$', false)
$$;

-- Host of an https:// URL, or NULL when the URL is not https, has user info, a port, or a bad host.
create or replace function public.orie_https_host(p_url text)
returns text language sql immutable set search_path = '' as $$
  select case when h is not null and public.orie_host_ok(h) then h end
    from (select lower(substring(coalesce(p_url, '') from '^https://([^/?#@:]+)(?:[/?#]|$)')) as h) x
$$;

-- ---------------------------------------------------------------------------
-- 2. Sources: disabled until attested official AND robots.txt / terms reviewed.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_sources (
  id uuid primary key default gen_random_uuid(),
  short_code text not null unique check (short_code ~ '^[A-Z0-9_-]{2,30}$'),
  name text not null check (char_length(name) between 2 and 200),
  organisation text not null check (char_length(organisation) between 2 and 200),
  scope text not null check (scope in ('international', 'national', 'state', 'regional', 'university', 'subspecialty')),
  country text, state text,
  base_url text not null check (base_url ~* '^https://'),
  allowed_hosts text[] not null check (cardinality(allowed_hosts) between 1 and 10),
  access_method text not null check (access_method in ('rss', 'atom', 'ical', 'json_api', 'jsonld', 'html', 'manual')),
  feed_url text check (feed_url is null or feed_url ~* '^https://'),
  scan_urls text[] not null default '{}' check (cardinality(scan_urls) <= 20),
  scan_interval interval not null default interval '7 days' check (scan_interval >= interval '1 day'),
  enabled boolean not null default false,
  is_official boolean not null default false,
  official_evidence text check (official_evidence is null or char_length(official_evidence) <= 1000),
  official_verified_by uuid, official_verified_at timestamptz,
  robots_allows boolean,                       -- NULL = not reviewed
  robots_notes text check (robots_notes is null or char_length(robots_notes) <= 1000),
  terms_allow boolean,                         -- NULL = not reviewed
  terms_notes text check (terms_notes is null or char_length(terms_notes) <= 1000),
  policy_reviewed_by uuid, policy_reviewed_at timestamptz,
  last_scan_at timestamptz, last_success_at timestamptz,
  consecutive_failures int not null default 0,
  last_content_hash text,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orie_sources_enabled_needs_review check (not enabled or (is_official and robots_allows is true and terms_allow is true))
);

-- URL / host validation, and: changing where a source points clears its attestation and reviews.
create or replace function public.orie_source_guard() returns trigger
language plpgsql set search_path = '' as $$
declare u text; h text;
begin
  new.allowed_hosts := (select coalesce(array_agg(distinct lower(trim(x))), '{}') from unnest(new.allowed_hosts) x);
  if exists (select 1 from unnest(new.allowed_hosts) x where not public.orie_host_ok(x)) then
    raise exception 'Allowed hosts must be public DNS names (no IP addresses, ports or local names)' using errcode = '22023';
  end if;
  foreach u in array array[new.base_url, new.feed_url] || new.scan_urls loop
    continue when u is null;
    h := public.orie_https_host(u);
    if h is null or not h = any(new.allowed_hosts) then
      raise exception 'Every source URL must be https:// on an allowed host (%)', left(u, 200) using errcode = '22023';
    end if;
  end loop;
  if tg_op = 'UPDATE' and (new.base_url, new.allowed_hosts, new.feed_url, new.scan_urls)
       is distinct from (old.base_url, old.allowed_hosts, old.feed_url, old.scan_urls) then
    new.enabled := false; new.is_official := false;
    new.official_evidence := null; new.official_verified_by := null; new.official_verified_at := null;
    new.robots_allows := null; new.robots_notes := null; new.terms_allow := null; new.terms_notes := null;
    new.policy_reviewed_by := null; new.policy_reviewed_at := null;
  end if;
  if tg_op = 'INSERT' and public.ocued_is_api_call() then
    new.enabled := false; new.is_official := false; new.robots_allows := null; new.terms_allow := null;
    new.created_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists orie_source_guard on public.orie_conference_sources;
create trigger orie_source_guard before insert or update on public.orie_conference_sources
  for each row execute function public.orie_source_guard();

-- ---------------------------------------------------------------------------
-- 3. Scan logs: one row per scan of one source (written by RPCs only).
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_scan_logs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.orie_conference_sources(id) on delete restrict,
  trigger_kind text not null check (trigger_kind in ('manual', 'scheduled', 'test')),
  triggered_by uuid default auth.uid(),
  status text not null default 'running' check (status in ('running', 'succeeded', 'partial', 'failed', 'skipped')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  urls_fetched int not null default 0,
  bytes_fetched bigint not null default 0,
  items_found int not null default 0,
  discoveries_created int not null default 0,
  discoveries_unchanged int not null default 0,
  content_hash text,
  extractor_version text,
  ai_used boolean not null default false check (not ai_used),
  ai_provider text,
  errors jsonb not null default '[]'::jsonb,
  check (finished_at is null or finished_at >= started_at)
);
create index if not exists orie_scan_logs_source_idx on public.orie_conference_scan_logs(source_id, started_at desc);

-- ---------------------------------------------------------------------------
-- 4. orie_conferences: the canonical intelligence record and its review workflow.
--    Unknown facts stay NULL. Never filled by guesswork.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conferences (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'discovered' check (status in
    ('discovered', 'verification', 'pending_approval', 'approved', 'published', 'rejected', 'archived')),
  origin text not null default 'manual' check (origin in ('discovered', 'manual', 'adopted')),
  name text not null check (char_length(name) between 2 and 200),
  organiser text check (organiser is null or char_length(organiser) <= 200),
  edition_year int check (edition_year is null or edition_year between 2000 and 2100),
  start_date date, end_date date,
  venue text check (venue is null or char_length(venue) <= 300),
  city text check (city is null or char_length(city) <= 120),
  state text check (state is null or char_length(state) <= 120),
  country text check (country is null or char_length(country) <= 120),
  registration_deadline date, abstract_deadline date,
  fees_text text check (fees_text is null or char_length(fees_text) <= 300),
  official_website text check (official_website is null or official_website ~* '^https?://'),
  registration_url text check (registration_url is null or registration_url ~* '^https?://'),
  source_url text check (source_url is null or source_url ~* '^https?://'),
  subspecialties text[] not null default '{}',
  scope text check (scope is null or scope in ('international', 'national', 'state', 'regional', 'university', 'subspecialty')),
  primary_source_id uuid references public.orie_conference_sources(id) on delete restrict,
  dedupe_key text generated always as (public.orie_dedupe_key(name, coalesce(edition_year, extract(year from start_date)::int))) stored,
  -- Where each current value came from: {"start_date": {"by": "scanner", "discovery_id": "..."}} or {"by": "admin", ...}.
  field_provenance jsonb not null default '{}'::jsonb,
  official_source_verified boolean not null default false,
  dates_verified boolean not null default false,
  verification_notes text check (verification_notes is null or char_length(verification_notes) <= 2000),
  verified_by uuid, verified_at timestamptz,
  approved_by uuid, approved_at timestamptz,
  published_by uuid, published_at timestamptz,
  status_reason text check (status_reason is null or char_length(status_reason) <= 1000),
  duplicate_of uuid references public.orie_conferences(id) on delete restrict,
  possible_calendar_duplicate uuid references public.conferences(id) on delete set null,
  sync_required boolean not null default false,
  conference_id uuid unique references public.conferences(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  check (duplicate_of is null or duplicate_of <> id)
);
create index if not exists orie_conferences_status_idx on public.orie_conferences(status, start_date);
create index if not exists orie_conferences_dedupe_idx on public.orie_conferences(dedupe_key);

-- ---------------------------------------------------------------------------
-- 5. Discoveries: what one scan extracted from one URL, with evidence. Immutable.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_discoveries (
  id uuid primary key default gen_random_uuid(),
  scan_log_id uuid references public.orie_conference_scan_logs(id) on delete restrict,
  source_id uuid not null references public.orie_conference_sources(id) on delete restrict,
  source_url text not null check (source_url ~* '^https://'),
  fetched_at timestamptz not null default now(),
  extraction_method text not null check (extraction_method in
    ('jsonld', 'ical', 'rss', 'json_api', 'html_rules', 'ai_assisted', 'manual')),
  extractor_version text,
  name text, organiser text, edition_year int,
  start_date date, end_date date,
  venue text, city text, state text, country text,
  registration_deadline date, abstract_deadline date,
  fees_text text, official_website text, registration_url text,
  subspecialties text[] not null default '{}',
  evidence jsonb not null default '{}'::jsonb,
  field_confidence jsonb not null default '{}'::jsonb,
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  validation_issues text[] not null default '{}',
  dropped_fields text[] not null default '{}',
  content_hash text not null,
  fingerprint text not null,
  raw_excerpt text check (raw_excerpt is null or char_length(raw_excerpt) <= 20000),
  dedupe_key text generated always as (public.orie_dedupe_key(name, coalesce(edition_year, extract(year from start_date)::int))) stored,
  conference_id uuid references public.orie_conferences(id) on delete restrict,
  match_status text not null default 'new' check (match_status in ('new', 'matched', 'possible_duplicate', 'ignored')),
  created_at timestamptz not null default now(),
  unique (source_id, source_url, fingerprint)
);
create index if not exists orie_discoveries_conference_idx on public.orie_conference_discoveries(conference_id);
create index if not exists orie_discoveries_dedupe_idx on public.orie_conference_discoveries(dedupe_key);
create index if not exists orie_discoveries_scan_idx on public.orie_conference_discoveries(scan_log_id);

-- ---------------------------------------------------------------------------
-- 6. Change logs: append-only history (field, status, publication, detected changes).
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_change_logs (
  id bigint generated always as identity primary key,
  conference_id uuid not null references public.orie_conferences(id) on delete restrict,
  discovery_id uuid references public.orie_conference_discoveries(id) on delete restrict,
  change_type text not null check (change_type in
    ('field_change', 'status_change', 'source_change', 'publish', 'unpublish', 'merge', 'note')),
  field_name text,
  old_value jsonb, new_value jsonb,
  detected_by text not null check (detected_by in ('scanner', 'admin', 'system')),
  actor uuid default auth.uid(),
  review_status text not null default 'not_applicable' check (review_status in ('pending', 'accepted', 'dismissed', 'not_applicable')),
  reviewed_by uuid, reviewed_at timestamptz,
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists orie_change_logs_conf_idx on public.orie_conference_change_logs(conference_id, created_at desc);
create index if not exists orie_change_logs_pending_idx on public.orie_conference_change_logs(review_status) where review_status = 'pending';

create or replace function public.orie_change_log_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Conference history is append-only' using errcode = '42501'; end if;
  if old.review_status <> 'pending' or new.review_status not in ('accepted', 'dismissed')
     or (new.id, new.conference_id, new.discovery_id, new.change_type, new.field_name, new.old_value, new.new_value,
         new.detected_by, new.actor, new.created_at)
        is distinct from (old.id, old.conference_id, old.discovery_id, old.change_type, old.field_name, old.old_value,
         old.new_value, old.detected_by, old.actor, old.created_at) then
    raise exception 'Conference history is append-only (only a pending change can be reviewed, once)' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists orie_change_log_guard on public.orie_conference_change_logs;
create trigger orie_change_log_guard before update or delete on public.orie_conference_change_logs
  for each row execute function public.orie_change_log_guard();
drop trigger if exists orie_immutable on public.orie_conference_discoveries;
create trigger orie_immutable before update or delete on public.orie_conference_discoveries
  for each row execute function public.orie_immutable();

drop trigger if exists orie_sources_touch on public.orie_conference_sources;
create trigger orie_sources_touch before update on public.orie_conference_sources
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists orie_conferences_touch on public.orie_conferences;
create trigger orie_conferences_touch before update on public.orie_conferences
  for each row execute function public.ocued_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Records created through the API are manual drafts; fact edits are logged, re-open verification,
--    and flag a published record for re-sync (the calendar keeps the last approved values).
-- ---------------------------------------------------------------------------
create or replace function public.orie_conference_insert_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() then
    new.status := 'discovered'; new.origin := 'manual';
    new.official_source_verified := false; new.dates_verified := false; new.verification_notes := null;
    new.verified_by := null; new.verified_at := null; new.approved_by := null; new.approved_at := null;
    new.published_by := null; new.published_at := null; new.duplicate_of := null; new.possible_calendar_duplicate := null;
    new.sync_required := false; new.conference_id := null; new.created_by := auth.uid();
    new.field_provenance := jsonb_build_object('*', jsonb_build_object('by', 'admin', 'user', auth.uid(), 'at', now()));
  end if;
  return new;
end $$;
drop trigger if exists orie_conference_insert_guard on public.orie_conferences;
create trigger orie_conference_insert_guard before insert on public.orie_conferences
  for each row execute function public.orie_conference_insert_guard();

create or replace function public.orie_track_content_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  k text;
  fields text[] := array['name', 'organiser', 'edition_year', 'start_date', 'end_date', 'venue', 'city', 'state',
    'country', 'registration_deadline', 'abstract_deadline', 'fees_text', 'official_website', 'registration_url',
    'source_url', 'subspecialties', 'scope'];
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  changed boolean := false;
begin
  foreach k in array fields loop
    if (o -> k) is distinct from (n -> k) then
      changed := true;
      insert into public.orie_conference_change_logs(conference_id, change_type, field_name, old_value, new_value, detected_by)
      values (new.id, 'field_change', k, o -> k, n -> k, case when auth.uid() is not null then 'admin' else 'system' end);
      new.field_provenance := new.field_provenance || jsonb_build_object(k, jsonb_build_object('by', 'admin', 'user', auth.uid(), 'at', now()));
    end if;
  end loop;
  if changed then
    new.dates_verified := false;
    if (o -> 'official_website') is distinct from (n -> 'official_website')
       or (o -> 'source_url') is distinct from (n -> 'source_url') then
      new.official_source_verified := false;
    end if;
    if old.status in ('pending_approval', 'approved') then
      new.status := 'verification';
      new.approved_by := null; new.approved_at := null;
      insert into public.orie_conference_change_logs(conference_id, change_type, field_name, old_value, new_value, detected_by, note)
      values (new.id, 'status_change', 'status', to_jsonb(old.status), to_jsonb('verification'::text), 'system',
              'Facts changed: verification and approval must be repeated');
    elsif old.status = 'published' then
      new.sync_required := true;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orie_conferences_track on public.orie_conferences;
create trigger orie_conferences_track before update on public.orie_conferences
  for each row execute function public.orie_track_content_change();

-- ---------------------------------------------------------------------------
-- 8. RLS and least-privilege grants
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['orie_conference_sources', 'orie_conference_scan_logs', 'orie_conferences',
    'orie_conference_discoveries', 'orie_conference_change_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I no force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists "orie admin reads" on public.%I', t);
    execute format('create policy "orie admin reads" on public.%I for select to authenticated using (public.is_ocued_admin())', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- Sources: admins add and configure; attestation, reviews and status only through RPCs. No delete
-- (scan history refers to them); a source is retired by disabling it.
drop policy if exists "orie admin writes sources" on public.orie_conference_sources;
drop policy if exists "orie admin adds sources" on public.orie_conference_sources;
create policy "orie admin adds sources" on public.orie_conference_sources
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "orie admin edits sources" on public.orie_conference_sources;
create policy "orie admin edits sources" on public.orie_conference_sources
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
grant insert (short_code, name, organisation, scope, country, state, base_url, allowed_hosts, access_method,
  feed_url, scan_urls, scan_interval, notes) on public.orie_conference_sources to authenticated;
grant update (name, organisation, scope, country, state, base_url, allowed_hosts, access_method, feed_url,
  scan_urls, scan_interval, enabled, notes) on public.orie_conference_sources to authenticated;

-- Conferences: admins create manual records and edit facts; never workflow, approval or calendar columns.
drop policy if exists "orie admin updates conferences" on public.orie_conferences;
create policy "orie admin updates conferences" on public.orie_conferences
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "orie admin inserts conferences" on public.orie_conferences;
create policy "orie admin inserts conferences" on public.orie_conferences
  for insert to authenticated with check (public.is_ocued_admin() and status = 'discovered');
grant insert (name, organiser, edition_year, start_date, end_date, venue, city, state, country,
  registration_deadline, abstract_deadline, fees_text, official_website, registration_url, source_url,
  subspecialties, scope, primary_source_id) on public.orie_conferences to authenticated;
grant update (name, organiser, edition_year, start_date, end_date, venue, city, state, country,
  registration_deadline, abstract_deadline, fees_text, official_website, registration_url, source_url,
  subspecialties, scope, primary_source_id) on public.orie_conferences to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Source RPCs
-- ---------------------------------------------------------------------------
create or replace function public.orie_attest_source(p_source_id uuid, p_evidence text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  if char_length(trim(coalesce(p_evidence, ''))) < 10 then
    raise exception 'Describe how the official source was confirmed' using errcode = '22023';
  end if;
  update public.orie_conference_sources
     set is_official = true, official_evidence = left(trim(p_evidence), 1000),
         official_verified_by = auth.uid(), official_verified_at = now()
   where id = p_source_id;
  if not found then raise exception 'Source not found' using errcode = 'P0002'; end if;
  perform public.ocued_audit_write('orie_conference_sources', p_source_id, 'attest_official', null,
    jsonb_build_object('evidence', left(trim(p_evidence), 1000)));
end $$;

-- Record the robots.txt and terms-of-use review (a person reads them; the scanner also re-checks robots.txt).
create or replace function public.orie_review_source_policy(p_source_id uuid, p_robots_allows boolean, p_robots_notes text,
  p_terms_allow boolean, p_terms_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  if p_robots_allows is null or p_terms_allow is null
     or char_length(trim(coalesce(p_robots_notes, ''))) < 10 or char_length(trim(coalesce(p_terms_notes, ''))) < 10 then
    raise exception 'Record both reviews with a note of at least 10 characters each' using errcode = '22023';
  end if;
  update public.orie_conference_sources
     set robots_allows = p_robots_allows, robots_notes = left(trim(p_robots_notes), 1000),
         terms_allow = p_terms_allow, terms_notes = left(trim(p_terms_notes), 1000),
         policy_reviewed_by = auth.uid(), policy_reviewed_at = now(),
         enabled = enabled and p_robots_allows and p_terms_allow
   where id = p_source_id;
  if not found then raise exception 'Source not found' using errcode = 'P0002'; end if;
  perform public.ocued_audit_write('orie_conference_sources', p_source_id, 'policy_review', null,
    jsonb_build_object('robots_allows', p_robots_allows, 'terms_allow', p_terms_allow));
end $$;

-- ---------------------------------------------------------------------------
-- 10. Scan RPCs (orie-conference-scan Edge Function, with the admin's own JWT)
-- ---------------------------------------------------------------------------
create or replace function public.orie_start_scan(p_source_id uuid, p_trigger_kind text default 'manual')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.orie_conference_sources%rowtype; v_id uuid;
begin
  perform public.orie_require_admin();
  if p_trigger_kind not in ('manual', 'scheduled', 'test') then raise exception 'Unknown trigger' using errcode = '22023'; end if;
  select * into s from public.orie_conference_sources where id = p_source_id for update;
  if not found then raise exception 'Source not found' using errcode = 'P0002'; end if;
  if not s.enabled or not s.is_official or s.robots_allows is not true or s.terms_allow is not true then
    raise exception 'This source is not enabled (attest it as official and review robots.txt and the terms first)' using errcode = '42501';
  end if;
  if s.access_method = 'manual' then raise exception 'This source is maintained by hand' using errcode = '22023'; end if;
  if exists (select 1 from public.orie_conference_scan_logs where source_id = p_source_id
              and (status = 'running' and started_at > now() - interval '15 minutes'
                   or started_at > now() - interval '10 minutes')) then
    raise exception 'This source was scanned in the last 10 minutes (rate limit)' using errcode = '54000';
  end if;
  -- An abandoned scan older than 15 minutes is closed as failed.
  update public.orie_conference_scan_logs set status = 'failed', finished_at = now(),
         errors = errors || '[{"code":"abandoned"}]'::jsonb
   where source_id = p_source_id and status = 'running';
  insert into public.orie_conference_scan_logs(source_id, trigger_kind, triggered_by) values (p_source_id, p_trigger_kind, auth.uid())
  returning id into v_id;
  update public.orie_conference_sources set last_scan_at = now() where id = p_source_id;
  return jsonb_build_object('scan_id', v_id, 'source_id', s.id, 'base_url', s.base_url, 'feed_url', s.feed_url,
    'scan_urls', to_jsonb(s.scan_urls), 'allowed_hosts', to_jsonb(s.allowed_hosts), 'access_method', s.access_method,
    'last_content_hash', s.last_content_hash);
end $$;

create or replace function public.orie_try_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;

-- One extracted item. p_item = {source_url, fetched_at, extraction_method, extractor_version, content_hash,
-- raw_excerpt, fields: {...}, evidence: {field: {snippet, locator}}, field_confidence: {...}}.
create or replace function public.orie_ingest_discovery(p_scan_id uuid, p_item jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  sc public.orie_conference_scan_logs%rowtype;
  src public.orie_conference_sources%rowtype;
  f jsonb := coalesce(p_item -> 'fields', '{}'::jsonb);
  ev jsonb := coalesce(p_item -> 'evidence', '{}'::jsonb);
  kept jsonb := '{}'::jsonb;
  dropped text[] := '{}';
  allowed text[] := array['name', 'organiser', 'edition_year', 'start_date', 'end_date', 'venue', 'city', 'state', 'country',
    'registration_deadline', 'abstract_deadline', 'fees_text', 'official_website', 'registration_url', 'subspecialties'];
  date_fields text[] := array['start_date', 'end_date', 'registration_deadline', 'abstract_deadline'];
  k text; v jsonb; e jsonb;
  v_url text := p_item ->> 'source_url';
  v_method text := coalesce(p_item ->> 'extraction_method', '');
  v_fp text; v_existing uuid; v_conf uuid; v_cal uuid; v_match text := 'new'; v_disc uuid;
  r public.orie_conferences%rowtype;
  v_key text; v_year int; v_issues text[];
  d public.orie_conference_discoveries%rowtype;
  n_changes int := 0;
  v_new boolean := false;
begin
  perform public.orie_require_admin();
  select * into sc from public.orie_conference_scan_logs where id = p_scan_id for update;
  if not found or sc.status <> 'running' then raise exception 'No running scan with that id' using errcode = '22023'; end if;
  select * into src from public.orie_conference_sources where id = sc.source_id;
  if not src.enabled then raise exception 'The source was disabled during the scan' using errcode = '42501'; end if;
  if sc.discoveries_created + sc.discoveries_unchanged >= 200 then raise exception 'Too many items in one scan (limit 200)' using errcode = '54000'; end if;
  if public.orie_https_host(v_url) is null or not public.orie_https_host(v_url) = any(src.allowed_hosts) then
    raise exception 'The item''s page is not https:// on one of the source''s allowed hosts' using errcode = '22023';
  end if;
  if v_method = 'ai_assisted' then raise exception 'AI-assisted extraction is disabled in ORIE' using errcode = '22023'; end if;
  if v_method not in ('jsonld', 'ical', 'rss', 'json_api', 'html_rules', 'manual') then
    raise exception 'Unknown extraction method' using errcode = '22023';
  end if;
  if coalesce(p_item ->> 'content_hash', '') !~ '^[0-9a-f]{64}$' then raise exception 'content_hash must be a SHA-256 hex digest' using errcode = '22023'; end if;
  if jsonb_typeof(f) <> 'object' or jsonb_typeof(ev) <> 'object' then raise exception 'fields and evidence must be objects' using errcode = '22023'; end if;

  -- Keep only known fields that carry evidence (a non-empty snippet, at most 1000 characters).
  for k, v in select key, value from jsonb_each(f) loop
    e := ev -> k;
    if not k = any(allowed) then dropped := dropped || (k || ':unknown_field'); continue; end if;
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and trim(v #>> '{}') = '') then continue; end if;
    if e is null or jsonb_typeof(e) <> 'object' or char_length(trim(coalesce(e ->> 'snippet', ''))) = 0
       or char_length(e ->> 'snippet') > 1000 then
      dropped := dropped || (k || ':no_evidence'); continue;
    end if;
    if k = any(date_fields) and public.orie_try_date(v #>> '{}') is null then dropped := dropped || (k || ':invalid_date'); continue; end if;
    if k = 'edition_year' and coalesce(v #>> '{}', '') !~ '^(20[0-9]{2}|2100)$' then dropped := dropped || (k || ':invalid_year'); continue; end if;
    if k in ('official_website', 'registration_url') and coalesce(v #>> '{}', '') !~* '^https://' then dropped := dropped || (k || ':not_https'); continue; end if;
    if k = 'subspecialties' and jsonb_typeof(v) <> 'array' then dropped := dropped || (k || ':not_a_list'); continue; end if;
    if jsonb_typeof(v) = 'string' and char_length(v #>> '{}') > 300 then dropped := dropped || (k || ':too_long'); continue; end if;
    kept := kept || jsonb_build_object(k, v);
  end loop;
  if not kept ? 'name' then raise exception 'An item needs a conference name with evidence' using errcode = '22023'; end if;

  v_fp := encode(sha256(convert_to(kept::text, 'UTF8')), 'hex');
  select id into v_existing from public.orie_conference_discoveries
   where source_id = src.id and source_url = v_url and fingerprint = v_fp;
  if v_existing is not null then
    update public.orie_conference_scan_logs set discoveries_unchanged = discoveries_unchanged + 1 where id = p_scan_id;
    return jsonb_build_object('discovery_id', v_existing, 'unchanged', true, 'dropped_fields', to_jsonb(dropped));
  end if;

  v_year := coalesce((kept ->> 'edition_year')::int, extract(year from public.orie_try_date(kept ->> 'start_date'))::int);
  v_key := public.orie_dedupe_key(kept ->> 'name', v_year);
  v_issues := public.orie_date_issues(public.orie_try_date(kept ->> 'start_date'), public.orie_try_date(kept ->> 'end_date'),
    public.orie_try_date(kept ->> 'registration_deadline'), public.orie_try_date(kept ->> 'abstract_deadline'), public.ocued_today());

  -- Match an existing intelligence record (never one marked as a duplicate of another).
  select * into r from public.orie_conferences where dedupe_key = v_key and duplicate_of is null
   order by (status = 'published') desc, created_at limit 1;
  if found then
    v_conf := r.id; v_match := 'matched';
  else
    -- A manual calendar entry with the same key is a possible duplicate (flagged, never merged automatically).
    select c.id into v_cal from public.conferences c
     where public.orie_dedupe_key(c.name, extract(year from c.start_date)::int) = v_key
       and not exists (select 1 from public.orie_conferences o where o.conference_id = c.id)
     limit 1;
    if v_cal is not null then v_match := 'possible_duplicate'; end if;
  end if;

  v_disc := gen_random_uuid();
  if v_conf is null then
    insert into public.orie_conferences(origin, name, organiser, edition_year, start_date, end_date, venue, city, state, country,
        registration_deadline, abstract_deadline, fees_text, official_website, registration_url, source_url, subspecialties, scope,
        primary_source_id, possible_calendar_duplicate, field_provenance, created_by)
    values ('discovered', left(kept ->> 'name', 200), kept ->> 'organiser', (kept ->> 'edition_year')::int,
        public.orie_try_date(kept ->> 'start_date'), public.orie_try_date(kept ->> 'end_date'),
        kept ->> 'venue', kept ->> 'city', kept ->> 'state', kept ->> 'country',
        public.orie_try_date(kept ->> 'registration_deadline'), public.orie_try_date(kept ->> 'abstract_deadline'),
        kept ->> 'fees_text', kept ->> 'official_website', kept ->> 'registration_url', v_url,
        coalesce((select array_agg(left(x, 60)) from jsonb_array_elements_text(kept -> 'subspecialties') x), '{}'), src.scope,
        src.id, v_cal,
        (select jsonb_object_agg(key, jsonb_build_object('by', 'scanner', 'discovery_id', v_disc, 'source_url', v_url))
           from jsonb_each(kept)), auth.uid())
    returning id into v_conf;
    v_new := true;
  end if;

  insert into public.orie_conference_discoveries(id, scan_log_id, source_id, source_url, fetched_at, extraction_method, extractor_version,
      name, organiser, edition_year, start_date, end_date, venue, city, state, country, registration_deadline, abstract_deadline,
      fees_text, official_website, registration_url, subspecialties, evidence, field_confidence, validation_issues, dropped_fields,
      content_hash, fingerprint, raw_excerpt, conference_id, match_status)
  values (v_disc, p_scan_id, src.id, v_url,
      least(coalesce((p_item ->> 'fetched_at')::timestamptz, now()), now()), v_method, left(p_item ->> 'extractor_version', 50),
      left(kept ->> 'name', 200), kept ->> 'organiser', (kept ->> 'edition_year')::int,
      public.orie_try_date(kept ->> 'start_date'), public.orie_try_date(kept ->> 'end_date'),
      kept ->> 'venue', kept ->> 'city', kept ->> 'state', kept ->> 'country',
      public.orie_try_date(kept ->> 'registration_deadline'), public.orie_try_date(kept ->> 'abstract_deadline'),
      kept ->> 'fees_text', kept ->> 'official_website', kept ->> 'registration_url',
      coalesce((select array_agg(left(x, 60)) from jsonb_array_elements_text(kept -> 'subspecialties') x), '{}'),
      (select coalesce(jsonb_object_agg(key, jsonb_build_object('snippet', left(value ->> 'snippet', 1000), 'locator', left(value ->> 'locator', 300))), '{}')
         from jsonb_each(ev) where kept ? key),
      case when jsonb_typeof(p_item -> 'field_confidence') = 'object' then p_item -> 'field_confidence' else '{}'::jsonb end,
      v_issues, dropped, p_item ->> 'content_hash', v_fp, left(p_item ->> 'raw_excerpt', 20000), v_conf, v_match)
  returning * into d;

  if v_new then
    insert into public.orie_conference_change_logs(conference_id, discovery_id, change_type, detected_by, note)
    values (v_conf, v_disc, 'source_change', 'scanner', 'Discovered at ' || left(d.source_url, 300));
  else
    -- Change detection: every differing evidenced value becomes a pending change for a person to review.
    for k, v in select key, value from jsonb_each(kept) loop
      if (to_jsonb(r) -> k) is distinct from (to_jsonb(d) -> k) then
        insert into public.orie_conference_change_logs(conference_id, discovery_id, change_type, field_name, old_value, new_value,
            detected_by, review_status)
        values (v_conf, v_disc, 'field_change', k, to_jsonb(r) -> k, to_jsonb(d) -> k, 'scanner', 'pending');
        n_changes := n_changes + 1;
      end if;
    end loop;
  end if;
  update public.orie_conference_scan_logs set discoveries_created = discoveries_created + 1 where id = p_scan_id;
  return jsonb_build_object('discovery_id', v_disc, 'conference_id', v_conf, 'match_status', v_match, 'unchanged', false,
    'pending_changes', n_changes, 'possible_calendar_duplicate', v_cal, 'dropped_fields', to_jsonb(dropped),
    'validation_issues', to_jsonb(v_issues));
end $$;

create or replace function public.orie_finish_scan(p_scan_id uuid, p_status text, p_stats jsonb default '{}'::jsonb,
  p_errors jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare sc public.orie_conference_scan_logs%rowtype; v_fail int;
begin
  perform public.orie_require_admin();
  if p_status not in ('succeeded', 'partial', 'failed', 'skipped') then raise exception 'Unknown scan status' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_errors, '[]')) <> 'array' or jsonb_typeof(coalesce(p_stats, '{}')) <> 'object' then
    raise exception 'stats must be an object and errors an array' using errcode = '22023';
  end if;
  select * into sc from public.orie_conference_scan_logs where id = p_scan_id for update;
  if not found or sc.status <> 'running' then raise exception 'No running scan with that id' using errcode = '22023'; end if;
  update public.orie_conference_scan_logs
     set status = p_status, finished_at = now(),
         urls_fetched = greatest(0, least(coalesce((p_stats ->> 'urls_fetched')::int, 0), 100)),
         bytes_fetched = greatest(0, coalesce((p_stats ->> 'bytes_fetched')::bigint, 0)),
         items_found = greatest(0, coalesce((p_stats ->> 'items_found')::int, 0)),
         content_hash = case when coalesce(p_stats ->> 'content_hash', '') ~ '^[0-9a-f]{64}$' then p_stats ->> 'content_hash' end,
         extractor_version = left(p_stats ->> 'extractor_version', 50),
         errors = coalesce((select jsonb_agg(x) from (select x from jsonb_array_elements(coalesce(p_errors, '[]')) x limit 50) y), '[]')
   where id = p_scan_id;
  update public.orie_conference_sources
     set last_success_at = case when p_status in ('succeeded', 'skipped') then now() else last_success_at end,
         consecutive_failures = case when p_status = 'failed' then consecutive_failures + 1 else 0 end,
         last_content_hash = case when p_status = 'succeeded' and coalesce(p_stats ->> 'content_hash', '') ~ '^[0-9a-f]{64}$'
                                  then p_stats ->> 'content_hash' else last_content_hash end
   where id = sc.source_id
  returning consecutive_failures into v_fail;
  -- Five failures in a row disable the source until an administrator looks at it.
  if v_fail >= 5 then
    update public.orie_conference_sources set enabled = false,
           notes = left(coalesce(notes || E'\n', '') || 'Disabled automatically after 5 failed scans (' || now()::date || ')', 2000)
     where id = sc.source_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 11. Workflow RPCs
-- ---------------------------------------------------------------------------
create or replace function public.orie_verify_conference(p_id uuid, p_official_source boolean,
  p_dates boolean, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  update public.orie_conferences
     set official_source_verified = coalesce(p_official_source, false),
         dates_verified = coalesce(p_dates, false),
         verification_notes = left(nullif(trim(coalesce(p_notes, '')), ''), 2000),
         verified_by = auth.uid(), verified_at = now()
   where id = p_id and status in ('discovered', 'verification', 'published');
  if not found then raise exception 'Record not found or not open for verification' using errcode = 'P0002'; end if;
end $$;

-- Possible duplicates: a person decides. 'not_duplicate' clears the flag; 'adopt_calendar' links this record to
-- the existing manual calendar entry (which then follows the ORIE workflow); 'duplicate_of' marks this record
-- as a duplicate of another ORIE record (it can then never be approved).
create or replace function public.orie_resolve_duplicate(p_id uuid, p_action text, p_note text, p_other uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.orie_conferences%rowtype; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.orie_require_admin();
  if char_length(coalesce(v_note, '')) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  select * into r from public.orie_conferences where id = p_id for update;
  if not found then raise exception 'Record not found' using errcode = 'P0002'; end if;
  if r.status in ('approved', 'published') then raise exception 'Move the record back to verification first' using errcode = '22023'; end if;
  if p_action = 'not_duplicate' then
    update public.orie_conferences set possible_calendar_duplicate = null, duplicate_of = null where id = p_id;
  elsif p_action = 'adopt_calendar' then
    if r.possible_calendar_duplicate is null then raise exception 'No possible calendar duplicate to adopt' using errcode = '22023'; end if;
    if r.conference_id is not null or exists (select 1 from public.orie_conferences where conference_id = r.possible_calendar_duplicate) then
      raise exception 'That calendar entry is already linked' using errcode = '22023';
    end if;
    update public.orie_conferences set conference_id = r.possible_calendar_duplicate, possible_calendar_duplicate = null, origin = 'adopted'
     where id = p_id;
  elsif p_action = 'duplicate_of' then
    if p_other is null or p_other = p_id or not exists (select 1 from public.orie_conferences where id = p_other and duplicate_of is null) then
      raise exception 'Name the ORIE record this one duplicates' using errcode = '22023';
    end if;
    update public.orie_conferences set duplicate_of = p_other where id = p_id;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  insert into public.orie_conference_change_logs(conference_id, change_type, new_value, detected_by, note)
  values (p_id, 'merge', jsonb_build_object('action', p_action, 'other', coalesce(p_other, r.possible_calendar_duplicate)), 'admin', v_note);
  perform public.ocued_audit_write('orie_conferences', p_id, 'duplicate:' || p_action, null, jsonb_build_object('other', p_other));
end $$;

create or replace function public.orie_set_conference_status(p_id uuid, p_to text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.orie_conferences%rowtype;
  issues text[];
  allowed boolean;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.orie_require_admin();
  select * into r from public.orie_conferences where id = p_id for update;
  if not found then raise exception 'Record not found' using errcode = 'P0002'; end if;

  allowed := (r.status, p_to) in (
    ('discovered', 'verification'), ('discovered', 'rejected'), ('discovered', 'archived'),
    ('verification', 'pending_approval'), ('verification', 'discovered'), ('verification', 'rejected'),
    ('pending_approval', 'approved'), ('pending_approval', 'verification'), ('pending_approval', 'rejected'),
    ('approved', 'verification'), ('approved', 'archived'),
    ('published', 'approved'), ('published', 'archived'),
    ('rejected', 'discovered'), ('rejected', 'archived'),
    ('archived', 'discovered'));
  if not allowed then
    raise exception 'Status change % -> % is not allowed', r.status, p_to using errcode = '22023';
  end if;
  if p_to in ('rejected', 'archived') and char_length(coalesce(note, '')) < 3 then
    raise exception 'Give a reason' using errcode = '22023';
  end if;

  if p_to in ('pending_approval', 'approved') then
    issues := public.orie_date_issues(r.start_date, r.end_date, r.registration_deadline, r.abstract_deadline, public.ocued_today());
    if cardinality(issues) > 0 then
      raise exception 'Date checks failed: %', array_to_string(issues, ', ') using errcode = '22023';
    end if;
    if not r.official_source_verified or not r.dates_verified then
      raise exception 'Verify the official source and the dates first' using errcode = '22023';
    end if;
    if r.official_website is null and r.source_url is null then
      raise exception 'An official website or source link is required' using errcode = '22023';
    end if;
    if r.duplicate_of is not null then
      raise exception 'This record is marked as a duplicate' using errcode = '22023';
    end if;
    if r.possible_calendar_duplicate is not null then
      raise exception 'Resolve the possible duplicate of an existing calendar entry first' using errcode = '22023';
    end if;
    if exists (select 1 from public.orie_conference_change_logs where conference_id = p_id and review_status = 'pending') then
      raise exception 'Review the pending changes detected at the source first' using errcode = '22023';
    end if;
  end if;

  update public.orie_conferences
     set status = p_to,
         status_reason = coalesce(note, status_reason),
         approved_by = case when p_to = 'approved' and r.status = 'pending_approval' then auth.uid()
                            when p_to in ('verification', 'discovered', 'rejected') then null else approved_by end,
         approved_at = case when p_to = 'approved' and r.status = 'pending_approval' then now()
                            when p_to in ('verification', 'discovered', 'rejected') then null else approved_at end
   where id = p_id;

  if r.status = 'published' and r.conference_id is not null then
    update public.conferences set published = false where id = r.conference_id;
    insert into public.orie_conference_change_logs(conference_id, change_type, detected_by, note)
    values (p_id, 'unpublish', 'admin', note);
  end if;

  insert into public.orie_conference_change_logs(conference_id, change_type, field_name, old_value, new_value, detected_by, note)
  values (p_id, 'status_change', 'status', to_jsonb(r.status), to_jsonb(p_to), 'admin', note);
  perform public.ocued_audit_write('orie_conferences', p_id, 'status:' || p_to,
    jsonb_build_object('status', r.status), jsonb_build_object('status', p_to));
end $$;

-- Publish (or re-sync) an approved record into the public calendar: the ONLY way an ORIE record becomes
-- visible to students. Maps to the calendar's existing columns (the core table is not altered).
create or replace function public.orie_publish_conference(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r public.orie_conferences%rowtype;
  issues text[];
  cid uuid;
begin
  perform public.orie_require_admin();
  select * into r from public.orie_conferences where id = p_id for update;
  if not found then raise exception 'Record not found' using errcode = 'P0002'; end if;
  if r.status not in ('approved', 'published') then
    raise exception 'Only approved records can be published (status is %)', r.status using errcode = '22023';
  end if;
  if r.status = 'published' and not r.dates_verified then
    raise exception 'Facts changed after publication: verify again before re-publishing' using errcode = '22023';
  end if;
  if exists (select 1 from public.orie_conference_change_logs where conference_id = p_id and review_status = 'pending') then
    raise exception 'Review the pending changes detected at the source first' using errcode = '22023';
  end if;
  issues := public.orie_date_issues(r.start_date, r.end_date, r.registration_deadline, r.abstract_deadline, public.ocued_today());
  if cardinality(issues) > 0 then
    raise exception 'Date checks failed: %', array_to_string(issues, ', ') using errcode = '22023';
  end if;

  update public.orie_conferences set status = 'published', published_by = auth.uid(), published_at = now(),
         sync_required = false where id = p_id;

  if r.conference_id is null then
    insert into public.conferences(name, city, state, start_date, end_date, registration_deadline, fees, website, published)
    values (r.name, r.city, r.state, r.start_date, r.end_date, r.registration_deadline, r.fees_text,
      coalesce(r.official_website, r.registration_url), true)
    returning id into cid;
    update public.orie_conferences set conference_id = cid where id = p_id;
  else
    cid := r.conference_id;
    update public.conferences
       set name = r.name, city = r.city, state = r.state, start_date = r.start_date, end_date = r.end_date,
           registration_deadline = r.registration_deadline, fees = r.fees_text,
           website = coalesce(r.official_website, r.registration_url), published = true
     where id = cid;
  end if;

  insert into public.orie_conference_change_logs(conference_id, change_type, new_value, detected_by)
  values (p_id, 'publish', jsonb_build_object('conference_id', cid), 'admin');
  perform public.ocued_audit_write('orie_conferences', p_id, 'publish', null, jsonb_build_object('conference_id', cid));
  return cid;
end $$;

-- Accept or dismiss a change detected at the source. Accepting a scanner value applies it to the record
-- (which is logged and re-opens verification through orie_conferences_track); dismissing keeps the record.
create or replace function public.orie_review_change(p_change_id bigint, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.orie_conference_change_logs%rowtype; v_sql text;
begin
  perform public.orie_require_admin();
  select * into c from public.orie_conference_change_logs where id = p_change_id and review_status = 'pending' for update;
  if not found then raise exception 'No pending change with that id' using errcode = 'P0002'; end if;
  update public.orie_conference_change_logs
     set review_status = case when p_accept then 'accepted' else 'dismissed' end,
         reviewed_by = auth.uid(), reviewed_at = now(),
         note = coalesce(left(nullif(trim(coalesce(p_note, '')), ''), 1000), note)
   where id = p_change_id;
  if p_accept and c.change_type = 'field_change' and c.field_name = any(array['name', 'organiser', 'edition_year', 'start_date',
       'end_date', 'venue', 'city', 'state', 'country', 'registration_deadline', 'abstract_deadline', 'fees_text',
       'official_website', 'registration_url', 'subspecialties']) then
    v_sql := format('update public.orie_conferences set %1$I = (jsonb_populate_record(null::public.orie_conferences, jsonb_build_object(%2$L, $1))).%1$I where id = $2',
                    c.field_name, c.field_name);
    execute v_sql using c.new_value, c.conference_id;
    update public.orie_conferences
       set field_provenance = field_provenance || jsonb_build_object(c.field_name,
             jsonb_build_object('by', 'scanner', 'discovery_id', c.discovery_id, 'accepted_by', auth.uid(), 'at', now()))
     where id = c.conference_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 12. Keep the manual calendar consistent with linked ORIE records.
--     Manual conferences (no linked ORIE record) behave exactly as before.
--     For a calendar row linked to an ORIE record, the facts students see (name, place, dates, deadline, fees,
--     website) can only ever be the ORIE record's verified, approved values: a change to any of them is accepted
--     only when the new values are exactly those of the linked record AND that record is published, verified,
--     in sync and has no pending source change. orie_publish_conference is the only path that writes them
--     (it marks the record published first, then copies its values). There is no bypass flag or setting: a
--     direct update by an administrator, through the API or SQL, is refused unless it writes exactly the
--     verified values (which changes nothing students could not already see after a publish).
-- ---------------------------------------------------------------------------
create or replace function public.orie_guard_calendar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.orie_conferences%rowtype;
begin
  -- Looked up by the row's current id (old.id): an update cannot escape the guard by changing the id.
  select * into r from public.orie_conferences where conference_id = old.id;
  if not found then return coalesce(new, old); end if;

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id then
      raise exception 'This calendar entry is linked to an ORIE record; its id cannot change' using errcode = '42501';
    end if;
    if (new.name, new.city, new.state, new.start_date, new.end_date, new.registration_deadline, new.fees, new.website)
       is distinct from (old.name, old.city, old.state, old.start_date, old.end_date, old.registration_deadline, old.fees, old.website) then
      if not (r.status = 'published' and r.dates_verified and not r.sync_required
              and not exists (select 1 from public.orie_conference_change_logs l where l.conference_id = r.id and l.review_status = 'pending')
              and (new.name, new.city, new.state, new.start_date, new.end_date, new.registration_deadline, new.fees, new.website)
                  is not distinct from (r.name, r.city, r.state, r.start_date, r.end_date, r.registration_deadline, r.fees_text,
                                        coalesce(r.official_website, r.registration_url))) then
        raise exception 'This conference comes from ORIE: change its facts in Research Intelligence, where they are verified and approved, then publish'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    if r.status = 'published' then
      update public.orie_conferences set status = 'approved' where id = r.id;
      insert into public.orie_conference_change_logs(conference_id, change_type, detected_by, note)
      values (r.id, 'unpublish', 'admin', 'Calendar entry deleted in Update Conferences');
    end if;
    return old;
  end if;

  if new.published and not old.published and r.status not in ('approved', 'published') then
    raise exception 'This conference came from ORIE and is not approved yet' using errcode = '42501';
  end if;
  if new.published and not old.published and r.status = 'approved'
     and (not r.dates_verified or exists (select 1 from public.orie_conference_change_logs l
                                           where l.conference_id = r.id and l.review_status = 'pending')) then
    raise exception 'This conference came from ORIE: verify it and review its pending changes before publishing' using errcode = '42501';
  end if;
  if new.published and not old.published and r.status = 'approved' then
    update public.orie_conferences set status = 'published', published_by = auth.uid(), published_at = now()
     where id = r.id;
    insert into public.orie_conference_change_logs(conference_id, change_type, detected_by, note)
    values (r.id, 'publish', 'admin', 'Published in Update Conferences');
  elsif old.published and not new.published and r.status = 'published' then
    update public.orie_conferences set status = 'approved' where id = r.id;
    insert into public.orie_conference_change_logs(conference_id, change_type, detected_by, note)
    values (r.id, 'unpublish', 'admin', 'Unpublished in Update Conferences');
  end if;
  return new;
end $$;
drop trigger if exists orie_guard_calendar on public.conferences;
create trigger orie_guard_calendar before update or delete on public.conferences
  for each row execute function public.orie_guard_calendar();

-- ---------------------------------------------------------------------------
-- 13. Function privileges
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['public.orie_source_guard()', 'public.orie_change_log_guard()', 'public.orie_conference_insert_guard()',
    'public.orie_track_content_change()', 'public.orie_guard_calendar()', 'public.orie_try_date(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.orie_dedupe_key(text,integer)', 'public.orie_date_issues(date,date,date,date,date)',
    'public.orie_host_ok(text)', 'public.orie_https_host(text)',
    'public.orie_attest_source(uuid,text)', 'public.orie_review_source_policy(uuid,boolean,text,boolean,text)',
    'public.orie_start_scan(uuid,text)', 'public.orie_ingest_discovery(uuid,jsonb)', 'public.orie_finish_scan(uuid,text,jsonb,jsonb)',
    'public.orie_verify_conference(uuid,boolean,boolean,text)', 'public.orie_resolve_duplicate(uuid,text,text,uuid)',
    'public.orie_set_conference_status(uuid,text,text)', 'public.orie_publish_conference(uuid)',
    'public.orie_review_change(bigint,boolean,text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ---------------------------------------------------------------------------
-- 14. Curated starter registry. These are candidate official pages only:
--     intentionally disabled, unattested, and policy-unreviewed. An administrator
--     must confirm the domain, inspect robots.txt and terms, and attest each source
--     before it can be enabled. Never seed a source as trusted.
-- ---------------------------------------------------------------------------
insert into public.orie_conference_sources
  (short_code, name, organisation, scope, country, state, base_url, allowed_hosts, access_method, notes)
values
  ('AIOS', 'AIOS Meetings Calendar', 'All India Ophthalmological Society', 'national', 'India', null,
   'https://aios.org/aios-events1.php', array['aios.org'], 'html',
   'Candidate official AIOS meetings calendar. Confirm canonical host, robots.txt, terms and extraction suitability before enabling.'),
  ('KOS', 'KOS Conferences', 'Karnataka Ophthalmic Society', 'state', 'India', 'Karnataka',
   'https://kosonline.org/conferences/', array['kosonline.org'], 'html',
   'Candidate official KOS conferences page. Confirm canonical host, robots.txt, terms and extraction suitability before enabling.'),
  ('TNOA', 'TNOA Upcoming Events', 'Tamil Nadu Ophthalmic Association', 'state', 'India', 'Tamil Nadu',
   'https://tnoa.info/upcoming-events/', array['tnoa.info'], 'html',
   'Candidate official TNOA upcoming-events page. Its terms page states personal-use conditions; review whether automated retrieval is permitted before enabling.'),
  ('VRSI', 'VRSI Conferences', 'Vitreo Retina Society - India', 'subspecialty', 'India', null,
   'https://vrsi.in/', array['vrsi.in'], 'html',
   'Candidate official VRSI website; conference information is published by the society. Identify a stable public events URL and review robots.txt and terms before enabling.'),
  ('YOSI', 'YOSI Events Calendar', 'Young Ophthalmologists Society of India', 'national', 'India', null,
   'https://yosi.in/events.html', array['yosi.in'], 'html',
   'Candidate official YOSI events calendar. It also lists partner-society events; verify each event against its organiser before approval. Review robots.txt and terms before enabling.'),
  ('AAO', 'AAO Meetings', 'American Academy of Ophthalmology', 'international', 'United States', null,
   'https://www.aao.org/meetings', array['www.aao.org'], 'html',
   'Candidate official AAO meetings page. Confirm robots.txt, terms and extraction suitability before enabling.'),
  ('APAO', 'APAO Meeting Calendar', 'Asia-Pacific Academy of Ophthalmology', 'international', null, null,
   'https://apaophth.org/congress/calendar/', array['apaophth.org'], 'html',
   'Candidate official APAO meeting calendar. Confirm robots.txt, terms and extraction suitability before enabling.'),
  ('PAAO', 'PAAO Events Calendar', 'Pan-American Association of Ophthalmology', 'international', null, null,
   'https://paao.org/events-calendar/', array['paao.org'], 'html',
   'Candidate official PAAO events calendar. Confirm robots.txt, terms and extraction suitability before enabling.')
on conflict (short_code) do nothing;

commit;
