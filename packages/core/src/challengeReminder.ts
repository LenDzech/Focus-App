import { localClock, REMINDER_GRACE_MS } from './reminders';
import { MIN } from './constants';
/**
 * Challenge reminder: while challenges are waiting (a started set not finished, or never-done challenges ready), once an hour from 8 AM to 8 PM,
 * every day. On by default; never during a focus session; can be paused for today. An hour passed while the app was closed is skipped, not sent late.
 */
export const CHALLENGE_REMINDER_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
export interface ChallengeReminderState { day: string | null; handled: number; lastSeen: number | null }
export const emptyChallengeReminderState = (): ChallengeReminderState => ({ day: null, handled: 0, lastSeen: null });
export interface ChallengeWaiting { inSet: number; ready: number }
export function challengeReminderStep(prev: ChallengeReminderState | undefined, o: { now: number; tz?: string; enabled: boolean; pausedDay: string | null; focusActive: boolean; waiting: ChallengeWaiting }):
  { state: ChallengeReminderState; send: { title: string; body: string } | null; skipped: string | null } {
  const p = prev ?? emptyChallengeReminderState(), c = localClock(o.now, o.tz), s: ChallengeReminderState = p.day === c.day ? { ...p } : { day: c.day, handled: 0, lastSeen: p.lastSeen };
  const away = s.lastSeen === null || o.now < s.lastSeen || o.now - s.lastSeen > REMINDER_GRACE_MS; s.lastSeen = o.now;
  const k = CHALLENGE_REMINDER_HOURS.filter(h => h <= c.hour).length; if (k <= s.handled) return { state: s, send: null, skipped: null }; s.handled = k;
  const since = ((c.hour - CHALLENGE_REMINDER_HOURS[k - 1]) * 60 + c.minute) * MIN;
  if (!o.enabled) return { state: s, send: null, skipped: 'off' }; if (o.pausedDay === c.day) return { state: s, send: null, skipped: 'paused' };
  if (away && since > REMINDER_GRACE_MS) return { state: s, send: null, skipped: 'missed' }; if (o.focusActive) return { state: s, send: null, skipped: 'focus' };
  const w = o.waiting; if (w.inSet <= 0 && w.ready <= 0) return { state: s, send: null, skipped: 'nothing-waiting' };
  const body = w.inSet > 0 ? `You have ${w.inSet} challenge${w.inSet === 1 ? '' : 's'} left in the set you started.` : `${w.ready} new challenge${w.ready === 1 ? ' is' : 's are'} ready for you.`;
  return { state: s, send: { title: 'Challenges are waiting', body }, skipped: null };
}
