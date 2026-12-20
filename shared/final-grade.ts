export const FINAL_GRADE_OPTIONS = ["Grade 12", "Form 5"] as const;
export const DEFAULT_FINAL_GRADE = "Grade 12";
export const FORM_FINAL_GRADE = "Form 5";

export function normalizeFinalGrade(value?: string | null): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === "" ? null : trimmed;
}

export function extractGradeLevelNumber(value?: string | null): number | null {
  if (value === null || value === undefined) return null;
  const match = String(value).match(/\d+/);
  if (!match) return null;
  const parsed = parseInt(match[0], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

export function inferDefaultFinalGrade(
  classes: Array<{ name?: string | null; level?: string | null }> = []
): string {
  const usesFormNaming = classes.some((cls) =>
    /\bform\b/i.test(`${cls?.level || ""} ${cls?.name || ""}`)
  );
  return usesFormNaming ? FORM_FINAL_GRADE : DEFAULT_FINAL_GRADE;
}

export function resolveFinalGrade(
  configured: string | null | undefined,
  classes: Array<{ name?: string | null; level?: string | null }> = []
): string {
  return normalizeFinalGrade(configured) || inferDefaultFinalGrade(classes);
}

export function isClassAtFinalGrade(
  cls: { name?: string | null; level?: string | null } | null | undefined,
  finalGrade: string
): boolean {
  if (!cls) return false;
  const finalLevel = extractGradeLevelNumber(finalGrade);
  const classLevel = extractGradeLevelNumber(cls.level) ?? extractGradeLevelNumber(cls.name);
  if (finalLevel !== null && classLevel !== null) {
    return finalLevel === classLevel;
  }
  const target = finalGrade.trim().toLowerCase();
  const className = String(cls.name || cls.level || "").trim().toLowerCase();
  return className !== "" && (className === target || className.startsWith(`${target} `) || className.startsWith(target) && /\d/.test(className.slice(target.length, target.length + 1)));
}

export function isGradeLabelAtFinalGrade(
  grade: string | null | undefined,
  finalGrade: string
): boolean {
  if (!grade) return false;
  const trimmed = grade.trim();
  if (trimmed.toLowerCase() === "graduated") return false;
  const finalLevel = extractGradeLevelNumber(finalGrade);
  const gradeLevel = extractGradeLevelNumber(trimmed);
  if (finalLevel !== null && gradeLevel !== null) {
    return finalLevel === gradeLevel;
  }
  return trimmed.toLowerCase().startsWith(finalGrade.trim().toLowerCase());
}
