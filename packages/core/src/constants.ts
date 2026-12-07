export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
export const MAX_UNLOCK_MS = 3 * HOUR;
export const DEFAULTS = {
  focusMs: 25 * MIN, rewindMs: 5 * MIN, siteUnlockMs: 60 * MIN, allUnlockMs: 30 * MIN, graceUnlockMs: 30 * MIN, minSiteUnlockMs: 60 * MIN,
  shortBreakMs: 5 * MIN, longBreakMs: 10 * MIN, cooldownMs: 2 * HOUR, questionSec: 30,
  notifyIntervalMs: 5 * MIN, emergencyWaitMs: 5 * MIN,
} as const;

export const FRESH_MATERIAL_MS = 60 * HOUR; // 2.5 days
export const MIN_FOCUS_MS = 25 * MIN, MAX_FOCUS_MS = 180 * MIN; // settings enforce 25-180 min
export const MIN_STREAK_SESSION_MS = MIN_FOCUS_MS;
