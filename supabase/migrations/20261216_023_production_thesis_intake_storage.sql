-- Private student thesis-intake document storage for production.
-- Files are stored under <auth.uid()>/<request_id>/<filename>.
begin;
create table if not exists public.thesis_request_details (
  request_id uuid primary key references public.thesis_requests(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  specialty text not null default 'Ophthalmology' check (char_length(specialty) between 2 and 100),
  document_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint thesis_request_details_document_path_owner check (
    document_path is null or document_path like student_id::text || '/' || request_id::text || '/%'
  ),
  constraint thesis_request_details_document_path_safe check (
    document_path is null or (char_length(document_path) <= 500 and document_path !~ '(^/|\.\.|\\)')
  )
);
alter table public.thesis_request_details enable row level security;
-- Same privilege pattern as the other OcuEd tables: visitors get nothing; signed-in users
-- get only what the policies below allow (no delete, no truncate).
revoke all on public.thesis_request_details from public, anon, authenticated;
grant select, insert, update on public.thesis_request_details to authenticated;
drop policy if exists "Students read own thesis request details" on public.thesis_request_details;
create policy "Students read own thesis request details" on public.thesis_request_details
  for select to authenticated using (student_id = (select auth.uid()));
drop policy if exists "Students add own thesis request details" on public.thesis_request_details;
create policy "Students add own thesis request details" on public.thesis_request_details
  for insert to authenticated with check (
    student_id = (select auth.uid()) and exists (
      select 1 from public.thesis_requests r
      where r.id = request_id and r.student_id = (select auth.uid())
    )
  );
drop policy if exists "Students update own thesis request details" on public.thesis_request_details;
create policy "Students update own thesis request details" on public.thesis_request_details
  for update to authenticated using (student_id = (select auth.uid()))
  with check (
    student_id = (select auth.uid()) and exists (
      select 1 from public.thesis_requests r
      where r.id = request_id and r.student_id = (select auth.uid())
    ) and (document_path is null or document_path like (select auth.uid())::text || '/' || request_id::text || '/%')
  );
drop policy if exists "Admins read thesis request details" on public.thesis_request_details;
create policy "Admins read thesis request details" on public.thesis_request_details
  for select to authenticated using (public.is_ocued_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'thesis-intake', 'thesis-intake', false, 20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/csv'
  ]::text[]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Students upload own thesis intake documents" on storage.objects;
create policy "Students upload own thesis intake documents" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'thesis-intake' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Students read own thesis intake documents" on storage.objects;
create policy "Students read own thesis intake documents" on storage.objects
  for select to authenticated using (
    bucket_id = 'thesis-intake' and (
      (storage.foldername(name))[1] = (select auth.uid())::text or public.is_ocued_admin()
    )
  );
drop policy if exists "Students update own thesis intake documents" on storage.objects;
create policy "Students update own thesis intake documents" on storage.objects
  for update to authenticated using (
    bucket_id = 'thesis-intake' and (storage.foldername(name))[1] = (select auth.uid())::text
  ) with check (
    bucket_id = 'thesis-intake' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Students delete own thesis intake documents" on storage.objects;
create policy "Students delete own thesis intake documents" on storage.objects
  for delete to authenticated using (
    bucket_id = 'thesis-intake' and (storage.foldername(name))[1] = (select auth.uid())::text
  );
commit;
