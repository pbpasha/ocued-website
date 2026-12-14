-- OcuEd migration 012: private thesis figures and illustrations
-- Admin-only metadata and private object storage. Apply only after reviewing the PR.
begin;

do $$
begin
  if to_regclass('public.production_projects') is null
     or to_regprocedure('public.is_ocued_admin()') is null then
    raise exception 'OcuEd 012: apply Thesis Production migrations first';
  end if;
end $$;

-- Supabase provides these tables. Lightweight local stubs keep isolated PostgreSQL regression tests runnable.
do $storage$
begin
  if to_regclass('storage.buckets') is null then
    execute 'create schema if not exists storage';
    execute 'create table storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[])';
  end if;
  if to_regclass('storage.objects') is null then
    execute 'create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null)';
    execute 'alter table storage.objects enable row level security';
  end if;
end $storage$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('orie-thesis-figures', 'orie-thesis-figures', false, 15728640,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.production_figures (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  stage_id uuid references public.production_stages(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 300),
  figure_type text not null check (figure_type in ('clinical_photo','fundus','oct','slit_lamp','visual_field','chart','diagram','illustration','other')),
  origin_type text not null check (origin_type in ('original','adapted','reproduced','ai_generated')),
  asset_path text not null check (asset_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$'),
  caption text not null check (char_length(caption) between 1 and 2000),
  alt_text text not null check (char_length(alt_text) between 1 and 500),
  chapter_label text not null default '' check (char_length(chapter_label) <= 150),
  source_url text check (source_url is null or source_url ~* '^https://\S+$'),
  source_citation text check (source_citation is null or char_length(source_citation) <= 2000),
  license_details text not null default '' check (char_length(license_details) <= 1000),
  ai_disclosure text check (ai_disclosure is null or char_length(ai_disclosure) <= 1000),
  patient_consent_confirmed boolean not null default false,
  deidentified_confirmed boolean not null default false,
  status text not null default 'draft' check (status in ('draft','approved','rejected')),
  figure_number integer,
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'approved') = (approved_at is not null)),
  check ((status = 'approved') = (figure_number is not null)),
  check (origin_type <> 'ai_generated' or nullif(trim(ai_disclosure), '') is not null),
  check (origin_type = 'original' or nullif(trim(license_details), '') is not null),
  check (figure_type not in ('clinical_photo','fundus','oct','slit_lamp','visual_field') or (patient_consent_confirmed and deidentified_confirmed))
);

create unique index if not exists production_figures_project_number_idx
  on public.production_figures(project_id, figure_number) where figure_number is not null;
create index if not exists production_figures_project_idx
  on public.production_figures(project_id, created_at desc);

alter table public.production_figures enable row level security;
drop policy if exists "ocued admin reads production figures" on public.production_figures;
create policy "ocued admin reads production figures" on public.production_figures
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admin adds production figures" on public.production_figures;
create policy "ocued admin adds production figures" on public.production_figures
  for insert to authenticated with check (public.is_ocued_admin() and created_by = auth.uid() and status = 'draft');
drop policy if exists "ocued admin edits production figures" on public.production_figures;
create policy "ocued admin edits production figures" on public.production_figures
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.production_figures from public, anon, authenticated;
grant select on public.production_figures to authenticated;
grant insert (project_id, stage_id, title, figure_type, origin_type, asset_path, caption, alt_text,
  chapter_label, source_url, source_citation, license_details, ai_disclosure,
  patient_consent_confirmed, deidentified_confirmed) on public.production_figures to authenticated;
grant update (stage_id, title, figure_type, origin_type, asset_path, caption, alt_text,
  chapter_label, source_url, source_citation, license_details, ai_disclosure,
  patient_consent_confirmed, deidentified_confirmed) on public.production_figures to authenticated;

create or replace function public.prod_figure_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    if (new.project_id, new.stage_id, new.title, new.figure_type, new.origin_type, new.asset_path,
        new.caption, new.alt_text, new.chapter_label, new.source_url, new.source_citation,
        new.license_details, new.ai_disclosure, new.patient_consent_confirmed, new.deidentified_confirmed)
       is distinct from
       (old.project_id, old.stage_id, old.title, old.figure_type, old.origin_type, old.asset_path,
        old.caption, old.alt_text, old.chapter_label, old.source_url, old.source_citation,
        old.license_details, old.ai_disclosure, old.patient_consent_confirmed, old.deidentified_confirmed) then
      new.status := 'draft';
      new.figure_number := null;
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.prod_figure_touch() from public, anon, authenticated;
drop trigger if exists production_figures_touch on public.production_figures;
create trigger production_figures_touch before insert or update on public.production_figures
  for each row execute function public.prod_figure_touch();

create or replace function public.prod_figure_approve(p_figure_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v public.production_figures%rowtype;
  v_number integer;
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select * into v from public.production_figures where id = p_figure_id for update;
  if not found then raise exception 'Figure not found' using errcode = 'P0002'; end if;
  if v.figure_type in ('clinical_photo','fundus','oct','slit_lamp','visual_field') and not (v.patient_consent_confirmed and v.deidentified_confirmed) then
    raise exception 'Clinical images require confirmed consent and de-identification' using errcode = '22023';
  end if;
  if v.origin_type <> 'original' and nullif(trim(v.license_details), '') is null then
    raise exception 'Record the source licence or permission before approval' using errcode = '22023';
  end if;
  if v.origin_type = 'ai_generated' and nullif(trim(v.ai_disclosure), '') is null then
    raise exception 'Disclose the AI tool and its role before approval' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o
                 where o.bucket_id = 'orie-thesis-figures' and o.name = v.asset_path) then
    raise exception 'Figure file is missing from private storage' using errcode = '22023';
  end if;
  select coalesce(max(f.figure_number), 0) + 1 into v_number
    from public.production_figures f where f.project_id = v.project_id and f.status = 'approved';
  update public.production_figures
     set status = 'approved', figure_number = v_number, approved_by = auth.uid(), approved_at = now()
   where id = p_figure_id;
  return v_number;
end $$;
revoke all on function public.prod_figure_approve(uuid) from public, anon;
grant execute on function public.prod_figure_approve(uuid) to authenticated;

drop policy if exists "ocued admins manage thesis figure objects" on storage.objects;
create policy "ocued admins manage thesis figure objects" on storage.objects
  for all to authenticated
  using (bucket_id = 'orie-thesis-figures' and public.is_ocued_admin())
  with check (bucket_id = 'orie-thesis-figures' and public.is_ocued_admin());

commit;
