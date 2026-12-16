-- OcuEd migration 024: Manual Thesis references, chapter archiving and FOT quality-control reviews.
-- Additive, admin-only. No existing rows or columns are changed. Requires 021 and 022.
begin;

-- Project reference library. Verification is a human step: nothing becomes verified automatically,
-- and editing the bibliographic content of a verified reference returns it to "unverified".
create table if not exists public.manual_thesis_references (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.manual_thesis_projects(id) on delete restrict,
  authors text check (authors is null or char_length(authors) <= 2000),
  title text not null check (char_length(btrim(title)) between 3 and 1000),
  journal text check (journal is null or char_length(journal) <= 500),
  pub_year integer check (pub_year is null or pub_year between 1800 and 2100),
  volume text check (volume is null or char_length(volume) <= 50),
  issue text check (issue is null or char_length(issue) <= 50),
  pages text check (pages is null or char_length(pages) <= 50),
  doi text check (doi is null or doi ~* '^10\.[0-9]{4,9}/\S+$'),
  pmid text check (pmid is null or pmid ~ '^[0-9]{1,9}$'),
  url text check (url is null or (char_length(url) <= 1000 and url ~* '^https?://')),
  vancouver_text text not null check (char_length(btrim(vancouver_text)) between 10 and 3000),
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified','partially_verified','verified','rejected')),
  verification_note text check (verification_note is null or char_length(verification_note) <= 1000),
  verified_by uuid,
  verified_at timestamptz,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists manual_thesis_references_project_idx on public.manual_thesis_references(project_id, created_at);
create unique index if not exists manual_thesis_references_project_doi_idx
  on public.manual_thesis_references(project_id, lower(doi)) where doi is not null;
create unique index if not exists manual_thesis_references_project_pmid_idx
  on public.manual_thesis_references(project_id, pmid) where pmid is not null;

create or replace function public.manual_thesis_reference_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.project_id is distinct from old.project_id then
      raise exception 'A reference cannot be moved to another project' using errcode = '22023';
    end if;
    -- Changing what the reference says invalidates any earlier verification.
    if (new.authors, new.title, new.journal, new.pub_year, new.volume, new.issue, new.pages, new.doi, new.pmid, new.url, new.vancouver_text)
       is distinct from
       (old.authors, old.title, old.journal, old.pub_year, old.volume, old.issue, old.pages, old.doi, old.pmid, old.url, old.vancouver_text)
       and new.verification_status = old.verification_status
       and old.verification_status in ('verified','partially_verified') then
      new.verification_status := 'unverified';
    end if;
  end if;
  if new.verification_status in ('verified','partially_verified','rejected') then
    if tg_op = 'INSERT' or new.verification_status is distinct from old.verification_status then
      if new.verification_note is null or char_length(btrim(new.verification_note)) < 5 then
        raise exception 'Record how the reference was checked (source, DOI or PubMed) before changing its verification status'
          using errcode = '22023';
      end if;
      new.verified_by := auth.uid();
      new.verified_at := now();
    end if;
  else
    new.verified_by := null;
    new.verified_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.manual_thesis_reference_guard() from public, anon, authenticated;
drop trigger if exists manual_thesis_reference_guard on public.manual_thesis_references;
create trigger manual_thesis_reference_guard before insert or update on public.manual_thesis_references
  for each row execute function public.manual_thesis_reference_guard();

-- Chapters can be archived (removed from the outline, FOT and exports) without deleting
-- the chapter or any of its immutable revisions. Restoring clears the timestamp.
alter table public.manual_thesis_chapters add column if not exists archived_at timestamptz;

-- FOT quality-control reviews: the check report produced in the browser and the human decision.
-- Append-only. A review records which saved chapter versions it covered.
create table if not exists public.manual_thesis_qc_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.manual_thesis_projects(id) on delete restrict,
  decision text not null check (decision in ('approved','changes_requested')),
  notes text check (notes is null or char_length(notes) <= 4000),
  chapter_versions jsonb not null default '{}'::jsonb check (jsonb_typeof(chapter_versions) = 'object'),
  report jsonb not null check (jsonb_typeof(report) = 'object' and octet_length(report::text) <= 262144),
  blocking_issues integer not null default 0 check (blocking_issues >= 0),
  reviewed_by uuid not null default auth.uid(),
  reviewed_at timestamptz not null default now(),
  constraint manual_thesis_qc_approval_requires_clean_report
    check (decision <> 'approved' or blocking_issues = 0)
);
create index if not exists manual_thesis_qc_reviews_project_idx on public.manual_thesis_qc_reviews(project_id, reviewed_at desc);

alter table public.manual_thesis_references enable row level security;
alter table public.manual_thesis_references no force row level security;
alter table public.manual_thesis_qc_reviews enable row level security;
alter table public.manual_thesis_qc_reviews no force row level security;

drop policy if exists "manual thesis admin read references" on public.manual_thesis_references;
create policy "manual thesis admin read references" on public.manual_thesis_references
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "manual thesis admin add references" on public.manual_thesis_references;
create policy "manual thesis admin add references" on public.manual_thesis_references
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "manual thesis admin edit references" on public.manual_thesis_references;
create policy "manual thesis admin edit references" on public.manual_thesis_references
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "manual thesis admin read qc reviews" on public.manual_thesis_qc_reviews;
create policy "manual thesis admin read qc reviews" on public.manual_thesis_qc_reviews
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "manual thesis admin add qc reviews" on public.manual_thesis_qc_reviews;
create policy "manual thesis admin add qc reviews" on public.manual_thesis_qc_reviews
  for insert to authenticated with check (public.is_ocued_admin() and reviewed_by = auth.uid());

revoke all on public.manual_thesis_references, public.manual_thesis_qc_reviews from public, anon, authenticated;
grant select, insert, update on public.manual_thesis_references to authenticated;
grant select, insert on public.manual_thesis_qc_reviews to authenticated;

commit;
