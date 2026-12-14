begin;
alter table public.thesis_request_details
  add column if not exists selected_guideline_id uuid
  references public.university_guidelines(id) on delete set null;

create index if not exists thesis_request_details_guideline_idx
  on public.thesis_request_details(selected_guideline_id);

create or replace function public.guard_student_guideline_selection()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.selected_guideline_id is not null
     and not public.is_ocued_admin()
     and not exists (
       select 1 from public.university_guidelines g
       where g.id = new.selected_guideline_id
         and g.status = 'published'
     ) then
    raise exception 'Only published university guidelines can be selected';
  end if;
  return new;
end;
$$;

drop trigger if exists thesis_guideline_selection_guard on public.thesis_request_details;
create trigger thesis_guideline_selection_guard
before insert or update of selected_guideline_id on public.thesis_request_details
for each row execute function public.guard_student_guideline_selection();

commit;