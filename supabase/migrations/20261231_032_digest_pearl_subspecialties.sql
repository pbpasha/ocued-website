-- Daily Digest (migration 032): Clinical Pearls are organised by subspecialty and by type of pearl, so a resident
-- can open Clinical Pearls -> Retina & Vitreous -> Investigations. Both fields are optional for other categories.
-- The allowed values are fixed lists (in the order students see them) so posts cannot be mis-filed by a typo.
begin;

alter table public.digest_posts add column if not exists subspecialty text;
alter table public.digest_posts add column if not exists pearl_type text;

alter table public.digest_posts drop constraint if exists digest_posts_subspecialty_check;
alter table public.digest_posts add constraint digest_posts_subspecialty_check check (subspecialty is null or subspecialty in (
  'Cornea & External Eye', 'Retina & Vitreous', 'Glaucoma', 'Neuro-ophthalmology', 'Paediatric Ophthalmology',
  'Refractive Surgery', 'Uvea', 'Oculoplasty', 'Squint & Strabismus', 'Lacrimal', 'Cataract & Anterior Segment',
  'Ocular Oncology'));
alter table public.digest_posts drop constraint if exists digest_posts_pearl_type_check;
alter table public.digest_posts add constraint digest_posts_pearl_type_check check (pearl_type is null or pearl_type in (
  'Examination', 'Diagnosis', 'Investigations', 'Management', 'Surgical tips', 'Exam & Viva'));

create index if not exists digest_posts_pearl_idx on public.digest_posts (category, subspecialty, pearl_type, publish_date desc);

commit;
