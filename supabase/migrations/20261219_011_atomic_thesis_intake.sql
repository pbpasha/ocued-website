-- OcuEd migration 011: atomically create a thesis request and its research intake
begin;

create or replace function public.submit_thesis_intake(
  p_service_type text,
  p_thesis_topic text,
  p_requirements text default null,
  p_deadline date default null,
  p_academic_year text default null,
  p_specialty text default 'Ophthalmology',
  p_study_design text default null,
  p_current_progress text default null,
  p_synopsis text default null,
  p_university_guidelines text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if nullif(btrim(p_service_type), '') is null or nullif(btrim(p_thesis_topic), '') is null then
    raise exception 'Service and research topic are required';
  end if;

  insert into public.thesis_requests (
    student_id, service_type, thesis_topic, requirements, deadline
  ) values (
    v_user_id, btrim(p_service_type), btrim(p_thesis_topic),
    nullif(btrim(p_requirements), ''), p_deadline
  ) returning id into v_request_id;

  insert into public.thesis_request_details (
    request_id, student_id, academic_year, specialty, study_design,
    current_progress, synopsis, university_guidelines
  ) values (
    v_request_id, v_user_id, nullif(btrim(p_academic_year), ''),
    coalesce(nullif(btrim(p_specialty), ''), 'Ophthalmology'),
    nullif(btrim(p_study_design), ''),
    nullif(btrim(p_current_progress), ''),
    nullif(btrim(p_synopsis), ''),
    nullif(btrim(p_university_guidelines), '')
  );

  return v_request_id;
end;
$$;

revoke all on function public.submit_thesis_intake(text,text,text,date,text,text,text,text,text,text) from public, anon;
grant execute on function public.submit_thesis_intake(text,text,text,date,text,text,text,text,text,text) to authenticated;

commit;