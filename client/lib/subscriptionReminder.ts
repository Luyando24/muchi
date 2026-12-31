const STORAGE_PREFIX = "school_license_reminder_extension_v1_";
export const SUBSCRIPTION_EXTENSION_MS = 30 * 60 * 1000;
export const SUBSCRIPTION_EXTENSION_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type ExtensionRecord = {
  lastExtendedAt: number;
  hiddenUntil: number;
};

export type SubscriptionReminderExtensionState = {
  hidden: boolean;
  msHiddenRemaining: number;
  canExtend: boolean;
  nextExtendAt: number | null;
  cooldownMsRemaining: number;
};

function readRecord(schoolId: string): ExtensionRecord | null {
  if (!schoolId) return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${schoolId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const lastExtendedAt = Number(parsed?.lastExtendedAt);
    const hiddenUntil = Number(parsed?.hiddenUntil);
    if (!Number.isFinite(lastExtendedAt) || !Number.isFinite(hiddenUntil)) return null;
    return { lastExtendedAt, hiddenUntil };
  } catch {
    return null;
  }
}

function writeRecord(schoolId: string, record: ExtensionRecord): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${schoolId}`, JSON.stringify(record));
  } catch {
    // Storage unavailable; the extension still works for this page session.
  }
}

export function getSubscriptionReminderExtensionState(
  schoolId: string,
  now: number = Date.now()
): SubscriptionReminderExtensionState {
  if (!schoolId) {
    return { hidden: false, msHiddenRemaining: 0, canExtend: false, nextExtendAt: null, cooldownMsRemaining: 0 };
  }
  const record = readRecord(schoolId);
  if (!record) {
    return { hidden: false, msHiddenRemaining: 0, canExtend: true, nextExtendAt: null, cooldownMsRemaining: 0 };
  }
  const hidden = record.hiddenUntil > now;
  const nextExtendAt = record.lastExtendedAt + SUBSCRIPTION_EXTENSION_COOLDOWN_MS;
  const cooldownMsRemaining = Math.max(0, nextExtendAt - now);
  return {
    hidden,
    msHiddenRemaining: hidden ? record.hiddenUntil - now : 0,
    canExtend: cooldownMsRemaining === 0,
    nextExtendAt,
    cooldownMsRemaining,
  };
}

export function extendSubscriptionReminder(
  schoolId: string,
  now: number = Date.now()
): { extended: boolean; hiddenUntil: number | null; nextExtendAt: number | null } {
  if (!schoolId) return { extended: false, hiddenUntil: null, nextExtendAt: null };
  const state = getSubscriptionReminderExtensionState(schoolId, now);
  if (!state.canExtend) {
    return { extended: false, hiddenUntil: null, nextExtendAt: state.nextExtendAt };
  }
  const hiddenUntil = now + SUBSCRIPTION_EXTENSION_MS;
  const nextExtendAt = now + SUBSCRIPTION_EXTENSION_COOLDOWN_MS;
  writeRecord(schoolId, { lastExtendedAt: now, hiddenUntil });
  return { extended: true, hiddenUntil, nextExtendAt };
}

export function formatExtensionAvailableDate(timestamp: number | null | undefined): string {
  if (!timestamp) return "a later date";
  return new Date(timestamp).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
