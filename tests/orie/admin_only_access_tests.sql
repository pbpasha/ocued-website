-- Admin-only Thesis Workbench / University Guidelines access regression.
-- Run after migrations 009-016 on a disposable or staging Supabase database.
-- Uses transaction-scoped probe rows and rolls them all back.
begin;

do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.university_guidelines'::regclass) then
    raise exception 'FAIL: university_guidelines RLS is off';
  end if;
  if not (select relrowsecurity from pg_class where oid='storage.objects'::regclass) then
    raise exception 'FAIL: storage.objects RLS is off';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='university_guidelines'
      and roles @> array['authenticated']::name[] and cmd='SELECT'
      and coalesce(qual,'') !~* 'is_ocued_admin'
  ) then raise exception 'FAIL: non-admin guideline SELECT policy remains'; end if;
  if exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects'
      and policyname='students read published guideline documents'
  ) then raise exception 'FAIL: student guideline Storage policy remains'; end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='university_guidelines'
      and policyname='admins manage university guidelines'
  ) then raise exception 'FAIL: admin guideline policy missing'; end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects'
      and policyname='admins manage guideline documents'
  ) then raise exception 'FAIL: admin guideline Storage policy missing'; end if;
end;
$$;

create temp table admin_probe(user_id uuid);
insert into pg_temp.admin_probe select user_id from public.admin_users order by user_id limit 1;
do $$
begin
  if not exists(select 1 from pg_temp.admin_probe) then
    raise exception 'FAIL: test requires at least one administrator';
  end if;
end;
$$;

create temp table guideline_row_probe(id uuid);
with g as (
  insert into public.university_guidelines
    (university_name,specialty,title,version_label,status,created_by)
  select 'OcuEd Access Regression','Ophthalmology','__ACCESS_REGRESSION__','test','published',user_id
  from pg_temp.admin_probe
  returning id
)
insert into pg_temp.guideline_row_probe select id from g;

create temp table storage_row_probe(id uuid);
with o as (
  insert into storage.objects(bucket_id,name,owner,owner_id,metadata)
  select 'university-guidelines','__ACCESS_REGRESSION__/guideline.pdf',user_id,user_id::text,'{}'::jsonb
  from pg_temp.admin_probe
  returning id
)
insert into pg_temp.storage_row_probe select id from o;

create temp table guideline_guard_probe(selected_guideline_id uuid);
create trigger guideline_guard_probe_trigger
before insert or update of selected_guideline_id on pg_temp.guideline_guard_probe
for each row execute function public.guard_student_guideline_selection();

grant select on pg_temp.admin_probe, pg_temp.guideline_row_probe, pg_temp.storage_row_probe to authenticated;
grant select,insert,update on pg_temp.guideline_guard_probe to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub',(select user_id::text from pg_temp.admin_probe),true);

do $$
begin
  if (select count(*) from public.university_guidelines g join pg_temp.guideline_row_probe t on t.id=g.id) <> 1 then
    raise exception 'FAIL: administrator cannot read internal guideline';
  end if;
  if (select count(*) from storage.objects o join pg_temp.storage_row_probe t on t.id=o.id) <> 1 then
    raise exception 'FAIL: administrator cannot read internal guideline document';
  end if;
end;
$$;

insert into pg_temp.guideline_guard_probe values ((select id from pg_temp.guideline_row_probe));
insert into pg_temp.guideline_guard_probe values (null);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);

do $$
begin
  if (select count(*) from public.university_guidelines g join pg_temp.guideline_row_probe t on t.id=g.id) <> 0 then
    raise exception 'FAIL: non-admin can read internal guideline';
  end if;
  if (select count(*) from storage.objects o join pg_temp.storage_row_probe t on t.id=o.id) <> 0 then
    raise exception 'FAIL: non-admin can read internal guideline document';
  end if;
  begin
    insert into pg_temp.guideline_guard_probe values ((select id from pg_temp.guideline_row_probe));
    raise exception 'FAIL: non-admin guideline assignment was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    update pg_temp.guideline_guard_probe
       set selected_guideline_id=(select id from pg_temp.guideline_row_probe)
     where selected_guideline_id is null;
    raise exception 'FAIL: non-admin guideline change was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
select 'PASS: guideline rows, Storage objects and guideline assignment are admin-only' as result;
rollback;
