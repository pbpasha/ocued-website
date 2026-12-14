-- OcuEd migration 015: administrator-initiated research projects for Publication Studio.
-- Existing student thesis projects are unchanged; request_id becomes nullable only for admin research projects.

begin;

alter table public.production_projects
  alter column request_id drop not null;

alter table public.production_projects
  add column if not exists project_origin text not null default 'student_thesis',
  add column if not exists research_question text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'production_projects_project_origin_check'
                 and conrelid = 'public.production_projects'::regclass) then
    alter table public.production_projects
      add constraint production_projects_project_origin_check
      check (project_origin in ('student_thesis', 'admin_research'));
  end if;
end;
$$;

comment on column public.production_projects.project_origin is
  'student_thesis for projects created from accepted student requests; admin_research for independent admin-created publication projects.';
comment on column public.production_projects.specialty is
  'Ophthalmology subspecialty or research area for the project.';
comment on column public.production_projects.research_question is
  'Administrator-entered initial research question or idea; not a substitute for a reviewed protocol.';

create or replace function public.prod_create_research_project(
  p_title text,
  p_specialty text default 'Ophthalmology',
  p_research_question text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_keys text[] := public.prod_stage_keys();
  v_title text := left(trim(coalesce(p_title, '')), 300);
  v_specialty text := left(trim(coalesce(p_specialty, '')), 120);
  v_question text := nullif(left(trim(coalesce(p_research_question, '')), 3000), '');
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if v_title = '' then
    raise exception 'A research title or topic is required' using errcode = '22023';
  end if;
  if v_specialty = '' then v_specialty := 'Ophthalmology'; end if;

  insert into public.production_projects(
    request_id, title, created_by, project_origin, specialty, research_question
  )
  values (
    null, v_title, auth.uid(), 'admin_research', v_specialty, v_question
  )
  returning id into v_id;

  insert into public.production_stages(project_id, stage_key, position)
    select v_id, k, i from unnest(v_keys) with ordinality as u(k, i);

  return v_id;
end;
$$;

revoke all on function public.prod_create_research_project(text, text, text) from public, anon, authenticated;
grant execute on function public.prod_create_research_project(text, text, text) to authenticated;

commit;
