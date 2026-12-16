-- OcuEd migration 029: ORIE journal updates (automatic discovery, admin publication).
-- Additive. ORIE's signed scheduler run looks up new ophthalmology articles on PubMed (metadata only: title,
-- journal, date, authors, article type, DOI/PMID, link; no abstracts are copied) and stores them as candidates.
-- An administrator publishes a candidate to the student Journal Updates tab (digest_posts, "Journal Highlights")
-- or dismisses it. Nothing reaches students without that human step. Safe to run more than once.
begin;

create table if not exists public.orie_journal_items (
  id uuid primary key default gen_random_uuid(),
  pmid text not null unique check (pmid ~ '^[0-9]{1,9}$'),
  doi text check (doi is null or (char_length(doi) <= 200 and doi ~* '^10\.[0-9]{4,9}/\S+$')),
  title text not null check (char_length(btrim(title)) between 5 and 600),
  journal text check (journal is null or char_length(journal) <= 300),
  pub_date date,
  authors text check (authors is null or char_length(authors) <= 600),
  pub_types text[] not null default '{}',
  url text not null check (url ~ '^https://pubmed\.ncbi\.nlm\.nih\.gov/[0-9]{1,9}/$'),
  status text not null default 'new' check (status in ('new','published','dismissed')),
  digest_post_id uuid references public.digest_posts(id) on delete set null,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  found_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz
);
create index if not exists orie_journal_items_status_idx on public.orie_journal_items(status, found_at desc);

create table if not exists public.orie_journal_scans (
  id bigint generated always as identity primary key,
  scheduler_tick_id uuid,
  ran_at timestamptz not null default now(),
  items_received integer not null default 0 check (items_received >= 0),
  items_new integer not null default 0 check (items_new >= 0),
  items_auto_published integer not null default 0 check (items_auto_published >= 0),
  status text not null check (status in ('succeeded','failed')),
  error text check (error is null or char_length(error) <= 500)
);

create table if not exists public.orie_journal_settings (
  id boolean primary key default true check (id),
  auto_publish boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.orie_journal_settings(id) values (true) on conflict (id) do nothing;
alter table public.orie_journal_settings enable row level security;
drop policy if exists "orie admin reads journal settings" on public.orie_journal_settings;
create policy "orie admin reads journal settings" on public.orie_journal_settings for select to authenticated using (public.is_ocued_admin());
revoke all on public.orie_journal_settings from public, anon, authenticated, service_role;
grant select on public.orie_journal_settings to authenticated;

alter table public.orie_journal_items enable row level security;
alter table public.orie_journal_items no force row level security;
alter table public.orie_journal_scans enable row level security;
alter table public.orie_journal_scans no force row level security;
drop policy if exists "orie admin reads journal items" on public.orie_journal_items;
create policy "orie admin reads journal items" on public.orie_journal_items for select to authenticated using (public.is_ocued_admin());
drop policy if exists "orie admin reads journal scans" on public.orie_journal_scans;
create policy "orie admin reads journal scans" on public.orie_journal_scans for select to authenticated using (public.is_ocued_admin());
revoke all on public.orie_journal_items, public.orie_journal_scans from public, anon, authenticated, service_role;
grant select on public.orie_journal_items, public.orie_journal_scans to authenticated;

-- Scheduler: is a journal lookup due? (at most once every 20 hours)
create or replace function public.orie_journal_scan_due(p_tick_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  return not exists (select 1 from public.orie_journal_scans where status = 'succeeded' and ran_at > now() - interval '20 hours');
end $$;
revoke all on function public.orie_journal_scan_due(uuid) from public, anon, authenticated, service_role;
grant execute on function public.orie_journal_scan_due(uuid) to anon;

-- Scheduler: store PubMed results. p_items = [{pmid, doi, title, journal, pub_date, authors, pub_types[]}], at most 60.
create or replace function public.orie_ingest_journal_items(p_tick_id uuid, p_items jsonb, p_error text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare it jsonb; v_new integer := 0; v_received integer := 0; v_date date; v_doi text; v_title text; v_id uuid; v_auto boolean; v_auto_n integer := 0;
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  select coalesce((select auto_publish from public.orie_journal_settings where id), false) into v_auto;
  if p_error is not null then
    insert into public.orie_journal_scans(scheduler_tick_id, status, error) values (p_tick_id, 'failed', left(p_error, 500));
    return 0;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 60 then
    raise exception 'Items must be an array of at most 60 articles' using errcode = '22023';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_received := v_received + 1;
    continue when coalesce(it ->> 'pmid', '') !~ '^[0-9]{1,9}$';
    v_title := btrim(regexp_replace(coalesce(it ->> 'title', ''), '\s+', ' ', 'g'));
    continue when char_length(v_title) < 5;
    v_date := case when coalesce(it ->> 'pub_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (it ->> 'pub_date')::date end;
    v_doi := nullif(btrim(coalesce(it ->> 'doi', '')), '');
    if v_doi is not null and (char_length(v_doi) > 200 or v_doi !~* '^10\.[0-9]{4,9}/\S+$') then v_doi := null; end if;
    insert into public.orie_journal_items(pmid, doi, title, journal, pub_date, authors, pub_types, url)
    values (it ->> 'pmid', v_doi, left(v_title, 600), left(nullif(btrim(coalesce(it ->> 'journal', '')), ''), 300), v_date,
            left(nullif(btrim(coalesce(it ->> 'authors', '')), ''), 600),
            coalesce((select array_agg(left(x, 80)) from jsonb_array_elements_text(case when jsonb_typeof(it -> 'pub_types') = 'array' then it -> 'pub_types' else '[]'::jsonb end) x limit 10), '{}'),
            'https://pubmed.ncbi.nlm.nih.gov/' || (it ->> 'pmid') || '/')
    on conflict (pmid) do nothing
    returning id into v_id;
    if v_id is not null then
      v_new := v_new + 1;
      -- Automatic mode: strongest evidence goes straight to students; other articles wait for an administrator.
      if v_auto and exists (select 1 from public.orie_journal_items j where j.id = v_id
           and j.pub_types && array['Randomized Controlled Trial','Meta-Analysis','Systematic Review','Practice Guideline','Guideline','Clinical Trial','Multicenter Study']) then
        perform public.orie__journal_publish(v_id, null, null);
        v_auto_n := v_auto_n + 1;
      end if;
      v_id := null;
    end if;
  end loop;
  insert into public.orie_journal_scans(scheduler_tick_id, items_received, items_new, items_auto_published, status) values (p_tick_id, v_received, v_new, v_auto_n, 'succeeded');
  return v_new;
end $$;
revoke all on function public.orie_ingest_journal_items(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.orie_ingest_journal_items(uuid, jsonb, text) to anon;

-- Admin: publish a candidate to the student Journal Updates tab. Returns the digest post id.
-- Internal: copies one candidate to the student Journal Updates page. Not callable by any client role.
create or replace function public.orie__journal_publish(p_item_id uuid, p_note text, p_by uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.orie_journal_items; v_post uuid; v_body text;
begin
  select * into v from public.orie_journal_items where id = p_item_id for update;
  if not found then raise exception 'Article not found' using errcode = 'P0002'; end if;
  if v.status = 'published' then return v.digest_post_id; end if;
  if p_note is not null and char_length(p_note) > 1000 then raise exception 'Note is limited to 1000 characters' using errcode = '22023'; end if;
  v_body := concat_ws(E'\n',
    nullif(concat_ws(' · ', v.journal, to_char(v.pub_date, 'DD Mon YYYY'), nullif(array_to_string(v.pub_types, ', '), '')), ''),
    case when v.authors is not null then 'Authors: ' || v.authors end,
    case when v.doi is not null then 'DOI: ' || v.doi end,
    'PMID: ' || v.pmid,
    case when nullif(btrim(coalesce(p_note, '')), '') is not null then E'\nWhy it matters: ' || btrim(p_note) end);
  insert into public.digest_posts(title, category, body, source, publish_date, published)
  values (left(v.title, 200), 'Journal Highlights', v_body, v.url, public.ocued_today(), true)
  returning id into v_post;
  update public.orie_journal_items
     set status = 'published', digest_post_id = v_post, admin_note = nullif(btrim(coalesce(p_note, '')), ''),
         reviewed_by = p_by, reviewed_at = now()
   where id = p_item_id;
  return v_post;
end $$;
revoke all on function public.orie__journal_publish(uuid, text, uuid) from public, anon, authenticated, service_role;

create or replace function public.orie_publish_journal_item(p_item_id uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  return public.orie__journal_publish(p_item_id, p_note, auth.uid());
end $$;
revoke all on function public.orie_publish_journal_item(uuid, text) from public, anon, service_role;
grant execute on function public.orie_publish_journal_item(uuid, text) to authenticated;

-- Admin: dismiss a candidate (kept for the record; never shown to students).
create or replace function public.orie_dismiss_journal_item(p_item_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.orie_journal_items set status = 'dismissed', reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_item_id and status = 'new';
  if not found then raise exception 'Only new articles can be dismissed' using errcode = '22023'; end if;
end $$;
revoke all on function public.orie_dismiss_journal_item(uuid) from public, anon, service_role;
grant execute on function public.orie_dismiss_journal_item(uuid) to authenticated;

commit;

create or replace function public.orie_unpublish_journal_item(p_item_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_post uuid;
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  update public.orie_journal_items set status = 'dismissed', reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_item_id and status = 'published' returning digest_post_id into v_post;
  if not found then raise exception 'Only published articles can be removed' using errcode = '22023'; end if;
  if v_post is not null then update public.digest_posts set published = false where id = v_post; end if;
end $$;
revoke all on function public.orie_unpublish_journal_item(uuid) from public, anon, service_role;
grant execute on function public.orie_unpublish_journal_item(uuid) to authenticated;

create or replace function public.orie_set_journal_auto_publish(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_on is null then raise exception 'Choose on or off' using errcode = '22023'; end if;
  update public.orie_journal_settings set auto_publish = p_on, updated_by = auth.uid(), updated_at = now() where id;
end $$;
revoke all on function public.orie_set_journal_auto_publish(boolean) from public, anon, service_role;
grant execute on function public.orie_set_journal_auto_publish(boolean) to authenticated;
