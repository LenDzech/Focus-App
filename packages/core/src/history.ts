import type { Outcome } from './timer';
import { MIN_STREAK_SESSION_MS } from './constants';
export interface SessionRecord { id: string; startedAt: number; endedAt: number; plannedMs: number; actualMs: number; outcome: Outcome }
export const dayKey = (ts: number, tz?: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
const toUtc = (k: string) => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (k: string, n: number) => fromUtc(toUtc(k) + n * 86_400_000);
/** A session qualifies for streaks if normally completed AND planned for at least 25 minutes. */
export const qualifiesForStreak = (s: SessionRecord) => s.outcome === 'completed' && s.plannedMs >= MIN_STREAK_SESSION_MS;
/** Active day = at least one qualifying session. Stopped / idle-stopped / shorter sessions never count. */
export function activeDays(sessions: SessionRecord[], tz?: string): Set<string> {
  return new Set(sessions.filter(qualifiesForStreak).map(s => dayKey(s.endedAt, tz)));
}
export function streaks(days: Set<string>, today: string): { current: number; longest: number } {
  let current = 0, k = days.has(today) ? today : addDays(today, -1);
  while (days.has(k)) { current++; k = addDays(k, -1); }
  let longest = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue; // not a run start
    let n = 0, c = d; while (days.has(c)) { n++; c = addDays(c, 1); }
    longest = Math.max(longest, n);
  }
  return { current, longest };
}
export interface MonthStats { completed: number; totalMs: number; activeDays: string[]; daysInMonth: number; hasData: boolean }
export function monthStats(sessions: SessionRecord[], year: number, month1: number, tz?: string): MonthStats {
  const prefix = `${year}-${String(month1).padStart(2, '0')}-`;
  const inMonth = sessions.filter(s => s.outcome === 'completed' && dayKey(s.endedAt, tz).startsWith(prefix));
  return {
    completed: inMonth.length, totalMs: inMonth.reduce((a, s) => a + s.actualMs, 0),
    activeDays: [...new Set(inMonth.filter(qualifiesForStreak).map(s => dayKey(s.endedAt, tz)))].sort(),
    daysInMonth: new Date(Date.UTC(year, month1, 0)).getUTCDate(), hasData: sessions.some(s => dayKey(s.endedAt, tz).startsWith(prefix)),
  };
}
/** Rolling seven days ending today. null = no recorded sessions that day (shown as "no data"). */
export function rollingSeven(sessions: SessionRecord[], today: string, tz?: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6);
    const s = sessions.filter(r => dayKey(r.endedAt, tz) === day);
    return { day, completed: s.length ? s.filter(r => r.outcome === 'completed').length : null, totalMs: s.length ? s.filter(r => r.outcome === 'completed').reduce((a, r) => a + r.actualMs, 0) : null };
  });
}
export const STREAK_MILESTONES = [3, 7, 15] as const;
export function earnedMilestones(days: Set<string>, today: string, tz?: string): string[] {
  const out: string[] = [];
  const { longest } = streaks(days, today);
  for (const m of STREAK_MILESTONES) if (longest >= m) out.push(`streak-${m}`);
  const months = new Set([...days].map(d => d.slice(0, 7)));
  for (const ym of months) {
    const [y, m] = ym.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`).every(d => days.has(d))) out.push(`full-month-${ym}`);
  }
  return out;
}
