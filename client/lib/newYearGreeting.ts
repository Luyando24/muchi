import { getLusakaDateParts } from "@shared/promotion-season";

const SEEN_STORAGE_KEY = "muchii_new_year_greeting_seen_v1";

let memorySeenSeasonKey: string | null = null;

export type NewYearGreeting = {
  seasonKey: string;
  year: number;
};

/**
 * December and January belong to the same New Year season, so a user who sees
 * the greeting in December is not shown it again in January.
 */
export function getNewYearGreeting(date: Date = new Date()): NewYearGreeting | null {
  const { year, month } = getLusakaDateParts(date);
  if (month !== 12 && month !== 1) return null;
  if (month === 12) {
    return { seasonKey: `${year}-${year + 1}`, year: year + 1 };
  }
  return { seasonKey: `${year - 1}-${year}`, year };
}

export function hasSeenNewYearGreeting(seasonKey: string): boolean {
  if (memorySeenSeasonKey === seasonKey) return true;
  try {
    return localStorage.getItem(SEEN_STORAGE_KEY) === seasonKey;
  } catch {
    return false;
  }
}

/** Returns the greeting to show and records it as seen, or null if not due. */
export function claimNewYearGreeting(date: Date = new Date()): NewYearGreeting | null {
  const greeting = getNewYearGreeting(date);
  if (!greeting) return null;
  if (hasSeenNewYearGreeting(greeting.seasonKey)) return null;
  memorySeenSeasonKey = greeting.seasonKey;
  try {
    localStorage.setItem(SEEN_STORAGE_KEY, greeting.seasonKey);
  } catch {
    // Storage unavailable; the in-memory guard still prevents repeats this session.
  }
  return greeting;
}
