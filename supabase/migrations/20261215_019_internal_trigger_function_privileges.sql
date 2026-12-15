-- Internal trigger and event-trigger functions are invoked by PostgreSQL, not through PostgREST.
-- Keep their execution privileges away from API roles while preserving trigger execution.
begin;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
commit;
