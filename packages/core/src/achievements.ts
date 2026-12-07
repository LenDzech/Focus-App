import { type SessionRecord, activeDays, addDays, dayKey, streaks } from './history';
export const STREAK_STEPS = [3, 7, 15, 30] as const;
/** How big the celebration is: confetti and fireworks for 3, 15 and 30 days; a smaller treatment for 7 days and a full calendar month. */
export type CelebrationSize = 'big' | 'small';
export const celebrationSize = (id: string): CelebrationSize => (['streak-3', 'streak-15', 'streak-30'].includes(id) ? 'big' : 'small');
const monthName = (ym: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)));
/** Original, transparent milestones: the rule is always shown next to the badge. */
export function achievementInfo(id: string): { label: string; rule: string; size: CelebrationSize } {
  if (id.startsWith('streak-')) { const n = Number(id.slice(7)); return { label: `${n}-day streak`, rule: `Complete at least one session of 25 minutes or more on ${n} calendar days in a row.`, size: celebrationSize(id) }; }
  const ym = id.slice('full-month-'.length); return { label: `Every day of ${monthName(ym)}`, rule: `Complete at least one session of 25 minutes or more on every single day of ${monthName(ym)}.`, size: celebrationSize(id) };
}
/** Milestones the records support right now. Only the longest streak ever reached counts, and a month counts only once every one of its days is covered. */
export function earnedIds(sessions: SessionRecord[], today: string, tz?: string): string[] {
  const days = activeDays(sessions, tz), out: string[] = [], { longest } = streaks(days, today);
  for (const n of STREAK_STEPS) if (longest >= n) out.push(`streak-${n}`);
  for (const ym of new Set([...days].map(d => d.slice(0, 7)))) {
    const n = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
    if (Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`).every(k => days.has(k))) out.push(`full-month-${ym}`);
  }
  return out;
}
/** Adds newly earned milestones. Existing ones are never removed or re-celebrated. Returns the new ids.
 *  Only a milestone reached just now is flagged for a celebration (unseen): a streak that is still running (ends today or yesterday)
 *  or a month whose last day is today or yesterday. One reached long ago (found in older history) is recorded as already seen. */
export function addNewAchievements(have: Record<string, { at: number; seen: boolean }>, sessions: SessionRecord[], now: number, tz?: string): string[] {
  const today = dayKey(now, tz), days = activeDays(sessions, tz), { current } = streaks(days, today), yesterday = addDays(today, -1);
  const reachedNow = (id: string) => id.startsWith('streak-') ? current >= Number(id.slice(7))
    : (() => { const ym = id.slice('full-month-'.length), last = `${ym}-${String(new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`; return last >= yesterday; })();
  const fresh = earnedIds(sessions, today, tz).filter(id => !have[id]); for (const id of fresh) have[id] = { at: now, seen: !reachedNow(id) }; return fresh;
}
export { addDays };
