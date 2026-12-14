-- OcuEd Staging compatibility migration: reconcile legacy dataset metadata with Statistics 013.
-- Additive / non-destructive: retains legacy columns, records, storage paths, and the existing admin-only policy.
begin;

do $$
begin
  if to_regclass('public.production_datasets') is null then
    raise exception 'Dataset reconciliation: expected existing public.production_datasets table';
  end if;
  if to_regclass('public.production_projects') is null then
    raise exception 'Dataset reconciliation: production_projects is missing';
  end if;
end $$;

-- Add the Statistics contract while retaining the earlier dataset-manager fields.
alter table public.production_datasets
  add column if not exists display_name text,
  add column if not exists deidentified_attested boolean not null default false,
  add column if not exists archived_at timestamptz;

-- Preserve legacy names when rows exist; never discard the old filename column.
update public.production_datasets
   set display_name = coalesce(nullif(btrim(original_file_name), ''), 'Legacy dataset')
 where display_name is null;

alter table public.production_datasets
  alter column display_name set not null,
  alter column original_file_name drop not null,
  alter column mime_type drop not null;

-- Keep legacy fields usable by older dataset-management clients while satisfying
-- the new Statistics API, which writes display_name and does not send these fields.
create or replace function public.prod_dataset_legacy_compat()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.display_name is null or btrim(new.display_name) = '' then
    new.display_name := coalesce(nullif(btrim(new.original_file_name), ''), 'Legacy dataset');
  end if;
  if new.original_file_name is null or btrim(new.original_file_name) = '' then
    new.original_file_name := new.display_name;
  end if;
  if new.mime_type is null then
    new.mime_type := 'text/csv';
  end if;
  if new.deidentified_attested is null then
    new.deidentified_attested := false;
  end if;
  return new;
end $$;
revoke all on function public.prod_dataset_legacy_compat() from public, anon, authenticated;
drop trigger if exists a_production_datasets_legacy_compat on public.production_datasets;
create trigger a_production_datasets_legacy_compat
  before insert on public.production_datasets
  for each row execute function public.prod_dataset_legacy_compat();

-- The older status vocabulary is intentionally translated without deleting rows.
update public.production_datasets
   set status = case
     when status = 'archived' then 'archived'
     else 'uploaded'
   end
 where status not in ('uploaded','validated','archived');

alter table public.production_datasets
  drop constraint if exists production_datasets_status_check,
  drop constraint if exists production_datasets_display_name_check,
  drop constraint if exists production_datasets_storage_path_check,
  drop constraint if exists production_datasets_row_count_statistics_check,
  drop constraint if exists production_datasets_deidentified_attested_check;

alter table public.production_datasets
  add constraint production_datasets_display_name_check
    check (char_length(display_name) between 3 and 200),
  add constraint production_datasets_storage_path_check
    check (storage_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.csv$'),
  add constraint production_datasets_row_count_statistics_check
    check (row_count between 1 and 100000),
  add constraint production_datasets_deidentified_attested_check
    check (deidentified_attested),
  add constraint production_datasets_status_check
    check (status in ('uploaded','validated','archived'));

-- The Statistics workflow requires that project rows cannot be removed while
-- datasets reference them; preserve all existing references and tighten only
-- future delete behaviour.
alter table public.production_datasets
  drop constraint if exists production_datasets_project_id_fkey;
alter table public.production_datasets
  add constraint production_datasets_project_id_fkey
  foreign key (project_id) references public.production_projects(id) on delete restrict;

commit;
