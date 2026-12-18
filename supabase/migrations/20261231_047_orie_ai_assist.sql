-- ORIE AI help on the admin pages (migration 047). Additive: widens the allowed values of the usage log
-- (migration 046) so the per-AI daily ceiling also counts AI help calls. Stores no text, as before.
begin;
alter table public.orie_ai_usage drop constraint if exists orie_ai_usage_task_check;
alter table public.orie_ai_usage add constraint orie_ai_usage_task_check
  check (task in ('presentation', 'ideas', 'narration', 'assist'));
alter table public.orie_ai_usage drop constraint if exists orie_ai_usage_stage_check;
alter table public.orie_ai_usage add constraint orie_ai_usage_stage_check
  check (stage in ('draft', 'synthesize', 'review', 'speak', 'selection_plan', 'chapter_draft', 'text_polish', 'stats_explain',
                   'stats_recommend', 'references_parse', 'originality_review', 'thesis_review',
                   'citation_plan', 'rules_extract', 'sample_size_help'));   -- Thesis Studio kinds (also widened by 048), so the order of the two deploy files does not matter
commit;
