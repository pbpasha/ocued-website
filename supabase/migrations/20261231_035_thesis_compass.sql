-- Thesis Compass by OcuEd (migration 035): thesis topic ideas for new postgraduates, by subspecialty.
-- Each topic carries a PubMed search; the ORIE scheduler runs it and attaches 2–3 real published papers
-- (metadata and link only, never abstracts). Topics with too few matching papers are flagged, not shown.
-- Students (signed in) see only topics an administrator has published. Nothing is AI-generated at run time.
begin;

create table if not exists public.thesis_compass_topics (
  id uuid primary key default gen_random_uuid(),
  subspecialty text not null check (subspecialty in (
    'Cornea & External Eye', 'Retina & Vitreous', 'Glaucoma', 'Neuro-ophthalmology', 'Paediatric Ophthalmology',
    'Refractive Surgery', 'Uvea', 'Oculoplasty', 'Squint & Strabismus', 'Lacrimal', 'Cataract & Anterior Segment',
    'Ocular Oncology')),
  title text not null check (char_length(btrim(title)) between 10 and 300),
  study_design text not null default '' check (char_length(study_design) <= 200),
  rationale text not null default '' check (char_length(rationale) <= 600),
  pubmed_query text not null check (char_length(pubmed_query) between 3 and 600),
  sort_order integer not null default 100,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  refs_status text not null default 'pending' check (refs_status in ('pending', 'found', 'insufficient', 'failed')),
  refs_checked_at timestamptz,
  reviewed_by uuid,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (subspecialty, title)
);
create index if not exists thesis_compass_topics_list_idx on public.thesis_compass_topics(subspecialty, status, sort_order);

create table if not exists public.thesis_compass_refs (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.thesis_compass_topics(id) on delete cascade,
  pmid text not null check (pmid ~ '^[0-9]{1,9}$'),
  title text not null check (char_length(title) between 5 and 600),
  journal text check (journal is null or char_length(journal) <= 300),
  pub_year integer check (pub_year is null or pub_year between 1900 and 2100),
  authors text check (authors is null or char_length(authors) <= 600),
  doi text check (doi is null or (char_length(doi) <= 200 and doi ~* '^10\.[0-9]{4,9}/\S+$')),
  url text not null check (url ~ '^https://pubmed\.ncbi\.nlm\.nih\.gov/[0-9]{1,9}/$'),
  position integer not null default 1,
  unique (topic_id, pmid)
);

alter table public.thesis_compass_topics enable row level security;
alter table public.thesis_compass_refs enable row level security;
drop policy if exists "compass topics: published to students, all to admin" on public.thesis_compass_topics;
create policy "compass topics: published to students, all to admin" on public.thesis_compass_topics for select to authenticated
  using (status = 'published' or public.is_ocued_admin());
drop policy if exists "compass topics: admin writes" on public.thesis_compass_topics;
create policy "compass topics: admin writes" on public.thesis_compass_topics for all to authenticated
  using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "compass refs: with their topic" on public.thesis_compass_refs;
create policy "compass refs: with their topic" on public.thesis_compass_refs for select to authenticated
  using (public.is_ocued_admin() or exists (select 1 from public.thesis_compass_topics t where t.id = topic_id and t.status = 'published'));
revoke all on public.thesis_compass_topics, public.thesis_compass_refs from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.thesis_compass_topics to authenticated;   -- writes: admin policy only
grant select on public.thesis_compass_refs to authenticated;                              -- refs come only from PubMed

-- Only published topics with found references may be shown: publishing a flagged topic is refused.
create or replace function public.thesis_compass_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    if new.refs_status <> 'found' then
      raise exception 'Publish a topic only after ORIE has attached its PubMed references' using errcode = '22023';
    end if;
    new.published_at := now(); new.reviewed_by := coalesce(auth.uid(), new.reviewed_by);
  end if;
  -- A changed search must be checked again.
  if tg_op = 'UPDATE' and new.pubmed_query is distinct from old.pubmed_query then
    new.refs_status := 'pending'; new.refs_checked_at := null;
    if new.status = 'published' then new.status := 'draft'; end if;
  end if;
  return new;
end $$;
drop trigger if exists thesis_compass_guard on public.thesis_compass_topics;
create trigger thesis_compass_guard before insert or update on public.thesis_compass_topics
  for each row execute function public.thesis_compass_guard();

commit;
