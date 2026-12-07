import type { GateData } from './gateCore';
import { MIN } from './constants';
import { dayKey } from './history';

/** Short encouragement moments, derived only from what was actually recorded (never invented).
 *  Each has a stable id, so a screen shows it at most once (screens remember the ids they showed, including across restarts). */
export type CheerKind = 'focus-start' | 'focus-done' | 'focus-pair' | 'break-start';
export interface Cheer { id: string; kind: CheerKind; at: number; minutes?: number; inRow?: number }
/** Only moments this recent are offered, so opening the app later does not replay old ones. */
export const CHEER_WINDOW_MS = 3 * MIN;

/** Newest first. "focus-pair" marks the second normally completed session in a row on the same day (once per run of sessions). */
export function recentCheers(d: Pick<GateData, 'sessions' | 'timer' | 'activeBreak'>, now: number, tz?: string): Cheer[] {
  const out: Cheer[] = [], t = d.timer;
  if (t.status !== 'idle' && t.startedAt !== null && now - t.startedAt < CHEER_WINDOW_MS) out.push({ id: `start-${t.startedAt}`, kind: 'focus-start', at: t.startedAt, minutes: Math.round(t.originalMs / MIN) });
  if (d.activeBreak.until !== null && d.activeBreak.until > now) out.push({ id: `break-${d.activeBreak.until}`, kind: 'break-start', at: now });
  const sorted = [...d.sessions].sort((a, b) => a.endedAt - b.endedAt);
  sorted.forEach((s, i) => {
    if (s.outcome !== 'completed' || now - s.endedAt >= CHEER_WINDOW_MS || s.endedAt > now) return;
    const day = dayKey(s.endedAt, tz); let inRow = 1;
    for (let j = i - 1; j >= 0 && sorted[j].outcome === 'completed' && dayKey(sorted[j].endedAt, tz) === day; j--) inRow++;
    out.push({ id: `done-${s.id}`, kind: inRow === 2 ? 'focus-pair' : 'focus-done', at: s.endedAt, minutes: Math.round(s.actualMs / MIN), inRow });
  });
  return out.sort((a, b) => b.at - a.at);
}
