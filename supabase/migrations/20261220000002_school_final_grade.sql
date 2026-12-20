-- School final grade (Grade 12). Used to identify the graduating cohort for
-- the 1 Dec - 30 Jan bulk graduation reminder.
-- Additive: Grade 12 is the only default for schools where final_grade is NULL.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS final_grade text;

UPDATE public.schools
   SET final_grade = 'Grade 12'
 WHERE final_grade IS NULL
    OR final_grade = 'Form 5';
