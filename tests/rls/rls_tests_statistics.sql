-- RLS and workflow regression for migration 013: Tables & Statistics.
select tests.superuser();
insert into public.production_projects(id,request_id,title)
values ('00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-0000000000c3','Statistics test project')
on conflict (id) do nothing;

select tests.login(tests.id('a1'));
insert into public.production_datasets(id,project_id,display_name,storage_path,sha256,file_size,row_count,column_count,deidentified_attested)
values ('00000000-0000-0000-0000-000000000401','00000000-0000-0000-0000-000000000103','De-identified master chart',
 '00000000-0000-0000-0000-000000000103/00000000-0000-0000-0000-000000000401/00000000-0000-0000-0000-000000000501.csv',
 repeat('a',64),1000,10,2,true);

insert into public.production_dataset_variables(id,dataset_id,variable_name,display_label,data_type,role,unit,missing_count,unique_count,observed_min,observed_max,validation_status)
values
 ('00000000-0000-0000-0000-000000000601','00000000-0000-0000-0000-000000000401','age','Age','numeric','covariate','years',0,8,18,80,'reviewed'),
 ('00000000-0000-0000-0000-000000000602','00000000-0000-0000-0000-000000000401','group','Study group','categorical','exposure','',0,2,null,null,'reviewed');

select tests.check('statistics: private dataset bucket is configured with size and MIME restrictions',
  tests.val($q$select "public"::text from storage.buckets where id='ocued-thesis-datasets'$q$)='false'
  and tests.val($q$select file_size_limit::text from storage.buckets where id='ocued-thesis-datasets'$q$)='20971520'
  and tests.val($q$select array_length(allowed_mime_types,1)::text from storage.buckets where id='ocued-thesis-datasets'$q$)='3');
insert into storage.objects(bucket_id,name)
values ('ocued-thesis-datasets','00000000-0000-0000-0000-000000000103/00000000-0000-0000-0000-000000000401/00000000-0000-0000-0000-000000000501.csv');
select tests.check('statistics: administrator can read private dataset object metadata',
  tests.count($q$select 1 from storage.objects where bucket_id='ocued-thesis-datasets'$q$)=1);

select tests.check('statistics: dataset metadata stores file hash and row/column counts, not raw observations',
  tests.val($q$select sha256 from public.production_datasets where id='00000000-0000-0000-0000-000000000401'$q$)=repeat('a',64)
  and tests.val($q$select row_count::text || ':' || column_count::text from public.production_datasets where id='00000000-0000-0000-0000-000000000401'$q$)='10:2'
  and not exists(select 1 from information_schema.columns where table_schema='public' and table_name='production_datasets' and column_name in ('raw_data','csv_text','observations')));
select tests.check('statistics: data dictionary stores variable metadata and aggregate quality counts',
  tests.count($q$select 1 from public.production_dataset_variables where dataset_id='00000000-0000-0000-0000-000000000401'$q$)=2);
select tests.check('statistics: dataset validation requires every variable to be reviewed',
  tests.try($q$select public.prod_dataset_set_status('00000000-0000-0000-0000-000000000401','validated')$q$)='OK');

insert into public.production_statistics_runs(id,project_id,dataset_id,run_type,title,variables,parameters,results,warnings,assumptions,dataset_sha256)
values ('00000000-0000-0000-0000-000000000701','00000000-0000-0000-0000-000000000103',
 '00000000-0000-0000-0000-000000000401','descriptive_numeric','Age descriptive statistics',
 '["age"]'::jsonb,'{"complete_case":true}'::jsonb,
 '{"n":10,"missing":0,"mean":42.5,"sd":12.4,"median":41,"min":18,"max":80}'::jsonb,
 '[]'::jsonb,'["Independent observations","No raw rows persisted"]'::jsonb,repeat('a',64));

select tests.check('statistics: aggregate run is linked to exact validated dataset hash',
  tests.val($q$select dataset_sha256 from public.production_statistics_runs where id='00000000-0000-0000-0000-000000000701'$q$)=repeat('a',64));

insert into public.production_statistics_runs(id,project_id,dataset_id,run_type,title,variables,parameters,results,warnings,assumptions,dataset_sha256)
values
 ('00000000-0000-0000-0000-000000000703','00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000401',
  'mann_whitney_u','Mann–Whitney U test','["age","group"]'::jsonb,'{}'::jsonb,'{"u":12,"p_value":0.04}'::jsonb,'[]'::jsonb,'["Independent groups","Normal approximation"]'::jsonb,repeat('a',64)),
 ('00000000-0000-0000-0000-000000000704','00000000-0000-0000-0000-000000000103','00000000-0000-0000-0000-000000000401',
  'wilcoxon_signed_rank','Wilcoxon signed-rank test','["before","after"]'::jsonb,'{}'::jsonb,'{"w":8,"p_value":0.03}'::jsonb,'[]'::jsonb,'["Paired observations","Normal approximation"]'::jsonb,repeat('a',64));
select tests.check('statistics: non-parametric tests are accepted as distinct analysis types',
  tests.count($q$select 1 from public.production_statistics_runs where run_type in ('mann_whitney_u','wilcoxon_signed_rank') and review_status='draft'$q$)=2);
-- Regression fixture: one aggregate draft represents 200 eye-level pairs across 100 participants.
insert into public.production_statistics_runs(id,project_id,dataset_id,run_type,title,variables,parameters,results,warnings,assumptions,dataset_sha256)
values ('00000000-0000-0000-0000-000000000705','00000000-0000-0000-0000-000000000103',
 '00000000-0000-0000-0000-000000000401','bland_altman','Bland–Altman agreement analysis',
 '["method_a","method_b","study_code"]'::jsonb,'{"cluster_key":"study_code"}'::jsonb,
 '{"n_pairs":200,"n_clusters":100,"agreement_method":"repeated_measures_random_intercept_mom"}'::jsonb,
 '[]'::jsonb,'["Paired eye-level observations","Patient-clustered repeated-measures limits"]'::jsonb,repeat('a',64));
select tests.check('statistics: Bland–Altman agreement outputs can be persisted for a validated dataset',
  tests.count($q$select 1 from public.production_statistics_runs where id='00000000-0000-0000-0000-000000000705' and run_type='bland_altman' and review_status='draft'$q$)=1);

select tests.check('statistics: human review submission and approval require attestation',
  tests.try($q$select public.prod_statistics_review('00000000-0000-0000-0000-000000000701','pending_review',null,false)$q$)='OK'
  and tests.try($q$select public.prod_statistics_review('00000000-0000-0000-0000-000000000701','approved','Reviewed dataset hash, assumptions, exclusions and aggregate output.',true)$q$)='OK'
  and tests.val($q$select review_status from public.production_statistics_runs where id='00000000-0000-0000-0000-000000000701'$q$)='approved');
select tests.check('statistics: analysis rows cannot be edited or deleted',
  tests.affected($q$update public.production_statistics_runs set title='Tampered' where id='00000000-0000-0000-0000-000000000701'$q$)=-1
  and tests.affected($q$delete from public.production_statistics_runs where id='00000000-0000-0000-0000-000000000701'$q$)=-1);
select tests.check('statistics: dictionary edits invalidate previous dataset validation',
  tests.affected($q$update public.production_dataset_variables set display_label='Age in years' where id='00000000-0000-0000-0000-000000000601'$q$)=1
  and tests.val($q$select status from public.production_datasets where id='00000000-0000-0000-0000-000000000401'$q$)='uploaded');

insert into public.production_statistics_runs(id,project_id,dataset_id,run_type,title,variables,parameters,results,warnings,assumptions)
values ('00000000-0000-0000-0000-000000000702','00000000-0000-0000-0000-000000000103',null,
 'sample_size_proportion','Single proportion sample size','[]'::jsonb,
 '{"p":0.5,"precision":0.05,"confidence":0.95}'::jsonb,
 '{"required_n":385,"adjusted_n":385}'::jsonb,'[]'::jsonb,
 '["Inputs were supplied by the administrator; no assumptions were silently inserted"]'::jsonb);
select tests.check('statistics: sample-size calculations do not require or attach a patient dataset',
  tests.val($q$select dataset_id::text from public.production_statistics_runs where id='00000000-0000-0000-0000-000000000702'$q$) is null);

select tests.anon();
select tests.check('statistics: anonymous users cannot read or upload private dataset objects',
  tests.count($q$select 1 from storage.objects where bucket_id='ocued-thesis-datasets'$q$)=0
  and tests.try($q$insert into storage.objects(bucket_id,name) values ('ocued-thesis-datasets','anon.csv')$q$)<>'OK');
select tests.check('statistics: anonymous users cannot read datasets',
  tests.count($q$select 1 from public.production_datasets$q$)<=0);
select tests.check('statistics: anonymous users cannot read dictionary or outputs',
  tests.count($q$select 1 from public.production_dataset_variables$q$)<=0
  and tests.count($q$select 1 from public.production_statistics_runs$q$)<=0);

select tests.login(tests.id('b1'));
select tests.check('statistics: students cannot read or upload private dataset objects',
  tests.count($q$select 1 from storage.objects where bucket_id='ocued-thesis-datasets'$q$)=0
  and tests.try($q$insert into storage.objects(bucket_id,name) values ('ocued-thesis-datasets','student.csv')$q$)<>'OK');
select tests.check('statistics: students cannot read datasets',
  tests.count($q$select 1 from public.production_datasets$q$)=0);
select tests.check('statistics: students cannot read data dictionaries or results',
  tests.count($q$select 1 from public.production_dataset_variables$q$)=0
  and tests.count($q$select 1 from public.production_statistics_runs$q$)=0);
select tests.check('statistics: students cannot upload dataset metadata',
  tests.try($q$insert into public.production_datasets(project_id,display_name,storage_path,sha256,file_size,row_count,column_count,deidentified_attested)
    values ('00000000-0000-0000-0000-000000000103','Student dataset','00000000-0000-0000-0000-000000000103/00000000-0000-0000-0000-000000000801/00000000-0000-0000-0000-000000000802.csv',repeat('b',64),100,1,1,true)$q$)<>'OK');
select tests.check('statistics: students cannot approve statistical outputs',
  tests.try($q$select public.prod_statistics_review('00000000-0000-0000-0000-000000000701','approved','Forged approval attempt',true)$q$)<>'OK');

select tests.superuser();
select tests.check('statistics: RLS enabled on all three module tables',
  (select relrowsecurity from pg_class where oid='public.production_datasets'::regclass)
  and (select relrowsecurity from pg_class where oid='public.production_dataset_variables'::regclass)
  and (select relrowsecurity from pg_class where oid='public.production_statistics_runs'::regclass));
select tests.check('statistics: no anonymous access, raw file metadata updates or output mutation privileges',
  not has_table_privilege('anon','public.production_datasets','SELECT')
  and not has_table_privilege('authenticated','public.production_statistics_runs','UPDATE')
  and not has_table_privilege('authenticated','public.production_statistics_runs','DELETE')
  and not has_column_privilege('authenticated','public.production_datasets','status','UPDATE')
  and not has_column_privilege('authenticated','public.production_statistics_runs','review_status','UPDATE'));
