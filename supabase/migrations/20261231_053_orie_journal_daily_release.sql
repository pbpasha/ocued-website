-- ORIE journal updates (migration 053): a few new articles for students every day.
-- Automatic publishing no longer sends every new eye-journal article at once. Each lookup releases articles only until
-- the day's limit (India date) is reached: labelled studies first (trials, reviews, guidelines), then the newest.
-- The rest stay waiting and are used on the following days. Only eye journals and Cochrane are released, and only
-- articles from the last 90 days; everything else still waits for an administrator. A lookup now accepts 200 articles.
begin;

alter table public.orie_journal_settings add column if not exists daily_limit integer not null default 5
  check (daily_limit between 1 and 20);

create or replace function public.orie__journal_release_daily() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_limit integer; v_done integer; v_id uuid; v_n integer := 0;
begin
  -- The row lock makes two lookups at the same moment share one daily limit.
  select daily_limit into v_limit from public.orie_journal_settings where id and auto_publish for update;
  if not found then return 0; end if;
  -- reviewed_by is empty for automatic publication; articles an administrator publishes do not use up the limit.
  select count(*) into v_done from public.orie_journal_items
   where status = 'published' and reviewed_by is null and (reviewed_at at time zone 'Asia/Kolkata')::date = public.ocued_today();
  for v_id in
    select j.id from public.orie_journal_items j
     where j.status = 'new' and public.orie__journal_is_eye_journal(j.journal)
       and j.pub_date > public.ocued_today() - 90
     order by (j.pub_types && array['Randomized Controlled Trial','Meta-Analysis','Systematic Review','Practice Guideline','Guideline','Clinical Trial','Multicenter Study','Review']) desc,
              j.pub_date desc, j.pmid desc
     limit greatest(v_limit - v_done, 0)
  loop
    perform public.orie__journal_publish(v_id, null, null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.orie__journal_release_daily() from public, anon, authenticated, service_role;

create or replace function public.orie_ingest_journal_items(p_tick_id uuid, p_items jsonb, p_error text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare it jsonb; v_new integer := 0; v_received integer := 0; v_date date; v_doi text; v_title text; v_id uuid; v_auto_n integer := 0;
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  if p_error is not null then
    -- PubMed could not be read: students still get today's articles from those already waiting.
    v_auto_n := public.orie__journal_release_daily();
    insert into public.orie_journal_scans(scheduler_tick_id, items_auto_published, status, error) values (p_tick_id, v_auto_n, 'failed', left(p_error, 500));
    return 0;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'Items must be an array of at most 200 articles' using errcode = '22023';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v_received := v_received + 1;
    continue when coalesce(it ->> 'pmid', '') !~ '^[0-9]{1,9}$';
    v_title := btrim(regexp_replace(coalesce(it ->> 'title', ''), '\s+', ' ', 'g'));
    continue when char_length(v_title) < 5;
    v_date := case when coalesce(it ->> 'pub_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (it ->> 'pub_date')::date end;
    v_doi := nullif(btrim(coalesce(it ->> 'doi', '')), '');
    if v_doi is not null and (char_length(v_doi) > 200 or v_doi !~* '^10\.[0-9]{4,9}/\S+$') then v_doi := null; end if;
    -- An article already waiting for review gets its date corrected when PubMed now gives an earlier one
    -- (the online date instead of a future issue date). Published articles are left as they are.
    update public.orie_journal_items j set pub_date = v_date
     where j.pmid = it ->> 'pmid' and j.status = 'new' and v_date is not null and (j.pub_date is null or j.pub_date > v_date);
    -- It also gets the study-type labels PubMed adds later, so a trial or review moves to the front of the queue.
    update public.orie_journal_items j set pub_types = t.types
      from (select array_agg(left(x, 80)) as types from jsonb_array_elements_text(case when jsonb_typeof(it -> 'pub_types') = 'array' then it -> 'pub_types' else '[]'::jsonb end) x limit 10) t
     where j.pmid = it ->> 'pmid' and j.status = 'new' and t.types is not null and j.pub_types is distinct from t.types;
    insert into public.orie_journal_items(pmid, doi, title, journal, pub_date, authors, pub_types, url)
    values (it ->> 'pmid', v_doi, left(v_title, 600), left(nullif(btrim(coalesce(it ->> 'journal', '')), ''), 300), v_date,
            left(nullif(btrim(coalesce(it ->> 'authors', '')), ''), 600),
            coalesce((select array_agg(left(x, 80)) from jsonb_array_elements_text(case when jsonb_typeof(it -> 'pub_types') = 'array' then it -> 'pub_types' else '[]'::jsonb end) x limit 10), '{}'),
            'https://pubmed.ncbi.nlm.nih.gov/' || (it ->> 'pmid') || '/')
    on conflict (pmid) do nothing
    returning id into v_id;
    if v_id is not null then
      v_new := v_new + 1;
      v_id := null;
    end if;
  end loop;
  v_auto_n := public.orie__journal_release_daily();
  insert into public.orie_journal_scans(scheduler_tick_id, items_received, items_new, items_auto_published, status) values (p_tick_id, v_received, v_new, v_auto_n, 'succeeded');
  return v_new;
end $$;
revoke all on function public.orie_ingest_journal_items(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.orie_ingest_journal_items(uuid, jsonb, text) to anon;

commit;
