-- OcuEd migration 013: admin-only Thesis Production Tables & Statistics
-- -----------------------------------------------------------------------
-- Stores private de-identified CSV masters, a metadata-only data dictionary,
-- aggregate statistical outputs and human review decisions. Raw observations
-- are never copied into public database tables.

begin;

do $$
begin
  if to_regclass('public.production_projects') is null
     or to_regprocedure('public.is_ocued_admin()') is null
     or to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)') is null then
    raise exception 'OcuEd 013: apply core thesis production and audit migrations first';
  end if;
end $$;

create table if not exists public.production_datasets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  display_name text not null check (char_length(display_name) between 3 and 200),
  storage_path text not null unique check (storage_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.csv$'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  file_size bigint not null check (file_size between 1 and 20971520),
  row_count int not null check (row_count between 1 and 100000),
  column_count int not null check (column_count between 1 and 250),
  deidentified_attested boolean not null check (deidentified_attested),
  status text not null default 'uploaded' check (status in ('uploaded','validated','archived')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists production_datasets_project_idx
  on public.production_datasets(project_id,created_at desc);

create table if not exists public.production_dataset_variables (
  id uuid primary key default gen_random_uuid(),
  dataset_id uuid not null references public.production_datasets(id) on delete restrict,
  variable_name text not null check (char_length(variable_name) between 1 and 200),
  display_label text not null check (char_length(display_label) between 1 and 200),
  data_type text not null check (data_type in ('numeric','categorical','date','text','identifier','boolean')),
  role text not null default 'covariate' check (role in ('outcome','exposure','covariate','identifier','ignore')),
  unit text not null default '' check (char_length(unit) <= 100),
  expected_min numeric,
  expected_max numeric,
  observed_min numeric,
  observed_max numeric,
  missing_count int not null default 0 check (missing_count >= 0),
  out_of_range_count int not null default 0 check (out_of_range_count >= 0),
  invalid_count int not null default 0 check (invalid_count >= 0),
  unique_count int not null default 0 check (unique_count >= 0),
  validation_status text not null default 'needs_review' check (validation_status in ('needs_review','reviewed','excluded')),
  validation_notes text not null default '' check (char_length(validation_notes) <= 2000),
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(dataset_id,variable_name),
  check (expected_min is null or expected_max is null or expected_min <= expected_max),
  check (observed_min is null or observed_max is null or observed_min <= observed_max)
);
create index if not exists production_dataset_variables_dataset_idx
  on public.production_dataset_variables(dataset_id,variable_name);

create table if not exists public.production_statistics_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  dataset_id uuid references public.production_datasets(id) on delete restrict,
  run_type text not null check (run_type in (
    'descriptive_numeric','frequency','welch_t','paired_t','pearson_correlation','chi_square','fisher_exact','mann_whitney_u','wilcoxon_signed_rank',
    'sample_size_proportion','sample_size_mean','sample_size_two_proportions','sample_size_two_means',
    'sample_size_paired_mean','sample_size_correlation')),
  title text not null check (char_length(title) between 3 and 300),
  variables jsonb not null default '[]'::jsonb check (jsonb_typeof(variables)='array' and pg_column_size(variables)<=12000),
  parameters jsonb not null default '{}'::jsonb check (jsonb_typeof(parameters)='object' and pg_column_size(parameters)<=20000),
  results jsonb not null check (jsonb_typeof(results)='object' and pg_column_size(results)<=100000),
  warnings jsonb not null default '[]'::jsonb check (jsonb_typeof(warnings)='array' and pg_column_size(warnings)<=20000),
  assumptions jsonb not null default '[]'::jsonb check (jsonb_typeof(assumptions)='array' and pg_column_size(assumptions)<=20000),
  dataset_sha256 text check (dataset_sha256 is null or dataset_sha256 ~ '^[0-9a-f]{64}$'),
  review_status text not null default 'draft' check (review_status in ('draft','pending_review','approved','changes_requested','rejected')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text check (review_notes is null or char_length(review_notes)<=5000),
  check ((run_type like 'sample_size_%' and dataset_id is null)
      or (run_type not like 'sample_size_%' and dataset_id is not null))
);
create index if not exists production_statistics_runs_project_idx
  on public.production_statistics_runs(project_id,created_at desc);

create or replace function public.prod_dataset_prepare()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  new.created_by := auth.uid();
  new.status := 'uploaded';
  new.archived_at := null;
  return new;
end $$;
revoke all on function public.prod_dataset_prepare() from public,anon,authenticated;
drop trigger if exists production_dataset_prepare on public.production_datasets;
create trigger production_dataset_prepare before insert on public.production_datasets
  for each row execute function public.prod_dataset_prepare();

create or replace function public.prod_dataset_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id,new.storage_path,new.sha256,new.file_size,new.row_count,new.column_count,
      new.deidentified_attested,new.created_by,new.created_at)
     is distinct from
     (old.project_id,old.storage_path,old.sha256,old.file_size,old.row_count,old.column_count,
      old.deidentified_attested,old.created_by,old.created_at) then
    raise exception 'Dataset file identity and provenance are immutable; upload a new dataset version' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.prod_dataset_guard() from public,anon,authenticated;
drop trigger if exists production_dataset_guard on public.production_datasets;
create trigger production_dataset_guard before update on public.production_datasets
  for each row execute function public.prod_dataset_guard();

create or replace function public.prod_dataset_touch()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function public.prod_dataset_touch() from public,anon,authenticated;
drop trigger if exists production_dataset_touch on public.production_datasets;
create trigger production_dataset_touch before update on public.production_datasets
  for each row execute function public.prod_dataset_touch();

create or replace function public.prod_dataset_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.ocued_audit_write('production_datasets',new.id,'dataset_status_updated',to_jsonb(old),to_jsonb(new));
  return new;
end $$;
revoke all on function public.prod_dataset_audit() from public,anon,authenticated;
drop trigger if exists production_dataset_audit on public.production_datasets;
create trigger production_dataset_audit after update on public.production_datasets
  for each row execute function public.prod_dataset_audit();

create or replace function public.prod_dataset_variable_prepare()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  new.created_by := auth.uid(); new.updated_by := auth.uid();
  update public.production_datasets set status='uploaded',archived_at=null where id=new.dataset_id and status='validated';
  return new;
end $$;
revoke all on function public.prod_dataset_variable_prepare() from public,anon,authenticated;
drop trigger if exists production_dataset_variable_prepare on public.production_dataset_variables;
create trigger production_dataset_variable_prepare before insert on public.production_dataset_variables
  for each row execute function public.prod_dataset_variable_prepare();

create or replace function public.prod_dataset_variable_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  if (new.dataset_id,new.variable_name,new.created_by,new.created_at)
     is distinct from (old.dataset_id,old.variable_name,old.created_by,old.created_at) then
    raise exception 'Dataset and source variable names are immutable' using errcode='42501';
  end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  update public.production_datasets set status='uploaded',archived_at=null where id=new.dataset_id and status='validated';
  return new;
end $$;
revoke all on function public.prod_dataset_variable_guard() from public,anon,authenticated;
drop trigger if exists production_dataset_variable_guard on public.production_dataset_variables;
create trigger production_dataset_variable_guard before update on public.production_dataset_variables
  for each row execute function public.prod_dataset_variable_guard();

create or replace function public.prod_dataset_variable_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.ocued_audit_write('production_dataset_variables',new.id,'dataset_variable_updated',to_jsonb(old),to_jsonb(new));
  return new;
end $$;
revoke all on function public.prod_dataset_variable_audit() from public,anon,authenticated;
drop trigger if exists production_dataset_variable_audit on public.production_dataset_variables;
create trigger production_dataset_variable_audit after update on public.production_dataset_variables
  for each row execute function public.prod_dataset_variable_audit();

create or replace function public.prod_dataset_set_status(p_id uuid,p_status text)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.production_datasets%rowtype; v_count int; v_pending int;
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  select * into v from public.production_datasets where id=p_id for update;
  if not found then raise exception 'Dataset not found' using errcode='P0002'; end if;
  if p_status='validated' then
    if v.status<>'uploaded' then raise exception 'Only an uploaded dataset can be validated' using errcode='22023'; end if;
    select count(*),count(*) filter(where validation_status='needs_review')
      into v_count,v_pending from public.production_dataset_variables where dataset_id=p_id;
    if v_count<>v.column_count or v_pending>0 then
      raise exception 'Review every data-dictionary variable before validation (% of % reviewed)',v_count-v_pending,v.column_count using errcode='22023';
    end if;
    update public.production_datasets set status='validated' where id=p_id;
  elsif p_status='archived' then
    update public.production_datasets set status='archived',archived_at=now() where id=p_id;
  else raise exception 'Unknown dataset status' using errcode='22023';
  end if;
  perform public.ocued_audit_write('production_datasets',p_id,'dataset_'||p_status,null,
    jsonb_build_object('project_id',v.project_id,'sha256',v.sha256,'rows',v.row_count,'columns',v.column_count));
  return p_status;
end $$;

create or replace function public.prod_statistics_run_prepare()
returns trigger language plpgsql set search_path = '' as $$
declare v public.production_datasets%rowtype;
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  if new.dataset_id is not null then
    select * into v from public.production_datasets where id=new.dataset_id;
    if not found or v.project_id<>new.project_id or v.status<>'validated' then
      raise exception 'Select a validated dataset from this production project' using errcode='22023';
    end if;
    if new.dataset_sha256 is distinct from v.sha256 then
      raise exception 'Analysis dataset hash does not match the validated source file' using errcode='22023';
    end if;
  elsif new.run_type not like 'sample_size_%' then
    raise exception 'This analysis requires a validated dataset' using errcode='22023';
  end if;
  new.created_by := auth.uid(); new.review_status := 'draft';
  new.reviewed_by := null; new.reviewed_at := null; new.review_notes := null;
  return new;
end $$;
revoke all on function public.prod_statistics_run_prepare() from public,anon,authenticated;
drop trigger if exists production_statistics_run_prepare on public.production_statistics_runs;
create trigger production_statistics_run_prepare before insert on public.production_statistics_runs
  for each row execute function public.prod_statistics_run_prepare();

create or replace function public.prod_statistics_review(p_id uuid,p_status text,p_notes text default null,p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.production_statistics_runs%rowtype; n text:=nullif(left(trim(coalesce(p_notes,'')),5000),'');
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  select * into v from public.production_statistics_runs where id=p_id for update;
  if not found then raise exception 'Statistics run not found' using errcode='P0002'; end if;
  if p_status='pending_review' then
    if v.review_status not in ('draft','changes_requested') then raise exception 'Run cannot be submitted from this status' using errcode='22023'; end if;
    update public.production_statistics_runs set review_status='pending_review' where id=p_id;
  elsif p_status='approved' then
    if v.review_status<>'pending_review' or not coalesce(p_attest,false) or n is null or char_length(n)<10 then
      raise exception 'Approval requires a pending run, human attestation and review notes' using errcode='22023';
    end if;
    update public.production_statistics_runs set review_status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n where id=p_id;
  elsif p_status in ('changes_requested','rejected') then
    if v.review_status<>'pending_review' or n is null or char_length(n)<10 then
      raise exception 'Record review notes before requesting changes or rejecting' using errcode='22023';
    end if;
    update public.production_statistics_runs set review_status=p_status,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n where id=p_id;
  else raise exception 'Unknown statistics review status' using errcode='22023';
  end if;
  perform public.ocued_audit_write('production_statistics_runs',p_id,'statistics_'||p_status,null,
    jsonb_build_object('project_id',v.project_id,'dataset_id',v.dataset_id,'run_type',v.run_type,'dataset_sha256',v.dataset_sha256,'notes',n));
  return p_status;
end $$;

alter table public.production_datasets enable row level security;
alter table public.production_datasets no force row level security;
alter table public.production_dataset_variables enable row level security;
alter table public.production_dataset_variables no force row level security;
alter table public.production_statistics_runs enable row level security;
alter table public.production_statistics_runs no force row level security;

drop policy if exists "ocued admins read production datasets" on public.production_datasets;
create policy "ocued admins read production datasets" on public.production_datasets
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add production datasets" on public.production_datasets;
create policy "ocued admins add production datasets" on public.production_datasets
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins update production datasets" on public.production_datasets;
create policy "ocued admins update production datasets" on public.production_datasets
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());
-- Retire the earlier broad policy only after equivalent admin-only read/add/update policies exist.
drop policy if exists "admins manage production datasets" on public.production_datasets;

drop policy if exists "ocued admins read dataset variables" on public.production_dataset_variables;
create policy "ocued admins read dataset variables" on public.production_dataset_variables
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add dataset variables" on public.production_dataset_variables;
create policy "ocued admins add dataset variables" on public.production_dataset_variables
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins update dataset variables" on public.production_dataset_variables;
create policy "ocued admins update dataset variables" on public.production_dataset_variables
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

drop policy if exists "ocued admins read statistics runs" on public.production_statistics_runs;
create policy "ocued admins read statistics runs" on public.production_statistics_runs
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add statistics runs" on public.production_statistics_runs;
create policy "ocued admins add statistics runs" on public.production_statistics_runs
  for insert to authenticated with check (public.is_ocued_admin());

revoke all on public.production_datasets,public.production_dataset_variables,public.production_statistics_runs from public,anon,authenticated;
grant select on public.production_datasets,public.production_dataset_variables,public.production_statistics_runs to authenticated;
grant insert (id,project_id,display_name,storage_path,sha256,file_size,row_count,column_count,deidentified_attested)
  on public.production_datasets to authenticated;
grant update (display_name) on public.production_datasets to authenticated;
grant insert (id,dataset_id,variable_name,display_label,data_type,role,unit,expected_min,expected_max,
  observed_min,observed_max,missing_count,out_of_range_count,invalid_count,unique_count,validation_status,validation_notes)
  on public.production_dataset_variables to authenticated;
grant update (display_label,data_type,role,unit,expected_min,expected_max,observed_min,observed_max,out_of_range_count,invalid_count,validation_status,validation_notes)
  on public.production_dataset_variables to authenticated;
grant insert (id,project_id,dataset_id,run_type,title,variables,parameters,results,warnings,assumptions,dataset_sha256)
  on public.production_statistics_runs to authenticated;
revoke all on function public.prod_dataset_set_status(uuid,text) from public,anon;
grant execute on function public.prod_dataset_set_status(uuid,text) to authenticated;
revoke all on function public.prod_statistics_review(uuid,text,text,boolean) from public,anon;
grant execute on function public.prod_statistics_review(uuid,text,text,boolean) to authenticated;

create or replace function public.prod_statistics_storage_ready()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_ok boolean;
begin
  if to_regclass('storage.buckets') is null then return true; end if;
  if to_regclass('storage.objects') is null or not exists (
    select 1 from pg_class where oid=to_regclass('storage.objects') and relrowsecurity
  ) then return false; end if;
  execute $q$select exists(select 1 from storage.buckets where id='ocued-thesis-datasets'
    and public=false and file_size_limit=20971520
    and allowed_mime_types @> array['text/csv','application/vnd.ms-excel','text/plain'])$q$ into v_ok;
  if not coalesce(v_ok,false) then return false; end if;
  select count(*)=2 into v_ok from pg_policies
   where schemaname='storage' and tablename='objects'
     and policyname in ('ocued admins read thesis datasets','ocued admins upload thesis datasets')
     and roles = array['authenticated']::name[]
     and cmd in ('SELECT','INSERT')
     and coalesce(qual,with_check) ~ 'is_ocued_admin'
     and coalesce(with_check,qual) ~ 'is_ocued_admin';
  return coalesce(v_ok,false);
end $$;
revoke all on function public.prod_statistics_storage_ready() from public,anon,authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    execute $q$
      insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values ('ocued-thesis-datasets','ocued-thesis-datasets',false,20971520,
              array['text/csv','application/vnd.ms-excel','text/plain'])
      on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,
        allowed_mime_types=excluded.allowed_mime_types
    $q$;
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "ocued admins read thesis datasets" on storage.objects';
    execute $q$create policy "ocued admins read thesis datasets" on storage.objects
      for select to authenticated using (bucket_id='ocued-thesis-datasets' and public.is_ocued_admin())$q$;
    execute 'drop policy if exists "ocued admins upload thesis datasets" on storage.objects';
    execute $q$create policy "ocued admins upload thesis datasets" on storage.objects
      for insert to authenticated with check (bucket_id='ocued-thesis-datasets' and public.is_ocued_admin())$q$;
  end if;
end $$;

commit;
