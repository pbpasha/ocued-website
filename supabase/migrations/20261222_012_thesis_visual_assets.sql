-- OcuEd migration 012: thesis images and illustration register.
-- Stores approved image references and rights metadata; binary uploads are intentionally not enabled here.
begin;

do $$
begin
  if to_regclass('public.production_projects') is null
     or to_regprocedure('public.is_ocued_admin()') is null then
    raise exception 'OcuEd 012: apply Thesis Production and admin migrations first';
  end if;
end $$;

create table if not exists public.production_visual_assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.production_projects(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 3 and 240),
  asset_type text not null check (asset_type in
    ('original_illustration','clinical_image','anatomical_diagram','flowchart','graph','table_figure','external_reference')),
  asset_url text not null check (asset_url ~* '^https://\\S+$'),
  caption text not null default '' check (char_length(caption) <= 3000),
  alt_text text not null default '' check (char_length(alt_text) <= 1000),
  source_title text not null default '' check (char_length(source_title) <= 500),
  source_url text check (source_url is null or source_url ~* '^https://\\S+$'),
  attribution text not null default '' check (char_length(attribution) <= 1500),
  usage_rights text not null check (usage_rights in
    ('created_by_ocued','public_domain','cc_by','cc_by_sa','permission_obtained','educational_use_only','unknown')),
  rights_evidence_url text check (rights_evidence_url is null or rights_evidence_url ~* '^https://\\S+$'),
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  placement_note text not null default '' check (char_length(placement_note) <= 1000),
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'approved' or (
    char_length(trim(alt_text)) >= 8
    and char_length(trim(caption)) >= 8
    and usage_rights <> 'unknown'
    and (usage_rights in ('created_by_ocued','public_domain','permission_obtained') or char_length(trim(attribution)) >= 5)
    and (usage_rights not in ('cc_by','cc_by_sa','permission_obtained') or rights_evidence_url is not null)
  )),
  check ((status = 'approved') = (approved_at is not null and approved_by is not null))
);

create index if not exists production_visual_assets_project_idx
  on public.production_visual_assets(project_id, status, created_at desc);
create index if not exists production_visual_assets_type_idx
  on public.production_visual_assets(asset_type, status, created_at desc);

alter table public.production_visual_assets enable row level security;
alter table public.production_visual_assets no force row level security;
drop policy if exists "ocued admin reads production visual assets" on public.production_visual_assets;
create policy "ocued admin reads production visual assets" on public.production_visual_assets
  for select to authenticated using (public.is_ocued_admin());
drop policy if exists "ocued admin adds production visual assets" on public.production_visual_assets;
create policy "ocued admin adds production visual assets" on public.production_visual_assets
  for insert to authenticated with check (public.is_ocued_admin());
drop policy if exists "ocued admin edits production visual assets" on public.production_visual_assets;
create policy "ocued admin edits production visual assets" on public.production_visual_assets
  for update to authenticated using (public.is_ocued_admin()) with check (public.is_ocued_admin());

revoke all on public.production_visual_assets from public, anon, authenticated;
grant select, insert, update on public.production_visual_assets to authenticated;

create or replace function public.prod_visual_asset_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_ocued_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'approved' and new.status = 'approved' and (
      new.project_id is distinct from old.project_id or new.title is distinct from old.title or
      new.asset_type is distinct from old.asset_type or new.asset_url is distinct from old.asset_url or
      new.caption is distinct from old.caption or new.alt_text is distinct from old.alt_text or
      new.source_title is distinct from old.source_title or new.source_url is distinct from old.source_url or
      new.attribution is distinct from old.attribution or new.usage_rights is distinct from old.usage_rights or
      new.rights_evidence_url is distinct from old.rights_evidence_url or new.placement_note is distinct from old.placement_note
    ) then
      raise exception 'Move an approved asset back to draft before editing its content' using errcode = '22023';
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  if new.status = 'approved' then
    if tg_op = 'INSERT' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    elsif old.status is distinct from 'approved' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
  else
    new.approved_by := null;
    new.approved_at := null;
  end if;
  return new;
end $$;
revoke all on function public.prod_visual_asset_guard() from public, anon, authenticated;
drop trigger if exists production_visual_assets_guard on public.production_visual_assets;
create trigger production_visual_assets_guard before insert or update
  on public.production_visual_assets for each row execute function public.prod_visual_asset_guard();

commit;
