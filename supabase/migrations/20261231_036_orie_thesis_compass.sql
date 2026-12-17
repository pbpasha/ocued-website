-- Thesis Compass references (migration 036, ORIE): the scheduler runs each topic's PubMed search and attaches
-- 2–3 real papers (metadata only). Tick-bound like the journal lookups (migration 029): callable only inside a
-- signed scheduler tick. Requires migration 035 (thesis_compass_topics / thesis_compass_refs).
begin;

-- Scheduler (tick-bound, like the journal lookups): topics still waiting for references.
create or replace function public.orie_compass_due(p_tick_id uuid, p_limit integer default 40)
returns table (id uuid, pubmed_query text)
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  return query select t.id, t.pubmed_query from public.thesis_compass_topics t
    where t.status <> 'archived' and (t.refs_status = 'pending' or (t.refs_status = 'failed' and t.refs_checked_at < now() - interval '6 hours'))
    order by t.created_at, t.sort_order limit least(greatest(coalesce(p_limit, 40), 1), 60);
end $$;
revoke all on function public.orie_compass_due(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.orie_compass_due(uuid, integer) to anon;

create or replace function public.orie_compass_store(p_tick_id uuid, p_topic_id uuid, p_items jsonb, p_error text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare it jsonb; n integer := 0; v_doi text; v_title text; v_year int;
begin
  perform set_config('orie.scheduler_tick_id', p_tick_id::text, true);
  perform public.orie_require_admin();
  if not exists (select 1 from public.thesis_compass_topics where id = p_topic_id) then
    raise exception 'Topic not found' using errcode = 'P0002';
  end if;
  if p_error is not null then
    update public.thesis_compass_topics set refs_status = 'failed', refs_checked_at = now() where id = p_topic_id;
    return 'failed';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 3 then
    raise exception 'At most three references per topic' using errcode = '22023';
  end if;
  delete from public.thesis_compass_refs where topic_id = p_topic_id;
  for it in select * from jsonb_array_elements(p_items) loop
    continue when coalesce(it ->> 'pmid', '') !~ '^[0-9]{1,9}$';
    v_title := left(btrim(regexp_replace(coalesce(it ->> 'title', ''), '\s+', ' ', 'g')), 600);
    continue when char_length(v_title) < 5;
    v_doi := nullif(btrim(coalesce(it ->> 'doi', '')), '');
    if v_doi is not null and (char_length(v_doi) > 200 or v_doi !~* '^10\.[0-9]{4,9}/\S+$') then v_doi := null; end if;
    v_year := case when coalesce(it ->> 'pub_date', '') ~ '^\d{4}' then left(it ->> 'pub_date', 4)::int end;
    n := n + 1;
    insert into public.thesis_compass_refs(topic_id, pmid, title, journal, pub_year, authors, doi, url, position)
    values (p_topic_id, it ->> 'pmid', v_title, left(nullif(btrim(coalesce(it ->> 'journal', '')), ''), 300), v_year,
            left(nullif(btrim(coalesce(it ->> 'authors', '')), ''), 600), v_doi,
            'https://pubmed.ncbi.nlm.nih.gov/' || (it ->> 'pmid') || '/', n)
    on conflict (topic_id, pmid) do nothing;
  end loop;
  update public.thesis_compass_topics set refs_status = case when n >= 2 then 'found' else 'insufficient' end,
         refs_checked_at = now() where id = p_topic_id;
  return case when n >= 2 then 'found' else 'insufficient' end;
end $$;
revoke all on function public.orie_compass_store(uuid, uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.orie_compass_store(uuid, uuid, jsonb, text) to anon;

commit;
