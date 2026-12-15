-- Production parity for the admin-only University Guidelines workspace.
-- The table is intentionally created empty; no student or existing production rows are modified.
begin;

CREATE TABLE IF NOT EXISTS public.university_guidelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  university_name text NOT NULL,
  course text,
  specialty text NOT NULL DEFAULT 'Ophthalmology',
  title text NOT NULL,
  version_label text NOT NULL,
  effective_from date,
  effective_to date,
  source_url text,
  document_path text,
  summary text,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT university_guidelines_dates CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from),
  CONSTRAINT university_guidelines_path CHECK (document_path IS NULL OR document_path LIKE (id::text || '/%')),
  CONSTRAINT university_guidelines_status_check CHECK (status IN ('draft','published','archived')),
  CONSTRAINT university_guidelines_title_check CHECK (length(btrim(title)) BETWEEN 3 AND 240),
  CONSTRAINT university_guidelines_university_name_check CHECK (length(btrim(university_name)) BETWEEN 2 AND 200),
  CONSTRAINT university_guidelines_version_label_check CHECK (length(btrim(version_label)) BETWEEN 1 AND 80)
);

CREATE INDEX IF NOT EXISTS university_guidelines_lookup_idx
  ON public.university_guidelines (lower(university_name), lower(specialty), status);

ALTER TABLE public.university_guidelines ENABLE ROW LEVEL SECURITY;

-- Supabase default table grants must not expose writes to anonymous visitors.
REVOKE ALL ON TABLE public.university_guidelines FROM anon;
REVOKE TRUNCATE ON TABLE public.university_guidelines FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.university_guidelines TO authenticated;

DROP POLICY IF EXISTS "admins manage university guidelines" ON public.university_guidelines;
CREATE POLICY "admins manage university guidelines"
  ON public.university_guidelines
  FOR ALL TO authenticated
  USING (public.is_ocued_admin())
  WITH CHECK (public.is_ocued_admin());

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES (
  'university-guidelines','university-guidelines',false,20971520,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "admins manage guideline documents" ON storage.objects;
CREATE POLICY "admins manage guideline documents"
  ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'university-guidelines' AND public.is_ocued_admin())
  WITH CHECK (bucket_id = 'university-guidelines' AND public.is_ocued_admin());

commit;