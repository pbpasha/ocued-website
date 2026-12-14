-- SUPERSEDED: implemented (with the changes listed in docs/orie/ARCHITECTURE.md section 4) as
-- supabase/migrations/20261218_008_orie_conference_intelligence.sql. Kept for review history only; do not run.
--
-- ORIE Conference Intelligence — DRAFT SCHEMA (Phase 1 proposal, for review)
-- ===========================================================================
-- THIS IS NOT A MIGRATION. It lives in docs/ on purpose: deploy/build_deploy.sh
-- bundles every file in supabase/migrations/ into the production deploy, so this
-- file must not be moved there until Phase 2 is approved.
--
-- It is exercised only by tests/orie/run_orie_schema_tests.sh, in a throwaway
-- local PostgreSQL cluster (Unix socket, no network, never Supabase).
--
-- Design summary (full rationale: docs/ORIE_CONFERENCE_INTELLIGENCE.md)
--   * public.conferences stays the ONE published calendar the student page reads.
--     Manual conference management is unchanged; this file only ADDS nullable
--     columns to it and two consistency triggers.
--   * orie_conference_sources       registry of official sources (off by default)
--   * orie_conference_scan_logs     one row per scan of one source (written by RPC only)
--   * orie_conference_discoveries   immutable extracted candidates + evidence
--   * orie_conferences              canonical intelligence record + workflow status
--   * orie_conference_change_logs   field / status history (written by triggers/RPCs)
--   * Every orie_* table: RLS on, admin-only read, no anon access at all.
--   * Workflow columns (status, approval, publication) cannot be written directly;
--     only SECURITY DEFINER RPCs that check is_ocued_admin() change them.
--   * Nothing is ever published without an administrator calling
--     orie_publish_conference() on an 'approved' record.
--
-- Depends on: public.is_ocued_admin(), public.ocued_touch_updated_at(),
--             public.ocued_today(), public.ocued_audit_write(), public.conferences
--             (migrations 001 + 002).

begin;

-- ---------------------------------------------------------------------------
-- 0. Additive, nullable columns on the existing published calendar.
--    Existing rows, the manual form (it writes only its own fields) and the
--    student page (it renders only the fields it knows) are unaffected.
-- ---------------------------------------------------------------------------
alter table public.conferences
  add column if not exists organiser text check (organiser is null or char_length(organiser) <= 200),
  add column if not exists venue text check (venue is null or char_length(venue) <= 300),
  add column if not exists abstract_deadline date,
  add column if not exists registration_url text check (registration_url is null or registration_url ~* '^https?://'),
  add column if not exists subspecialties text[],
  add column if not exists source_url text check (source_url is null or source_url ~* '^https?://'),
  add column if not exists last_verified_at timestamptz;

-- ---------------------------------------------------------------------------
-- 1. Helpers (pure functions; no table access)
-- ---------------------------------------------------------------------------

-- Duplicate-detection key: normalised name without years, ordinals and filler
-- words, plus the edition year.  'AIOS 85th Annual Conference 2027' -> 'aios|2027'.
create or replace function public.orie_dedupe_key(p_name text, p_year int)
returns text language sql immutable set search_path = '' as $$
  select nullif(trim(regexp_replace(
           regexp_replace(
             regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', ' ', 'g'),
             '\m((19|20)[0-9]{2}|[0-9]+(st|nd|rd|th)|annual|conference|congress|meeting|the|of|and|for|in)\M', ' ', 'g'),
           '\s+', ' ', 'g')), '') || '|' || coalesce(p_year::text, '?')
$$;

-- Date sanity checks. Returns issue codes; empty array = valid.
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

-- ---------------------------------------------------------------------------
-- 2. orie_conference_sources — official sources. Disabled until an admin
--    attests that the domain belongs to the organisation.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_sources (
  id uuid primary key default gen_random_uuid(),
  short_code text not null unique check (short_code ~ '^[A-Z0-9_-]{2,30}$'),
  name text not null check (char_length(name) between 2 and 200),
  organisation text not null check (char_length(organisation) between 2 and 200),
  scope text not null check (scope in ('international', 'national', 'state', 'regional', 'university', 'subspecialty')),
  country text, state text,
  base_url text not null check (base_url ~* '^https://[a-z0-9.-]+(/.*)?$'),
  -- Hosts the scanner may fetch for this source; redirects elsewhere are refused.
  allowed_hosts text[] not null check (cardinality(allowed_hosts) between 1 and 10),
  access_method text not null check (access_method in ('rss', 'atom', 'ical', 'json_api', 'jsonld', 'html', 'manual')),
  feed_url text check (feed_url is null or feed_url ~* '^https://'),
  scan_urls text[] not null default '{}' check (cardinality(scan_urls) <= 20),
  scan_interval interval not null default interval '7 days' check (scan_interval >= interval '1 day'),
  enabled boolean not null default false,
  is_official boolean not null default false,
  official_evidence text check (official_evidence is null or char_length(official_evidence) <= 1000),
  official_verified_by uuid, official_verified_at timestamptz,
  last_scan_at timestamptz, last_success_at timestamptz,
  consecutive_failures int not null default 0,
  last_content_hash text,
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Only attested official sources can be scanned.
  constraint orie_sources_enabled_needs_official check (not enabled or is_official)
);

-- ---------------------------------------------------------------------------
-- 3. orie_conference_scan_logs — one row per scan of one source.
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
  ai_used boolean not null default false,
  ai_provider text,
  errors jsonb not null default '[]'::jsonb,
  check (finished_at is null or finished_at >= started_at)
);
create index if not exists orie_scan_logs_source_idx on public.orie_conference_scan_logs(source_id, started_at desc);

-- ---------------------------------------------------------------------------
-- 4. orie_conferences — canonical intelligence record and review workflow.
--    Unknown facts stay NULL. Never filled by guesswork.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conferences (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'discovered' check (status in
    ('discovered', 'verification', 'pending_approval', 'approved', 'published', 'rejected', 'archived')),
  origin text not null default 'discovered' check (origin in ('discovered', 'manual', 'adopted')),
  name text not null check (char_length(name) between 2 and 200),
  organiser text check (organiser is null or char_length(organiser) <= 200),
  edition_year int check (edition_year is null or edition_year between 2000 and 2100),
  start_date date, end_date date,
  venue text check (venue is null or char_length(venue) <= 300),
  city text, state text, country text,
  registration_deadline date, abstract_deadline date,
  fees_text text check (fees_text is null or char_length(fees_text) <= 300),
  official_website text check (official_website is null or official_website ~* '^https?://'),
  registration_url text check (registration_url is null or registration_url ~* '^https?://'),
  source_url text check (source_url is null or source_url ~* '^https?://'),
  subspecialties text[] not null default '{}',
  scope text check (scope is null or scope in ('international', 'national', 'state', 'regional', 'university', 'subspecialty')),
  primary_source_id uuid references public.orie_conference_sources(id) on delete set null,
  dedupe_key text generated always as (public.orie_dedupe_key(name, coalesce(edition_year, extract(year from start_date)::int))) stored,
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  -- Verification checklist (set only by orie_verify_conference()).
  official_source_verified boolean not null default false,
  dates_verified boolean not null default false,
  verification_notes text check (verification_notes is null or char_length(verification_notes) <= 2000),
  verified_by uuid, verified_at timestamptz,
  approved_by uuid, approved_at timestamptz,
  published_by uuid, published_at timestamptz,
  status_reason text check (status_reason is null or char_length(status_reason) <= 1000),
  duplicate_of uuid references public.orie_conferences(id) on delete set null,
  sync_required boolean not null default false,   -- content changed after publication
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
-- 5. orie_conference_discoveries — what one scan extracted from one URL.
--    Immutable: it is the evidence behind every proposed fact.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_discoveries (
  id uuid primary key default gen_random_uuid(),
  scan_log_id uuid references public.orie_conference_scan_logs(id) on delete set null,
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
  -- Per field: {"start_date": {"snippet": "...", "locator": "..."}}. A field without evidence is not stored.
  evidence jsonb not null default '{}'::jsonb,
  field_confidence jsonb not null default '{}'::jsonb,
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  validation_issues text[] not null default '{}',
  content_hash text not null,
  fingerprint text not null,           -- hash of the extracted fields, for "unchanged" detection
  raw_excerpt text check (raw_excerpt is null or char_length(raw_excerpt) <= 20000),
  dedupe_key text generated always as (public.orie_dedupe_key(name, coalesce(edition_year, extract(year from start_date)::int))) stored,
  conference_id uuid references public.orie_conferences(id) on delete set null,
  match_status text not null default 'new' check (match_status in ('new', 'matched', 'possible_duplicate', 'ignored')),
  match_score numeric(4,3),
  created_at timestamptz not null default now(),
  unique (source_id, source_url, fingerprint)
);
create index if not exists orie_discoveries_conference_idx on public.orie_conference_discoveries(conference_id);
create index if not exists orie_discoveries_dedupe_idx on public.orie_conference_discoveries(dedupe_key);
create index if not exists orie_discoveries_scan_idx on public.orie_conference_discoveries(scan_log_id);

-- ---------------------------------------------------------------------------
-- 6. orie_conference_change_logs — append-only history.
-- ---------------------------------------------------------------------------
create table if not exists public.orie_conference_change_logs (
  id bigint generated always as identity primary key,
  conference_id uuid not null references public.orie_conferences(id) on delete cascade,
  discovery_id uuid references public.orie_conference_discoveries(id) on delete set null,
  change_type text not null check (change_type in
    ('field_change', 'status_change', 'source_change', 'publish', 'unpublish', 'merge', 'note')),
  field_name text,
  old_value jsonb, new_value jsonb,
  detected_by text not null check (detected_by in ('scanner', 'admin', 'system')),
  actor uuid default auth.uid(),
  -- 'pending' = a change seen at the source that an admin has not accepted yet.
  review_status text not null default 'not_applicable' check (review_status in ('pending', 'accepted', 'dismissed', 'not_applicable')),
  reviewed_by uuid, reviewed_at timestamptz,
  note text check (note is null or char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists orie_change_logs_conf_idx on public.orie_conference_change_logs(conference_id, created_at desc);
create index if not exists orie_change_logs_pending_idx on public.orie_conference_change_logs(review_status) where review_status = 'pending';

-- updated_at triggers (existing helper from migration 001)
drop trigger if exists orie_sources_touch on public.orie_conference_sources;
create trigger orie_sources_touch before update on public.orie_conference_sources
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists orie_conferences_touch on public.orie_conferences;
create trigger orie_conferences_touch before update on public.orie_conferences
  for each row execute function public.ocued_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Content edits on orie_conferences are logged; editing an approved record
--    sends it back for approval; editing a published one marks it for re-sync.
-- ---------------------------------------------------------------------------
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
    end if;
  end loop;
  if changed then
    -- Any change of facts invalidates the earlier verification and approval.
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
      new.sync_required := true;   -- the calendar keeps the last approved values until re-published
    end if;
  end if;
  return new;
end $$;
revoke all on function public.orie_track_content_change() from public, anon, authenticated;
drop trigger if exists orie_conferences_track on public.orie_conferences;
create trigger orie_conferences_track before update on public.orie_conferences
  for each row execute function public.orie_track_content_change();

-- ---------------------------------------------------------------------------
-- 8. Row level security and least-privilege grants.
--    Supabase grants ALL on new tables to anon/authenticated by default:
--    revoke everything first, then grant only what the admin UI needs.
-- ---------------------------------------------------------------------------
alter table public.orie_conference_sources enable row level security;
alter table public.orie_conference_scan_logs enable row level security;
alter table public.orie_conferences enable row level security;
alter table public.orie_conference_discoveries enable row level security;
alter table public.orie_conference_change_logs enable row level security;

revoke all on public.orie_conference_sources, public.orie_conference_scan_logs, public.orie_conferences,
  public.orie_conference_discoveries, public.orie_conference_change_logs from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['orie_conference_sources', 'orie_conference_scan_logs', 'orie_conferences',
    'orie_conference_discoveries', 'orie_conference_change_logs'] loop
    execute format('drop policy if exists "orie admin reads" on public.%I', t);
    execute format('create policy "orie admin reads" on public.%I for select to authenticated using (public.is_ocued_admin())', t);
  end loop;
end $$;

-- Sources: admins edit configuration. Attestation (is_official) only via orie_attest_source().
drop policy if exists "orie admin writes sources" on public.orie_conference_sources;
create policy "orie admin writes sources" on public.orie_conference_sources
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
grant select, delete on public.orie_conference_sources to authenticated;
grant insert (short_code, name, organisation, scope, country, state, base_url, allowed_hosts, access_method,
  feed_url, scan_urls, scan_interval, notes) on public.orie_conference_sources to authenticated;
grant update (name, organisation, scope, country, state, base_url, allowed_hosts, access_method, feed_url,
  scan_urls, scan_interval, enabled, notes) on public.orie_conference_sources to authenticated;

-- Conferences: admins create manual records and edit facts; never status/approval/publication columns.
drop policy if exists "orie admin updates conferences" on public.orie_conferences;
create policy "orie admin updates conferences" on public.orie_conferences
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "orie admin inserts conferences" on public.orie_conferences;
create policy "orie admin inserts conferences" on public.orie_conferences
  for insert to authenticated with check (public.is_ocued_admin() and status = 'discovered');
grant select on public.orie_conferences to authenticated;
grant insert (origin, name, organiser, edition_year, start_date, end_date, venue, city, state, country,
  registration_deadline, abstract_deadline, fees_text, official_website, registration_url, source_url,
  subspecialties, scope, primary_source_id) on public.orie_conferences to authenticated;
grant update (name, organiser, edition_year, start_date, end_date, venue, city, state, country,
  registration_deadline, abstract_deadline, fees_text, official_website, registration_url, source_url,
  subspecialties, scope, primary_source_id) on public.orie_conferences to authenticated;

-- Scan logs, discoveries, change logs: read-only for admins; written by RPCs and triggers.
grant select on public.orie_conference_scan_logs, public.orie_conference_discoveries,
  public.orie_conference_change_logs to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Workflow RPCs (SECURITY DEFINER, admin check first, fixed search_path)
-- ---------------------------------------------------------------------------
create or replace function public.orie_require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_ocued_admin(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end $$;
revoke all on function public.orie_require_admin() from public, anon, authenticated;

-- Attest that a source is the organisation's official channel (required before enabling it).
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

-- Record the verification checklist for a record.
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

-- Status transitions. 'published' is reached only through orie_publish_conference().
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
    issues := public.orie_date_issues(r.start_date, r.end_date, r.registration_deadline, r.abstract_deadline,
      public.ocued_today());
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
  end if;

  update public.orie_conferences
     set status = p_to,
         status_reason = coalesce(note, status_reason),
         approved_by = case when p_to = 'approved' and r.status = 'pending_approval' then auth.uid()
                            when p_to in ('verification', 'discovered', 'rejected') then null else approved_by end,
         approved_at = case when p_to = 'approved' and r.status = 'pending_approval' then now()
                            when p_to in ('verification', 'discovered', 'rejected') then null else approved_at end
   where id = p_id;

  -- Leaving 'published' hides the calendar row (the row and its history are kept).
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

-- Publish (or re-sync) an approved record into the public calendar. The ONLY path
-- by which an ORIE record becomes visible to students.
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
  issues := public.orie_date_issues(r.start_date, r.end_date, r.registration_deadline, r.abstract_deadline,
    public.ocued_today());
  if cardinality(issues) > 0 then
    raise exception 'Date checks failed: %', array_to_string(issues, ', ') using errcode = '22023';
  end if;

  -- Status first, so the calendar trigger sees an approved/published record.
  update public.orie_conferences set status = 'published', published_by = auth.uid(), published_at = now(),
         sync_required = false where id = p_id;

  if r.conference_id is null then
    insert into public.conferences(name, city, state, start_date, end_date, registration_deadline, fees, website,
      organiser, venue, abstract_deadline, registration_url, subspecialties, source_url, last_verified_at, published)
    values (r.name, r.city, r.state, r.start_date, r.end_date, r.registration_deadline, r.fees_text,
      r.official_website, r.organiser, r.venue, r.abstract_deadline, r.registration_url,
      nullif(r.subspecialties, '{}'), r.source_url, r.verified_at, true)
    returning id into cid;
    update public.orie_conferences set conference_id = cid where id = p_id;
  else
    cid := r.conference_id;
    update public.conferences
       set name = r.name, city = r.city, state = r.state, start_date = r.start_date, end_date = r.end_date,
           registration_deadline = r.registration_deadline, fees = r.fees_text, website = r.official_website,
           organiser = r.organiser, venue = r.venue, abstract_deadline = r.abstract_deadline,
           registration_url = r.registration_url, subspecialties = nullif(r.subspecialties, '{}'),
           source_url = r.source_url, last_verified_at = r.verified_at, published = true
     where id = cid;
  end if;

  insert into public.orie_conference_change_logs(conference_id, change_type, new_value, detected_by)
  values (p_id, 'publish', jsonb_build_object('conference_id', cid), 'admin');
  perform public.ocued_audit_write('orie_conferences', p_id, 'publish', null, jsonb_build_object('conference_id', cid));
  return cid;
end $$;

-- Accept or dismiss a change detected at the source.
create or replace function public.orie_review_change(p_change_id bigint, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.orie_require_admin();
  update public.orie_conference_change_logs
     set review_status = case when p_accept then 'accepted' else 'dismissed' end,
         reviewed_by = auth.uid(), reviewed_at = now(),
         note = coalesce(left(nullif(trim(coalesce(p_note, '')), ''), 1000), note)
   where id = p_change_id and review_status = 'pending';
  if not found then raise exception 'No pending change with that id' using errcode = 'P0002'; end if;
  -- Accepting records the decision only; the admin applies the value with a normal edit,
  -- which is itself logged and re-opens verification (trigger orie_conferences_track).
end $$;

do $$
declare f text;
begin
  foreach f in array array['orie_attest_source(uuid, text)', 'orie_verify_conference(uuid, boolean, boolean, text)',
    'orie_set_conference_status(uuid, text, text)', 'orie_publish_conference(uuid)',
    'orie_review_change(bigint, boolean, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
revoke all on function public.orie_dedupe_key(text, int) from public, anon;
revoke all on function public.orie_date_issues(date, date, date, date, date) from public, anon;
grant execute on function public.orie_dedupe_key(text, int), public.orie_date_issues(date, date, date, date, date)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Keep the existing manual calendar consistent with linked ORIE records.
--     Manual conferences (no linked ORIE record) behave exactly as before.
-- ---------------------------------------------------------------------------
create or replace function public.orie_guard_calendar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.orie_conferences%rowtype;
begin
  select * into r from public.orie_conferences where conference_id = coalesce(new.id, old.id);
  if not found then return coalesce(new, old); end if;

  if tg_op = 'DELETE' then
    if r.status = 'published' then
      update public.orie_conferences set status = 'approved' where id = r.id;
      insert into public.orie_conference_change_logs(conference_id, change_type, detected_by, note)
      values (r.id, 'unpublish', 'admin', 'Calendar entry deleted in Update Conferences');
    end if;
    return old;
  end if;

  -- Publishing a linked row by hand is allowed only for an approved/published record.
  if new.published and not old.published and r.status not in ('approved', 'published') then
    raise exception 'This conference came from ORIE and is not approved yet' using errcode = '42501';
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
revoke all on function public.orie_guard_calendar() from public, anon, authenticated;
drop trigger if exists orie_guard_calendar on public.conferences;
create trigger orie_guard_calendar before update of published or delete on public.conferences
  for each row execute function public.orie_guard_calendar();

-- No FORCE RLS (SECURITY DEFINER RPCs run as the owner), matching migration 004.
do $$
declare t text;
begin
  foreach t in array array['orie_conference_sources', 'orie_conference_scan_logs', 'orie_conferences',
    'orie_conference_discoveries', 'orie_conference_change_logs'] loop
    execute format('alter table public.%I no force row level security', t);
  end loop;
end $$;

commit;
