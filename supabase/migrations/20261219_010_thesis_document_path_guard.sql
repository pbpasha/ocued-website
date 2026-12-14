-- OcuEd migration 010: bind private document paths to their owning request
begin;

alter table public.thesis_request_details
  drop constraint if exists thesis_request_details_document_owner_check;

alter table public.thesis_request_details
  add constraint thesis_request_details_document_owner_check
  check (
    document_path is null
    or document_path like student_id::text || '/' || request_id::text || '/%'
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
    and (
      document_path is null
      or document_path like auth.uid()::text || '/' || request_id::text || '/%'
    )
  );

commit;