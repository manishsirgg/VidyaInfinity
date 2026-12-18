ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS brochure_file_path text,
  ADD COLUMN IF NOT EXISTS brochure_file_name text,
  ADD COLUMN IF NOT EXISTS brochure_file_url text,
  ADD COLUMN IF NOT EXISTS brochure_uploaded_at timestamptz;

COMMENT ON COLUMN public.courses.brochure_file_path IS 'Storage path for the institute-uploaded course brochure PDF.';
COMMENT ON COLUMN public.courses.brochure_file_name IS 'Original filename of the course brochure PDF.';
COMMENT ON COLUMN public.courses.brochure_file_url IS 'Public URL for the course brochure PDF.';
COMMENT ON COLUMN public.courses.brochure_uploaded_at IS 'Timestamp when the course brochure was uploaded.';
