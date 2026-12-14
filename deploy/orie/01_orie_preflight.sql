-- OcuEd ORIE deployment step 1: PREFLIGHT (read-only; changes nothing)
-- Run in Supabase Dashboard -> SQL Editor. Every row should say OK or INFO. Do not continue on STOP.
with checks(ord, status, item, detail) as (
  select 1,
    case when to_regprocedure('public.prod_pub_rules(uuid,text,text,jsonb,jsonb)') is not null
          and to_regclass('public.production_references') is not null and to_regclass('public.conferences') is not null
          and to_regprocedure('public.is_ocued_admin()') is not null and to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)') is not null
         then 'OK' else 'STOP' end,
    'core OcuEd migrations 001-006 are applied', 'ORIE builds on them (deploy/02_ocued_deploy.sql first)'
  union all select 2,
    case when to_regclass('public.orie_providers') is null and to_regclass('public.orie_conference_sources') is null then 'INFO' else 'INFO' end,
    'ORIE already present', case when to_regclass('public.orie_providers') is null then 'no: the deploy installs ORIE'
                                 else 'yes: the deploy is a safe re-run (idempotent)' end
  union all select 3,
    case when exists (
         select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public' and c.relname like 'orie\_%' and c.relkind in ('v', 'm')
         union all
         select 1 from pg_class s join pg_namespace sn on sn.oid = s.relnamespace
          where sn.nspname = 'public' and s.relname like 'orie\_%' and s.relkind = 'S'
            and not exists (
              select 1 from pg_depend d
              join pg_class owner_table on owner_table.oid = d.refobjid
              join pg_namespace owner_schema on owner_schema.oid = owner_table.relnamespace
              where d.classid = 'pg_class'::regclass and d.objid = s.oid
                and d.refclassid = 'pg_class'::regclass and d.deptype in ('a', 'i')
                and owner_schema.nspname = 'public' and owner_table.relname like 'orie\_%'
            )
       ) then 'STOP' else 'OK' end,
    'no foreign views or sequences use the orie_ prefix', 'ORIE-owned sequences are allowed; foreign or orphaned objects are not'
  union all select 4,
    case when exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                       where c.relname in ('production_publications', 'conferences') and t.tgname like 'orie\_%'
                         and not exists (select 1 from pg_proc p where p.oid = t.tgfoid and p.proname like 'orie\_%'))
         then 'STOP' else 'OK' end,
    'no foreign trigger uses an ORIE trigger name', 'production_publications / conferences'
  union all select 5, 'INFO', 'publication packages that ORIE will start checking',
    (select count(*) || ' package(s) in ready_for_approval / approved: approval or submission will need ORIE-RVP-001 VERIFIED references'
       from public.production_publications where status in ('ready_for_approval', 'approved'))
  union all select 6, 'INFO', 'thesis AI after the deploy',
    'drafts cite only references linked to ORIE VERIFIED records; until references are verified the AI gets none (it uses placeholders)'
  union all select 7,
    case when to_regclass('public.thesis_selection_cases') is not null
          and (select count(*) from information_schema.columns
                where table_schema = 'public' and table_name = 'thesis_selection_cases'
                  and column_name in ('proposed_titles','literature_gap','novelty_assessment','inclusion_criteria','exclusion_criteria','statistical_analysis_plan')) = 6
         then 'OK' else 'STOP' end,
    'Thesis Selection workflow schema is ready for ORIE handoff',
    'Apply core migration 011 and assessment-fields migration 017 before ORIE migration 018.'
)
select status, item, detail from checks order by ord;
