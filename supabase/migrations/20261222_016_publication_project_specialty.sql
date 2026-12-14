-- OcuEd migration 016: allow administrator-selected ophthalmology specialties/subspecialties.
-- The original project schema constrained specialty to the single value "Ophthalmology".
-- Independent Publication Studio projects need to identify their actual subspecialty.
begin;

alter table public.production_projects
  drop constraint if exists production_projects_specialty_check;

alter table public.production_projects
  add constraint production_projects_specialty_check
  check (char_length(btrim(specialty)) between 1 and 120);

comment on column public.production_projects.specialty is
  'Ophthalmology specialty or subspecialty, administrator-selected, 1–120 characters.';

commit;
