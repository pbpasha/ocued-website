-- OcuEd ORIE migration 018: administrator-only handoff from approved Thesis Selection.
-- Additive only. Captures a source snapshot and links Thesis Production only after acceptance.
begin;

alter table public.orie_research_projects
  add column if not exists source_selection_case_id uuid
    references public.thesis_selection_cases(id) on delete restrict,
  add column if not exists source_request_id uuid
    references public.thesis_requests(id) on delete restrict,
  add column if not exists source_assessment_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(source_assessment_snapshot) = 'object' and pg_column_size(source_assessment_snapshot) <= 200000),
  add column if not exists source_assessment_imported_at timestamptz,
  add column if not exists source_assessment_imported_by uuid;

create unique index if not exists orie_research_projects_source_selection_uidx
  on public.orie_research_projects(source_selection_case_id)
  where source_selection_case_id is not null;

comment on column public.orie_research_projects.source_selection_case_id is
  'Unique source Thesis Selection assessment imported by an administrator.';
comment on column public.orie_research_projects.source_request_id is
  'Student thesis request associated with the imported Thesis Selection assessment.';
comment on column public.orie_research_projects.source_assessment_snapshot is
  'Assessment snapshot captured at import time; source edits do not rewrite this provenance.';
comment on column public.orie_research_projects.source_assessment_imported_at is
  'Timestamp when an administrator imported the Thesis Selection assessment.';
comment on column public.orie_research_projects.source_assessment_imported_by is
  'Administrator auth user ID that performed the handoff.';

create or replace function public.orie_selection_handoff_guard()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if (new.source_selection_case_id, new.source_request_id, new.source_assessment_snapshot,
      new.source_assessment_imported_at, new.source_assessment_imported_by)
     is distinct from
     (old.source_selection_case_id, old.source_request_id, old.source_assessment_snapshot,
      old.source_assessment_imported_at, old.source_assessment_imported_by) then
    raise exception 'Thesis Selection handoff provenance is immutable' using errcode = '42501';
  end if;
  return new;
end;
$function$;

revoke all on function public.orie_selection_handoff_guard() from public, anon, authenticated, service_role;
drop trigger if exists orie_selection_handoff_immutable on public.orie_research_projects;
create trigger orie_selection_handoff_immutable
  before update on public.orie_research_projects
  for each row execute function public.orie_selection_handoff_guard();

create or replace function public.orie_import_thesis_selection(p_selection_case_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case public.thesis_selection_cases%rowtype;
  v_request public.thesis_requests%rowtype;
  v_existing uuid;
  v_production_project_id uuid;
  v_project_id uuid;
  v_title text;
  v_methodology text;
  v_statistics text;
  v_gaps text;
  v_snapshot jsonb;
begin
  if auth.uid() is null or not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into v_case
    from public.thesis_selection_cases
   where id = p_selection_case_id
   for update;
  if not found then
    raise exception 'Thesis Selection assessment not found' using errcode = 'P0002';
  end if;
  if v_case.decision <> 'recommended' then
    raise exception 'Only a recommended Thesis Selection assessment can be imported' using errcode = '22023';
  end if;

  select id into v_existing
    from public.orie_research_projects
   where source_selection_case_id = v_case.id;
  if v_existing is not null then
    return v_existing;
  end if;

  select * into v_request
    from public.thesis_requests
   where id = v_case.request_id;
  if not found then
    raise exception 'The source thesis request no longer exists' using errcode = 'P0002';
  end if;

  v_title := left(coalesce(
    nullif(btrim(v_case.proposed_titles ->> 0), ''),
    nullif(btrim(v_request.thesis_topic), ''),
    'Thesis research project'
  ), 300);

  v_methodology := left(concat_ws(E'\n\n',
    nullif('Objectives: ' || coalesce((
      select string_agg(value, E'\n' order by ordinality)
      from jsonb_array_elements_text(v_case.objectives) with ordinality
    ), ''), 'Objectives: '),
    nullif('Study population: ' || coalesce(v_case.study_population, ''), 'Study population: '),
    nullif('Feasibility: ' || coalesce(v_case.feasibility::text, ''), 'Feasibility: '),
    nullif('Inclusion criteria: ' || coalesce(v_case.inclusion_criteria, ''), 'Inclusion criteria: '),
    nullif('Exclusion criteria: ' || coalesce(v_case.exclusion_criteria, ''), 'Exclusion criteria: '),
    nullif('Recommendation: ' || coalesce(v_case.recommendation, ''), 'Recommendation: ')
  ), 8000);

  v_statistics := nullif(left(concat_ws(E'\n\n',
    nullif('Statistical analysis plan: ' || coalesce(v_case.statistical_analysis_plan, ''), 'Statistical analysis plan: '),
    nullif('Sample-size planning notes: ' || coalesce(v_case.sample_size_notes, ''), 'Sample-size planning notes: ')
  ), 8000), '');
  v_gaps := left(concat_ws(E'\n\n',
    nullif('Literature gap: ' || coalesce(v_case.literature_gap, ''), 'Literature gap: '),
    nullif('Novelty assessment: ' || coalesce(v_case.novelty_assessment, ''), 'Novelty assessment: ')
  ), 8000);

  -- prod_create_project itself enforces student acceptance and creates the eight stages.
  -- A recommended assessment remains importable before quotation acceptance; production stays unlinked.
  if v_request.status in ('accepted', 'in_progress', 'completed') then
    v_production_project_id := public.prod_create_project(v_request.id);
  end if;

  v_snapshot := jsonb_build_object(
    'selection_case_id', v_case.id,
    'request_id', v_case.request_id,
    'decision', v_case.decision,
    'proposed_titles', v_case.proposed_titles,
    'research_question', v_case.research_question,
    'pico', v_case.pico,
    'objectives', v_case.objectives,
    'suggested_design', v_case.suggested_design,
    'study_population', v_case.study_population,
    'feasibility', v_case.feasibility,
    'statistical_analysis_plan', v_case.statistical_analysis_plan,
    'sample_size_notes', v_case.sample_size_notes,
    'literature_gap', v_case.literature_gap,
    'novelty_assessment', v_case.novelty_assessment,
    'inclusion_criteria', v_case.inclusion_criteria,
    'exclusion_criteria', v_case.exclusion_criteria,
    'recommendation', v_case.recommendation,
    'created_by', v_case.created_by,
    'updated_by', v_case.updated_by,
    'created_at', v_case.created_at,
    'updated_at', v_case.updated_at,
    'request_status_at_import', v_request.status,
    'request_topic_at_import', v_request.thesis_topic
  );

  insert into public.orie_research_projects(
    title, question, question_type, pico, design_plan, methodology_notes,
    statistics_plan, gaps, production_project_id,
    source_selection_case_id, source_request_id, source_assessment_snapshot,
    source_assessment_imported_at, source_assessment_imported_by
  ) values (
    v_title,
    nullif(left(btrim(v_case.research_question), 2000), ''),
    'other',
    jsonb_strip_nulls(jsonb_build_object(
      'P', nullif(btrim(v_case.pico ->> 'population'), ''),
      'I', nullif(btrim(v_case.pico ->> 'intervention'), ''),
      'C', nullif(btrim(v_case.pico ->> 'comparison'), ''),
      'O', nullif(btrim(v_case.pico ->> 'outcome'), '')
    )),
    nullif(left(v_case.suggested_design, 8000), ''),
    nullif(v_methodology, ''),
    v_statistics,
    nullif(v_gaps, ''),
    v_production_project_id,
    v_case.id,
    v_case.request_id,
    v_snapshot,
    now(),
    auth.uid()
  ) returning id into v_project_id;

  perform public.ocued_audit_write(
    'orie_research_projects',
    v_project_id,
    'thesis_selection_import',
    null,
    jsonb_build_object(
      'source_selection_case_id', v_case.id,
      'source_request_id', v_case.request_id,
      'source_assessment_imported_at', now(),
      'production_project_id', v_production_project_id
    )
  );

  return v_project_id;
end;
$$;

revoke all on function public.orie_import_thesis_selection(uuid) from public, anon, authenticated, service_role;
grant execute on function public.orie_import_thesis_selection(uuid) to authenticated;

commit;
