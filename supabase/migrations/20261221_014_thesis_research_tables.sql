-- OcuEd migration 014: admin-only thesis research tables.
-- Table cells should contain approved aggregate or derived results, not patient-level records.

begin;

do $$
begin
  if to_regclass('public.production_projects') is null
     or to_regprocedure('public.is_ocued_admin()') is null
     or to_regprocedure('public.ocued_audit_write(text,uuid,text,jsonb,jsonb)') is null then
    raise exception 'OcuEd 014: apply core thesis production and audit migrations first';
  end if;
end $$;

create table if not exists public.production_research_tables (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  table_no int not null default 0 check (table_no>0),
  title text not null check (char_length(title) between 3 and 300),
  purpose text not null default '' check (char_length(purpose)<=2000),
  columns_data jsonb not null default '[]'::jsonb
    check (case when jsonb_typeof(columns_data)='array' then jsonb_array_length(columns_data) between 2 and 30 and pg_column_size(columns_data)<=30000 else false end),
  rows_data jsonb not null default '[]'::jsonb
    check (case when jsonb_typeof(rows_data)='array' then jsonb_array_length(rows_data) between 1 and 1000 and pg_column_size(rows_data)<=200000 else false end),
  footnotes text not null default '' check (char_length(footnotes)<=5000),
  source_note text not null default '' check (char_length(source_note)<=2000),
  aggregate_attested boolean not null default false,
  status text not null default 'draft' check (status in ('draft','pending_review','approved','changes_requested','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text check (review_notes is null or char_length(review_notes)<=5000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(project_id,table_no)
);
create index if not exists production_research_tables_project_idx
  on public.production_research_tables(project_id,table_no);

create or replace function public.prod_research_table_prepare()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_next int;
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  perform 1 from public.production_projects p where p.id=new.project_id for update;
  if not found then raise exception 'Production project not found' using errcode='P0002'; end if;
  select coalesce(max(t.table_no),0)+1 into v_next from public.production_research_tables t where t.project_id=new.project_id;
  new.table_no:=v_next;new.created_by:=auth.uid();new.status:='draft';
  new.reviewed_by:=null;new.reviewed_at:=null;new.review_notes:=null;
  return new;
end $$;
revoke all on function public.prod_research_table_prepare() from public,anon,authenticated;
drop trigger if exists production_research_table_prepare on public.production_research_tables;
create trigger production_research_table_prepare before insert on public.production_research_tables
  for each row execute function public.prod_research_table_prepare();

create or replace function public.prod_research_table_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id,new.table_no,new.created_by,new.created_at)
     is distinct from (old.project_id,old.table_no,old.created_by,old.created_at) then
    raise exception 'Project, table number and creator are immutable' using errcode='42501';
  end if;
  if (new.title,new.purpose,new.columns_data,new.rows_data,new.footnotes,new.source_note,new.aggregate_attested)
     is distinct from (old.title,old.purpose,old.columns_data,old.rows_data,old.footnotes,old.source_note,old.aggregate_attested) then
    new.status:='draft';new.reviewed_by:=null;new.reviewed_at:=null;new.review_notes:=null;
  end if;
  return new;
end $$;
revoke all on function public.prod_research_table_guard() from public,anon,authenticated;
drop trigger if exists production_research_table_guard on public.production_research_tables;
create trigger production_research_table_guard before update on public.production_research_tables
  for each row execute function public.prod_research_table_guard();

create or replace function public.prod_research_table_touch()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at:=now();return new;end $$;
revoke all on function public.prod_research_table_touch() from public,anon,authenticated;
drop trigger if exists production_research_table_touch on public.production_research_tables;
create trigger production_research_table_touch before update on public.production_research_tables
  for each row execute function public.prod_research_table_touch();

create or replace function public.prod_research_table_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.ocued_audit_write('production_research_tables',new.id,'research_table_updated',to_jsonb(old),to_jsonb(new));
  return new;
end $$;
revoke all on function public.prod_research_table_audit() from public,anon,authenticated;
drop trigger if exists production_research_table_audit on public.production_research_tables;
create trigger production_research_table_audit after update on public.production_research_tables
  for each row execute function public.prod_research_table_audit();

create or replace function public.prod_research_table_set_status(p_id uuid,p_status text,p_notes text default null,p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.production_research_tables%rowtype;n text:=nullif(left(trim(coalesce(p_notes,'')),5000),'');
begin
  if not public.is_ocued_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  select * into v from public.production_research_tables where id=p_id for update;
  if not found then raise exception 'Research table not found' using errcode='P0002'; end if;
  if p_status='pending_review' then
    if v.status not in ('draft','changes_requested') then raise exception 'Only a draft or requested revision can be submitted' using errcode='22023'; end if;
    if jsonb_array_length(v.columns_data)<2 or jsonb_array_length(v.rows_data)<1 then
      raise exception 'Add at least two columns and one data row' using errcode='22023';
    end if;
    if not v.aggregate_attested then raise exception 'Confirm that the table contains aggregate or derived results only' using errcode='22023'; end if;
    update public.production_research_tables set status='pending_review',reviewed_by=null,reviewed_at=null,review_notes=null where id=p_id;
  elsif p_status='approved' then
    if v.status<>'pending_review' or not coalesce(p_attest,false) or n is null or char_length(n)<10 then
      raise exception 'Approval requires a pending table, human attestation and review notes' using errcode='22023';
    end if;
    update public.production_research_tables set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n where id=p_id;
  elsif p_status in ('changes_requested','rejected') then
    if v.status<>'pending_review' or n is null or char_length(n)<10 then
      raise exception 'A pending table and review notes are required' using errcode='22023';
    end if;
    update public.production_research_tables set status=p_status,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n where id=p_id;
  else raise exception 'Unknown table status' using errcode='22023';
  end if;
  perform public.ocued_audit_write('production_research_tables',p_id,'research_table_'||p_status,null,
    jsonb_build_object('project_id',v.project_id,'table_no',v.table_no,'notes',n));
  return p_status;
end $$;
revoke all on function public.prod_research_table_set_status(uuid,text,text,boolean) from public,anon;
grant execute on function public.prod_research_table_set_status(uuid,text,text,boolean) to authenticated;

alter table public.production_research_tables enable row level security;
alter table public.production_research_tables no force row level security;
drop policy if exists "ocued admins read research tables" on public.production_research_tables;
create policy "ocued admins read research tables" on public.production_research_tables
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add research tables" on public.production_research_tables;
create policy "ocued admins add research tables" on public.production_research_tables
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins edit research tables" on public.production_research_tables;
create policy "ocued admins edit research tables" on public.production_research_tables
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.production_research_tables from public,anon,authenticated;
grant select on public.production_research_tables to authenticated;
grant insert (id,project_id,title,purpose,columns_data,rows_data,footnotes,source_note,aggregate_attested)
  on public.production_research_tables to authenticated;
grant update (title,purpose,columns_data,rows_data,footnotes,source_note,aggregate_attested)
  on public.production_research_tables to authenticated;

commit;
