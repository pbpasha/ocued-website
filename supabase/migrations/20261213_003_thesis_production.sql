-- OcuEd migration 003: Thesis Production Engine foundation (ADMIN-ONLY)
-- ------------------------------------------------------------------
-- Apply after 001 and 002. One transaction; safe to re-run.
--
-- Business rules enforced here (not just in the browser):
--   * Every table is readable and writable ONLY by OcuEd administrators.
--     Students and visitors have no table privileges and no policies.
--   * Work is organised per accepted thesis request: one production project,
--     eight stages (the eight Thesis Production modules).
--   * Each stage keeps an immutable version history (AI-assisted or manual).
--     Versions are never edited or deleted; a correction is a new version.
--   * A stage is approved only through prod_review_version(), by an admin who
--     explicitly attests to human review. Versions with unresolved placeholders
--     cannot be approved. Every decision is kept in production_reviews.
--   * References carry a verification status; nothing marks a reference as
--     verified except an admin action (prod_verify_reference()).
--   * Nothing here is shown to students. Progress is published to students only
--     through thesis_updates, by an admin.

begin;

do $$
begin
  if to_regprocedure('public.ocued_is_api_call()') is null then
    raise exception 'OcuEd 003: apply 20261213_002_security_hardening.sql first';
  end if;
end $$;

-- ---------- stage catalogue (fixed, ordered) ----------
create or replace function public.prod_stage_keys()
returns text[] language sql immutable set search_path = '' as $$
  select array['setup_protocol','question_objectives','literature_review','methodology',
               'sample_size_statistics','results','discussion_conclusion','final_compilation']
$$;

-- ---------- tables ----------
create table if not exists public.production_projects (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.thesis_requests(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 300),
  specialty text not null default 'Ophthalmology' check (specialty = 'Ophthalmology'),
  status text not null default 'active' check (status in ('active','on_hold','completed','archived')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.production_stages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  stage_key text not null check (stage_key = any (public.prod_stage_keys())),
  position int not null check (position between 1 and 8),
  status text not null default 'not_started'
    check (status in ('not_started','drafting','in_review','changes_requested','approved')),
  inputs jsonb not null default '{}'::jsonb check (jsonb_typeof(inputs) = 'object' and pg_column_size(inputs) <= 100000),
  approved_version_id uuid,
  approved_by uuid,
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (project_id, stage_key),
  check ((status = 'approved') = (approved_version_id is not null))
);

create table if not exists public.production_versions (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.production_stages(id) on delete restrict,
  version_no int not null,
  source text not null check (source in ('ai','manual')),
  content text not null check (char_length(content) between 1 and 200000),
  ai_provider text check (ai_provider is null or char_length(ai_provider) <= 50),
  ai_model text check (ai_model is null or char_length(ai_model) <= 100),
  validation jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (stage_id, version_no),
  check (source = 'manual' or (ai_provider is not null and ai_model is not null))
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'production_stages_approved_version_fkey') then
    alter table public.production_stages add constraint production_stages_approved_version_fkey
      foreign key (approved_version_id) references public.production_versions(id) on delete restrict;
  end if;
end $$;

create table if not exists public.production_reviews (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.production_stages(id) on delete restrict,
  version_id uuid not null references public.production_versions(id) on delete restrict,
  decision text not null check (decision in ('approved','changes_requested')),
  notes text check (notes is null or char_length(notes) <= 5000),
  attested boolean not null default false,
  reviewer uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.production_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  citation text not null check (char_length(citation) between 5 and 2000),
  doi text check (doi is null or doi ~* '^10\.\d{4,9}/\S+$'),
  pmid text check (pmid is null or pmid ~ '^\d{1,9}$'),
  url text check (url is null or url ~* '^https?://\S+$'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','rejected')),
  verification_notes text check (verification_notes is null or char_length(verification_notes) <= 2000),
  verified_by uuid,
  verified_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists production_stages_project_idx on public.production_stages(project_id, position);
create index if not exists production_versions_stage_idx on public.production_versions(stage_id, version_no desc);
create index if not exists production_reviews_stage_idx on public.production_reviews(stage_id, created_at);
create index if not exists production_references_project_idx on public.production_references(project_id, created_at);

drop trigger if exists production_projects_touch on public.production_projects;
create trigger production_projects_touch before update on public.production_projects
  for each row execute function public.ocued_touch_updated_at();
drop trigger if exists production_stages_touch on public.production_stages;
create trigger production_stages_touch before update on public.production_stages
  for each row execute function public.ocued_touch_updated_at();

-- ---------- version numbering + server-side validation ----------
-- Placeholders that must never reach a student: [TODO], [TBD], [citation needed],
-- [insert ...], [reference], XX%, n = XX, p = 0.0XX and similar.
create or replace function public.prod_placeholder_count(p_text text)
returns int language sql immutable set search_path = '' as $$
  select count(*)::int from regexp_matches(coalesce(p_text, ''),
    '\[(todo|tbd|citation needed|insert[^\]]*|reference[^\]]*|ref|cite|placeholder|data[^\]]*)\]|\mXX+\M|\?\?\?|<<[^>]*>>',
    'gi')
$$;

create or replace function public.prod_prepare_version()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  -- Serialise version numbering per stage.
  perform 1 from public.production_stages s where s.id = new.stage_id for update;
  select coalesce(max(v.version_no), 0) + 1 into new.version_no
    from public.production_versions v where v.stage_id = new.stage_id;
  v_n := public.prod_placeholder_count(new.content);
  new.validation := coalesce(new.validation, '{}'::jsonb) || jsonb_build_object(
    'placeholders', v_n,
    -- Client-side checks (e.g. the AI pipeline's reference cross-check) can only ADD a block.
    'has_blocking', v_n > 0 or coalesce((new.validation ->> 'checks_blocking')::boolean, false),
    'chars', char_length(new.content),
    'server_checked_at', now());
  new.created_at := now();
  new.created_by := auth.uid();
  update public.production_stages
     set status = case when status in ('not_started','changes_requested','approved') then 'drafting' else status end,
         approved_version_id = case when status = 'approved' then null else approved_version_id end,
         approved_by = case when status = 'approved' then null else approved_by end,
         approved_at = case when status = 'approved' then null else approved_at end
   where id = new.stage_id;
  return new;
end $$;
revoke all on function public.prod_prepare_version() from public, anon, authenticated;
drop trigger if exists prod_prepare_version on public.production_versions;
create trigger prod_prepare_version before insert on public.production_versions
  for each row execute function public.prod_prepare_version();

create or replace function public.prod_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% records are immutable', tg_table_name using errcode = '42501';
end $$;
revoke all on function public.prod_immutable() from public, anon, authenticated;
drop trigger if exists prod_versions_immutable on public.production_versions;
create trigger prod_versions_immutable before update or delete on public.production_versions
  for each row execute function public.prod_immutable();
drop trigger if exists prod_reviews_immutable on public.production_reviews;
create trigger prod_reviews_immutable before update or delete on public.production_reviews
  for each row execute function public.prod_immutable();

-- Approval fields on a stage change only inside prod_review_version()/prod_prepare_version().
create or replace function public.prod_guard_stage()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() and (
       new.status is distinct from old.status
    or new.approved_version_id is distinct from old.approved_version_id
    or new.approved_by is distinct from old.approved_by
    or new.approved_at is distinct from old.approved_at
    or new.project_id is distinct from old.project_id
    or new.stage_key is distinct from old.stage_key) then
    raise exception 'Stage status and approval change only through review' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.prod_guard_stage() from public, anon, authenticated;
drop trigger if exists prod_guard_stage on public.production_stages;
create trigger prod_guard_stage before update on public.production_stages
  for each row execute function public.prod_guard_stage();

-- ---------- RLS: administrators only ----------
alter table public.production_projects enable row level security;
alter table public.production_stages enable row level security;
alter table public.production_versions enable row level security;
alter table public.production_reviews enable row level security;
alter table public.production_references enable row level security;

do $$
declare t text;
begin
  foreach t in array array['production_projects','production_stages','production_versions','production_reviews','production_references'] loop
    execute format('drop policy if exists "ocued admin reads %1$s" on public.%1$I', t);
    execute format('create policy "ocued admin reads %1$s" on public.%1$I for select to authenticated using (public.is_ocued_admin())', t);
  end loop;
end $$;
drop policy if exists "ocued admin edits production_projects" on public.production_projects;
create policy "ocued admin edits production_projects" on public.production_projects
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued admin edits production_stages" on public.production_stages;
create policy "ocued admin edits production_stages" on public.production_stages
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "ocued admin adds production_versions" on public.production_versions;
create policy "ocued admin adds production_versions" on public.production_versions
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admin adds production_references" on public.production_references;
create policy "ocued admin adds production_references" on public.production_references
  for insert to authenticated with check (public.is_ocued_admin() and verification_status = 'unverified');

revoke all on public.production_projects, public.production_stages, public.production_versions,
  public.production_reviews, public.production_references from public, anon, authenticated;
grant select on public.production_projects, public.production_stages, public.production_versions,
  public.production_reviews, public.production_references to authenticated;
grant update (title, status) on public.production_projects to authenticated;
grant update (inputs) on public.production_stages to authenticated;
grant insert (stage_id, source, content, ai_provider, ai_model, validation) on public.production_versions to authenticated;
grant insert (project_id, citation, doi, pmid, url) on public.production_references to authenticated;

-- ---------- RPCs ----------
create or replace function public.prod_create_project(p_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_req record;
  v_id uuid;
  v_keys text[] := public.prod_stage_keys();
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select r.id, r.status, r.thesis_topic, r.service_type into v_req
    from public.thesis_requests r where r.id = p_request_id;
  if not found then
    raise exception 'Thesis request not found' using errcode = 'P0002';
  end if;
  select p.id into v_id from public.production_projects p where p.request_id = p_request_id;
  if v_id is not null then
    return v_id;
  end if;
  if v_req.status not in ('accepted','in_progress','completed') then
    raise exception 'Production starts only after the student accepts the quotation' using errcode = '22023';
  end if;
  insert into public.production_projects(request_id, title, created_by)
    values (p_request_id, left(coalesce(nullif(trim(v_req.thesis_topic), ''), v_req.service_type, 'Thesis project'), 300), auth.uid())
    returning id into v_id;
  insert into public.production_stages(project_id, stage_key, position)
    select v_id, k, i from unnest(v_keys) with ordinality as u(k, i);
  return v_id;
end $$;

create or replace function public.prod_review_version(
  p_version_id uuid, p_decision text, p_notes text default null, p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_notes text := nullif(left(trim(coalesce(p_notes, '')), 5000), '');
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_decision not in ('approved','changes_requested') then
    raise exception 'Decision must be approved or changes_requested' using errcode = '22023';
  end if;
  select pv.id, pv.stage_id, pv.source, pv.validation into v
    from public.production_versions pv where pv.id = p_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;
  perform 1 from public.production_stages s where s.id = v.stage_id for update;
  if p_decision = 'approved' then
    if not coalesce(p_attest, false) then
      raise exception 'Approval requires confirming that a qualified person reviewed this version' using errcode = '22023';
    end if;
    if coalesce((v.validation ->> 'has_blocking')::boolean, true) then
      raise exception 'Resolve placeholders and blocking validation issues before approval' using errcode = '22023';
    end if;
    if v.source = 'ai' and v_notes is null then
      raise exception 'Record what you checked before approving an AI-assisted draft' using errcode = '22023';
    end if;
  elsif v_notes is null then
    raise exception 'Describe the changes needed' using errcode = '22023';
  end if;
  insert into public.production_reviews(stage_id, version_id, decision, notes, attested, reviewer)
    values (v.stage_id, v.id, p_decision, v_notes, coalesce(p_attest, false), auth.uid());
  if p_decision = 'approved' then
    update public.production_stages
       set status = 'approved', approved_version_id = v.id, approved_by = auth.uid(), approved_at = now()
     where id = v.stage_id;
  else
    update public.production_stages
       set status = 'changes_requested', approved_version_id = null, approved_by = null, approved_at = null
     where id = v.stage_id;
  end if;
  return p_decision;
end $$;

create or replace function public.prod_submit_for_review(p_stage_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  update public.production_stages set status = 'in_review'
   where id = p_stage_id and status = 'drafting'
     and exists (select 1 from public.production_versions v where v.stage_id = p_stage_id);
  if not found then
    raise exception 'Only a stage with a draft can be sent for review' using errcode = '22023';
  end if;
end $$;

create or replace function public.prod_verify_reference(p_reference_id uuid, p_status text, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_status not in ('verified','rejected','unverified') then
    raise exception 'Status must be verified, rejected or unverified' using errcode = '22023';
  end if;
  update public.production_references
     set verification_status = p_status,
         verification_notes = nullif(left(trim(coalesce(p_notes, '')), 2000), ''),
         verified_by = case when p_status = 'unverified' then null else auth.uid() end,
         verified_at = case when p_status = 'unverified' then null else now() end
   where id = p_reference_id;
  if not found then
    raise exception 'Reference not found' using errcode = 'P0002';
  end if;
end $$;

-- References: the verification columns change only through prod_verify_reference().
create or replace function public.prod_guard_reference()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() then
    raise exception 'Use prod_verify_reference() to change a reference' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.prod_guard_reference() from public, anon, authenticated;
drop trigger if exists prod_guard_reference on public.production_references;
create trigger prod_guard_reference before update or delete on public.production_references
  for each row execute function public.prod_guard_reference();

revoke all on function public.prod_create_project(uuid) from public, anon;
revoke all on function public.prod_review_version(uuid, text, text, boolean) from public, anon;
revoke all on function public.prod_submit_for_review(uuid) from public, anon;
revoke all on function public.prod_verify_reference(uuid, text, text) from public, anon;
grant execute on function public.prod_create_project(uuid) to authenticated;
grant execute on function public.prod_review_version(uuid, text, text, boolean) to authenticated;
grant execute on function public.prod_submit_for_review(uuid) to authenticated;
grant execute on function public.prod_verify_reference(uuid, text, text) to authenticated;
revoke all on function public.prod_placeholder_count(text) from public, anon;
grant execute on function public.prod_placeholder_count(text) to authenticated;
revoke all on function public.prod_stage_keys() from public, anon;
grant execute on function public.prod_stage_keys() to authenticated;

commit;
