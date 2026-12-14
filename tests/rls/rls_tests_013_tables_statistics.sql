-- RLS and workflow regression for migration 013: Tables & Statistics.
select tests.superuser();
-- Create an isolated production project using the seeded request c3.
select tests.superuser();
insert into public.production_projects(id,request_id,title)
values ('00000000-0000-0000-0000-000000000102','00000000-0000-0000-0000-0000000000c3','Tables and Statistics test project')
on conflict (id) do nothing;
select tests.login(tests.id('a1'));

insert into public.production_research_tables(id,project_id,title,purpose,columns_data,rows_data,footnotes,source_note)
values ('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-000000000102',
  'Baseline characteristics','Describe the study sample.',
  '[{"key":"c1","label":"Variable"},{"key":"c2","label":"Mean ± SD"}]'::jsonb,
  '[["Age (years)","45.2 ± 8.1"],["IOP (mmHg)","16.4 ± 2.5"]]'::jsonb,
  'SD = standard deviation.','De-identified aggregate study dataset.');

select tests.check('tables: database assigns table number',
  tests.val($q$select table_no::text from public.production_research_tables where id='00000000-0000-0000-0000-000000000401'$q$)='1');
select tests.check('tables: human review submission succeeds for a complete table',
  tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000401','pending_review',null,false)$q$)='OK');
select tests.check('tables: approval requires human attestation and records reviewer',
  tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000401','approved','Checked all values, units and table footnotes.',true)$q$)='OK'
  and tests.val($q$select status from public.production_research_tables where id='00000000-0000-0000-0000-000000000401'$q$)='approved');
select tests.check('tables: editing approved content resets approval',
  tests.affected($q$update public.production_research_tables set title='Baseline study characteristics' where id='00000000-0000-0000-0000-000000000401'$q$)=1
  and tests.val($q$select status from public.production_research_tables where id='00000000-0000-0000-0000-000000000401'$q$)='draft'
  and tests.val($q$select reviewed_at::text from public.production_research_tables where id='00000000-0000-0000-0000-000000000401'$q$) is null);
select tests.check('tables: edits create audit snapshots',
  tests.count($q$select 1 from public.ocued_audit_log where table_name='production_research_tables' and row_id='00000000-0000-0000-0000-000000000401' and action='research_table_updated'$q$)>=1);

insert into public.production_statistical_analyses(id,project_id,title,objective,test_name,variables,
  data_source_notes,method_notes,test_statistic,degrees_freedom,p_value,result_summary,interpretation,assumptions,limitations)
values ('00000000-0000-0000-0000-000000000402','00000000-0000-0000-0000-000000000102',
  'Goldmann versus NCT IOP','Compare paired IOP measurements.','paired_t_test',
  '[{"name":"Goldmann IOP"},{"name":"NCT IOP"}]'::jsonb,
  '200 eye-level paired observations; de-identified dataset.',
  'Paired t-test after assessment of difference distribution.','t = 2.14','199',0.034,
  'Mean paired difference was 0.8 mmHg (p = 0.034).',
  'The mean paired difference was statistically significant at the 5% level.',
  'Normality of paired differences assessed.','Single-centre study; interpret generalisability cautiously.');

select tests.check('statistics: database assigns analysis number',
  tests.val($q$select analysis_no::text from public.production_statistical_analyses where id='00000000-0000-0000-0000-000000000402'$q$)='1');
select tests.check('statistics: p-value is stored within valid bounds',
  tests.val($q$select p_value::text from public.production_statistical_analyses where id='00000000-0000-0000-0000-000000000402'$q$)='0.034');
select tests.check('statistics: human review and approval succeed',
  tests.try($q$select public.prod_stat_analysis_set_status('00000000-0000-0000-0000-000000000402','pending_review',null,false)$q$)='OK'
  and tests.try($q$select public.prod_stat_analysis_set_status('00000000-0000-0000-0000-000000000402','approved','Verified test choice, assumptions, calculation and interpretation.',true)$q$)='OK'
  and tests.val($q$select status from public.production_statistical_analyses where id='00000000-0000-0000-0000-000000000402'$q$)='approved');
select tests.check('statistics: editing results resets approval',
  tests.affected($q$update public.production_statistical_analyses set result_summary='Revised mean paired difference was 0.7 mmHg.' where id='00000000-0000-0000-0000-000000000402'$q$)=1
  and tests.val($q$select status from public.production_statistical_analyses where id='00000000-0000-0000-0000-000000000402'$q$)='draft');
select tests.check('statistics: edits create audit snapshots',
  tests.count($q$select 1 from public.ocued_audit_log where table_name='production_statistical_analyses' and row_id='00000000-0000-0000-0000-000000000402' and action='statistical_analysis_updated'$q$)>=1);

select tests.anon();
select tests.check('tables: anonymous users cannot read research tables',
  tests.count($q$select 1 from public.production_research_tables$q$)=0);
select tests.check('statistics: anonymous users cannot read analyses',
  tests.count($q$select 1 from public.production_statistical_analyses$q$)=0);

select tests.login(tests.id('b1'));
select tests.check('tables: students cannot read admin research tables',
  tests.count($q$select 1 from public.production_research_tables$q$)=0);
select tests.check('statistics: students cannot read admin analyses',
  tests.count($q$select 1 from public.production_statistical_analyses$q$)=0);
select tests.check('tables: students cannot insert research tables',
  tests.try($q$insert into public.production_research_tables(id,project_id,title,columns_data,rows_data)
    values ('00000000-0000-0000-0000-000000000499','00000000-0000-0000-0000-000000000102','Student attempt',
      '[{"key":"a","label":"A"},{"key":"b","label":"B"}]'::jsonb,'[["1","2"]]'::jsonb)$q$)<>'OK');
select tests.check('statistics: students cannot insert analysis records',
  tests.try($q$insert into public.production_statistical_analyses(id,project_id,title,objective,test_name,data_source_notes,method_notes,result_summary,interpretation)
    values ('00000000-0000-0000-0000-000000000498','00000000-0000-0000-0000-000000000102','Student attempt','Objective','descriptive','Source notes','Method notes','Results','Interpretation')$q$)<>'OK');
select tests.check('statistics: students cannot approve analysis records',
  tests.try($q$select public.prod_stat_analysis_set_status('00000000-0000-0000-0000-000000000402','approved','Forged student approval attempt',true)$q$)<>'OK');

select tests.superuser();
select tests.check('tables and statistics: RLS enabled on both tables',
  (select relrowsecurity from pg_class where oid='public.production_research_tables'::regclass)
  and (select relrowsecurity from pg_class where oid='public.production_statistical_analyses'::regclass));
select tests.check('tables and statistics: no anonymous access, direct status edits or deletes',
  not has_table_privilege('anon','public.production_research_tables','SELECT')
  and not has_table_privilege('anon','public.production_statistical_analyses','SELECT')
  and not has_table_privilege('authenticated','public.production_research_tables','DELETE')
  and not has_table_privilege('authenticated','public.production_statistical_analyses','DELETE')
  and not has_column_privilege('authenticated','public.production_research_tables','status','UPDATE')
  and not has_column_privilege('authenticated','public.production_statistical_analyses','status','UPDATE'));
