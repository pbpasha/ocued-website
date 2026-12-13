-- OcuEd migration 005: Ophthalmology Knowledge Base + Publication Studio (ADMIN-ONLY)
-- ------------------------------------------------------------------
-- Apply after 001-004. One transaction; safe to re-run. Adds two tables and their
-- functions; does not change or delete any existing row, table, policy or function.
--
-- Business rules enforced here (not just in the browser):
--   * Both tables are readable and writable ONLY by OcuEd administrators.
--     Students and visitors have no table privileges and no policies.
--   * Knowledge Base entries are added unverified. Only prod_kb_verify() changes the
--     verification fields, and it needs the verification method and a note.
--     Editing the source or text of a verified entry makes it unverified again.
--   * A publication package belongs to a production project. The server checks every
--     manuscript and cover letter: placeholders, and DOIs / PMIDs that are not in the
--     project's VERIFIED reference list, block approval.
--   * Status changes only through prod_pub_set_status(): draft -> ready_for_approval
--     -> approved (a person attests to the review) -> submitted (records that a person
--     submitted it to the journal outside OcuEd). OcuEd never submits anything itself.
--     Editing an approved package returns it to draft; a submitted package is frozen.
--   * No delete for either table.

begin;

do $$
begin
  if to_regprocedure('public.prod_placeholder_count(text)') is null then
    raise exception 'OcuEd 005: apply 20261213_003_thesis_production.sql first';
  end if;
end $$;

-- ---------- Knowledge Base ----------
create table if not exists public.production_knowledge (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 300),
  subspecialty text not null default 'general' check (subspecialty in
    ('general','cornea','cataract','glaucoma','retina','uvea','neuro_ophthalmology','paediatric',
     'oculoplasty','refractive','community','research_methods')),
  entry_type text not null default 'clinical_summary' check (entry_type in
    ('clinical_summary','guideline','key_study','definition','research_method')),
  body text not null check (char_length(body) between 1 and 20000),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  citation text not null check (char_length(citation) between 5 and 2000),
  doi text check (doi is null or doi ~* '^10\.\d{4,9}/\S+$'),
  pmid text check (pmid is null or pmid ~ '^\d{1,9}$'),
  url text check (url is null or url ~* '^https?://\S+$'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','rejected')),
  verification_method text check (verification_method is null or verification_method in
    ('pubmed','doi','journal_site','guideline_body','textbook','other')),
  verification_notes text check (verification_notes is null or char_length(verification_notes) <= 2000),
  verified_by uuid,
  verified_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists production_knowledge_sub_idx on public.production_knowledge(subspecialty, created_at desc);

drop trigger if exists production_knowledge_touch on public.production_knowledge;
create trigger production_knowledge_touch before update on public.production_knowledge
  for each row execute function public.ocued_touch_updated_at();

create or replace function public.prod_guard_knowledge()
returns trigger language plpgsql set search_path = '' as $$
begin
  if public.ocued_is_api_call() then
    if tg_op = 'DELETE' then
      raise exception 'Knowledge Base entries cannot be deleted' using errcode = '42501';
    end if;
    if new.verification_status is distinct from old.verification_status
       or new.verification_method is distinct from old.verification_method
       or new.verification_notes is distinct from old.verification_notes
       or new.verified_by is distinct from old.verified_by
       or new.verified_at is distinct from old.verified_at
       or new.created_by is distinct from old.created_by then
      raise exception 'Use prod_kb_verify() to change verification' using errcode = '42501';
    end if;
    -- A changed source or text needs checking again.
    if (new.citation, new.doi, new.pmid, new.url, new.body, new.title)
       is distinct from (old.citation, old.doi, old.pmid, old.url, old.body, old.title) then
      new.verification_status := 'unverified';
      new.verification_method := null;
      new.verification_notes := null;
      new.verified_by := null;
      new.verified_at := null;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function public.prod_guard_knowledge() from public, anon, authenticated;
drop trigger if exists prod_guard_knowledge on public.production_knowledge;
create trigger prod_guard_knowledge before update or delete on public.production_knowledge
  for each row execute function public.prod_guard_knowledge();

create or replace function public.prod_kb_verify(p_id uuid, p_status text, p_method text default null, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_notes text := nullif(left(trim(coalesce(p_notes, '')), 2000), '');
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_status not in ('verified','rejected','unverified') then
    raise exception 'Status must be verified, rejected or unverified' using errcode = '22023';
  end if;
  if p_status = 'verified' and (p_method is null or char_length(coalesce(v_notes, '')) < 3) then
    raise exception 'Record how the source was verified (method and a note)' using errcode = '22023';
  end if;
  if p_status = 'rejected' and v_notes is null then
    raise exception 'Record why the source was rejected' using errcode = '22023';
  end if;
  update public.production_knowledge
     set verification_status = p_status,
         verification_method = case when p_status = 'unverified' then null else p_method end,
         verification_notes = case when p_status = 'unverified' then null else v_notes end,
         verified_by = case when p_status = 'unverified' then null else auth.uid() end,
         verified_at = case when p_status = 'unverified' then null else now() end
   where id = p_id;
  if not found then
    raise exception 'Knowledge Base entry not found' using errcode = 'P0002';
  end if;
end $$;

-- ---------- Publication Studio ----------
create table if not exists public.production_publications (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 300),
  journal_name text not null check (char_length(journal_name) between 2 and 200),
  article_type text not null default 'original_article' check (article_type in
    ('original_article','case_report','case_series','review','letter','brief_report')),
  requirements jsonb not null default '{}'::jsonb check (jsonb_typeof(requirements) = 'object' and pg_column_size(requirements) <= 20000),
  manuscript text not null default '' check (char_length(manuscript) <= 300000),
  cover_letter text not null default '' check (char_length(cover_letter) <= 20000),
  checklist jsonb not null default '{}'::jsonb check (jsonb_typeof(checklist) = 'object' and pg_column_size(checklist) <= 20000),
  status text not null default 'draft' check (status in ('draft','ready_for_approval','approved','submitted')),
  validation jsonb not null default '{}'::jsonb,
  approved_by uuid,
  approved_at timestamptz,
  approval_notes text check (approval_notes is null or char_length(approval_notes) <= 5000),
  submitted_at timestamptz,
  submission_notes text check (submission_notes is null or char_length(submission_notes) <= 2000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status in ('approved','submitted')) = (approved_at is not null))
);
create index if not exists production_publications_project_idx on public.production_publications(project_id, created_at desc);

drop trigger if exists production_publications_touch on public.production_publications;
create trigger production_publications_touch before update on public.production_publications
  for each row execute function public.ocued_touch_updated_at();

-- Placeholders, and DOIs / PMIDs absent from the project's verified references.
create or replace function public.prod_pub_validate(p_project_id uuid, p_text text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  v_text text := coalesce(p_text, '');
  v_bad_dois text[];
  v_bad_pmids text[];
  v_ph int := public.prod_placeholder_count(v_text);
begin
  select coalesce(array_agg(d order by d), '{}') into v_bad_dois from (
    select distinct lower(regexp_replace(m[1], '\.+$', '')) as d
      from regexp_matches(v_text, '(10\.\d{4,9}/[^\s"''<>\]),;]+)', 'g') as m) x
   where not exists (select 1 from public.production_references r
                      where r.project_id = p_project_id and r.verification_status = 'verified'
                        and lower(regexp_replace(trim(r.doi), '\.+$', '')) = x.d);
  select coalesce(array_agg(p order by p), '{}') into v_bad_pmids from (
    select distinct m[1] as p from regexp_matches(v_text, 'PMID:?\s*(\d{1,9})', 'gi') as m) x
   where not exists (select 1 from public.production_references r
                      where r.project_id = p_project_id and r.verification_status = 'verified' and r.pmid = x.p);
  return jsonb_build_object(
    'placeholders', v_ph,
    'unverified_dois', to_jsonb(v_bad_dois),
    'unverified_pmids', to_jsonb(v_bad_pmids),
    'has_blocking', v_ph > 0 or cardinality(v_bad_dois) > 0 or cardinality(v_bad_pmids) > 0,
    'server_checked_at', now());
end $$;

create or replace function public.prod_guard_publication()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if public.ocued_is_api_call() then
      raise exception 'Publication packages cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and public.ocued_is_api_call() then
    if old.status = 'submitted' then
      raise exception 'A submitted package is frozen; start a new package for a resubmission' using errcode = '42501';
    end if;
    if new.status is distinct from old.status or new.approved_by is distinct from old.approved_by
       or new.approved_at is distinct from old.approved_at or new.approval_notes is distinct from old.approval_notes
       or new.submitted_at is distinct from old.submitted_at or new.submission_notes is distinct from old.submission_notes
       or new.project_id is distinct from old.project_id or new.created_by is distinct from old.created_by then
      raise exception 'Use prod_pub_set_status() to change the status of a package' using errcode = '42501';
    end if;
    -- Any edit of the content needs a new human approval.
    if (new.title, new.journal_name, new.article_type, new.requirements, new.manuscript, new.cover_letter)
       is distinct from (old.title, old.journal_name, old.article_type, old.requirements, old.manuscript, old.cover_letter) then
      new.status := 'draft';
      new.approved_by := null; new.approved_at := null; new.approval_notes := null;
    end if;
  end if;
  if tg_op = 'INSERT' and public.ocued_is_api_call() then
    new.status := 'draft';
    new.approved_by := null; new.approved_at := null; new.approval_notes := null;
    new.submitted_at := null; new.submission_notes := null;
    new.created_by := auth.uid();
  end if;
  new.validation := public.prod_pub_validate(new.project_id, new.manuscript || E'\n' || new.cover_letter);
  return new;
end $$;
revoke all on function public.prod_guard_publication() from public, anon, authenticated;
drop trigger if exists prod_guard_publication on public.production_publications;
create trigger prod_guard_publication before insert or update or delete on public.production_publications
  for each row execute function public.prod_guard_publication();

create or replace function public.prod_pub_set_status(p_id uuid, p_status text, p_notes text default null, p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_val jsonb;
  v_notes text := nullif(left(trim(coalesce(p_notes, '')), 5000), '');
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select pp.*, r.status as request_status into v
    from public.production_publications pp
    join public.production_projects pj on pj.id = pp.project_id
    join public.thesis_requests r on r.id = pj.request_id
   where pp.id = p_id for update of pp;
  if not found then
    raise exception 'Publication package not found' using errcode = 'P0002';
  end if;
  v_val := public.prod_pub_validate(v.project_id, v.manuscript || E'\n' || v.cover_letter);
  if p_status = 'draft' then
    if v.status not in ('ready_for_approval','approved') then
      raise exception 'Only a package awaiting approval or approved can return to draft' using errcode = '22023';
    end if;
    update public.production_publications set status = 'draft', approved_by = null, approved_at = null,
           approval_notes = null, validation = v_val where id = p_id;
  elsif p_status = 'ready_for_approval' then
    if v.status <> 'draft' then
      raise exception 'Only a draft can be sent for approval' using errcode = '22023';
    end if;
    if char_length(trim(v.manuscript)) = 0 or char_length(trim(v.cover_letter)) = 0 then
      raise exception 'Prepare the manuscript and the cover letter first' using errcode = '22023';
    end if;
    update public.production_publications set status = 'ready_for_approval', validation = v_val where id = p_id;
  elsif p_status = 'approved' then
    if v.status <> 'ready_for_approval' then
      raise exception 'Send the package for approval first' using errcode = '22023';
    end if;
    if v.request_status not in ('accepted','in_progress','completed') then
      raise exception 'The thesis request is not active' using errcode = '22023';
    end if;
    if not coalesce(p_attest, false) then
      raise exception 'Approval requires confirming that a qualified person reviewed the whole package' using errcode = '22023';
    end if;
    if v_notes is null then
      raise exception 'Record what you checked before approving' using errcode = '22023';
    end if;
    if (v_val ->> 'has_blocking')::boolean then
      raise exception 'Resolve placeholders and unverified DOIs / PMIDs before approval' using errcode = '22023';
    end if;
    if not exists (select 1 from public.production_stages s where s.project_id = v.project_id and s.status = 'approved') then
      raise exception 'The project has no approved thesis content' using errcode = '22023';
    end if;
    update public.production_publications set status = 'approved', approved_by = auth.uid(), approved_at = now(),
           approval_notes = v_notes, validation = v_val where id = p_id;
  elsif p_status = 'submitted' then
    if v.status <> 'approved' then
      raise exception 'Only an approved package can be recorded as submitted' using errcode = '22023';
    end if;
    if v_notes is null then
      raise exception 'Record where and by whom it was submitted (e.g. the manuscript ID)' using errcode = '22023';
    end if;
    update public.production_publications set status = 'submitted', submitted_at = now(),
           submission_notes = left(v_notes, 2000) where id = p_id;
  else
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  return p_status;
end $$;

-- ---------- RLS: administrators only ----------
alter table public.production_knowledge enable row level security;
alter table public.production_publications enable row level security;

do $$
declare t text;
begin
  foreach t in array array['production_knowledge','production_publications'] loop
    execute format('drop policy if exists "ocued admin reads %1$s" on public.%1$I', t);
    execute format('create policy "ocued admin reads %1$s" on public.%1$I for select to authenticated using (public.is_ocued_admin())', t);
    execute format('drop policy if exists "ocued admin edits %1$s" on public.%1$I', t);
    execute format('create policy "ocued admin edits %1$s" on public.%1$I for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin())', t);
  end loop;
end $$;
drop policy if exists "ocued admin adds production_knowledge" on public.production_knowledge;
create policy "ocued admin adds production_knowledge" on public.production_knowledge
  for insert to authenticated with check (public.is_ocued_admin() and verification_status = 'unverified');
drop policy if exists "ocued admin adds production_publications" on public.production_publications;
create policy "ocued admin adds production_publications" on public.production_publications
  for insert to authenticated with check (public.is_ocued_admin());

revoke all on public.production_knowledge, public.production_publications from public, anon, authenticated;
grant select on public.production_knowledge, public.production_publications to authenticated;
grant insert (title, subspecialty, entry_type, body, tags, citation, doi, pmid, url) on public.production_knowledge to authenticated;
grant update (title, subspecialty, entry_type, body, tags, citation, doi, pmid, url) on public.production_knowledge to authenticated;
grant insert (project_id, title, journal_name, article_type, requirements, manuscript, cover_letter, checklist) on public.production_publications to authenticated;
grant update (title, journal_name, article_type, requirements, manuscript, cover_letter, checklist) on public.production_publications to authenticated;

revoke all on function public.prod_kb_verify(uuid, text, text, text) from public, anon;
revoke all on function public.prod_pub_set_status(uuid, text, text, boolean) from public, anon;
revoke all on function public.prod_pub_validate(uuid, text) from public, anon;
grant execute on function public.prod_kb_verify(uuid, text, text, text) to authenticated;
grant execute on function public.prod_pub_set_status(uuid, text, text, boolean) to authenticated;
grant execute on function public.prod_pub_validate(uuid, text) to authenticated;

commit;
