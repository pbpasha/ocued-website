-- OcuEd ORIE migration 018: administrator-only handoff from approved Thesis Selection.
-- Preserves the source assessment as a snapshot and links an existing/eligible Thesis Production project.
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
  'Unique source Thesis Selection assessment imported by an administrator; immutable provenance.';
comment on column public.orie_research_projects.source_request_id is
  'Student thesis request associated with the imported Thesis Selection assessment.';
comment on column public.orie_research_projects.source_assessment_snapshot is
  'Read-only JSON snapshot of the source assessment at import time; later edits do not rewrite provenance.';
comment on column public.orie_research_projects.source_assessment_imported_at is
  'Timestamp when an administrator imported the approved Thesis Selection assessment.';
comment on column public.orie_research_projects.source_assessment_imported_by is
  'Administrator auth user ID that performed the Thesis Selection handoff.';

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
  v_question text;
  v_pico jsonb;
  v_objectives text;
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
  if char_length(v_title) < 3 then
    raise exception 'The assessment needs a usable title before import' using errcode = '22023';
  end if;

  v_question := nullif(left(btrim(coalesce(v_case.research_question, '')), 2000), '');
  v_pico := jsonb_strip_nulls(jsonb_build_object(
    'P', nullif(btrim(coalesce(v_case.pico ->> 'population', '')), ''),
    'I', nullif(btrim(coalesce(v_case.pico ->> 'intervention', '')), ''),
    'C', nullif(btrim(coalesce(v_case.pico ->> 'comparison', '')), ''),
    'O', nullif(btrim(coalesce(v_case.pico ->> 'outcome', '')), '')
  ));
  select string_agg(value, E'\n' order by ordinality) into v_objectives
    from jsonb_array_elements_text(coalesce(v_case.objectives, '[]'::jsonb)) with ordinality;
  v_methodology := left(concat_ws(E'\n\n',
    nullif('Objectives: ' || coalesce(v_objectives, ''), 'Objectives: '),
    nullif('Study population: ' || coalesce(v_case.study_population, ''), 'Study population: '),
    nullif('Feasibility: ' || coalesce(v_case.feasibility::text, ''), 'Feasibility: '),
    nullif('Administrator recommendation: ' || coalesce(v_case.recommendation, ''), 'Administrator recommendation: ')
  ), 8000);
  v_statistics := left(concat_ws(E'\n\n',
    nullif('Statistical analysis plan: ' || coalesce(v_case.statistical_analysis_plan, ''), 'Statistical analysis plan: '),
    nullif('Sample-size planning notes: ' || coalesce(v_case.sample_size_notes, ''), 'Sample-size planning notes: ')
  ), 8000);
  v_gaps := left(concat_ws(E'\n\n',
    nullif('Literature gap: ' || coalesce(v_case.literature_gap, ''), 'Literature gap: '),
    nullif('Novelty assessment: ' || coalesce(v_case.novelty_assessment, ''), 'Novelty assessment: ')
  ), 8000);

  -- Production remains subject to the existing student-acceptance gate.
  if v_request.status in ('accepted', 'in_progress', 'completed') then
    v_production_project_id := public.prod_create_project(v_request.id);
  end if;

  v_snapshot := jsonb_build_object(
    'selection_case_id', v_case.id,
    'request_id', v_case.request_id,
    'assessment_updated_at', v_case.updated_at,
    'decision', v_case.decision,
    'proposed_titles', v_case.proposed_titles,
    'research_question', v_case.research_question,
    'pico', v_case.pico,
    'objectives', v_case.objectives,
    'suggested_design', v_case.suggested_design,
    'study_population', v_case.study_population,
    'feasibility', v_case.feasibility,
    'sample_size_notes', v_case.sample_size_notes,
    'statistical_analysis_plan', v_case.statistical_analysis_plan,
    'literature_gap', v_case.literature_gap,
    'novelty_assessment', v_case.novelty_assessment,
    'inclusion_criteria', v_case.inclusion_criteria,
    'exclusion_criteria', v_case.exclusion_criteria,
    'recommendation', v_case.recommendation,
    'request_status', v_request.status,
    'request_topic', v_request.thesis_topic
  );

  insert into public.orie_research_projects(
    title, question, question_type, pico, design_plan, methodology_notes,
    statistics_plan, gaps, production_project_id,
    source_selection_case_id, source_request_id, source_assessment_snapshot,
    source_assessment_imported_at, source_assessment_imported_by
  ) values (
    v_title, v_question, 'other', v_pico,
    nullif(left(coalesce(v_case.suggested_design, ''), 8000), ''),
    nullif(v_methodology, ''),
    nullif(v_statistics, ''),
    nullif(v_gaps, ''),
    v_production_project_id,
    v_case.id, v_case.request_id, v_snapshot, now(), auth.uid()
  ) returning id into v_project_id;

  return v_project_id;
end;
$$;

revoke all on function public.orie_import_thesis_selection(uuid) from public, anon, authenticated;
grant execute on function public.orie_import_thesis_selection(uuid) to authenticated;

commit;
