-- Migration 038: production had lost the authenticated grants on university_guidelines (migration 020 grants
-- SELECT/INSERT/UPDATE; row-level security still limits every row to administrators). Without them the admin
-- Guidelines page and the data backup could not read the table. Idempotent.
begin;
grant select, insert, update on table public.university_guidelines to authenticated;
commit;
