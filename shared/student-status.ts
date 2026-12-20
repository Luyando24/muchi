export const STUDENT_ENROLLMENT_STATUSES = [
  "Active",
  "Suspended",
  "Inactive",
  "Leaver",
  "Alumni",
] as const;

export type StudentEnrollmentStatus = (typeof STUDENT_ENROLLMENT_STATUSES)[number];

export const LEGACY_GRADUATED_STATUS = "Graduated";

/**
 * Legacy rows stored graduation in enrollment_status (and grade) as "Graduated".
 * New graduation writes "Alumni"; normalize on read and write so old data keeps working.
 */
export function normalizeStudentEnrollmentStatus(status?: string | null): string | null {
  if (status === null || status === undefined || status === "") return null;
  if (status === LEGACY_GRADUATED_STATUS) return "Alumni";
  return status;
}
