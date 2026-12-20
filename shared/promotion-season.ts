export const PROMOTION_REMINDER_TIME_ZONE = "Africa/Lusaka";

export function getLusakaDateParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const formatted = date.toLocaleString("sv-SE", { timeZone: PROMOTION_REMINDER_TIME_ZONE });
  const [datePart] = formatted.split(" ");
  const [year, month, day] = datePart.split("-").map(Number);
  return { year, month, day };
}

/** Reminder window: 1 December through 30 January (inclusive), Lusaka time. */
export function isPromotionReminderSeason(date: Date = new Date()): boolean {
  const { month, day } = getLusakaDateParts(date);
  return month === 12 || (month === 1 && day <= 30);
}

function parseAcademicYear(value?: string | number | null): number | null {
  if (value === null || value === undefined) return null;
  const match = String(value).match(/(\d{4})/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  return Number.isNaN(year) ? null : year;
}

/**
 * Default academic year students should be moved into.
 * In December the target is the coming year; in January the current year.
 * Works even if the school has not yet rolled its academic_year setting over.
 */
export function getPromotionSeasonTargetYear(
  schoolAcademicYear?: string | number | null,
  date: Date = new Date()
): string {
  const { year, month } = getLusakaDateParts(date);
  const settingYear = parseAcademicYear(schoolAcademicYear);

  if (settingYear === null) {
    return String(month === 12 ? year + 1 : year);
  }
  if (month === 12) {
    return String(Math.max(settingYear, year + 1));
  }
  if (month === 1) {
    return String(Math.max(settingYear, year));
  }
  return String(settingYear + 1);
}
