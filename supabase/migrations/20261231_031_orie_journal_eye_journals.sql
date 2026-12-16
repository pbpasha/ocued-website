-- ORIE journal updates (migration 031): automatic publishing is limited to articles in eye journals (and Cochrane
-- reviews). PubMed's broad eye-disease match also returns articles from general journals; those now wait for an
-- administrator. Every lookup already returns only trials, reviews, guidelines and multicentre studies.
begin;

create or replace function public.orie__journal_is_eye_journal(p_journal text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_journal, '') ~* '(ophthalm|retina|cornea|glaucoma|cataract|refractive|strabism|uveitis|optom|ocular|eye|vision|cochrane)'
$$;
revoke all on function public.orie__journal_is_eye_journal(text) from public, anon, authenticated, service_role;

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
      -- Automatic mode: articles in eye journals (and Cochrane) go straight to students; others wait for an administrator.
      if v_auto and exists (select 1 from public.orie_journal_items j where j.id = v_id
           and public.orie__journal_is_eye_journal(j.journal)) then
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

commit;
