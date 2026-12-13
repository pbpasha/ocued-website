-- TEST FIXTURE preflight for module fxa (read-only).
select 'PASS' as status, 'core present' as check where to_regclass('public.ocued_audit_log') is not null;
