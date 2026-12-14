-- OcuEd migration 010: configurable, evidence-backed conference HTML extraction rules.
-- Admin-only configuration. Rules use a deliberately small CSS subset; no scripts, regexes, or AI.
begin;
alter table public.orie_conference_sources
  add column if not exists html_extraction_rules jsonb not null default '[]'::jsonb;
create or replace function public.orie_html_rules_valid(p_rules jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare r jsonb; sel text;
begin
  if jsonb_typeof(p_rules) <> 'array' then return false; end if;
  if jsonb_array_length(p_rules) > 20 then return false; end if;
  for r in select value from jsonb_array_elements(p_rules) loop
    if jsonb_typeof(r) <> 'object'
      or not (r ? 'field' and r ? 'selector')
      or jsonb_typeof(r->'field') <> 'string'
      or jsonb_typeof(r->'selector') <> 'string'
      or (r ? 'attribute' and jsonb_typeof(r->'attribute') <> 'string')
      or r->>'field' not in ('name','organiser','edition_year','start_date','end_date','venue','city','state','country',
        'registration_deadline','abstract_deadline','fees_text','official_website','registration_url')
      or length(r->>'selector') not between 1 and 160
      or coalesce(r->>'attribute','text') not in ('text','content','datetime','href','src','value')
      or (r - 'field' - 'selector' - 'attribute') <> '{}'::jsonb then return false;
    end if;
    sel := r->>'selector';
    if sel !~ '^([a-z][a-z0-9-]*|[.#][A-Za-z_][A-Za-z0-9_-]*|\\[[A-Za-z_:][A-Za-z0-9_:.-]*(="[^"]*"|''[^'']*'')?\\]|[a-z][a-z0-9-]*[.#][A-Za-z_][A-Za-z0-9_-]*)$' then return false; end if;
  end loop;
  return true;
end $$;
-- CHECK constraints invoke this helper internally; it is not an application RPC.
revoke all on function public.orie_html_rules_valid(jsonb) from public, anon, authenticated, service_role;
-- Authenticated users need EXECUTE for PostgreSQL to evaluate the CHECK on an admin-authorized row update.
-- The validator is immutable, reads no tables and exposes no data; RLS still blocks student updates.
grant execute on function public.orie_html_rules_valid(jsonb) to authenticated;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orie_source_html_rules_shape') then
    alter table public.orie_conference_sources add constraint orie_source_html_rules_shape
      check (public.orie_html_rules_valid(html_extraction_rules));
  end if;
end $$;
grant update (html_extraction_rules) on public.orie_conference_sources to authenticated;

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
  update public.orie_conference_scan_logs set status = 'failed', finished_at = now(),
         errors = errors || '[{"code":"abandoned"}]'::jsonb
   where source_id = p_source_id and status = 'running';
  insert into public.orie_conference_scan_logs(source_id, trigger_kind, triggered_by)
  values (p_source_id, p_trigger_kind, auth.uid()) returning id into v_id;
  update public.orie_conference_sources set last_scan_at = now() where id = p_source_id;
  return jsonb_build_object('scan_id', v_id, 'source_id', s.id, 'base_url', s.base_url, 'feed_url', s.feed_url,
    'scan_urls', to_jsonb(s.scan_urls), 'allowed_hosts', to_jsonb(s.allowed_hosts), 'access_method', s.access_method,
    'last_content_hash', s.last_content_hash, 'html_extraction_rules', s.html_extraction_rules);
end $$;
comment on column public.orie_conference_sources.html_extraction_rules is
  'Admin-configured bounded CSS-subset extraction rules. Values retain page evidence and require human review.';
commit;
