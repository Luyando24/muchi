-- Migration: Repair get_school_grade_combos after live-schema drift
--
-- The 2026-11-11 optimization read enrollments.school_id, but production's
-- enrollments table has no such column. PL/pgSQL parses bodies at execution
-- time, so the function was created successfully yet raised
-- `column e.school_id does not exist` on every call. Report-card combo
-- discovery caught that error and returned an empty set, which surfaced in the
-- UI as "0 / 0 classes — Complete" and prevented the scheduler from finding any
-- work to pre-compute.
--
-- Enrollment rows are already scoped by p_class_ids (classes belong to a single
-- school), so the school filter is applied on student_grades instead.

CREATE OR REPLACE FUNCTION public.get_school_grade_combos(
  p_school_id uuid,
  p_class_ids uuid[]
)
RETURNS TABLE (
  class_id      uuid,
  term          text,
  exam_type     text,
  academic_year text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET work_mem = '16MB'
AS $$
BEGIN
  IF p_school_id IS NULL OR p_class_ids IS NULL OR cardinality(p_class_ids) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT
    e.class_id,
    sg.term,
    sg.exam_type,
    sg.academic_year
  FROM public.enrollments e
  JOIN public.student_grades sg
    ON sg.student_id = e.student_id
   AND sg.academic_year = e.academic_year
  WHERE e.class_id = ANY(p_class_ids)
    AND sg.school_id = p_school_id
    AND sg.status IN ('Submitted', 'Published');
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_school_grade_combos(uuid, uuid[]) TO service_role;
