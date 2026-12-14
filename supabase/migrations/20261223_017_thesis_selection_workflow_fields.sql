-- OcuEd migration 017: complete structured thesis selection assessment fields.
-- Additive only: preserves every existing thesis_selection_cases row and admin-only RLS.
begin;

alter table public.thesis_selection_cases
  add column if not exists proposed_titles jsonb not null default '[]'::jsonb,
  add column if not exists literature_gap text not null default '',
  add column if not exists novelty_assessment text not null default '',
  add column if not exists inclusion_criteria text not null default '',
  add column if not exists exclusion_criteria text not null default '',
  add column if not exists statistical_analysis_plan text not null default '';

alter table public.thesis_selection_cases
  drop constraint if exists thesis_selection_titles_shape,
  drop constraint if exists thesis_selection_literature_gap_length,
  drop constraint if exists thesis_selection_novelty_length,
  drop constraint if exists thesis_selection_inclusion_length,
  drop constraint if exists thesis_selection_exclusion_length,
  drop constraint if exists thesis_selection_statistics_plan_length;

alter table public.thesis_selection_cases
  add constraint thesis_selection_titles_shape
    check (jsonb_typeof(proposed_titles) = 'array' and pg_column_size(proposed_titles) <= 12000),
  add constraint thesis_selection_literature_gap_length
    check (char_length(literature_gap) <= 8000),
  add constraint thesis_selection_novelty_length
    check (char_length(novelty_assessment) <= 5000),
  add constraint thesis_selection_inclusion_length
    check (char_length(inclusion_criteria) <= 5000),
  add constraint thesis_selection_exclusion_length
    check (char_length(exclusion_criteria) <= 5000),
  add constraint thesis_selection_statistics_plan_length
    check (char_length(statistical_analysis_plan) <= 8000);

comment on column public.thesis_selection_cases.proposed_titles is 'Admin-proposed thesis title alternatives; JSON array of text.';
comment on column public.thesis_selection_cases.literature_gap is 'Admin-authored evidence gap summary; source verification remains in ORIE.';
comment on column public.thesis_selection_cases.novelty_assessment is 'Admin assessment of novelty against reviewed literature.';
comment on column public.thesis_selection_cases.inclusion_criteria is 'Proposed study inclusion criteria.';
comment on column public.thesis_selection_cases.exclusion_criteria is 'Proposed study exclusion criteria.';
comment on column public.thesis_selection_cases.statistical_analysis_plan is 'Proposed statistical analysis plan, subject to statistician review.';

commit;
