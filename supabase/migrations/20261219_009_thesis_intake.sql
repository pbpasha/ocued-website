-- OcuEd migration 009: structured thesis intake + private student documents
-- Staging-first rollout. Existing thesis_requests and production history are preserved.

begin;

create table if not exists public.thesis_request_details (
  request_id uuid primary key references public.thesis_requests(id) on delete restrict,
  student_id uuid not null references auth.users(id) on delete restrict,
  academic_year text check (academic_year is null or char_length(academic_year) <= 20),
  specialty text not null default 'Ophthalmology' check (char_length(specialty) between 2 and 100),
  study_design text check (study_design is null or char_length(study_design) <= 120),
  current_progress text check (current_progress is null or char_length(current_progress) <= 120),
  synopsis text check (synopsis is null or char_length(synopsis) <= 20000),
  university_guidelines text check (university_guidelines is null or char_length(university_guidelines) <= 10000),
  document_path text check (document_path is null or (char_length(document_path) <= 500 and document_path !~ '(^/|\.\.|\\\\)' )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists thesis_request_details_student_idx
  on public.thesis_request_details(student_id, created_at desc);

alter table public.thesis_request_details enable row level security;

drop policy if exists "Students read own thesis request details" on public.thesis_request_details;
create policy "Students read own thesis request details" on public.thesis_request_details
  for select to authenticated using (student_id = auth.uid());

drop policy if exists "Students add own thesis request details" on public.thesis_request_details;
create policy "Students add own thesis request details" on public.thesis_request_details
  for insert to authenticated with check (
    student_id = auth.uid()
    and exists (
      select 1 from public.thesis_requests r
      where r.id = request_id and r.student_id = auth.uid()
    )
  );

drop policy if exists "Students update own thesis request details" on public.thesis_request_details;
create policy "Students update own thesis request details" on public.thesis_request_details
  for update to authenticated using (student_id = auth.uid())
  with check (
    student_id = auth.uid()
    and exists (
      select 1 from public.thesis_requests r
      where r.id = request_id and r.student_id = auth.uid()
    )
  );

drop policy if exists "Admins read thesis request details" on public.thesis_request_details;
create policy "Admins read thesis request details" on public.thesis_request_details
  for select to authenticated using (public.is_ocued_admin());

revoke all on public.thesis_request_details from anon, public;
grant select, insert, update on public.thesis_request_details to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'thesis-intake',
  'thesis-intake',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/csv'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Students upload own thesis intake documents" on storage.objects;
create policy "Students upload own thesis intake documents" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'thesis-intake'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Students read own thesis intake documents" on storage.objects;
create policy "Students read own thesis intake documents" on storage.objects
  for select to authenticated using (
    bucket_id = 'thesis-intake'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_ocued_admin()
    )
  );

drop policy if exists "Students update own thesis intake documents" on storage.objects;
create policy "Students update own thesis intake documents" on storage.objects
  for update to authenticated using (
    bucket_id = 'thesis-intake'
    and (storage.foldername(name))[1] = auth.uid()::text
  ) with check (
    bucket_id = 'thesis-intake'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Students delete own thesis intake documents" on storage.objects;
create policy "Students delete own thesis intake documents" on storage.objects
  for delete to authenticated using (
    bucket_id = 'thesis-intake'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

commit;
