-- Controls how a subject's final percentage is derived from nested test types.
--   'average' (default): average of all active tests sat (e.g. Test 1 + 2 + 3)
--   'latest'           : only the most recently sat active test
--
-- Additive and idempotent: existing rows default to 'average', which matches the
-- current "view all tests" behaviour, so no data or report-card output changes on deploy.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS final_score_mode text NOT NULL DEFAULT 'average';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'schools_final_score_mode_check'
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_final_score_mode_check
      CHECK (final_score_mode IN ('average', 'latest'));
  END IF;
END $$;
