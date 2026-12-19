-- ORIE conferences: India only (migration 052). Owner decision, 19 Dec 2026: the student Conferences page lists
-- Indian national and state ophthalmology conferences only, not international ones.
-- 1. Automatic publishing accepts only calendars of Indian societies (country = 'India').
-- 2. The international calendars (PAAO, APAO, AAO …) are switched off.
-- 3. Conferences already taken from those calendars are archived and taken off the student page (not deleted;
--    an administrator can bring one back with the usual status actions).
begin;

create or replace function public.orie__conference_autopublish(p_conf uuid, p_source uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r public.orie_conferences%rowtype; s public.orie_conference_sources%rowtype; cid uuid; v_site text;
begin
  if not coalesce((select auto_publish from public.orie_conference_settings where id), false) then return false; end if;
  select * into s from public.orie_conference_sources where id = p_source;
  if not found or not s.enabled or not s.is_official or s.robots_allows is not true or s.terms_allow is not true then return false; end if;
  -- India only (migration 052): conferences from calendars outside India are never published automatically.
  if coalesce(s.country, '') <> 'India' then return false; end if;
  select * into r from public.orie_conferences where id = p_conf for update;
  if not found or r.status <> 'discovered' or r.origin <> 'discovered' or r.conference_id is not null then return false; end if;
  if r.start_date is null or r.end_date is null or r.start_date < public.ocued_today() then return false; end if;
  if r.duplicate_of is not null or r.possible_calendar_duplicate is not null then return false; end if;
  if cardinality(public.orie_date_issues(r.start_date, r.end_date, r.registration_deadline, r.abstract_deadline, public.ocued_today())) > 0 then return false; end if;
  if exists (select 1 from public.orie_conference_change_logs where conference_id = p_conf and review_status = 'pending') then return false; end if;
  v_site := coalesce(r.official_website, r.registration_url, r.source_url);
  if v_site is null then return false; end if;

  update public.orie_conferences
     set official_source_verified = true, dates_verified = true,
         verification_notes = left('Checked automatically by ORIE: listed with these dates on the official calendar of '
           || s.name || ' (' || coalesce(r.source_url, s.base_url) || '). An administrator can correct or unpublish it at any time.', 2000),
         verified_at = now(), status = 'published', approved_at = now(), published_at = now(), sync_required = false,
         status_reason = 'Published automatically from an official calendar'
   where id = p_conf;
  insert into public.conferences(name, city, state, start_date, end_date, registration_deadline, fees, website, published)
  values (r.name, r.city, r.state, r.start_date, r.end_date, r.registration_deadline, r.fees_text, v_site, true)
  returning id into cid;
  update public.orie_conferences set conference_id = cid where id = p_conf;
  insert into public.orie_conference_change_logs(conference_id, change_type, new_value, detected_by, note)
  values (p_conf, 'publish', jsonb_build_object('conference_id', cid), 'system', 'Published automatically from the official calendar of ' || left(s.name, 200));
  return true;
end $$;
revoke all on function public.orie__conference_autopublish(uuid, uuid) from public, anon, authenticated, service_role;

-- 2. Switch off calendars outside India.
update public.orie_conference_sources
   set enabled = false,
       notes = left('Switched off 19 Dec 2026 (owner decision): OcuEd lists Indian national and state conferences only. ' || coalesce(notes, ''), 2000)
 where enabled and coalesce(country, '') <> 'India';

-- 3. Archive what came from those calendars and take it off the student page.
with intl as (
  select distinct lower(h) as host from public.orie_conference_sources s, unnest(s.allowed_hosts) h where coalesce(s.country, '') <> 'India'
), hit as (
  select o.id, o.status, o.conference_id from public.orie_conferences o
   where o.status not in ('archived', 'rejected')
     and lower(substring(coalesce(o.source_url, o.official_website, '') from '^https?://([^/:]+)')) in (select host from intl)
), conf as (
  update public.conferences c set published = false
    from hit where c.id = hit.conference_id and c.published
  returning c.id
), logged as (
  insert into public.orie_conference_change_logs(conference_id, change_type, field_name, old_value, new_value, detected_by, note)
  select hit.id, 'status_change', 'status', to_jsonb(hit.status), to_jsonb('archived'::text), 'system',
         'India only (owner decision, 19 Dec 2026): international conference archived and taken off the student page.'
    from hit
  returning 1
)
update public.orie_conferences o
   set status = 'archived', status_reason = 'India only (owner decision, 19 Dec 2026): international conference.'
  from hit where o.id = hit.id;

-- Calendar entries with an international calendar's address that ORIE did not link (none expected) also leave the page.
update public.conferences c set published = false
 where c.published
   and lower(substring(coalesce(c.website, '') from '^https?://([^/:]+)')) in (
     select distinct lower(h) from public.orie_conference_sources s, unnest(s.allowed_hosts) h where coalesce(s.country, '') <> 'India');

commit;
