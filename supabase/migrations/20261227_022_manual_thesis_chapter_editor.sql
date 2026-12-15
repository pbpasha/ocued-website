-- OcuEd migration 022: chapter-wise Manual Thesis Production editor and immutable revisions.
-- Additive and isolated from Thesis Production Studio and Statistical Analysis.
begin;

create table if not exists public.manual_thesis_chapters (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.manual_thesis_projects(id) on delete restrict,
  chapter_key text not null check (char_length(chapter_key) between 1 and 80),
  title text not null check (char_length(title) between 1 and 250),
  sort_order integer not null default 0 check (sort_order between 0 and 10000),
  content_html text not null default '' check (octet_length(content_html) <= 1048576),
  version_no integer not null default 0 check (version_no >= 0),
  status text not null default 'draft' check (status in ('draft','review','approved')),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, chapter_key)
);

create table if not exists public.manual_thesis_chapter_versions (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.manual_thesis_chapters(id) on delete restrict,
  version_no integer not null check (version_no > 0),
  title text not null check (char_length(title) between 1 and 250),
  content_html text not null check (octet_length(content_html) <= 1048576),
  change_note text check (change_note is null or char_length(change_note) <= 500),
  saved_by uuid not null default auth.uid(),
  saved_at timestamptz not null default now(),
  unique (chapter_id, version_no)
);

create index if not exists manual_thesis_chapters_project_order_idx
  on public.manual_thesis_chapters(project_id, sort_order, created_at);
create index if not exists manual_thesis_chapter_versions_history_idx
  on public.manual_thesis_chapter_versions(chapter_id, version_no desc);

drop trigger if exists manual_thesis_chapters_touch on public.manual_thesis_chapters;
create trigger manual_thesis_chapters_touch before update on public.manual_thesis_chapters
  for each row execute function public.ocued_touch_updated_at();

alter table public.manual_thesis_chapters enable row level security;
alter table public.manual_thesis_chapters no force row level security;
alter table public.manual_thesis_chapter_versions enable row level security;
alter table public.manual_thesis_chapter_versions no force row level security;

drop policy if exists "manual thesis admin access chapters" on public.manual_thesis_chapters;
create policy "manual thesis admin access chapters" on public.manual_thesis_chapters
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "manual thesis admin read chapter versions" on public.manual_thesis_chapter_versions;
create policy "manual thesis admin read chapter versions" on public.manual_thesis_chapter_versions
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "manual thesis admin insert chapter versions" on public.manual_thesis_chapter_versions;
create policy "manual thesis admin insert chapter versions" on public.manual_thesis_chapter_versions
  for insert to authenticated with check (public.is_ocued_admin());

revoke all on public.manual_thesis_chapters, public.manual_thesis_chapter_versions from public, anon, authenticated;
grant select, insert, update on public.manual_thesis_chapters to authenticated;
grant select, insert on public.manual_thesis_chapter_versions to authenticated;

create or replace function public.manual_thesis_save_chapter(
  p_project_id uuid,
  p_chapter_id uuid,
  p_chapter_key text,
  p_title text,
  p_sort_order integer,
  p_content_html text,
  p_change_note text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_version integer;
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_project_id is null or p_title is null or char_length(btrim(p_title)) not between 1 and 250 then
    raise exception 'A valid project and chapter title are required' using errcode = '22023';
  end if;
  if p_chapter_key is null or char_length(btrim(p_chapter_key)) not between 1 and 80 then
    raise exception 'A valid chapter key is required' using errcode = '22023';
  end if;
  if p_content_html is null or octet_length(p_content_html) > 1048576 then
    raise exception 'Chapter content exceeds the 1 MB limit' using errcode = '22023';
  end if;
  if p_change_note is not null and char_length(p_change_note) > 500 then
    raise exception 'Change note exceeds 500 characters' using errcode = '22023';
  end if;

  if p_chapter_id is null then
    insert into public.manual_thesis_chapters
      (project_id, chapter_key, title, sort_order, content_html, version_no, created_by)
    values
      (p_project_id, btrim(p_chapter_key), btrim(p_title), greatest(0,least(10000,coalesce(p_sort_order,0))), p_content_html, 0, auth.uid())
    returning id into v_id;
    -- A newly added, empty chapter is an outline placeholder, not a saved content revision.
    -- Keep version_no at 0 until the administrator first saves actual chapter content.
    if btrim(p_content_html) = '' then
      return v_id;
    end if;
  else
    select id, version_no into v_id, v_version
      from public.manual_thesis_chapters
      where id = p_chapter_id and project_id = p_project_id
      for update;
    if v_id is null then
      raise exception 'Chapter not found in this project' using errcode = 'P0002';
    end if;
  end if;

  select version_no into v_version from public.manual_thesis_chapters where id = v_id;
  v_version := coalesce(v_version,0) + 1;

  insert into public.manual_thesis_chapter_versions
    (chapter_id, version_no, title, content_html, change_note, saved_by)
  values
    (v_id, v_version, btrim(p_title), p_content_html, nullif(btrim(coalesce(p_change_note,'')),''), auth.uid());

  update public.manual_thesis_chapters
    set chapter_key = btrim(p_chapter_key),
        title = btrim(p_title),
        sort_order = greatest(0,least(10000,coalesce(p_sort_order,0))),
        content_html = p_content_html,
        version_no = v_version,
        status = 'draft'
    where id = v_id;

  return v_id;
end;
$$;

revoke all on function public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text) from public, anon;
grant execute on function public.manual_thesis_save_chapter(uuid,uuid,text,text,integer,text,text) to authenticated;

-- Reorder chapters without creating content revisions or changing saved chapter HTML.
create or replace function public.manual_thesis_reorder_chapter(
  p_project_id uuid,
  p_chapter_id uuid,
  p_direction text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $manual_thesis_reorder$
declare
  v_current bigint;
  v_target bigint;
  v_count bigint;
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_project_id is null or p_direction is null or p_direction not in ('up','down') then
    raise exception 'A project and direction (up or down) are required' using errcode = '22023';
  end if;
  -- Serialize outline edits for this project so simultaneous reorder actions cannot interleave.
  perform 1 from public.manual_thesis_projects where id = p_project_id for update;
  if not found then
    raise exception 'Manual thesis project not found' using errcode = 'P0002';
  end if;

  select position, total into v_current, v_count
  from (
    select id,
           row_number() over (order by sort_order, created_at, id) as position,
           count(*) over () as total
    from public.manual_thesis_chapters
    where project_id = p_project_id
  ) ranked
  where id = p_chapter_id;

  if v_current is null then
    raise exception 'Chapter not found in this project' using errcode = 'P0002';
  end if;
  v_target := v_current + case when p_direction = 'up' then -1 else 1 end;
  if v_target < 1 or v_target > v_count then
    return false;
  end if;

  with ranked as (
    select id, row_number() over (order by sort_order, created_at, id) as position
    from public.manual_thesis_chapters
    where project_id = p_project_id
  ),
  reordered as (
    select id,
      case
        when position = v_current then v_target
        when position = v_target then v_current
        else position
      end as new_position
    from ranked
  )
  update public.manual_thesis_chapters c
    set sort_order = (r.new_position * 10)::integer
  from reordered r
  where c.id = r.id and c.project_id = p_project_id;

  return true;
end;
$manual_thesis_reorder$;

revoke all on function public.manual_thesis_reorder_chapter(uuid,uuid,text) from public, anon;
grant execute on function public.manual_thesis_reorder_chapter(uuid,uuid,text) to authenticated;

commit;
