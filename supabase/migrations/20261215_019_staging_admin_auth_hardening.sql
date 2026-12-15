begin;

-- Align staging admin authorization with the production security model.
-- Existing staging membership rows represent the currently authorized admin roster.
ALTER TABLE public.admin_users
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'admin',
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.admin_users'::regclass
      AND conname = 'admin_users_role_check'
  ) THEN
    ALTER TABLE public.admin_users
      ADD CONSTRAINT admin_users_role_check CHECK (role IN ('admin'));
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.is_ocued_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = (SELECT auth.uid())
      AND active = true
      AND role = 'admin'
  );
$function$;

REVOKE ALL ON FUNCTION public.is_ocued_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_ocued_admin() TO authenticated;

commit;
