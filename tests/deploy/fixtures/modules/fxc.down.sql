-- Column fxc added to the core table public.conferences.
alter table public.conferences drop column if exists fxc_note;
