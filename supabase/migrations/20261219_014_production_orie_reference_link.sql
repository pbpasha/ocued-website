begin;
alter table public.production_references
  add column if not exists orie_reference_id uuid
  references public.orie_references(id) on delete set null;
create index if not exists production_references_orie_reference_idx
  on public.production_references(orie_reference_id);
commit;