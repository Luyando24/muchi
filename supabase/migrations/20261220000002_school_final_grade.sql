-- School final grade (e.g. Grade 12 or Form 5). Used to identify the
-- graduating cohort for the 1 Dec - 30 Jan bulk graduation reminder.
-- Additive: the app infers and persists a default (Form 5 when classes use
-- Form naming, otherwise Grade 12) for schools where final_grade is NULL.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS final_grade text;

UPDATE public.schools s
   SET final_grade = CASE
         WHEN EXISTS (
           SELECT 1 FROM public.classes c
            WHERE c.school_id = s.id
              AND (COALESCE(c.level, '') ILIKE '%form%' OR c.name ILIKE '%form%')
         ) THEN 'Form 5'
         ELSE 'Grade 12'
       END
 WHERE s.final_grade IS NULL;
