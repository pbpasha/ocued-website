begin;

create table if not exists public.university_guidelines (
  id uuid primary key default gen_random_uuid(),
  university_name text not null check (length(btrim(university_name)) between 2 and 200),
  course text,
  specialty text not null default 'Ophthalmology',
  title text not null check (length(btrim(title)) between 3 and 240),
  version_label text not null check (length(btrim(version_label)) between 1 and 80),
  effective_from date,
  effective_to date,
  source_url text,
  document_path text,
  summary text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint university_guidelines_dates check (effective_to is null or effective_from is null or effective_to >= effective_from),
  constraint university_guidelines_path check (document_path is null or document_path like id::text || '/%')
);

create index if not exists university_guidelines_lookup_idx
  on public.university_guidelines (lower(university_name), lower(specialty), status);

alter table public.university_guidelines enable row level security;

drop policy if exists "admins manage university guidelines" on public.university_guidelines;
create policy "admins manage university guidelines"
on public.university_guidelines for all to authenticated
using (public.is_ocued_admin())
with check (public.is_ocued_admin());

drop policy if exists "students read published university guidelines" on public.university_guidelines;
create policy "students read published university guidelines"
on public.university_guidelines for select to authenticated
using (status = 'published');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('university-guidelines', 'university-guidelines', false, 20971520,
  array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = 20971520,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "admins manage guideline documents" on storage.objects;
create policy "admins manage guideline documents"
on storage.objects for all to authenticated
using (bucket_id = 'university-guidelines' and public.is_ocued_admin())
with check (bucket_id = 'university-guidelines' and public.is_ocued_admin());

drop policy if exists "students read published guideline documents" on storage.objects;
create policy "students read published guideline documents"
on storage.objects for select to authenticated
using (
  bucket_id = 'university-guidelines'
  and exists (
    select 1 from public.university_guidelines g
    where g.status = 'published'
      and g.document_path = storage.objects.name
  )
);

commit;