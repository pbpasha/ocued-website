-- OcuEd migration 017: administrator-only, project-linked de-identified CSV datasets.
begin;

create table if not exists public.production_datasets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete cascade,
  original_file_name text not null check (length(trim(original_file_name)) between 1 and 240),
  storage_path text not null unique,
  mime_type text not null check (mime_type = 'text/csv'),
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  description text,
  row_count integer not null check (row_count >= 0),
  column_count integer not null check (column_count > 0 and column_count <= 250),
  data_dictionary jsonb not null default '[]'::jsonb check (jsonb_typeof(data_dictionary) = 'array'),
  validation_report jsonb not null default '{}'::jsonb check (jsonb_typeof(validation_report) = 'object'),
  status text not null default 'structurally_checked'
    check (status in ('structurally_checked','review_required','archived')),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists production_datasets_project_created_idx
  on public.production_datasets(project_id, created_at desc);

alter table public.production_datasets enable row level security;
alter table public.production_datasets force row level security;

drop policy if exists "admins manage production datasets" on public.production_datasets;
create policy "admins manage production datasets"
  on public.production_datasets for all to authenticated
  using (public.is_ocued_admin())
  with check (public.is_ocued_admin());

revoke all on public.production_datasets from anon, public;
grant select, insert, update, delete on public.production_datasets to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('production-data','production-data',false,20971520,array['text/csv'])
on conflict (id) do update set
  name=excluded.name,
  public=false,
  file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "admins manage production dataset files" on storage.objects;
create policy "admins manage production dataset files"
  on storage.objects for all to authenticated
  using (bucket_id='production-data' and public.is_ocued_admin())
  with check (bucket_id='production-data' and public.is_ocued_admin());

do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.production_datasets'::regclass) then
    raise exception 'production_datasets RLS must be enabled';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='production_datasets' and policyname='admins manage production datasets') then
    raise exception 'production_datasets admin policy missing';
  end if;
  if not exists (select 1 from storage.buckets where id='production-data' and public=false) then
    raise exception 'production-data bucket must exist and be private';
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='admins manage production dataset files') then
    raise exception 'production-data Storage admin policy missing';
  end if;
end;
$$;

commit;
