-- OcuEd migration 012: admin-only Thesis Production Images & Illustrations
-- ------------------------------------------------------------------
-- Adds a private image bucket, illustration metadata, immutable asset versions,
-- rights / consent checks and a human approval workflow. Students have no access.
-- Safe to re-run; does not change or delete existing production data.

begin;

do $$
begin
  if to_regclass('public.production_projects') is null
     or to_regprocedure('public.is_ocued_admin()') is null then
    raise exception 'OcuEd 012: apply core thesis production migrations first';
  end if;
end $$;

create table if not exists public.production_illustrations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.production_projects(id) on delete restrict,
  item_type text not null default 'figure' check (item_type in ('figure','table')),
  sequence_no int not null default 1 check (sequence_no > 0),
  asset_kind text not null default 'diagram' check (asset_kind in
    ('clinical_image','diagram','illustration','graph','bar_chart','pie_chart','flowchart','table_image','other')),
  title text not null check (char_length(title) between 3 and 300),
  caption text not null default '' check (char_length(caption) <= 3000),
  legend text not null default '' check (char_length(legend) <= 5000),
  alt_text text not null default '' check (char_length(alt_text) <= 1000),
  source_type text not null default 'original' check (source_type in
    ('original','licensed','public_domain','ai_generated','patient_image')),
  source_url text check (source_url is null or (source_url ~* '^https://\S+$' and char_length(source_url) <= 1000)),
  source_citation text check (source_citation is null or char_length(source_citation) <= 2000),
  rights_status text not null default 'unknown' check (rights_status in
    ('original_work','public_domain','cc_by','cc_by_sa','cc_by_nc','permission_granted','ai_generated','unknown')),
  rights_notes text not null default '' check (char_length(rights_notes) <= 3000),
  rights_evidence_url text check (rights_evidence_url is null or (rights_evidence_url ~* '^https://\S+$' and char_length(rights_evidence_url) <= 1000)),
  patient_identifiable boolean not null default false,
  deidentified boolean not null default false,
  consent_status text not null default 'not_applicable' check (consent_status in
    ('not_applicable','documented','pending','not_obtained')),
  consent_notes text check (consent_notes is null or char_length(consent_notes) <= 2000),
  current_version_no int not null default 0 check (current_version_no >= 0),
  status text not null default 'draft' check (status in ('draft','pending_review','approved','changes_requested','rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text check (review_notes is null or char_length(review_notes) <= 5000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id,item_type,sequence_no),
  check (not patient_identifiable),
  check (source_type <> 'patient_image' or asset_kind = 'clinical_image'),
  check (not (asset_kind = 'clinical_image' and source_type = 'ai_generated'))
);

create index if not exists production_illustrations_project_idx
  on public.production_illustrations(project_id,item_type,sequence_no);

create table if not exists public.production_illustration_versions (
  id uuid primary key default gen_random_uuid(),
  illustration_id uuid not null references public.production_illustrations(id) on delete restrict,
  version_no int not null check (version_no > 0),
  storage_path text not null unique check (storage_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$'),
  mime_type text not null check (mime_type in ('image/png','image/jpeg','image/webp')),
  file_size bigint not null check (file_size between 1 and 20971520),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  change_note text check (change_note is null or char_length(change_note) <= 1000),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (illustration_id,version_no)
);

create or replace function public.prod_illustration_prepare()
returns trigger language plpgsql set search_path = '' as $$
declare v_next int;
begin
  perform 1 from public.production_projects p where p.id = new.project_id for update;
  if not found then raise exception 'Production project not found' using errcode = 'P0002'; end if;
  select coalesce(max(i.sequence_no),0)+1 into v_next
    from public.production_illustrations i
   where i.project_id = new.project_id and i.item_type = new.item_type;
  new.sequence_no := v_next;
  new.current_version_no := 0;
  new.status := 'draft';
  new.reviewed_by := null; new.reviewed_at := null; new.review_notes := null;
  new.created_by := auth.uid();
  return new;
end $$;
revoke all on function public.prod_illustration_prepare() from public, anon, authenticated;
drop trigger if exists production_illustration_prepare on public.production_illustrations;
create trigger production_illustration_prepare before insert on public.production_illustrations
  for each row execute function public.prod_illustration_prepare();

create or replace function public.prod_illustration_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.project_id,new.item_type,new.sequence_no,new.created_by,new.created_at)
     is distinct from (old.project_id,old.item_type,old.sequence_no,old.created_by,old.created_at) then
    raise exception 'Project, item type, sequence and creator are immutable' using errcode = '42501';
  end if;
  if (new.title,new.asset_kind,new.caption,new.legend,new.alt_text,new.source_type,new.source_url,
      new.source_citation,new.rights_status,new.rights_notes,new.rights_evidence_url,
      new.patient_identifiable,new.deidentified,new.consent_status,new.consent_notes)
     is distinct from
     (old.title,old.asset_kind,old.caption,old.legend,old.alt_text,old.source_type,old.source_url,
      old.source_citation,old.rights_status,old.rights_notes,old.rights_evidence_url,
      old.patient_identifiable,old.deidentified,old.consent_status,old.consent_notes) then
    new.status := 'draft';
    new.reviewed_by := null; new.reviewed_at := null; new.review_notes := null;
  end if;
  return new;
end $$;
revoke all on function public.prod_illustration_guard() from public, anon, authenticated;
drop trigger if exists production_illustration_guard on public.production_illustrations;
create trigger production_illustration_guard before update on public.production_illustrations
  for each row execute function public.prod_illustration_guard();

create or replace function public.prod_illustration_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.prod_illustration_touch() from public, anon, authenticated;
drop trigger if exists production_illustration_touch on public.production_illustrations;
create trigger production_illustration_touch before update on public.production_illustrations
  for each row execute function public.prod_illustration_touch();

create or replace function public.prod_illustration_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.ocued_audit_write('production_illustrations',new.id,'illustration_metadata_updated',
    to_jsonb(old),to_jsonb(new));
  return new;
end $$;
revoke all on function public.prod_illustration_audit() from public,anon,authenticated;
drop trigger if exists production_illustration_audit on public.production_illustrations;
create trigger production_illustration_audit after update on public.production_illustrations
  for each row execute function public.prod_illustration_audit();

create or replace function public.prod_illustration_version_prepare()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_next int;
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  perform 1 from public.production_illustrations i where i.id = new.illustration_id for update;
  if not found then raise exception 'Illustration not found' using errcode = 'P0002'; end if;
  select coalesce(max(v.version_no),0)+1 into v_next
    from public.production_illustration_versions v where v.illustration_id = new.illustration_id;
  new.version_no := v_next;
  new.created_by := auth.uid();
  update public.production_illustrations
     set current_version_no = v_next, status = 'draft',
         reviewed_by = null, reviewed_at = null, review_notes = null
   where id = new.illustration_id;
  return new;
end $$;
revoke all on function public.prod_illustration_version_prepare() from public, anon, authenticated;
drop trigger if exists production_illustration_version_prepare on public.production_illustration_versions;
create trigger production_illustration_version_prepare before insert on public.production_illustration_versions
  for each row execute function public.prod_illustration_version_prepare();

create or replace function public.prod_illustration_version_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Illustration versions are immutable; upload a replacement version' using errcode = '42501';
end $$;
revoke all on function public.prod_illustration_version_immutable() from public, anon, authenticated;
drop trigger if exists production_illustration_version_immutable on public.production_illustration_versions;
create trigger production_illustration_version_immutable before update or delete
  on public.production_illustration_versions for each row execute function public.prod_illustration_version_immutable();

create or replace function public.prod_illustration_set_status(p_id uuid,p_status text,p_notes text default null,p_attest boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.production_illustrations%rowtype;
  n text := nullif(left(trim(coalesce(p_notes,'')),5000),'');
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select * into v from public.production_illustrations where id=p_id for update;
  if not found then raise exception 'Illustration not found' using errcode = 'P0002'; end if;

  if p_status='pending_review' then
    if v.status not in ('draft','changes_requested') then
      raise exception 'Only a draft or requested revision can be submitted for review' using errcode = '22023';
    end if;
    if v.current_version_no=0 then raise exception 'Upload an image file first' using errcode = '22023'; end if;
    if char_length(trim(v.caption))<5 or char_length(trim(v.alt_text))<5 then
      raise exception 'Add a meaningful caption and accessibility description' using errcode = '22023';
    end if;
    if v.rights_status='unknown' or char_length(trim(v.rights_notes))<10 then
      raise exception 'Document the source and usage rights before review' using errcode = '22023';
    end if;
    if (v.source_type='original' and v.rights_status<>'original_work')
       or (v.source_type='licensed' and v.rights_status not in ('cc_by','cc_by_sa','cc_by_nc','permission_granted','public_domain'))
       or (v.source_type='public_domain' and v.rights_status<>'public_domain')
       or (v.source_type='ai_generated' and v.rights_status<>'ai_generated')
       or (v.source_type='patient_image' and v.rights_status not in ('original_work','permission_granted')) then
      raise exception 'The rights status does not match the declared source type' using errcode = '22023';
    end if;
    if v.rights_status in ('public_domain','cc_by','cc_by_sa','cc_by_nc','permission_granted')
       and v.source_url is null and v.rights_evidence_url is null then
      raise exception 'Add a source or licence evidence URL' using errcode = '22023';
    end if;
    if v.patient_identifiable then raise exception 'Identifiable patient images are not allowed' using errcode = '22023'; end if;
    if v.asset_kind='clinical_image' and
       (not v.deidentified or v.consent_status not in ('documented','not_applicable')
        or char_length(trim(coalesce(v.consent_notes,'')))<10) then
      raise exception 'Clinical images must be de-identified with documented consent or a recorded not-applicable rationale' using errcode = '22023';
    end if;
    if v.source_type='patient_image' and
       (v.asset_kind<>'clinical_image' or not v.deidentified or v.consent_status<>'documented'
        or char_length(trim(coalesce(v.consent_notes,'')))<10) then
      raise exception 'Clinical patient images must be de-identified and have documented consent notes' using errcode = '22023';
    end if;
    update public.production_illustrations set status='pending_review',reviewed_by=null,reviewed_at=null,review_notes=null where id=p_id;
  elsif p_status='approved' then
    if v.status<>'pending_review' then raise exception 'Submit the item for review first' using errcode = '22023'; end if;
    if not coalesce(p_attest,false) or n is null or char_length(n)<10 then
      raise exception 'Approval requires human attestation and review notes (at least 10 characters)' using errcode = '22023';
    end if;
    if v.current_version_no=0 or v.rights_status='unknown' or char_length(trim(v.rights_notes))<10
       or char_length(trim(v.caption))<5 or char_length(trim(v.alt_text))<5 then
      raise exception 'Required image, caption, accessibility or rights details are incomplete' using errcode = '22023';
    end if;
    if v.patient_identifiable or (v.source_type='patient_image' and
       (not v.deidentified or v.consent_status<>'documented' or char_length(trim(coalesce(v.consent_notes,'')))<10)) then
      raise exception 'Patient privacy and consent requirements are not satisfied' using errcode = '22023';
    end if;
    update public.production_illustrations
       set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n
     where id=p_id;
  elsif p_status in ('changes_requested','rejected') then
    if v.status<>'pending_review' then raise exception 'Only an item pending review can receive this decision' using errcode = '22023'; end if;
    if n is null or char_length(n)<10 then raise exception 'Record the reason (at least 10 characters)' using errcode = '22023'; end if;
    update public.production_illustrations
       set status=p_status,reviewed_by=auth.uid(),reviewed_at=now(),review_notes=n
     where id=p_id;
  elsif p_status='draft' then
    if v.status not in ('pending_review','changes_requested') then raise exception 'This item cannot return to draft from its current status' using errcode = '22023'; end if;
    update public.production_illustrations set status='draft',reviewed_by=null,reviewed_at=null,review_notes=null where id=p_id;
  else
    raise exception 'Unknown illustration status' using errcode = '22023';
  end if;
  perform public.ocued_audit_write('production_illustrations',p_id,'illustration_'||p_status,null,
    jsonb_build_object('project_id',v.project_id,'item_type',v.item_type,'sequence_no',v.sequence_no,'notes',n));
  return p_status;
end $$;

alter table public.production_illustrations enable row level security;
alter table public.production_illustrations no force row level security;
alter table public.production_illustration_versions enable row level security;
alter table public.production_illustration_versions no force row level security;

drop policy if exists "ocued admins read production illustrations" on public.production_illustrations;
create policy "ocued admins read production illustrations" on public.production_illustrations
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add production illustrations" on public.production_illustrations;
create policy "ocued admins add production illustrations" on public.production_illustrations
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admins edit production illustrations" on public.production_illustrations;
create policy "ocued admins edit production illustrations" on public.production_illustrations
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

drop policy if exists "ocued admins read illustration versions" on public.production_illustration_versions;
create policy "ocued admins read illustration versions" on public.production_illustration_versions
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admins add illustration versions" on public.production_illustration_versions;
create policy "ocued admins add illustration versions" on public.production_illustration_versions
  for insert to authenticated with check (public.is_ocued_admin());

revoke all on public.production_illustrations,public.production_illustration_versions from public,anon,authenticated;
grant select on public.production_illustrations,public.production_illustration_versions to authenticated;
grant insert (id,project_id,item_type,asset_kind,title,caption,legend,alt_text,source_type,source_url,source_citation,
  rights_status,rights_notes,rights_evidence_url,patient_identifiable,deidentified,consent_status,consent_notes)
  on public.production_illustrations to authenticated;
grant update (asset_kind,title,caption,legend,alt_text,source_type,source_url,source_citation,
  rights_status,rights_notes,rights_evidence_url,patient_identifiable,deidentified,consent_status,consent_notes)
  on public.production_illustrations to authenticated;
grant insert (illustration_id,storage_path,mime_type,file_size,sha256,change_note)
  on public.production_illustration_versions to authenticated;
revoke all on function public.prod_illustration_set_status(uuid,text,text,boolean) from public,anon;
grant execute on function public.prod_illustration_set_status(uuid,text,text,boolean) to authenticated;

create or replace function public.prod_illustration_storage_ready()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_ok boolean;
begin
  if to_regclass('storage.buckets') is null then return true; end if;
  if to_regclass('storage.objects') is null or not exists (
    select 1 from pg_class where oid=to_regclass('storage.objects') and relrowsecurity
  ) then return false; end if;
  execute $q$select exists(select 1 from storage.buckets where id='ocued-thesis-figures'
    and public=false and file_size_limit=20971520
    and allowed_mime_types @> array['image/png','image/jpeg','image/webp'])$q$ into v_ok;
  if not coalesce(v_ok,false) then return false; end if;
  select count(*)=2 into v_ok from pg_policies
   where schemaname='storage' and tablename='objects'
     and policyname in ('ocued admins read thesis figures','ocued admins upload thesis figures')
     and roles = array['authenticated']::name[]
     and cmd in ('SELECT','INSERT')
     and coalesce(qual,with_check) ~ 'is_ocued_admin'
     and coalesce(with_check,qual) ~ 'is_ocued_admin';
  return coalesce(v_ok,false);
end $$;
revoke all on function public.prod_illustration_storage_ready() from public,anon,authenticated;

-- Supabase Storage is private. In lightweight PostgreSQL test fixtures the storage schema
-- may not exist; the website's Supabase project provides these objects in production.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    execute $q$
      insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
      values ('ocued-thesis-figures','ocued-thesis-figures',false,20971520,
              array['image/png','image/jpeg','image/webp'])
      on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,
        allowed_mime_types=excluded.allowed_mime_types
    $q$;
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "ocued admins read thesis figures" on storage.objects';
    execute $q$create policy "ocued admins read thesis figures" on storage.objects
      for select to authenticated using (bucket_id='ocued-thesis-figures' and public.is_ocued_admin())$q$;
    execute 'drop policy if exists "ocued admins upload thesis figures" on storage.objects';
    execute $q$create policy "ocued admins upload thesis figures" on storage.objects
      for insert to authenticated with check (bucket_id='ocued-thesis-figures' and public.is_ocued_admin())$q$;
  end if;
end $$;

commit;
