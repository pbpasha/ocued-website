-- TEST FIXTURE preflight for module fxb (read-only).
select 'PASS' as status, 'core present' as check where to_regclass('public.ocued_audit_log') is not null;
