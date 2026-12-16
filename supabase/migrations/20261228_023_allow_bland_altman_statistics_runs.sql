-- OcuEd migration 023: allow Bland–Altman agreement analyses to be persisted.
-- The browser statistics engine supports Bland–Altman, but migration 013's
-- run_type constraint omitted it. Keep the database contract aligned with the UI.
begin;

alter table public.production_statistics_runs
  drop constraint if exists production_statistics_runs_run_type_check;

alter table public.production_statistics_runs
  add constraint production_statistics_runs_run_type_check
  check (run_type in (
    'descriptive_numeric','frequency','welch_t','paired_t','bland_altman',
    'pearson_correlation','chi_square','fisher_exact','mann_whitney_u','wilcoxon_signed_rank',
    'sample_size_proportion','sample_size_mean','sample_size_two_proportions','sample_size_two_means',
    'sample_size_paired_mean','sample_size_correlation'
  ));

commit;
