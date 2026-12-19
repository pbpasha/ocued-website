-- Thesis Brain relevance (migration 051). Replaces only thesis_brain_context() from migration 050.
-- A note or protocol is given to the AI only when it is clearly about the request: one of the request's words is in
-- its title or search words, or at least two different request words are in its text. One shared common word
-- (for example "changes") no longer brings in an unrelated note (seen live: an AMD note for an IOP thesis).
begin;

create or replace function public.thesis_brain_context(p_scope text, p_query text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare q tsquery; w text[]; v_ins jsonb; v_pr jsonb; v_kn jsonb; v_kb jsonb := '[]'::jsonb; v_src jsonb;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  -- The request's meaningful words (stemmed); match ANY of them, each word quoted so punctuation cannot break the query.
  select array_agg(x) into w from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p_query, ''), 400)))) x;
  select to_tsquery('simple', string_agg(quote_literal(x), ' | ')) into q from unnest(w) x;
  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(content, 1500), 'standard', standard) order by standard desc, created_at), '[]'::jsonb) into v_ins
  from (select title, content, standard, created_at from public.thesis_brain_items
        where kind = 'instruction' and active and scope in ('all', p_scope) order by standard desc, created_at limit 20) s;
  -- Candidates that share at least one word, then keep only the clearly relevant ones.
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'content', left(content, 2500), 'standard', standard)), '[]'::jsonb) into v_pr
  from (select kind, title, content, standard, rank from (
          select i.kind, i.title, i.content, i.standard, ts_rank(i.search, q) as rank,
                 to_tsvector('english', i.title || ' ' || i.tags) @@ q as head_hit,
                 (select count(*) from unnest(tsvector_to_array(i.search)) l where l = any(w)) as words
          from public.thesis_brain_items i
          where i.kind = 'protocol' and i.active and i.scope in ('all', p_scope) and q is not null and numnode(q) > 0 and i.search @@ q) c
        where head_hit or words >= 2 order by rank desc limit 2) s;
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'content', left(content, 2500), 'standard', standard)), '[]'::jsonb) into v_kn
  from (select kind, title, content, standard, rank from (
          select i.kind, i.title, i.content, i.standard, ts_rank(i.search, q) as rank,
                 to_tsvector('english', i.title || ' ' || i.tags) @@ q as head_hit,
                 (select count(*) from unnest(tsvector_to_array(i.search)) l where l = any(w)) as words
          from public.thesis_brain_items i
          where i.kind in ('knowledge', 'example') and i.active and i.scope in ('all', p_scope) and q is not null and numnode(q) > 0 and i.search @@ q) c
        where head_hit or words >= 2 order by rank desc limit 4) s;
  if to_regclass('public.production_knowledge') is not null and q is not null and numnode(q) > 0 then
    execute $k$select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(body, 1200), 'citation', citation)), '[]'::jsonb)
      from (select title, body, citation from public.production_knowledge
            where verification_status = 'verified' and to_tsvector('english', title || ' ' || body) @@ $1
            order by ts_rank(to_tsvector('english', title || ' ' || body), $1) desc limit 2) s$k$ into v_kb using q;
  end if;
  select sources into v_src from public.thesis_brain_settings where id = 1;
  return jsonb_build_object('instructions', v_ins, 'knowledge', v_pr || v_kn, 'verified', coalesce(v_kb, '[]'::jsonb), 'sources', coalesce(v_src, '{}'::jsonb));
end $$;
revoke all on function public.thesis_brain_context(text, text) from public, anon, authenticated, service_role;
grant execute on function public.thesis_brain_context(text, text) to authenticated;

commit;
