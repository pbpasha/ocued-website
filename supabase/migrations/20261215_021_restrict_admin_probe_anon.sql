begin;

-- The admin predicate is used by signed-in application sessions only.
-- Remove any explicit legacy anon grant left by earlier deployments.
REVOKE ALL ON FUNCTION public.is_ocued_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_ocued_admin() TO authenticated;

commit;
