-- Migration: Disk I/O reduction through index consolidation
--
-- Every extra index on a hot table multiplies WAL volume and index page writes
-- on each INSERT/UPDATE. These steps only remove indexes that are provably
-- redundant (exact duplicates, or a strict leading-column prefix of a wider
-- index on the same table) and add a trigger that skips no-op attendance
-- rewrites. No table data is modified or deleted.

-- ============================================================================
-- 1. Drop prefix-redundant indexes
--    Postgres can satisfy a prefix scan with the wider index, so keeping both
--    only increases write amplification. Each drop is guarded by the existence
--    of the covering index.
-- ============================================================================
DO $$
BEGIN
  -- profiles: (school_id) and (school_id, role) are both prefixes of
  -- (school_id, role, full_name)
  IF to_regclass('public.idx_profiles_school_role_full_name') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_profiles_school_id;
    DROP INDEX IF EXISTS public.idx_profiles_school_role;
  END IF;

  -- enrollments: (student_id) is a prefix of (student_id, academic_year)
  IF to_regclass('public.idx_enrollments_student_year') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_enrollments_student_id;
  END IF;

  -- student_grades: (student_id) is a prefix of
  -- (student_id, academic_year, term, exam_type)
  IF to_regclass('public.idx_grades_student_lookup') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_grades_student_id;
  END IF;

  -- attendance: (student_id) is covered by the unique constraint index on
  -- (student_id, date)
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'attendance_student_id_date_key'
  ) THEN
    DROP INDEX IF EXISTS public.idx_attendance_student_id;
  END IF;
END $$;

-- ============================================================================
-- 2. Drop exact duplicate indexes
--    The performance advisor reported duplicate pairs (notably on
--    public.assignments). Rather than guess index names, find btree indexes on
--    the same table with identical definition and keep a single copy. Constraint-
--    backed indexes (primary keys, uniques) are never dropped.
-- ============================================================================
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    WITH idx AS (
      SELECT
        i.indexrelid,
        i.indrelid,
        i.indkey::text    AS indkey,
        i.indnkeyatts     AS indnkeyatts,
        i.indclass::text  AS indclass,
        i.indoption::text AS indoption,
        i.indexprs::text  AS indexprs,
        i.indpred::text   AS indpred,
        i.indisunique,
        i.indnullsnotdistinct AS indnullsnotdistinct,
        c.conindid        AS constraint_index
      FROM pg_index i
      JOIN pg_class t       ON t.oid = i.indrelid
      JOIN pg_namespace n   ON n.oid = t.relnamespace
      JOIN pg_class ic      ON ic.oid = i.indexrelid
      JOIN pg_am am         ON am.oid = ic.relam
      LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid
      WHERE n.nspname = 'public'
        AND am.amname = 'btree'
        AND NOT i.indisprimary
    ),
    ranked AS (
      SELECT *,
        row_number() OVER (
          PARTITION BY indrelid, indkey, indnkeyatts, indclass, indoption,
                       indexprs, indpred, indisunique, indnullsnotdistinct
          ORDER BY (constraint_index IS NOT NULL) DESC, indexrelid
        ) AS rn
      FROM idx
    )
    SELECT indexrelid::regclass AS idx_name
    FROM ranked
    WHERE rn > 1
      AND constraint_index IS NULL
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS %s', r.idx_name);
    RAISE NOTICE 'Dropped duplicate index %', r.idx_name;
  END LOOP;
END $$;

-- ============================================================================
-- 3. Skip no-op attendance rewrites
--    Saving a class register upserts every student row with a fresh
--    updated_at. Re-saving an unchanged register should not dirty heap pages,
--    WAL, and every attendance index. Mirror the existing student_grades guard.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.trg_attendance_suppress_unchanged()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.school_id     IS NOT DISTINCT FROM NEW.school_id
     AND OLD.student_id IS NOT DISTINCT FROM NEW.student_id
     AND OLD.class_id   IS NOT DISTINCT FROM NEW.class_id
     AND OLD.date       IS NOT DISTINCT FROM NEW.date
     AND OLD.status     IS NOT DISTINCT FROM NEW.status
     AND OLD.remarks    IS NOT DISTINCT FROM NEW.remarks
     AND OLD.recorded_by IS NOT DISTINCT FROM NEW.recorded_by
     AND OLD.academic_year IS NOT DISTINCT FROM NEW.academic_year
     AND OLD.term       IS NOT DISTINCT FROM NEW.term THEN
    RETURN NULL;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_suppress_unchanged_attendance ON public.attendance;
CREATE TRIGGER trg_suppress_unchanged_attendance
BEFORE UPDATE ON public.attendance
FOR EACH ROW
EXECUTE FUNCTION public.trg_attendance_suppress_unchanged();
