-- OcuEd migration 005: independent ADMIN-ONLY Manual Thesis Production foundation
-- Additive only: does not alter existing Thesis Production or student records.
begin;

create table if not exists public.manual_thesis_projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 300),
  student_name text check (student_name is null or char_length(student_name) <= 200),
  student_id uuid references auth.users(id) on delete set null,
  request_id uuid references public.thesis_requests(id) on delete set null,
  university text check (university is null or char_length(university) <= 200),
  degree text check (degree is null or char_length(degree) <= 120),
  specialty text not null default 'Ophthalmology' check (specialty = 'Ophthalmology'),
  study_design text check (study_design is null or char_length(study_design) <= 160),
  target_date date,
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 10000),
  status text not null default 'planning' check (status in ('planning','in_progress','review','completed','on_hold','archived')),
  reference_profile text not null default 'THESIS AC -1.docx',
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.manual_thesis_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.manual_thesis_projects(id) on delete restrict,
  document_type text not null check (document_type in ('reference_thesis','university_guideline','source_document','clinical_image','figure','table_source','other')),
  original_name text not null check (char_length(original_name) between 1 and 255),
  storage_path text not null unique check (storage_path !~ '(^/|\.\.|//)'),
  mime_type text not null check (mime_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg','image/png','image/webp'
  )),
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  version_no integer not null default 1 check (version_no > 0),
  caption text check (caption is null or char_length(caption) <= 1000),
  source_description text check (source_description is null or char_length(source_description) <= 1000),
  source_url text check (source_url is null or source_url ~* '^https?://[^[:space:]]+$'),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, document_type, original_name, version_no)
);

create index if not exists manual_thesis_projects_status_idx on public.manual_thesis_projects(status, updated_at desc);
create index if not exists manual_thesis_documents_project_idx on public.manual_thesis_documents(project_id, created_at desc);

drop trigger if exists manual_thesis_projects_touch on public.manual_thesis_projects;
create trigger manual_thesis_projects_touch before update on public.manual_thesis_projects
  for each row execute function public.ocued_touch_updated_at();

alter table public.manual_thesis_projects enable row level security;
alter table public.manual_thesis_projects no force row level security;
alter table public.manual_thesis_documents enable row level security;
alter table public.manual_thesis_documents no force row level security;

drop policy if exists "manual thesis admin access projects" on public.manual_thesis_projects;
create policy "manual thesis admin access projects" on public.manual_thesis_projects
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "manual thesis admin access documents" on public.manual_thesis_documents;
create policy "manual thesis admin access documents" on public.manual_thesis_documents
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.manual_thesis_projects, public.manual_thesis_documents from public, anon, authenticated;
grant select, insert, update on public.manual_thesis_projects to authenticated;
grant select, insert on public.manual_thesis_documents to authenticated;

-- Private bucket. Administrators only; paths begin with the owning project UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ocued-manual-thesis',
  'ocued-manual-thesis',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg','image/png','image/webp'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "manual thesis admin reads private files" on storage.objects;
create policy "manual thesis admin reads private files" on storage.objects
  for select to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

drop policy if exists "manual thesis admin uploads private files" on storage.objects;
create policy "manual thesis admin uploads private files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ocued-manual-thesis'
    and public.is_ocued_admin()
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  );

drop policy if exists "manual thesis admin updates private files" on storage.objects;
create policy "manual thesis admin updates private files" on storage.objects
  for update to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin())
  with check (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

drop policy if exists "manual thesis admin deletes private files" on storage.objects;
create policy "manual thesis admin deletes private files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

commit;
),
  rights_confirmed boolean not null default false,
  consent_confirmed boolean not null default false,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, document_type, original_name, version_no)
);

create index if not exists manual_thesis_projects_status_idx on public.manual_thesis_projects(status, updated_at desc);
create index if not exists manual_thesis_documents_project_idx on public.manual_thesis_documents(project_id, created_at desc);

drop trigger if exists manual_thesis_projects_touch on public.manual_thesis_projects;
create trigger manual_thesis_projects_touch before update on public.manual_thesis_projects
  for each row execute function public.ocued_touch_updated_at();

alter table public.manual_thesis_projects enable row level security;
alter table public.manual_thesis_projects no force row level security;
alter table public.manual_thesis_documents enable row level security;
alter table public.manual_thesis_documents no force row level security;

drop policy if exists "manual thesis admin access projects" on public.manual_thesis_projects;
create policy "manual thesis admin access projects" on public.manual_thesis_projects
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
drop policy if exists "manual thesis admin access documents" on public.manual_thesis_documents;
create policy "manual thesis admin access documents" on public.manual_thesis_documents
  for all to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.manual_thesis_projects, public.manual_thesis_documents from public, anon, authenticated;
grant select, insert, update on public.manual_thesis_projects to authenticated;
grant select, insert on public.manual_thesis_documents to authenticated;

-- Private bucket. Administrators only; paths begin with the owning project UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ocued-manual-thesis',
  'ocued-manual-thesis',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'image/jpeg','image/png','image/webp'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "manual thesis admin reads private files" on storage.objects;
create policy "manual thesis admin reads private files" on storage.objects
  for select to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

drop policy if exists "manual thesis admin uploads private files" on storage.objects;
create policy "manual thesis admin uploads private files" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ocued-manual-thesis'
    and public.is_ocued_admin()
    and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  );

drop policy if exists "manual thesis admin updates private files" on storage.objects;
create policy "manual thesis admin updates private files" on storage.objects
  for update to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin())
  with check (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

drop policy if exists "manual thesis admin deletes private files" on storage.objects;
create policy "manual thesis admin deletes private files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ocued-manual-thesis' and public.is_ocued_admin());

commit;
