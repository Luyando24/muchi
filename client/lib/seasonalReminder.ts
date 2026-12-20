import { getLusakaDateParts } from "@shared/promotion-season";

const SNOOZE_STORAGE_PREFIX = "school_seasonal_reminder_v2_";
export const FIRST_SNOOZE_MS = 5 * 60 * 1000;
export const NEXT_SNOOZE_MS = 24 * 60 * 60 * 1000;

type SnoozeRecord = {
  seasonKey: string;
  stage: number;
  until: number;
};

export function getReminderSeasonKey(date: Date = new Date()): string {
  const { year, month } = getLusakaDateParts(date);
  return month === 1 ? `${year - 1}-${year}` : `${year}-${year + 1}`;
}

function readSnoozeRecord(schoolId: string): SnoozeRecord | null {
  if (!schoolId) return null;
  try {
    const raw = localStorage.getItem(`${SNOOZE_STORAGE_PREFIX}${schoolId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.seasonKey !== getReminderSeasonKey()) return null;
    const stage = Number(parsed.stage);
    const until = Number(parsed.until);
    if (!Number.isFinite(stage) || !Number.isFinite(until)) return null;
    return { seasonKey: parsed.seasonKey, stage, until };
  } catch {
    return null;
  }
}

export function getReminderSnoozeState(
  schoolId: string,
  now: number = Date.now()
): { snoozed: boolean; msRemaining: number; stage: number } {
  const record = readSnoozeRecord(schoolId);
  if (!record) return { snoozed: false, msRemaining: 0, stage: 0 };
  if (record.until > now) {
    return { snoozed: true, msRemaining: record.until - now, stage: record.stage };
  }
  return { snoozed: false, msRemaining: 0, stage: record.stage };
}

export function recordReminderDismissal(
  schoolId: string,
  now: number = Date.now()
): { until: number; durationMs: number; stage: number } {
  const existing = readSnoozeRecord(schoolId);
  const previousStage = existing?.stage ?? 0;
  const durationMs = previousStage === 0 ? FIRST_SNOOZE_MS : NEXT_SNOOZE_MS;
  const stage = previousStage + 1;
  const until = now + durationMs;
  try {
    localStorage.setItem(
      `${SNOOZE_STORAGE_PREFIX}${schoolId}`,
      JSON.stringify({ seasonKey: getReminderSeasonKey(new Date(now)), stage, until })
    );
  } catch {
    // Storage unavailable; dismissal still hides the dialog for this session.
  }
  return { until, durationMs, stage };
}

export function getReminderDismissLabel(schoolId: string): string {
  const state = getReminderSnoozeState(schoolId);
  return state.stage === 0 ? "Remind me in 5 minutes" : "Remind me in 24 hours";
}

export function clearReminderSnooze(schoolId: string): void {
  if (!schoolId) return;
  try {
    localStorage.removeItem(`${SNOOZE_STORAGE_PREFIX}${schoolId}`);
  } catch {
    // Ignore storage failures.
  }
}
