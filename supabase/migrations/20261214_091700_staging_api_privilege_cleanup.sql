-- OcuEd API privilege cleanup. Safe on fresh and upgraded installations.
-- Preserve authenticated row-level policies; remove anonymous write access and TRUNCATE bypass.
begin;
do $cleanup$
begin
  if to_regclass('public.university_guidelines') is not null then
    execute 'revoke all privileges on table public.university_guidelines from anon';
    execute 'revoke truncate on table public.university_guidelines from anon, authenticated';
  end if;
  if to_regclass('public.thesis_request_details') is not null then
    execute 'revoke truncate on table public.thesis_request_details from anon, authenticated';
  end if;
end
$cleanup$;
commit;
