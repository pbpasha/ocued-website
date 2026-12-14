-- Admin-only production dataset registry and Storage access regression.
-- Requires migrations 001-017 and at least one administrator in public.admin_users.
-- Creates temporary real FK-linked rows and rolls everything back.
begin;

create temp table admin_probe(user_id uuid);
insert into pg_temp.admin_probe select user_id from public.admin_users order by user_id limit 1;
do $$
begin
  if not exists(select 1 from pg_temp.admin_probe) then
    raise exception 'FAIL: test requires at least one administrator';
  end if;
  if not (select relrowsecurity from pg_class where oid='public.production_datasets'::regclass) then
    raise exception 'FAIL: production_datasets RLS is off';
  end if;
  if not exists (
    select 1 from pg_policies where schemaname='public' and tablename='production_datasets'
      and policyname='admins manage production datasets'
  ) then raise exception 'FAIL: production dataset admin policy missing'; end if;
  if not exists (
    select 1 from storage.buckets where id='production-data' and public=false
  ) then raise exception 'FAIL: production-data bucket is not private'; end if;
  if not exists (
    select 1 from pg_policies where schemaname='storage' and tablename='objects'
      and policyname='admins manage production dataset files'
  ) then raise exception 'FAIL: production dataset Storage admin policy missing'; end if;
end;
$$;

create temp table dataset_probe(id uuid, project_id uuid, storage_path text);

with req as (
  insert into public.thesis_requests(student_id,service_type,thesis_topic,status)
  select user_id,'Full thesis support','__DATASET_ACCESS_TEST__','accepted'
  from pg_temp.admin_probe returning id,student_id
), project as (
  insert into public.production_projects(request_id,title,specialty,status,created_by)
  select id,'__DATASET_ACCESS_TEST__','Ophthalmology','active',student_id from req
  returning id
), dataset as (
  insert into public.production_datasets
    (project_id,original_file_name,storage_path,mime_type,file_size,sha256,description,row_count,column_count,data_dictionary,validation_report,status,created_by)
  select id,'access-test.csv',id::text||'/__ACCESS_TEST__/access-test.csv','text/csv',128,repeat('a',64),
    'transactional RLS probe',2,1,'[]'::jsonb,'{}'::jsonb,'structurally_checked',
    (select user_id from pg_temp.admin_probe)
  from project returning id,project_id,storage_path
)
insert into pg_temp.dataset_probe select id,project_id,storage_path from dataset;

insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
select 'production-data',storage_path,user_id,user_id::text,'{}'::jsonb
from pg_temp.dataset_probe cross join pg_temp.admin_probe;

grant select on pg_temp.admin_probe, pg_temp.dataset_probe to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub',(select user_id::text from pg_temp.admin_probe),true);

do $$
begin
  if (select count(*) from public.production_datasets d join pg_temp.dataset_probe p on p.id=d.id) <> 1 then
    raise exception 'FAIL: administrator cannot read production dataset metadata';
  end if;
  if (select count(*) from storage.objects o join pg_temp.dataset_probe p on p.storage_path=o.name where o.bucket_id='production-data') <> 1 then
    raise exception 'FAIL: administrator cannot read production dataset object';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);

do $$
begin
  if (select count(*) from public.production_datasets d join pg_temp.dataset_probe p on p.id=d.id) <> 0 then
    raise exception 'FAIL: non-admin can read production dataset metadata';
  end if;
  if (select count(*) from storage.objects o join pg_temp.dataset_probe p on p.storage_path=o.name where o.bucket_id='production-data') <> 0 then
    raise exception 'FAIL: non-admin can read production dataset object';
  end if;
  begin
    insert into public.production_datasets
      (project_id,original_file_name,storage_path,mime_type,file_size,sha256,row_count,column_count,created_by)
    select project_id,'student.csv',project_id::text||'/student.csv','text/csv',128,repeat('b',64),1,1,
      '00000000-0000-4000-8000-000000000001'::uuid
    from pg_temp.dataset_probe;
    raise exception 'FAIL: non-admin dataset insert was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
    values ('production-data','__STUDENT_WRITE_TEST__/x.csv','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','{}'::jsonb);
    raise exception 'FAIL: non-admin dataset upload was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
select 'PASS: production dataset metadata and files are admin-only' as result;
rollback;
