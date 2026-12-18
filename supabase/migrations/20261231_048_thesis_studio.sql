-- Thesis Studio (migration 048). Additive only: no table is dropped, no existing value is removed.
-- 1. manual_thesis_projects.thesis_settings: thesis details for the generated front pages (guide, HOD, principal,
--    institution, academic year, acknowledgement), the university rules checklist (page size, margins, font,
--    required pages and chapter order, similarity limit) and the linked Statistics project. Admin-only through
--    the existing RLS policy on manual_thesis_projects. Never shown to students.
-- 2. production_statistics_runs.run_type: allows saving Bland–Altman results (the page already offered the test
--    but the database refused to save it) and the new tests one-way ANOVA, Kruskal–Wallis and Friedman.
-- 3. orie_ai_usage.stage: counts the two new AI help kinds (citation_plan, rules_extract, sample_size_help) against the daily ceiling.
begin;

alter table public.manual_thesis_projects
  add column if not exists thesis_settings jsonb not null default '{}'::jsonb;
alter table public.manual_thesis_projects drop constraint if exists manual_thesis_projects_thesis_settings_check;
alter table public.manual_thesis_projects add constraint manual_thesis_projects_thesis_settings_check
  check (jsonb_typeof(thesis_settings) = 'object' and pg_column_size(thesis_settings) <= 100000);
comment on column public.manual_thesis_projects.thesis_settings is
  'Admin-only thesis details (front pages), university rules checklist and linked statistics project id. Migration 048.';

alter table public.production_statistics_runs drop constraint if exists production_statistics_runs_run_type_check;
alter table public.production_statistics_runs add constraint production_statistics_runs_run_type_check
  check (run_type in (
    'descriptive_numeric','frequency','welch_t','paired_t','pearson_correlation','chi_square','fisher_exact','mann_whitney_u',
    'wilcoxon_signed_rank','bland_altman','one_way_anova','kruskal_wallis','friedman',
    'sample_size_proportion','sample_size_mean','sample_size_two_proportions','sample_size_two_means',
    'sample_size_paired_mean','sample_size_correlation'));

-- Only when the ORIE AI usage log (migration 046) is installed.
do $$
begin
  if to_regclass('public.orie_ai_usage') is not null then
    alter table public.orie_ai_usage drop constraint if exists orie_ai_usage_stage_check;
    alter table public.orie_ai_usage add constraint orie_ai_usage_stage_check
      check (stage in ('draft', 'synthesize', 'review', 'speak', 'selection_plan', 'chapter_draft', 'text_polish', 'stats_explain',
                       'stats_recommend', 'references_parse', 'originality_review', 'thesis_review', 'citation_plan', 'rules_extract', 'sample_size_help'));
  end if;
end;
$$;

commit;
