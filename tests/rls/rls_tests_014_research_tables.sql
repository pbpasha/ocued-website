-- RLS and workflow regression for migration 014: thesis research tables.
-- Uses the production project created for accepted request c1 by migration 003 tests.
select tests.superuser();
select tests.login(tests.id('a1'));

insert into public.production_research_tables(id,project_id,title,purpose,columns_data,rows_data,footnotes,source_note,aggregate_attested)
values ('00000000-0000-0000-0000-000000000901',
  (select id from public.production_projects where request_id=tests.id('c1')),
  'Baseline characteristics','Describe the study sample.',
  '[{"key":"c1","label":"Variable"},{"key":"c2","label":"Mean ± SD"}]'::jsonb,
  '[["Age (years)","45.2 ± 8.1"],["IOP (mmHg)","16.4 ± 2.5"]]'::jsonb,
  'SD = standard deviation.','Approved aggregate results from the analysis workspace.',true);

select tests.check('research tables: table number is assigned automatically',
  tests.val($q$select table_no::text from public.production_research_tables where id='00000000-0000-0000-0000-000000000901'$q$)='1');
select tests.check('research tables: submit for human review succeeds',
  tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000901','pending_review',null,false)$q$)='OK');
select tests.check('research tables: approval requires human attestation',
  tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000901','approved','Checked values, denominators, units and footnotes.',true)$q$)='OK'
  and tests.val($q$select status from public.production_research_tables where id='00000000-0000-0000-0000-000000000901'$q$)='approved');
select tests.check('research tables: editing content resets previous approval',
  tests.affected($q$update public.production_research_tables set title='Revised baseline characteristics' where id='00000000-0000-0000-0000-000000000901'$q$)=1
  and tests.val($q$select status from public.production_research_tables where id='00000000-0000-0000-0000-000000000901'$q$)='draft'
  and tests.val($q$select reviewed_at::text from public.production_research_tables where id='00000000-0000-0000-0000-000000000901'$q$) is null);
select tests.check('research tables: content edits create audit snapshots',
  tests.count($q$select 1 from public.ocued_audit_log where table_name='production_research_tables' and row_id='00000000-0000-0000-0000-000000000901' and action='research_table_updated'$q$)>=1);

insert into public.production_research_tables(id,project_id,title,columns_data,rows_data,aggregate_attested)
values ('00000000-0000-0000-0000-000000000902',
  (select id from public.production_projects where request_id=tests.id('c1')),
  'Unattested table','[{"key":"c1","label":"A"},{"key":"c2","label":"B"}]'::jsonb,
  '[["1","2"]]'::jsonb,false);
select tests.check('research tables: server refuses review submission without aggregate-only attestation',
  tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000902','pending_review',null,false)$q$)='22023');

select tests.anon();
select tests.check('research tables: anonymous users cannot read records',
  tests.count($q$select 1 from public.production_research_tables$q$)<=0);
select tests.login(tests.id('b1'));
select tests.check('research tables: students cannot read records',
  tests.count($q$select 1 from public.production_research_tables$q$)=0);
select tests.check('research tables: students cannot insert or approve tables',
  tests.try($q$insert into public.production_research_tables(id,project_id,title,columns_data,rows_data)
    values ('00000000-0000-0000-0000-000000000999',(select id from public.production_projects limit 1),'Student attempt',
      '[{"key":"a","label":"A"},{"key":"b","label":"B"}]'::jsonb,'[["1","2"]]'::jsonb)$q$)<>'OK'
  and tests.try($q$select public.prod_research_table_set_status('00000000-0000-0000-0000-000000000901','approved','Forged approval attempt',true)$q$)<>'OK');

select tests.superuser();
select tests.check('research tables: RLS enabled and direct status edits/deletes denied',
  (select relrowsecurity from pg_class where oid='public.production_research_tables'::regclass)
  and not has_table_privilege('anon','public.production_research_tables','SELECT')
  and not has_table_privilege('authenticated','public.production_research_tables','DELETE')
  and not has_column_privilege('authenticated','public.production_research_tables','status','UPDATE'));
