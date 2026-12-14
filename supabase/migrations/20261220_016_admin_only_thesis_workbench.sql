-- OcuEd migration 016: keep the ORIE / Thesis Workbench and guideline library admin-only.
-- Apply after migrations 009-015. Student intake remains available through thesis_requests
-- and thesis_request_details; students may submit their own files and guideline notes, but
-- cannot browse, read, select, or download OcuEd's internal guideline library.
begin;

-- Published guideline packs are an internal admin resource. Students provide their own
-- university details / uploaded guideline document with their thesis intake; admins select
-- and pin the reviewed institutional pack to the project.
drop policy if exists "students read published university guidelines"
  on public.university_guidelines;

drop policy if exists "students read published guideline documents"
  on storage.objects;

-- A student must not assign, replace, or clear the internal guideline-pack link through
-- direct PostgREST updates. Only an administrator can pin or change a guideline version.
create or replace function public.guard_student_guideline_selection()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_ocued_admin() then
    if tg_op = 'INSERT' and new.selected_guideline_id is not null then
      raise exception 'Only administrators can assign university guideline packs'
        using errcode = '42501';
    elsif tg_op = 'UPDATE'
      and new.selected_guideline_id is distinct from old.selected_guideline_id then
      raise exception 'Only administrators can change university guideline packs'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Fail closed if the expected admin-only policies or RLS protections are missing.
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.university_guidelines'::regclass) then
    raise exception 'university_guidelines must have RLS enabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'storage.objects must have RLS enabled';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'university_guidelines'
      and policyname = 'admins manage university guidelines'
  ) then
    raise exception 'Expected administrator guideline policy is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'admins manage guideline documents'
  ) then
    raise exception 'Expected administrator guideline storage policy is missing';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'university_guidelines'
      and roles @> array['authenticated']::name[]
      and cmd = 'SELECT' and coalesce(qual, '') !~* 'is_ocued_admin'
  ) then
    raise exception 'A non-admin guideline SELECT policy remains';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'students read published guideline documents'
  ) then
    raise exception 'Student guideline storage access remains';
  end if;
end;
$$;

commit;
