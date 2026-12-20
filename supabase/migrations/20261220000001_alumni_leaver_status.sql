-- Separate alumni/leaver statuses.
-- enrollment_status is free-text, so no schema constraint change is needed.
-- Legacy 'Graduated' rows are folded into 'Alumni'; the final class name is
-- restored in profiles.grade from the student's latest enrollment when available.

UPDATE public.profiles
   SET enrollment_status = 'Alumni'
 WHERE role = 'student'
   AND (enrollment_status = 'Graduated' OR grade = 'Graduated');

UPDATE public.profiles p
   SET grade = latest.class_name
  FROM (
    SELECT DISTINCT ON (e.student_id)
           e.student_id,
           c.name AS class_name
      FROM public.enrollments e
      JOIN public.classes c ON c.id = e.class_id
     ORDER BY e.student_id, e.academic_year DESC NULLS LAST
  ) latest
 WHERE p.id = latest.student_id
   AND p.grade = 'Graduated';

-- Keep the atomic promotions processor in sync: graduation sets Alumni and
-- leaves grade untouched. Re-declared here so databases that applied the
-- previous migration get the updated behavior.
CREATE OR REPLACE FUNCTION public.process_school_promotions(
  p_school_id uuid,
  p_target_academic_year text,
  p_promotions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  item jsonb;
  v_student_id uuid;
  v_action text;
  v_target_class_id uuid;
  v_enrollment_id uuid;
  v_class_name text;
  v_processed integer := 0;
  v_graduated integer := 0;
BEGIN
  IF p_school_id IS NULL
     OR p_target_academic_year IS NULL
     OR p_target_academic_year = ''
     OR p_promotions IS NULL
     OR jsonb_typeof(p_promotions) <> 'array' THEN
    RAISE EXCEPTION 'Invalid promotions parameters';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_promotions) LOOP
    v_student_id := NULLIF(item->>'studentId', '')::uuid;
    v_action := COALESCE(item->>'action', '');
    v_target_class_id := NULLIF(item->>'targetClassId', '')::uuid;

    IF v_student_id IS NULL THEN
      RAISE EXCEPTION 'Missing studentId in promotions payload';
    END IF;

    IF v_action = 'promote' AND v_target_class_id IS NULL THEN
      -- Graduating: status-only change, final grade/class is preserved
      UPDATE public.profiles
         SET enrollment_status = 'Alumni'
       WHERE id = v_student_id
         AND school_id = p_school_id;

      v_graduated := v_graduated + 1;
    ELSE
      IF v_target_class_id IS NULL THEN
        RAISE NOTICE 'Skipping student % promotion due to missing targetClassId', v_student_id;
        CONTINUE;
      END IF;

      -- 1. Upsert enrollment for target academic year
      SELECT id INTO v_enrollment_id
        FROM public.enrollments
       WHERE student_id = v_student_id
         AND academic_year = p_target_academic_year
       LIMIT 1;

      IF v_enrollment_id IS NOT NULL THEN
        UPDATE public.enrollments
           SET class_id = v_target_class_id,
               status = 'Active'
         WHERE id = v_enrollment_id;
      ELSE
        INSERT INTO public.enrollments (school_id, student_id, class_id, academic_year, status)
        VALUES (p_school_id, v_student_id, v_target_class_id, p_target_academic_year, 'Active')
        RETURNING id INTO v_enrollment_id;
      END IF;

      -- 2. Target class must belong to this school
      SELECT name INTO v_class_name
        FROM public.classes
       WHERE id = v_target_class_id
         AND school_id = p_school_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Target class not found';
      END IF;

      -- 3. Update profile current grade and ensure enrollment status is Active
      UPDATE public.profiles
         SET grade = v_class_name,
             enrollment_status = 'Active'
       WHERE id = v_student_id
         AND school_id = p_school_id;

      -- 4. Auto-subscribe to class subjects (non-critical, mirrors previous behavior)
      BEGIN
        IF EXISTS (SELECT 1 FROM public.class_subjects WHERE class_id = v_target_class_id) THEN
          DELETE FROM public.student_subjects
           WHERE enrollment_id = v_enrollment_id;

          INSERT INTO public.student_subjects (student_id, subject_id, class_id, academic_year, enrollment_id)
          SELECT DISTINCT v_student_id, cs.subject_id, v_target_class_id, p_target_academic_year, v_enrollment_id
            FROM public.class_subjects cs
           WHERE cs.class_id = v_target_class_id
          ON CONFLICT (student_id, subject_id, academic_year) DO NOTHING;
        END IF;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Auto-subject subscription failed during promotion (non-critical): %', SQLERRM;
      END;

      v_processed := v_processed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('processedCount', v_processed, 'graduatedCount', v_graduated);
END;
$$;

REVOKE ALL ON FUNCTION public.process_school_promotions(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_school_promotions(uuid, text, jsonb) TO service_role;
