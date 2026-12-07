import { MIN } from './constants';
import { dayKey } from './history';

/**
 * Focus reminders (desktop app). Monday to Saturday at 8:00, 11:00, 14:00, 17:00 and 20:00 local time, only while the day's
 * recorded focus time is under 60 minutes, never during a Focus session, never after 22:00 and never on Sunday.
 *
 * Each slot is decided once, the first time the app looks after it passes:
 *  - the app was running at that moment: send if eligible, otherwise drop the slot (it is not sent later, e.g. when a session ends);
 *  - the app was closed or the computer asleep: at most one catch-up per day, sent at once if eligible (8:00–22:00, reminders on and
 *    not paused for today, no session running, under 60 minutes), otherwise dropped. Later regular slots carry on as usual.
 */
export const REMINDER_HOURS = [8, 11, 14, 17, 20] as const;
export const REMINDER_LAST_HOUR = 22; // nothing is sent from 22:00
export const REMINDER_GOAL_MS = 60 * MIN;
/** A slot is "on time" when the app looked within this long before it (the app ticks every second; saves at least every 30 s). */
export const REMINDER_GRACE_MS = 3 * MIN;

export interface ReminderState { day: string | null; handled: number; lastSeen: number | null; catchUpDay: string | null; sent: string[] }
export const emptyReminderState = (): ReminderState => ({ day: null, handled: 0, lastSeen: null, catchUpDay: null, sent: [] });

/** `art` names a 3D image (Microsoft Fluent Emoji, MIT) shipped with the desktop app; `emoji` is the plain glyph used where images can't be shown. */
export interface ReminderMessage { id: string; emoji: string; art: string; title: string; body: string }
export const REMINDER_MESSAGES: readonly ReminderMessage[] = [
  { id: 'seedling', emoji: '🌱', art: 'seedling', title: 'A small start counts', body: 'Even ten quiet minutes grow into something. Start a session whenever it suits you.' },
  { id: 'tea', emoji: '☕', art: 'hot_beverage', title: 'Got a moment?', body: 'A short Focus session could fit nicely right now.' },
  { id: 'headphones', emoji: '🎧', art: 'headphone', title: 'Time for a little focus?', body: 'Pick one thing and give it a few unhurried minutes.' },
  { id: 'books', emoji: '📚', art: 'books', title: 'Your notes are here when you are', body: 'Whenever you feel ready, a session is one click away.' },
  { id: 'sun', emoji: '🌤️', art: 'sun_behind_small_cloud', title: 'A fresh stretch of the day', body: 'A good moment to begin something small.' },
  { id: 'puzzle', emoji: '🧩', art: 'puzzle_piece', title: 'One piece at a time', body: 'A single session is plenty to move things along.' },
  { id: 'target', emoji: '🎯', art: 'bullseye', title: 'One thing, a few minutes', body: 'Choose a small target and start when you like.' },
  { id: 'wave', emoji: '🌊', art: 'water_wave', title: 'Ease into it', body: 'No pressure. A gentle session can begin whenever you are.' },
  { id: 'plant', emoji: '🪴', art: 'potted_plant', title: 'There is still time today', body: 'A few focused minutes could be a nice part of it.' },
  { id: 'sparkles', emoji: '✨', art: 'sparkles', title: 'Showing up is the hard part', body: 'Start small. Any session you begin is worth it.' },
  { id: 'leaf', emoji: '🍃', art: 'leaf_fluttering_in_wind', title: 'Take a breath, then begin', body: 'A calm few minutes on one task is a fine way to spend part of today.' },
];

/** Local weekday (0 = Sunday), hour and minute of a moment, in `tz` (the device's zone when undefined). */
export function localClock(ts: number, tz?: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { day: dayKey(ts, tz), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), hour: Number(p.hour) % 24, minute: Number(p.minute) };
}
export const slotsPassed = (weekday: number, hour: number) => (weekday === 0 ? 0 : REMINDER_HOURS.filter(h => h <= hour).length);

/** Picks a message not yet used today; which one comes first shifts from day to day. */
export function pickReminder(sentToday: readonly string[], day: string): ReminderMessage {
  const n = REMINDER_MESSAGES.length, seed = day.split('-').reduce((a, x) => a * 31 + Number(x), 7);
  for (let i = 0; i < n; i++) { const m = REMINDER_MESSAGES[(seed + sentToday.length * 4 + i) % n]; if (!sentToday.includes(m.id)) return m; }
  return REMINDER_MESSAGES[seed % n];
}

export interface ReminderInput { now: number; tz?: string; enabled: boolean; pausedDay: string | null; focusActive: boolean; todayFocusMs: number }
export type ReminderSkip = 'disabled' | 'paused-today' | 'session-active' | 'goal-reached' | 'too-late' | 'catch-up-used';
export interface ReminderStep { state: ReminderState; send: null | { kind: 'scheduled' | 'catch-up'; slotHour: number; message: ReminderMessage }; skipped: null | { slotHour: number; why: ReminderSkip } }

export function reminderStep(prev: ReminderState, o: ReminderInput): ReminderStep {
  const c = localClock(o.now, o.tz);
  const s: ReminderState = prev.day === c.day ? { ...prev, sent: [...prev.sent] } : { day: c.day, handled: 0, lastSeen: prev.lastSeen, catchUpDay: prev.catchUpDay, sent: [] };
  const awayBefore = s.lastSeen === null || o.now < s.lastSeen || o.now - s.lastSeen > REMINDER_GRACE_MS;
  s.lastSeen = o.now;
  const k = slotsPassed(c.weekday, c.hour);
  if (k <= s.handled) return { state: s, send: null, skipped: null };
  s.handled = k; // this slot (and any earlier one missed today) is decided now, once
  const slotHour = REMINDER_HOURS[k - 1], sinceSlot = (c.hour - slotHour) * 60 + c.minute;
  const late = awayBefore && sinceSlot * MIN > REMINDER_GRACE_MS; // the app wasn't running when the slot passed
  const why: ReminderSkip | null = !o.enabled ? 'disabled' : o.pausedDay === c.day ? 'paused-today' : o.focusActive ? 'session-active'
    : o.todayFocusMs >= REMINDER_GOAL_MS ? 'goal-reached' : c.hour >= REMINDER_LAST_HOUR || c.hour < REMINDER_HOURS[0] ? 'too-late'
    : late && s.catchUpDay === c.day ? 'catch-up-used' : null;
  if (why) return { state: s, send: null, skipped: { slotHour, why } };
  if (late) s.catchUpDay = c.day;
  const message = pickReminder(s.sent, c.day); s.sent.push(message.id);
  return { state: s, send: { kind: late ? 'catch-up' : 'scheduled', slotHour, message }, skipped: null };
}

/**
 * Material reminders: when the current material batch has been unpassed for 2.5 days (and no newer material has been added since),
 * a short, encouraging notification every two hours on the local clock at 8, 10, 12, 14, 16, 18 and 20 h. Each slot is decided once when
 * it passes; slots missed while the app was closed or asleep are skipped (no catch-up bursts), and a slot during a quiz is skipped too.
 */
export const BATCH_REMINDER_HOURS = [8, 10, 12, 14, 16, 18, 20] as const;
export interface BatchReminderState { day: string | null; handled: number; lastSeen: number | null; sent: string[] }
export const emptyBatchReminderState = (): BatchReminderState => ({ day: null, handled: 0, lastSeen: null, sent: [] });
export const BATCH_REMINDER_MESSAGES: readonly { id: string; title: string; body: string }[] = [
  { id: 'b-pick', title: 'Your material is waiting', body: 'A short quiz now keeps it fresh. Tap to pick up where you left off.' },
  { id: 'b-few', title: 'A few questions to go', body: 'Every right answer brings you closer to new material.' },
  { id: 'b-steady', title: 'Steady wins', body: 'One quiz on your current material is plenty for now.' },
  { id: 'b-back', title: 'Ready for a quick round?', body: 'Your questions are right where you left them.' },
  { id: 'b-almost', title: 'Keep the momentum', body: 'Finish this material and the next one opens up.' },
  { id: 'b-small', title: 'Small steps count', body: 'Two minutes of questions now makes the next ones easier.' },
  { id: 'b-you', title: 'You know more than you think', body: 'Give your current material another go when it suits you.' },
  { id: 'b-calm', title: 'No rush, just a nudge', body: 'Your quiz is one tap away whenever you are ready.' },
];
export function batchReminderStep(prev: BatchReminderState, o: { now: number; tz?: string; enabled: boolean; overdue: boolean; quizActive: boolean }): { state: BatchReminderState; send: null | { slotHour: number; title: string; body: string }; skipped: null | { slotHour: number; why: 'disabled' | 'not-due' | 'quiz' | 'missed' } } {
  const c = localClock(o.now, o.tz);
  const s: BatchReminderState = prev.day === c.day ? { ...prev, sent: [...prev.sent] } : { day: c.day, handled: 0, lastSeen: prev.lastSeen, sent: [] };
  const away = s.lastSeen === null || o.now < s.lastSeen || o.now - s.lastSeen > REMINDER_GRACE_MS; s.lastSeen = o.now;
  const k = BATCH_REMINDER_HOURS.filter(h => h <= c.hour).length;
  if (k <= s.handled) return { state: s, send: null, skipped: null };
  s.handled = k; const slotHour = BATCH_REMINDER_HOURS[k - 1], since = ((c.hour - slotHour) * 60 + c.minute) * MIN;
  const why = !o.enabled ? 'disabled' : !o.overdue ? 'not-due' : away && since > REMINDER_GRACE_MS ? 'missed' : o.quizActive ? 'quiz' : null;
  if (why) return { state: s, send: null, skipped: { slotHour, why } };
  const n = BATCH_REMINDER_MESSAGES.length, seed = c.day.split('-').reduce((a, x) => a * 31 + Number(x), 3);
  let m = BATCH_REMINDER_MESSAGES[(seed + s.sent.length) % n]; for (let i = 0; i < n && s.sent.includes(m.id); i++) m = BATCH_REMINDER_MESSAGES[(seed + s.sent.length + i + 1) % n];
  s.sent.push(m.id); return { state: s, send: { slotHour, title: m.title, body: m.body }, skipped: null };
}
