-- ORIE conference automation (migration 030): a NEW conference read by the scheduler from an enabled, attested
-- official calendar is published to the student Conferences page automatically when every check passes:
-- name, start and end dates present, start not in the past, no date issues, not a duplicate or possible duplicate of a
-- calendar entry, no pending changes. Anything else still waits for an administrator (the 008 verification workflow).
-- An administrator can switch automatic publishing off, and can unpublish any record with the existing status actions.
begin;

create table if not exists public.orie_conference_settings (
  id boolean primary key default true check (id),
  auto_publish boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.orie_conference_settings(id) values (true) on conflict (id) do nothing;
alter table public.orie_conference_settings enable row level security;
drop policy if exists "orie admin reads conference settings" on public.orie_conference_settings;
create policy "orie admin reads conference settings" on public.orie_conference_settings for select to authenticated using (public.is_ocued_admin());
revoke all on public.orie_conference_settings from public, anon, authenticated, service_role;
grant select on public.orie_conference_settings to authenticated;

-- Internal: not callable by any client role.
create or replace function public.orie__conference_autopublish(p_conf uuid, p_source uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r public.orie_conferences%rowtype; s public.orie_conference_sources%rowtype; cid uuid; v_site text;
begin
  if not coalesce((select auto_publish from public.orie_conference_settings where id), false) then return false; end if;
  select * into s from public.orie_conference_sources where id = p_source;
  if not found or not s.enabled or not s.is_official or s.robots_allows is not true or s.terms_allow is not true then return false; end if;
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

create or replace function public.orie_ingest_scheduled_discovery(p_tick_id uuid, p_scan_id uuid, p_item jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare res jsonb; v_source uuid;
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  select source_id into v_source from public.orie_conference_scan_logs
   where id = p_scan_id and scheduler_tick_id = p_tick_id and status = 'running';
  if not found then
    raise exception 'Scan does not belong to this scheduler tick' using errcode = '42501';
  end if;
  res := public.orie_ingest_discovery(p_scan_id, p_item);
  if coalesce((res ->> 'unchanged')::boolean, false) = false and res ->> 'match_status' = 'new'
     and public.orie__conference_autopublish((res ->> 'conference_id')::uuid, v_source) then
    res := res || jsonb_build_object('auto_published', true);
  end if;
  return res;
end $$;
revoke all on function public.orie_ingest_scheduled_discovery(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.orie_ingest_scheduled_discovery(uuid, uuid, jsonb) to anon;

create or replace function public.orie_set_conference_auto_publish(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_on is null then raise exception 'Choose on or off' using errcode = '22023'; end if;
  update public.orie_conference_settings set auto_publish = p_on, updated_by = auth.uid(), updated_at = now() where id;
end $$;
revoke all on function public.orie_set_conference_auto_publish(boolean) from public, anon, service_role;
grant execute on function public.orie_set_conference_auto_publish(boolean) to authenticated;

commit;
