-- OcuEd compatibility migration for installations that already have the legacy dataset manager.
-- Fresh installations intentionally no-op here; migration 013 creates the canonical schema.
-- Existing rows, legacy columns, and the prior admin-only access boundary are retained.
begin;

do $migration$
begin
  if to_regclass('public.production_datasets') is null then
    raise notice 'No legacy production_datasets table; migration 013 will create the canonical Statistics schema';
    return;
  end if;
  -- The test/fresh-install baseline may already have the canonical Statistics shape.
  if exists (select 1 from information_schema.columns
      where table_schema='public' and table_name='production_datasets' and column_name='display_name') then
    raise notice 'production_datasets already has the Statistics display_name column; no legacy reconciliation needed';
    return;
  end if;
  if not exists (select 1 from information_schema.columns
      where table_schema='public' and table_name='production_datasets' and column_name='original_file_name') then
    raise exception 'Dataset reconciliation: existing production_datasets schema is neither recognized legacy nor canonical shape';
  end if;
  if to_regclass('public.production_projects') is null then
    raise exception 'Dataset reconciliation: production_projects is missing';
  end if;

  execute $cmd$
    alter table public.production_datasets
      add column if not exists display_name text,
      add column if not exists deidentified_attested boolean not null default false,
      add column if not exists archived_at timestamptz,
      add column if not exists legacy_unattested boolean not null default true
  $cmd$;

  execute $cmd$
    update public.production_datasets
       set display_name = case
         when char_length(coalesce(nullif(btrim(original_file_name), ''), '')) < 3 then 'Legacy dataset'
         else left(btrim(original_file_name), 200)
       end
     where display_name is null
  $cmd$;

  execute $cmd$
    alter table public.production_datasets
      alter column display_name set not null,
      alter column original_file_name drop not null,
      alter column mime_type drop not null,
      alter column status set default 'uploaded'
  $cmd$;

  execute $cmd$
    create or replace function public.prod_dataset_legacy_compat()
    returns trigger language plpgsql set search_path = '' as $fn$
    begin
      if new.display_name is null or btrim(new.display_name) = '' then
        new.display_name := case
          when char_length(coalesce(nullif(btrim(new.original_file_name), ''), '')) < 3 then 'Legacy dataset'
          else left(btrim(new.original_file_name), 200)
        end;
      end if;
      if new.original_file_name is null or btrim(new.original_file_name) = '' then
        new.original_file_name := new.display_name;
      end if;
      if new.mime_type is null then new.mime_type := 'text/csv'; end if;
      new.legacy_unattested := false;
      return new;
    end
    $fn$
  $cmd$;
  execute 'revoke all on function public.prod_dataset_legacy_compat() from public, anon, authenticated';
  execute 'drop trigger if exists a_production_datasets_legacy_compat on public.production_datasets';
  execute $cmd$
    create trigger a_production_datasets_legacy_compat
      before insert on public.production_datasets
      for each row execute function public.prod_dataset_legacy_compat()
  $cmd$;

  execute $cmd$
    update public.production_datasets
       set status = case when status = 'archived' then 'archived' else 'uploaded' end
     where status not in ('uploaded','validated','archived')
  $cmd$;

  execute $cmd$
    alter table public.production_datasets
      drop constraint if exists production_datasets_status_check,
      drop constraint if exists production_datasets_display_name_check,
      drop constraint if exists production_datasets_storage_path_check,
      drop constraint if exists production_datasets_row_count_statistics_check,
      drop constraint if exists production_datasets_deidentified_attested_check,
      drop constraint if exists production_datasets_legacy_compat_check
  $cmd$;
  execute $cmd$
    alter table public.production_datasets
      add constraint production_datasets_display_name_check
        check (char_length(display_name) between 3 and 200),
      add constraint production_datasets_storage_path_check
        check (legacy_unattested or storage_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.csv$'),
      add constraint production_datasets_row_count_statistics_check
        check (legacy_unattested or row_count between 1 and 100000),
      add constraint production_datasets_deidentified_attested_check
        check (legacy_unattested or deidentified_attested),
      add constraint production_datasets_legacy_compat_check
        check (legacy_unattested or (storage_path ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\\.csv$'
          and row_count between 1 and 100000 and deidentified_attested)),
      add constraint production_datasets_status_check
        check (status in ('uploaded','validated','archived'))
  $cmd$;

  execute $cmd$
    alter table public.production_datasets
      drop constraint if exists production_datasets_project_id_fkey
  $cmd$;
  execute $cmd$
    alter table public.production_datasets
      add constraint production_datasets_project_id_fkey
      foreign key (project_id) references public.production_projects(id) on delete restrict
  $cmd$;
end
$migration$;

commit;
