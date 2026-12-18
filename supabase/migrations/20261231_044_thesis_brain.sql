-- Thesis Brain (migration 044). Additive only; changes no existing table.
-- The OcuEd team's own instructions, knowledge notes, source preferences and approved example text, given to
-- every Thesis Studio AI button before it writes. Admin-only (RLS). Nothing here is shown to students.
-- Search is PostgreSQL full-text search (no external service, zero cost).
begin;

create table if not exists public.thesis_brain_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('instruction', 'knowledge', 'example')),
  scope text not null default 'all' check (scope in ('all', 'writing', 'references', 'statistics', 'review', 'topics')),
  title text not null check (char_length(title) between 2 and 200),
  content text not null check (char_length(content) between 2 and 20000),
  tags text not null default '' check (char_length(tags) <= 400),
  active boolean not null default true,
  source_project_id uuid references public.manual_thesis_projects(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(tags, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content, '')), 'B')) stored
);
create index if not exists thesis_brain_items_search_idx on public.thesis_brain_items using gin (search);
create index if not exists thesis_brain_items_kind_idx on public.thesis_brain_items (kind, active);

-- One settings row: where references and topics come from.
create table if not exists public.thesis_brain_settings (
  id smallint primary key default 1 check (id = 1),
  sources jsonb not null default '{}'::jsonb check (jsonb_typeof(sources) = 'object' and pg_column_size(sources) <= 20000),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.thesis_brain_items enable row level security;
alter table public.thesis_brain_settings enable row level security;
drop policy if exists "thesis brain items: admins" on public.thesis_brain_items;
create policy "thesis brain items: admins" on public.thesis_brain_items for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "thesis brain settings: admins" on public.thesis_brain_settings;
create policy "thesis brain settings: admins" on public.thesis_brain_settings for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
revoke all on public.thesis_brain_items, public.thesis_brain_settings from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.thesis_brain_items, public.thesis_brain_settings to authenticated;

create or replace function public.thesis_brain_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists thesis_brain_items_touch on public.thesis_brain_items;
create trigger thesis_brain_items_touch before update on public.thesis_brain_items for each row execute function public.thesis_brain_touch();

-- What the AI gets for one request: the active instructions for this kind of help, and the knowledge notes and
-- examples that best match the query (plus verified Knowledge Base entries). Runs as the caller (RLS applies).
create or replace function public.thesis_brain_context(p_scope text, p_query text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare q tsquery; v_ins jsonb; v_kn jsonb; v_kb jsonb := '[]'::jsonb; v_src jsonb;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  -- Match ANY meaningful word of the query (each word quoted, so punctuation cannot break the query).
  select to_tsquery('simple', string_agg(quote_literal(w), ' | ')) into q
  from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p_query, ''), 400)))) w;
  select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(content, 1500)) order by created_at), '[]'::jsonb) into v_ins
  from (select title, content, created_at from public.thesis_brain_items
        where kind = 'instruction' and active and scope in ('all', p_scope) order by created_at limit 20) s;
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'title', title, 'content', left(content, 2500))), '[]'::jsonb) into v_kn
  from (select kind, title, content from public.thesis_brain_items
        where kind in ('knowledge', 'example') and active and scope in ('all', p_scope)
          and q is not null and numnode(q) > 0 and search @@ q
        order by ts_rank(search, q) desc limit 4) s;
  if to_regclass('public.production_knowledge') is not null and q is not null and numnode(q) > 0 then
    execute $k$select coalesce(jsonb_agg(jsonb_build_object('title', title, 'content', left(body, 1200), 'citation', citation)), '[]'::jsonb)
      from (select title, body, citation from public.production_knowledge
            where verification_status = 'verified' and to_tsvector('english', title || ' ' || body) @@ $1
            order by ts_rank(to_tsvector('english', title || ' ' || body), $1) desc limit 2) s$k$ into v_kb using q;
  end if;
  select sources into v_src from public.thesis_brain_settings where id = 1;
  return jsonb_build_object('instructions', v_ins, 'knowledge', v_kn, 'verified', coalesce(v_kb, '[]'::jsonb), 'sources', coalesce(v_src, '{}'::jsonb));
end $$;
revoke all on function public.thesis_brain_context(text, text) from public, anon, authenticated, service_role;
grant execute on function public.thesis_brain_context(text, text) to authenticated;

commit;
