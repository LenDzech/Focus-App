import { DEFAULTS } from './constants';
export interface CooldownState { until: number | null; hardQuizDue: boolean; lastSeen: number }
export const emptyCooldown = (): CooldownState => ({ until: null, hardQuizDue: false, lastSeen: 0 });
/** Guards against the clock moving backwards between observations. */
export const effectiveNow = (s: CooldownState, now: number) => Math.max(now, s.lastSeen);
export function startCooldown(s: CooldownState, now: number): CooldownState {
  const n = effectiveNow(s, now);
  return { until: n + DEFAULTS.cooldownMs, hardQuizDue: true, lastSeen: n };
}
export type CooldownStatus = 'none' | 'cooling' | 'hard-quiz-due';
export function cooldownStatus(s: CooldownState, now: number): CooldownStatus {
  const n = effectiveNow(s, now);
  if (s.until !== null && n < s.until) return 'cooling';
  return s.hardQuizDue ? 'hard-quiz-due' : 'none';
}
export const cooldownRemainingMs = (s: CooldownState, now: number) =>
  s.until === null ? 0 : Math.max(0, s.until - effectiveNow(s, now));
export const observe = (s: CooldownState, now: number): CooldownState => ({ ...s, lastSeen: effectiveNow(s, now) });
export const clearHardQuiz = (s: CooldownState): CooldownState => ({ ...s, until: null, hardQuizDue: false });
export type HardQuizPlan = { count: number; required: number } | { needMoreMaterial: true; available: number };
/** Required correct answers for `n` questions under the harder quiz's 28-of-30 rule, rounded up to a whole question (25 -> 24, 10 -> 10). */
export const hardRequired = (n: number) => Math.floor((28 * n + 29) / 30);
/** 30 questions needing 28 when at least 30 are available; with fewer, every available question, needing 28/30 of them (rounded up). */
export function planHardQuiz(distinctAvailable: number): HardQuizPlan {
  if (distinctAvailable >= 30) return { count: 30, required: 28 };
  if (distinctAvailable >= 1) return { count: distinctAvailable, required: hardRequired(distinctAvailable) };
  return { needMoreMaterial: true, available: distinctAvailable };
}
