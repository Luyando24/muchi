-- Migration: index-backed identifier login lookup
--
-- get_email_by_identifier() compares LOWER(column) = LOWER(identifier). Without
-- matching expression indexes those comparisons fall back to sequential scans
-- over profiles, which becomes a slow, connection-hungry login path whenever the
-- database is under load. These indexes make the lookup O(log n).
--
-- This migration is idempotent and safe to re-run. It also re-asserts the lookup
-- function (matching 20260824000001_fix_unified_auth_identifier_lookup.sql) so a
-- login never depends on that migration having been applied first.

CREATE INDEX IF NOT EXISTS idx_profiles_lower_email
  ON public.profiles (LOWER(email))
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_lower_staff_number
  ON public.profiles (LOWER(staff_number))
  WHERE staff_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_lower_student_number
  ON public.profiles (LOWER(student_number))
  WHERE student_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_lower_username
  ON public.profiles (LOWER(username))
  WHERE username IS NOT NULL;

CREATE OR REPLACE FUNCTION get_email_by_identifier(p_identifier TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_email TEXT;
    v_clean_identifier TEXT;
BEGIN
    IF p_identifier IS NULL OR TRIM(p_identifier) = '' THEN
        RETURN NULL;
    END IF;

    v_clean_identifier := TRIM(p_identifier);

    -- 1. Identifier is an auth.users email (case-insensitive)
    SELECT au.email
    INTO v_email
    FROM auth.users au
    WHERE LOWER(au.email) = LOWER(v_clean_identifier)
    LIMIT 1;

    IF v_email IS NOT NULL THEN
        RETURN v_email;
    END IF;

    -- 2. Identifier is a profiles email (resolves to the linked auth email)
    SELECT au.email
    INTO v_email
    FROM public.profiles p
    JOIN auth.users au ON p.id = au.id
    WHERE LOWER(p.email) = LOWER(v_clean_identifier)
    LIMIT 1;

    IF v_email IS NOT NULL THEN
        RETURN v_email;
    END IF;

    -- 3. Identifier is a staff number, student number, username, or phone number
    SELECT au.email
    INTO v_email
    FROM public.profiles p
    JOIN auth.users au ON p.id = au.id
    WHERE LOWER(p.staff_number) = LOWER(v_clean_identifier)
       OR LOWER(p.student_number) = LOWER(v_clean_identifier)
       OR LOWER(p.username) = LOWER(v_clean_identifier)
       OR p.phone_number = v_clean_identifier
       OR REPLACE(p.phone_number, ' ', '') = REPLACE(v_clean_identifier, ' ', '')
    LIMIT 1;

    RETURN v_email;
END;
$$;

GRANT EXECUTE ON FUNCTION get_email_by_identifier(TEXT) TO anon, authenticated, service_role;
