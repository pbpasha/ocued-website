-- OcuEd migration 005: Thesis AI Generator foundation (ADMIN-ONLY)
-- ------------------------------------------------------------------
-- Apply after 001-004. One transaction; safe to re-run. ADDITIVE ONLY:
-- no existing table, column, policy, trigger or function of 001-004 is changed.
--
-- What it adds:
--   * tai_templates         versioned university templates (structure + settings).
--                           NO university rules are seeded: the RGUHS template is entered
--                           later from the official guidelines, as a draft, and activated
--                           by an administrator. Active templates are frozen.
--   * tai_theses            one thesis per production project (production_projects 1:0..1),
--                           with a frozen snapshot of the template it was created from.
--   * tai_chapters,
--     tai_sections          the thesis structure: template items plus custom items.
--                           Never deleted; archived instead. Required template items
--                           cannot be archived or renamed.
--   * tai_section_versions  immutable content versions, created ONLY by server-side functions
--                           (tai_save_section_version, tai_import_stage_version). The
--                           server numbers them, validates them and writes the audit log.
--   * tai_reviews           immutable review decisions, written only by tai_review_version().
--
-- Business rules enforced here (not just in the browser):
--   * Every table is readable ONLY by OcuEd administrators. Nobody has direct write
--     privileges: all changes go through SECURITY DEFINER functions that check
--     is_ocued_admin() first. A guard trigger also refuses API-role writes.
--   * A section is approved only through tai_review_version(), by an admin who attests to
--     human review, for the LATEST version, after it was sent for review, with no
--     placeholders. An approved version must belong to the section it approves
--     (composite foreign key), and every review references a version of its own section.
--   * Imported Thesis Production text needs review notes before approval.
--   * Only an ACTIVE thesis can change: on-hold, completed and archived theses are read-only
--     (no versions, imports, structure changes, submissions, reviews or title changes) until an
--     administrator sets them back to active. Completing needs every active section approved.
--   * Template, thesis, version and review actions are recorded in ocued_audit_log.
--
-- Reused unchanged: is_ocued_admin(), ocued_is_api_call(), ocued_touch_updated_at(),
-- ocued_audit_write(), prod_create_project(), prod_placeholder_count(), prod_stage_keys(),
-- prod_immutable(), production_projects, production_stages, production_versions.

begin;

do $$
begin
  if to_regprocedure('public.ocued_is_api_call()') is null
     or to_regprocedure('public.ocued_audit_write(text, uuid, text, jsonb, jsonb)') is null
     or to_regprocedure('public.ocued_touch_updated_at()') is null then
    raise exception 'OcuEd 005: apply 20261213_002_security_hardening.sql first';
  end if;
  if to_regprocedure('public.prod_create_project(uuid)') is null
     or to_regprocedure('public.prod_placeholder_count(text)') is null
     or to_regprocedure('public.prod_stage_keys()') is null
     or to_regprocedure('public.prod_immutable()') is null
     or to_regclass('public.production_versions') is null then
    raise exception 'OcuEd 005: apply 20261213_003_thesis_production.sql first';
  end if;
  if to_regprocedure('public.ocued_guard_profile()') is null then
    raise exception 'OcuEd 005: apply 20261214_004_live_core_privileges.sql first';
  end if;
end $$;

-- ---------- validation helpers (pure) ----------
create or replace function public.tai_valid_key(p_key text)
returns boolean language sql immutable set search_path = '' as $$
  select p_key is not null and p_key ~ '^[a-z][a-z0-9_]{0,59}$'
$$;

-- Returns NULL when the template structure is valid, otherwise a description of the first problem.
-- Structure: [ { key, title, required?, guidance?, source_stage_key?, sections: [ { key, title, required?, guidance?, word_target? } ] } ]
create or replace function public.tai_structure_problem(p_structure jsonb)
returns text language plpgsql immutable set search_path = '' as $$
declare
  c jsonb;
  s jsonb;
  v_keys text[] := '{}';
  v_skeys text[];
  i int := 0;
  j int;
begin
  if p_structure is null or jsonb_typeof(p_structure) <> 'array' then
    return 'the structure must be a JSON array of chapters';
  end if;
  if jsonb_array_length(p_structure) not between 1 and 40 then
    return 'the structure must have 1 to 40 chapters';
  end if;
  for c in select e.value from jsonb_array_elements(p_structure) e loop
    i := i + 1;
    if jsonb_typeof(c) <> 'object' then return format('chapter %s must be an object', i); end if;
    if exists (select 1 from jsonb_object_keys(c) k where k not in ('key', 'title', 'required', 'guidance', 'source_stage_key', 'sections')) then
      return format('chapter %s has an unknown field', i);
    end if;
    if jsonb_typeof(c -> 'key') is distinct from 'string' or not public.tai_valid_key(c ->> 'key') then
      return format('chapter %s: key must start with a letter and use only a-z, 0-9 and _ (at most 60)', i);
    end if;
    if (c ->> 'key') = any (v_keys) then return format('chapter key "%s" is repeated', c ->> 'key'); end if;
    v_keys := v_keys || (c ->> 'key');
    if jsonb_typeof(c -> 'title') is distinct from 'string' or char_length(btrim(c ->> 'title')) not between 1 and 300 then
      return format('chapter %s: title must be 1 to 300 characters', i);
    end if;
    if c ? 'required' and jsonb_typeof(c -> 'required') <> 'boolean' then
      return format('chapter %s: required must be true or false', i);
    end if;
    if c ? 'guidance' and (jsonb_typeof(c -> 'guidance') <> 'string' or char_length(c ->> 'guidance') > 5000) then
      return format('chapter %s: guidance must be text of at most 5000 characters', i);
    end if;
    if c ? 'source_stage_key' and jsonb_typeof(c -> 'source_stage_key') <> 'null'
       and (jsonb_typeof(c -> 'source_stage_key') <> 'string' or not ((c ->> 'source_stage_key') = any (public.prod_stage_keys()))) then
      return format('chapter %s: source_stage_key must be one of the eight Thesis Production stages', i);
    end if;
    if jsonb_typeof(c -> 'sections') is distinct from 'array' or jsonb_array_length(c -> 'sections') not between 1 and 60 then
      return format('chapter %s: sections must be an array of 1 to 60 sections', i);
    end if;
    v_skeys := '{}';
    j := 0;
    for s in select e.value from jsonb_array_elements(c -> 'sections') e loop
      j := j + 1;
      if jsonb_typeof(s) <> 'object' then return format('chapter %s, section %s must be an object', i, j); end if;
      if exists (select 1 from jsonb_object_keys(s) k where k not in ('key', 'title', 'required', 'guidance', 'word_target')) then
        return format('chapter %s, section %s has an unknown field', i, j);
      end if;
      if jsonb_typeof(s -> 'key') is distinct from 'string' or not public.tai_valid_key(s ->> 'key') then
        return format('chapter %s, section %s: key must start with a letter and use only a-z, 0-9 and _ (at most 60)', i, j);
      end if;
      if (s ->> 'key') = any (v_skeys) then return format('chapter %s: section key "%s" is repeated', i, s ->> 'key'); end if;
      v_skeys := v_skeys || (s ->> 'key');
      if jsonb_typeof(s -> 'title') is distinct from 'string' or char_length(btrim(s ->> 'title')) not between 1 and 300 then
        return format('chapter %s, section %s: title must be 1 to 300 characters', i, j);
      end if;
      if s ? 'required' and jsonb_typeof(s -> 'required') <> 'boolean' then
        return format('chapter %s, section %s: required must be true or false', i, j);
      end if;
      if s ? 'guidance' and (jsonb_typeof(s -> 'guidance') <> 'string' or char_length(s ->> 'guidance') > 5000) then
        return format('chapter %s, section %s: guidance must be text of at most 5000 characters', i, j);
      end if;
      if s ? 'word_target' and jsonb_typeof(s -> 'word_target') <> 'null'
         and (jsonb_typeof(s -> 'word_target') <> 'number' or (s ->> 'word_target')::numeric not between 1 and 100000
              or (s ->> 'word_target')::numeric <> trunc((s ->> 'word_target')::numeric)) then
        return format('chapter %s, section %s: word_target must be a whole number from 1 to 100000', i, j);
      end if;
    end loop;
  end loop;
  return null;
end $$;

-- ---------- tables ----------
create table if not exists public.tai_templates (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z][A-Z0-9_]{1,29}$'),
  version int not null check (version >= 1),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  structure jsonb not null check (pg_column_size(structure) <= 200000 and public.tai_structure_problem(structure) is null),
  settings jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) <= 50000),
  source_note text check (source_note is null or char_length(source_note) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  activated_by uuid,
  activated_at timestamptz,
  retired_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint tai_templates_code_version_key unique (code, version),
  constraint tai_templates_activation_chk check ((status = 'draft') = (activated_at is null)),
  constraint tai_templates_retired_chk check ((status = 'retired') = (retired_at is not null))
);
create unique index if not exists tai_templates_one_active_idx on public.tai_templates(code) where status = 'active';

create table if not exists public.tai_theses (
  id uuid primary key default gen_random_uuid(),
  production_project_id uuid not null unique references public.production_projects(id) on delete restrict,
  template_id uuid not null references public.tai_templates(id) on delete restrict,
  template_snapshot jsonb not null check (jsonb_typeof(template_snapshot) = 'object'),
  working_title text not null check (char_length(btrim(working_title)) between 1 and 300),
  status text not null default 'active' check (status in ('active', 'on_hold', 'completed', 'archived')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tai_chapters (
  id uuid primary key default gen_random_uuid(),
  thesis_id uuid not null references public.tai_theses(id) on delete restrict,
  position int not null check (position between 1 and 200),
  key text not null check (public.tai_valid_key(key)),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  guidance text check (guidance is null or char_length(guidance) <= 5000),
  required boolean not null default false,
  origin text not null check (origin in ('template', 'custom')),
  source_stage_key text check (source_stage_key is null or source_stage_key = any (public.prod_stage_keys())),
  archived boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tai_chapters_key_key unique (thesis_id, key),
  constraint tai_chapters_position_key unique (thesis_id, position) deferrable initially deferred,
  constraint tai_chapters_required_chk check (origin = 'template' or not required),
  constraint tai_chapters_archive_chk check (not (required and archived))
);

create table if not exists public.tai_sections (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.tai_chapters(id) on delete restrict,
  position int not null check (position between 1 and 200),
  key text not null check (public.tai_valid_key(key)),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  guidance text check (guidance is null or char_length(guidance) <= 5000),
  required boolean not null default false,
  origin text not null check (origin in ('template', 'custom')),
  word_target int check (word_target is null or word_target between 1 and 100000),
  archived boolean not null default false,
  status text not null default 'not_started'
    check (status in ('not_started', 'drafting', 'in_review', 'changes_requested', 'approved')),
  approved_version_id uuid,
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tai_sections_key_key unique (chapter_id, key),
  constraint tai_sections_position_key unique (chapter_id, position) deferrable initially deferred,
  constraint tai_sections_required_chk check (origin = 'template' or not required),
  constraint tai_sections_archive_chk check (not (required and archived)),
  constraint tai_sections_approval_chk check ((status = 'approved') = (approved_version_id is not null)),
  constraint tai_sections_approver_chk check (approved_version_id is null or (approved_by is not null and approved_at is not null))
);

create table if not exists public.tai_section_versions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.tai_sections(id) on delete restrict,
  version_no int not null,
  source text not null check (source in ('manual', 'stage_import')),
  content_format text not null default 'markdown' check (content_format = 'markdown'),
  content text not null check (char_length(content) between 1 and 200000 and btrim(content) <> ''),
  source_stage_version_id uuid references public.production_versions(id) on delete restrict,
  validation jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint tai_section_versions_no_key unique (section_id, version_no),
  constraint tai_section_versions_id_section_key unique (id, section_id),
  constraint tai_section_versions_source_chk check ((source = 'stage_import') = (source_stage_version_id is not null))
);

-- An approved version must belong to the section it approves.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tai_sections_approved_version_fkey') then
    alter table public.tai_sections add constraint tai_sections_approved_version_fkey
      foreign key (approved_version_id, id) references public.tai_section_versions(id, section_id) on delete restrict;
  end if;
end $$;

create table if not exists public.tai_reviews (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.tai_sections(id) on delete restrict,
  version_id uuid not null,
  decision text not null check (decision in ('approved', 'changes_requested')),
  notes text check (notes is null or char_length(notes) <= 5000),
  attested boolean not null default false,
  reviewer uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  -- A review always refers to a version of its own section.
  constraint tai_reviews_version_section_fkey foreign key (version_id, section_id)
    references public.tai_section_versions(id, section_id) on delete restrict,
  constraint tai_reviews_attest_chk check (decision <> 'approved' or attested)
);

create index if not exists tai_theses_template_idx on public.tai_theses(template_id);
create index if not exists tai_chapters_thesis_idx on public.tai_chapters(thesis_id, position);
create index if not exists tai_sections_chapter_idx on public.tai_sections(chapter_id, position);
create index if not exists tai_section_versions_section_idx on public.tai_section_versions(section_id, version_no desc);
create index if not exists tai_reviews_section_idx on public.tai_reviews(section_id, created_at);

-- ---------- triggers ----------
drop trigger if exists tai_templates_touch on public.tai_templates;
create trigger tai_templates_touch before update on public.tai_templates
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists tai_theses_touch on public.tai_theses;
create trigger tai_theses_touch before update on public.tai_theses
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists tai_chapters_touch on public.tai_chapters;
create trigger tai_chapters_touch before update on public.tai_chapters
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists tai_sections_touch on public.tai_sections;
create trigger tai_sections_touch before update on public.tai_sections
  for each row execute function public.ocued_touch_updated_at();

-- Defence in depth: API roles (anon / authenticated) never write these tables directly, even if a
-- privilege were granted by mistake later. SECURITY INVOKER on purpose (see ocued_is_api_call).
create or replace function public.tai_guard_api_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() then
    raise exception 'Thesis AI records change only through the tai_* functions' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

-- Templates: content is frozen once activated; status only moves draft -> active -> retired.
create or replace function public.tai_protect_template()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Active or retired templates cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if new.id is distinct from old.id or new.code is distinct from old.code or new.version is distinct from old.version
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'Template identity cannot change' using errcode = '42501';
  end if;
  if old.status <> 'draft' and (new.name is distinct from old.name or new.structure is distinct from old.structure
     or new.settings is distinct from old.settings or new.source_note is distinct from old.source_note
     or new.activated_by is distinct from old.activated_by or new.activated_at is distinct from old.activated_at) then
    raise exception 'An active or retired template is frozen: create a new version instead' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'draft' and new.status = 'active') or (old.status = 'active' and new.status = 'retired')) then
    raise exception 'Template status can only move from draft to active to retired' using errcode = '42501';
  end if;
  return new;
end $$;

-- Theses: never deleted; the project, template and template snapshot are fixed at creation.
create or replace function public.tai_protect_thesis()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Theses are never deleted: archive the thesis instead' using errcode = '42501';
  end if;
  if new.id is distinct from old.id or new.production_project_id is distinct from old.production_project_id
     or new.template_id is distinct from old.template_id or new.template_snapshot is distinct from old.template_snapshot
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
    raise exception 'The thesis project, template and template snapshot cannot change' using errcode = '42501';
  end if;
  return new;
end $$;

-- Chapters and sections: never deleted; parent, key, origin and the required flag are fixed.
create or replace function public.tai_protect_structure()
returns trigger language plpgsql set search_path = '' as $$
declare
  o jsonb;
  n jsonb;
  k text;
begin
  if tg_op = 'DELETE' then
    raise exception 'Chapters and sections are never deleted: archive them instead' using errcode = '42501';
  end if;
  o := to_jsonb(old);
  n := to_jsonb(new);
  foreach k in array array['id', 'thesis_id', 'chapter_id', 'key', 'origin', 'required', 'created_by', 'created_at'] loop
    if (o -> k) is distinct from (n -> k) then
      raise exception 'Field % of a % cannot change', k, tg_table_name using errcode = '42501';
    end if;
  end loop;
  return new;
end $$;

-- Every new version: numbered, validated and stamped by the server, whoever inserts it.
-- Any client-supplied version number, validation, author or time is replaced.
create or replace function public.tai_prepare_version()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_thesis uuid;
  v_sec record;
  v_n int;
begin
  select c.thesis_id into v_thesis
    from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id
   where s.id = new.section_id;
  if not found then
    raise exception 'Section not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v_thesis);               -- locks the thesis first (lock order: thesis, section)
  select s.archived, c.archived as chapter_archived into v_sec
    from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id
   where s.id = new.section_id
     for update of s;
  if v_sec.archived or v_sec.chapter_archived then
    raise exception 'An archived section cannot receive new versions' using errcode = '22023';
  end if;
  select coalesce(max(v.version_no), 0) + 1 into new.version_no
    from public.tai_section_versions v where v.section_id = new.section_id;
  v_n := public.prod_placeholder_count(new.content);
  new.validation := jsonb_build_object(
    'placeholders', v_n,
    'has_blocking', v_n > 0,
    'chars', char_length(new.content),
    'words', coalesce(array_length(regexp_split_to_array(btrim(new.content), '\s+'), 1), 0),
    'checks', case when v_n > 0 then jsonb_build_array(format('%s placeholder(s) must be resolved before approval.', v_n))
                   else '[]'::jsonb end,
    'validated', false,
    'server_checked_at', now());
  new.content_format := 'markdown';
  new.created_at := now();
  new.created_by := auth.uid();
  -- A new version always returns the section to drafting and clears any approval.
  update public.tai_sections
     set status = 'drafting', approved_version_id = null, approved_by = null, approved_at = null
   where id = new.section_id;
  return new;
end $$;

-- Audit trail (large text fields are left out of the log).
create or replace function public.tai_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_drop text[] := array['content', 'structure', 'settings', 'template_snapshot', 'guidance'];
begin
  perform public.ocued_audit_write(tg_table_name, new.id, lower(tg_op),
    case when tg_op = 'UPDATE' then to_jsonb(old) - v_drop end,
    to_jsonb(new) - v_drop);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['tai_templates', 'tai_theses', 'tai_chapters', 'tai_sections', 'tai_section_versions', 'tai_reviews'] loop
    execute format('drop trigger if exists tai_guard_api_write on public.%I', t);
    execute format('create trigger tai_guard_api_write before insert or update or delete on public.%I
                    for each row execute function public.tai_guard_api_write()', t);
    execute format('drop trigger if exists tai_audit on public.%I', t);
    execute format('create trigger tai_audit after insert or update on public.%I
                    for each row execute function public.tai_audit()', t);
  end loop;
end $$;

drop trigger if exists tai_protect_template on public.tai_templates;
create trigger tai_protect_template before update or delete on public.tai_templates
  for each row execute function public.tai_protect_template();
drop trigger if exists tai_protect_thesis on public.tai_theses;
create trigger tai_protect_thesis before update or delete on public.tai_theses
  for each row execute function public.tai_protect_thesis();
drop trigger if exists tai_protect_structure on public.tai_chapters;
create trigger tai_protect_structure before update or delete on public.tai_chapters
  for each row execute function public.tai_protect_structure();
drop trigger if exists tai_protect_structure on public.tai_sections;
create trigger tai_protect_structure before update or delete on public.tai_sections
  for each row execute function public.tai_protect_structure();
drop trigger if exists tai_prepare_version on public.tai_section_versions;
create trigger tai_prepare_version before insert on public.tai_section_versions
  for each row execute function public.tai_prepare_version();
drop trigger if exists tai_versions_immutable on public.tai_section_versions;
create trigger tai_versions_immutable before update or delete on public.tai_section_versions
  for each row execute function public.prod_immutable();
drop trigger if exists tai_reviews_immutable on public.tai_reviews;
create trigger tai_reviews_immutable before update or delete on public.tai_reviews
  for each row execute function public.prod_immutable();

-- ---------- RLS: administrators read; nobody writes directly ----------
do $$
declare t text;
begin
  foreach t in array array['tai_templates', 'tai_theses', 'tai_chapters', 'tai_sections', 'tai_section_versions', 'tai_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    -- OcuEd's SECURITY DEFINER functions rely on the owner not being subject to RLS (finding L5).
    execute format('alter table public.%I no force row level security', t);
    execute format('drop policy if exists "ocued admin reads %1$s" on public.%1$I', t);
    execute format('create policy "ocued admin reads %1$s" on public.%1$I for select to authenticated using (public.is_ocued_admin())', t);
    -- Supabase grants every new table to anon and authenticated by default: remove all of it.
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------- internal helpers (not callable by API roles) ----------
create or replace function public.tai_require_admin()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_ocued_admin(), false) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
end $$;

-- Locks the thesis row and refuses changes unless it is active: on-hold, completed and archived
-- theses are read-only (no versions, imports, structure changes, submissions or reviews).
create or replace function public.tai_assert_editable(p_thesis_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  select t.status into v_status from public.tai_theses t where t.id = p_thesis_id for update;
  if not found then
    raise exception 'Thesis not found' using errcode = 'P0002';
  end if;
  if v_status <> 'active' then
    raise exception 'This thesis is % and read-only: set it back to active before changing it',
      replace(v_status, '_', ' ') using errcode = '22023';
  end if;
end $$;

create or replace function public.tai_clean_text(p_text text, p_max int)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(btrim(coalesce(p_text, '')), p_max), '')
$$;

-- ---------- RPCs: templates ----------
create or replace function public.tai_create_template(
  p_code text, p_name text, p_structure jsonb, p_settings jsonb default '{}'::jsonb, p_source_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_problem text;
  v_version int;
  v_id uuid;
begin
  perform public.tai_require_admin();
  if v_code !~ '^[A-Z][A-Z0-9_]{1,29}$' then
    raise exception 'Template code must be 2 to 30 capital letters, digits or _ (e.g. RGUHS)' using errcode = '22023';
  end if;
  if public.tai_clean_text(p_name, 200) is null then
    raise exception 'Template name is required' using errcode = '22023';
  end if;
  v_problem := public.tai_structure_problem(p_structure);
  if v_problem is not null then
    raise exception 'Template structure: %', v_problem using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Template settings must be a JSON object' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('ocued.tai_template.' || v_code));
  select coalesce(max(t.version), 0) + 1 into v_version from public.tai_templates t where t.code = v_code;
  insert into public.tai_templates(code, version, name, status, structure, settings, source_note, created_by)
    values (v_code, v_version, public.tai_clean_text(p_name, 200), 'draft', p_structure, p_settings,
            public.tai_clean_text(p_source_note, 2000), auth.uid())
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.tai_update_template(
  p_template_id uuid, p_name text, p_structure jsonb, p_settings jsonb default '{}'::jsonb, p_source_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
  v_problem text;
begin
  perform public.tai_require_admin();
  select t.status into v_status from public.tai_templates t where t.id = p_template_id for update;
  if not found then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
  if v_status <> 'draft' then
    raise exception 'Only a draft template can be edited: create a new version instead' using errcode = '22023';
  end if;
  if public.tai_clean_text(p_name, 200) is null then
    raise exception 'Template name is required' using errcode = '22023';
  end if;
  v_problem := public.tai_structure_problem(p_structure);
  if v_problem is not null then
    raise exception 'Template structure: %', v_problem using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Template settings must be a JSON object' using errcode = '22023';
  end if;
  update public.tai_templates
     set name = public.tai_clean_text(p_name, 200), structure = p_structure, settings = p_settings,
         source_note = public.tai_clean_text(p_source_note, 2000)
   where id = p_template_id;
end $$;

-- Activates a draft and retires the previously active version of the same code.
create or replace function public.tai_activate_template(p_template_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  perform public.tai_require_admin();
  select t.id, t.code, t.status into v from public.tai_templates t where t.id = p_template_id;
  if not found then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(hashtext('ocued.tai_template.' || v.code));
  select t.id, t.code, t.status into v from public.tai_templates t where t.id = p_template_id for update;
  if v.status <> 'draft' then
    raise exception 'Only a draft template can be activated' using errcode = '22023';
  end if;
  update public.tai_templates set status = 'retired', retired_at = now()
   where code = v.code and status = 'active';
  update public.tai_templates set status = 'active', activated_by = auth.uid(), activated_at = now()
   where id = p_template_id;
end $$;

create or replace function public.tai_retire_template(p_template_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tai_require_admin();
  update public.tai_templates set status = 'retired', retired_at = now()
   where id = p_template_id and status = 'active';
  if not found then
    raise exception 'Only an active template can be retired' using errcode = '22023';
  end if;
end $$;

-- ---------- RPCs: theses ----------
-- Creates (or returns) the thesis for an accepted request. Reuses prod_create_project(), which
-- checks admin rights and that the student accepted the quotation, and is idempotent.
create or replace function public.tai_create_thesis(p_request_id uuid, p_template_id uuid, p_working_title text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_t record;
  v_project uuid;
  v_title text;
  v_id uuid;
begin
  perform public.tai_require_admin();
  select t.id, t.code, t.version, t.name, t.status, t.structure, t.settings into v_t
    from public.tai_templates t where t.id = p_template_id;
  if not found then
    raise exception 'Template not found' using errcode = 'P0002';
  end if;
  if v_t.status <> 'active' then
    raise exception 'Only an active template can be used for a new thesis' using errcode = '22023';
  end if;
  v_project := public.prod_create_project(p_request_id);
  select t.id into v_id from public.tai_theses t where t.production_project_id = v_project;
  if v_id is not null then
    return v_id;
  end if;
  select p.title into v_title from public.production_projects p where p.id = v_project;
  insert into public.tai_theses(production_project_id, template_id, template_snapshot, working_title, created_by)
    values (v_project, v_t.id,
            jsonb_build_object('template_id', v_t.id, 'code', v_t.code, 'version', v_t.version, 'name', v_t.name,
                               'structure', v_t.structure, 'settings', v_t.settings, 'snapshot_at', now()),
            coalesce(public.tai_clean_text(p_working_title, 300), left(v_title, 300)), auth.uid())
    on conflict (production_project_id) do nothing
    returning id into v_id;
  if v_id is null then
    select t.id into v_id from public.tai_theses t where t.production_project_id = v_project;
    return v_id;
  end if;
  insert into public.tai_chapters(thesis_id, position, key, title, guidance, required, origin, source_stage_key, created_by)
    select v_id, c.ord, c.value ->> 'key', btrim(c.value ->> 'title'), c.value ->> 'guidance',
           coalesce((c.value ->> 'required')::boolean, false), 'template', c.value ->> 'source_stage_key', auth.uid()
      from jsonb_array_elements(v_t.structure) with ordinality as c(value, ord);
  insert into public.tai_sections(chapter_id, position, key, title, guidance, required, origin, word_target, created_by)
    select ch.id, s.ord, s.value ->> 'key', btrim(s.value ->> 'title'), s.value ->> 'guidance',
           coalesce((s.value ->> 'required')::boolean, false), 'template', (s.value ->> 'word_target')::int, auth.uid()
      from jsonb_array_elements(v_t.structure) as c(value)
      join public.tai_chapters ch on ch.thesis_id = v_id and ch.key = c.value ->> 'key'
      cross join lateral jsonb_array_elements(c.value -> 'sections') with ordinality as s(value, ord);
  return v_id;
end $$;

-- Changes the working title and/or status. 'completed' needs every active section approved.
create or replace function public.tai_update_thesis(p_thesis_id uuid, p_working_title text default null, p_status text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text;
begin
  perform public.tai_require_admin();
  select t.status into v_status from public.tai_theses t where t.id = p_thesis_id for update;
  if not found then
    raise exception 'Thesis not found' using errcode = 'P0002';
  end if;
  if p_status is not null and p_status not in ('active', 'on_hold', 'completed', 'archived') then
    raise exception 'Status must be active, on_hold, completed or archived' using errcode = '22023';
  end if;
  if p_working_title is not null and public.tai_clean_text(p_working_title, 300) is null then
    raise exception 'The working title cannot be empty' using errcode = '22023';
  end if;
  -- A non-active thesis is read-only: its title changes only together with reactivation.
  if p_working_title is not null and v_status <> 'active' and coalesce(p_status, v_status) <> 'active' then
    raise exception 'This thesis is % and read-only: set it back to active before changing it',
      replace(v_status, '_', ' ') using errcode = '22023';
  end if;
  if p_status = 'completed' and v_status <> 'completed' and exists (
       select 1 from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id
        where c.thesis_id = p_thesis_id and not c.archived and not s.archived and s.status <> 'approved') then
    raise exception 'Every active section must be approved before the thesis is marked completed' using errcode = '22023';
  end if;
  update public.tai_theses
     set working_title = coalesce(public.tai_clean_text(p_working_title, 300), working_title),
         status = coalesce(p_status, status)
   where id = p_thesis_id;
end $$;

-- ---------- RPCs: structure ----------
create or replace function public.tai_add_chapter(
  p_thesis_id uuid, p_key text, p_title text, p_guidance text default null, p_source_stage_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_pos int;
begin
  perform public.tai_require_admin();
  perform public.tai_assert_editable(p_thesis_id);
  if not public.tai_valid_key(p_key) then
    raise exception 'Key must start with a letter and use only a-z, 0-9 and _ (at most 60)' using errcode = '22023';
  end if;
  if public.tai_clean_text(p_title, 300) is null then
    raise exception 'Chapter title is required' using errcode = '22023';
  end if;
  if p_source_stage_key is not null and not (p_source_stage_key = any (public.prod_stage_keys())) then
    raise exception 'Unknown Thesis Production stage' using errcode = '22023';
  end if;
  if exists (select 1 from public.tai_chapters c where c.thesis_id = p_thesis_id and c.key = p_key) then
    raise exception 'A chapter with this key already exists' using errcode = '22023';
  end if;
  select coalesce(max(c.position), 0) + 1 into v_pos from public.tai_chapters c where c.thesis_id = p_thesis_id;
  insert into public.tai_chapters(thesis_id, position, key, title, guidance, required, origin, source_stage_key, created_by)
    values (p_thesis_id, v_pos, p_key, public.tai_clean_text(p_title, 300), public.tai_clean_text(p_guidance, 5000),
            false, 'custom', p_source_stage_key, auth.uid())
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.tai_add_section(
  p_chapter_id uuid, p_key text, p_title text, p_guidance text default null, p_word_target int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_ch record;
  v_id uuid;
  v_pos int;
begin
  perform public.tai_require_admin();
  select c.thesis_id, c.archived into v_ch from public.tai_chapters c where c.id = p_chapter_id;
  if not found then
    raise exception 'Chapter not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v_ch.thesis_id);
  if v_ch.archived then
    raise exception 'Restore the chapter before adding sections to it' using errcode = '22023';
  end if;
  if not public.tai_valid_key(p_key) then
    raise exception 'Key must start with a letter and use only a-z, 0-9 and _ (at most 60)' using errcode = '22023';
  end if;
  if public.tai_clean_text(p_title, 300) is null then
    raise exception 'Section title is required' using errcode = '22023';
  end if;
  if p_word_target is not null and p_word_target not between 1 and 100000 then
    raise exception 'Word target must be from 1 to 100000' using errcode = '22023';
  end if;
  if exists (select 1 from public.tai_sections s where s.chapter_id = p_chapter_id and s.key = p_key) then
    raise exception 'A section with this key already exists in this chapter' using errcode = '22023';
  end if;
  select coalesce(max(s.position), 0) + 1 into v_pos from public.tai_sections s where s.chapter_id = p_chapter_id;
  insert into public.tai_sections(chapter_id, position, key, title, guidance, required, origin, word_target, created_by)
    values (p_chapter_id, v_pos, p_key, public.tai_clean_text(p_title, 300), public.tai_clean_text(p_guidance, 5000),
            false, 'custom', p_word_target, auth.uid())
    returning id into v_id;
  return v_id;
end $$;

-- NULL keeps a value; an empty string clears guidance. Required template headings keep their title.
create or replace function public.tai_update_chapter(p_chapter_id uuid, p_title text default null, p_guidance text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  perform public.tai_require_admin();
  select c.thesis_id, c.required, c.title into v from public.tai_chapters c where c.id = p_chapter_id;
  if not found then
    raise exception 'Chapter not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v.thesis_id);
  if p_title is not null and public.tai_clean_text(p_title, 300) is null then
    raise exception 'Chapter title cannot be empty' using errcode = '22023';
  end if;
  if v.required and p_title is not null and public.tai_clean_text(p_title, 300) is distinct from v.title then
    raise exception 'A required university chapter keeps its template title' using errcode = '22023';
  end if;
  update public.tai_chapters
     set title = coalesce(public.tai_clean_text(p_title, 300), title),
         guidance = case when p_guidance is null then guidance else public.tai_clean_text(p_guidance, 5000) end
   where id = p_chapter_id;
end $$;

-- NULL keeps a value; an empty string clears guidance; word target 0 clears it.
create or replace function public.tai_update_section(
  p_section_id uuid, p_title text default null, p_guidance text default null, p_word_target int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  perform public.tai_require_admin();
  select c.thesis_id, s.required, s.title into v
    from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id where s.id = p_section_id;
  if not found then
    raise exception 'Section not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v.thesis_id);
  if p_title is not null and public.tai_clean_text(p_title, 300) is null then
    raise exception 'Section title cannot be empty' using errcode = '22023';
  end if;
  if v.required and p_title is not null and public.tai_clean_text(p_title, 300) is distinct from v.title then
    raise exception 'A required university section keeps its template title' using errcode = '22023';
  end if;
  if p_word_target is not null and p_word_target not between 0 and 100000 then
    raise exception 'Word target must be from 1 to 100000 (0 clears it)' using errcode = '22023';
  end if;
  update public.tai_sections
     set title = coalesce(public.tai_clean_text(p_title, 300), title),
         guidance = case when p_guidance is null then guidance else public.tai_clean_text(p_guidance, 5000) end,
         word_target = case when p_word_target is null then word_target else nullif(p_word_target, 0) end
   where id = p_section_id;
end $$;

-- Moves a chapter or section one place up or down among its siblings (no-op at either end).
create or replace function public.tai_move_item(p_kind text, p_id uuid, p_direction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_thesis uuid;
  v_parent uuid;
  v_pos int;
  v_other uuid;
  v_other_pos int;
begin
  perform public.tai_require_admin();
  if p_direction not in ('up', 'down') then
    raise exception 'Direction must be up or down' using errcode = '22023';
  end if;
  if p_kind = 'chapter' then
    select c.thesis_id, c.thesis_id, c.position into v_thesis, v_parent, v_pos from public.tai_chapters c where c.id = p_id;
  elsif p_kind = 'section' then
    select c.thesis_id, s.chapter_id, s.position into v_thesis, v_parent, v_pos
      from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id where s.id = p_id;
  else
    raise exception 'Kind must be chapter or section' using errcode = '22023';
  end if;
  if v_thesis is null then
    raise exception 'Item not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v_thesis);
  if p_kind = 'chapter' then
    select c.id, c.position into v_other, v_other_pos from public.tai_chapters c
     where c.thesis_id = v_parent and case when p_direction = 'up' then c.position < v_pos else c.position > v_pos end
     order by case when p_direction = 'up' then -c.position else c.position end limit 1;
    if v_other is null then return; end if;
    update public.tai_chapters set position = case when id = p_id then v_other_pos else v_pos end
     where id in (p_id, v_other);
  else
    select s.id, s.position into v_other, v_other_pos from public.tai_sections s
     where s.chapter_id = v_parent and case when p_direction = 'up' then s.position < v_pos else s.position > v_pos end
     order by case when p_direction = 'up' then -s.position else s.position end limit 1;
    if v_other is null then return; end if;
    update public.tai_sections set position = case when id = p_id then v_other_pos else v_pos end
     where id in (p_id, v_other);
  end if;
end $$;

-- Archives or restores a chapter or section. Required university items cannot be archived.
create or replace function public.tai_set_item_archived(p_kind text, p_id uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_thesis uuid;
  v_required boolean;
begin
  perform public.tai_require_admin();
  if p_archived is null then
    raise exception 'Say whether the item is archived (true) or restored (false)' using errcode = '22023';
  end if;
  if p_kind = 'chapter' then
    select c.thesis_id, c.required into v_thesis, v_required from public.tai_chapters c where c.id = p_id;
  elsif p_kind = 'section' then
    select c.thesis_id, s.required into v_thesis, v_required
      from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id where s.id = p_id;
  else
    raise exception 'Kind must be chapter or section' using errcode = '22023';
  end if;
  if v_thesis is null then
    raise exception 'Item not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v_thesis);
  if p_archived and v_required then
    raise exception 'A required university item cannot be archived' using errcode = '22023';
  end if;
  if p_kind = 'chapter' then
    update public.tai_chapters set archived = p_archived where id = p_id;
  else
    update public.tai_sections set archived = p_archived where id = p_id;
  end if;
end $$;

-- ---------- RPCs: versions and review ----------
-- The ONLY ways to create a section version. Numbering, validation, author/time and the audit
-- record come from the tai_prepare_version and tai_audit triggers.
create or replace function public.tai_save_section_version(p_section_id uuid, p_content text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.tai_require_admin();
  if p_content is null or btrim(p_content) = '' then
    raise exception 'Write some content first' using errcode = '22023';
  end if;
  if char_length(p_content) > 200000 then
    raise exception 'A section version can hold at most 200000 characters' using errcode = '22023';
  end if;
  insert into public.tai_section_versions(section_id, source, content)
    values (p_section_id, 'manual', p_content)
    returning id into v_id;
  return v_id;
end $$;

-- Copies the APPROVED version of a Thesis Production stage of the same project into a section.
create or replace function public.tai_import_stage_version(p_section_id uuid, p_stage_version_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_project uuid;
  v_content text;
  v_id uuid;
begin
  perform public.tai_require_admin();
  select t.production_project_id into v_project
    from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id join public.tai_theses t on t.id = c.thesis_id
   where s.id = p_section_id;
  if not found then
    raise exception 'Section not found' using errcode = 'P0002';
  end if;
  select pv.content into v_content
    from public.production_versions pv join public.production_stages ps on ps.id = pv.stage_id
   where pv.id = p_stage_version_id and ps.project_id = v_project
     and ps.status = 'approved' and ps.approved_version_id = pv.id;
  if not found then
    raise exception 'Only the approved version of a stage of this thesis''s production project can be imported' using errcode = '22023';
  end if;
  insert into public.tai_section_versions(section_id, source, content, source_stage_version_id)
    values (p_section_id, 'stage_import', v_content, p_stage_version_id)
    returning id into v_id;
  return v_id;
end $$;

create or replace function public.tai_submit_section(p_section_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_thesis uuid;
begin
  perform public.tai_require_admin();
  select c.thesis_id into v_thesis from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id where s.id = p_section_id;
  if not found then
    raise exception 'Section not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v_thesis);
  update public.tai_sections s set status = 'in_review'
   where s.id = p_section_id and s.status = 'drafting' and not s.archived
     and not (select c.archived from public.tai_chapters c where c.id = s.chapter_id)
     and exists (select 1 from public.tai_section_versions v where v.section_id = p_section_id);
  if not found then
    raise exception 'Only an active section with a new draft can be sent for review' using errcode = '22023';
  end if;
end $$;

create or replace function public.tai_review_version(
  p_version_id uuid, p_decision text, p_notes text default null, p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_sec record;
  v_latest int;
  v_notes text := public.tai_clean_text(p_notes, 5000);
begin
  perform public.tai_require_admin();
  if p_decision is null or p_decision not in ('approved', 'changes_requested') then
    raise exception 'Decision must be approved or changes_requested' using errcode = '22023';
  end if;
  select sv.id, sv.section_id, sv.version_no, sv.source, sv.validation, c.thesis_id into v
    from public.tai_section_versions sv
    join public.tai_sections s on s.id = sv.section_id
    join public.tai_chapters c on c.id = s.chapter_id
   where sv.id = p_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;
  perform public.tai_assert_editable(v.thesis_id);           -- lock order: thesis, then section
  select s.status, s.archived, c.archived as chapter_archived into v_sec
    from public.tai_sections s join public.tai_chapters c on c.id = s.chapter_id
   where s.id = v.section_id
     for update of s;
  if v_sec.archived or v_sec.chapter_archived then
    raise exception 'Restore the section before reviewing it' using errcode = '22023';
  end if;
  if v_sec.status <> 'in_review' then
    raise exception 'Send the section for review before recording a decision' using errcode = '22023';
  end if;
  select max(x.version_no) into v_latest from public.tai_section_versions x where x.section_id = v.section_id;
  if v.version_no <> v_latest then
    raise exception 'Only the latest version of a section can be reviewed' using errcode = '22023';
  end if;
  if p_decision = 'approved' then
    if not coalesce(p_attest, false) then
      raise exception 'Approval requires confirming that a qualified person reviewed this version' using errcode = '22023';
    end if;
    if coalesce((v.validation ->> 'has_blocking')::boolean, true) then
      raise exception 'Resolve placeholders and blocking validation issues before approval' using errcode = '22023';
    end if;
    if v.source <> 'manual' and v_notes is null then
      raise exception 'Record what you checked before approving imported text' using errcode = '22023';
    end if;
  elsif v_notes is null then
    raise exception 'Describe the changes needed' using errcode = '22023';
  end if;
  insert into public.tai_reviews(section_id, version_id, decision, notes, attested, reviewer)
    values (v.section_id, v.id, p_decision, v_notes, coalesce(p_attest, false), auth.uid());
  if p_decision = 'approved' then
    update public.tai_sections
       set status = 'approved', approved_version_id = v.id, approved_by = auth.uid(), approved_at = now()
     where id = v.section_id;
  else
    update public.tai_sections
       set status = 'changes_requested', approved_version_id = null, approved_by = null, approved_at = null
     where id = v.section_id;
  end if;
  return p_decision;
end $$;

-- ---------- function privileges ----------
-- Supabase grants EXECUTE on new functions to anon and authenticated by default: remove it from
-- every tai_* function, then grant only the RPCs (and the two pure validators) to signed-in users.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'tai\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.tai_valid_key(text) to authenticated;
grant execute on function public.tai_structure_problem(jsonb) to authenticated;
grant execute on function public.tai_create_template(text, text, jsonb, jsonb, text) to authenticated;
grant execute on function public.tai_update_template(uuid, text, jsonb, jsonb, text) to authenticated;
grant execute on function public.tai_activate_template(uuid) to authenticated;
grant execute on function public.tai_retire_template(uuid) to authenticated;
grant execute on function public.tai_create_thesis(uuid, uuid, text) to authenticated;
grant execute on function public.tai_update_thesis(uuid, text, text) to authenticated;
grant execute on function public.tai_add_chapter(uuid, text, text, text, text) to authenticated;
grant execute on function public.tai_add_section(uuid, text, text, text, int) to authenticated;
grant execute on function public.tai_update_chapter(uuid, text, text) to authenticated;
grant execute on function public.tai_update_section(uuid, text, text, int) to authenticated;
grant execute on function public.tai_move_item(text, uuid, text) to authenticated;
grant execute on function public.tai_set_item_archived(text, uuid, boolean) to authenticated;
grant execute on function public.tai_save_section_version(uuid, text) to authenticated;
grant execute on function public.tai_import_stage_version(uuid, uuid) to authenticated;
grant execute on function public.tai_submit_section(uuid) to authenticated;
grant execute on function public.tai_review_version(uuid, text, text, boolean) to authenticated;

commit;
