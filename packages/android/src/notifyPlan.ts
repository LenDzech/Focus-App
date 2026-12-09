/**
 * What the phone shows and sends while the app is closed, worked out in advance (Android runs no app code then, so the native side,
 * FocusNotifyPlugin.java, is handed this plan and follows it with exact alarms):
 * - the timer: the current phase and, with Auto-Pomodoro, the phases that follow, simulated with the same core rules the app uses;
 * - an alert when each phase ends;
 * - focus reminders (the desktop's schedule: Monday to Saturday at 8, 11, 14, 17 and 20 h until 60 minutes of focus that day),
 *   material reminders (every two hours from 8 to 20 h once the current material is 2.5 days old), scheduled sessions, and the practice
 *   reminder (off by default; the same slots, until the weekly practice goals are met, counting checked work only).
 * When the app opens again, replayTransitions() applies the phase changes the alarms stood in for, so app and notifications agree.
 */
import * as C from '@focus/core';

export interface NotifyPrefs { timer: boolean; alerts: boolean; focusReminders: boolean; materialReminders: boolean; remindersPausedDay: string | null; practiceReminders: boolean; practicePausedDay: string | null }
export const defaultNotifyPrefs = (): NotifyPrefs => ({ timer: true, alerts: true, focusReminders: true, materialReminders: true, remindersPausedDay: null, practiceReminders: false, practicePausedDay: null });
export const readNotifyPrefs = (x: any): NotifyPrefs => ({ ...defaultNotifyPrefs(), ...(x && typeof x === 'object' ? x : {}) });
export interface Phase { kind: 'focus' | 'break'; start: number; end: number; auto: boolean; title: string }
export interface Alert { id: string; at: number; channel: 'alerts' | 'reminders'; title: string; body: string }
export interface NotifyPlan { sig: string; made: number; phases: Phase[]; paused: { kind: 'focus' | 'break'; remainingMs: number; title: string } | null; transitions: number[]; alerts: Alert[] }

const HORIZON_MS = 3 * 24 * 60 * C.MIN, MAX_PHASES = 16, MAX_ALERTS = 48;
const mins = (ms: number) => Math.round(ms / C.MIN);
/** Which saved timer state a plan was made from; a plan only applies to that state. */
export const timerSig = (d: C.GateData) => JSON.stringify([d.timer, d.activeBreak, d.timerAt ?? 0, !!d.focusSettings.autoPomodoro]);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** The timestamp of hour:minute local time, `days` days after the day of `now` (device time zone). */
export function localAt(now: number, days: number, hour: number, minute = 0): number { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d.getTime(); }

/** The timer from now on: its phases (following Auto-Pomodoro), or a paused phase. */
function simulate(data: C.GateData, now: number, tz?: string) {
  const d = clone(data); let clock = now; const core = new C.FocusCore(d, { now: () => clock, commit() {}, tz }); core.tick();
  const phases: Phase[] = [], transitions: number[] = []; let paused: NotifyPlan['paused'] = null;
  for (let i = 0; i < MAX_PHASES; i++) {
    const ph = C.currentPhase(d, clock);
    if (ph.kind === 'idle') break;
    if (ph.kind === 'focus') {
      if (d.timer.status === 'paused') { paused = { kind: 'focus', remainingMs: C.remainingMs(d.timer, clock), title: 'Focus paused' }; break; }
      phases.push({ kind: 'focus', start: d.timer.startedAt ?? clock, end: d.timer.endsAt!, auto: ph.auto, title: 'Focus' });
    } else {
      if (d.activeBreak.until === null) { paused = { kind: 'break', remainingMs: d.activeBreak.pausedMs ?? 0, title: 'Break paused' }; break; }
      phases.push({ kind: 'break', start: d.activeBreak.startedAt ?? clock, end: d.activeBreak.until, auto: ph.auto, title: d.activeBreak.auto ? 'Automatic break' : 'Break' });
    }
    const end = phases[phases.length - 1].end, next = C.nextAutoTransition(d, clock);
    if (!next || next.at !== end || end - now > HORIZON_MS) break;
    clock = end; core.tick(); transitions.push(end);
  }
  return { phases, transitions, paused };
}

function phaseAlerts(phases: Phase[], data: C.GateData): Alert[] {
  return phases.map((p, i) => {
    const next = phases[i + 1] && phases[i + 1].start === p.end ? phases[i + 1] : null;
    if (p.kind === 'focus') return { id: `end-${p.end}`, at: p.end, channel: 'alerts' as const, title: 'Focus session complete',
      body: next ? `Nice work. Your ${mins(next.end - next.start)}-minute break starts now.` : 'Nice work. Open Focus to take your break.' };
    return { id: `end-${p.end}`, at: p.end, channel: 'alerts' as const, title: 'Break over',
      body: next ? `Your next ${mins(next.end - next.start)}-minute focus session starts now.` : `Ready for the next session? It is ${mins(data.focusSettings.focusMs)} minutes.` };
  });
}

/** Focus reminders from now on: the desktop's slots, skipped on Sundays, while focusing, after the day's 60 minutes, and on a paused day. */
function focusReminders(data: C.GateData, now: number, phases: Phase[], prefs: NotifyPrefs, tz?: string): Alert[] {
  const out: Alert[] = [];
  for (let k = 0; k < 3; k++) {
    const day = C.dayKey(localAt(now, k, 12), tz), sent: string[] = [];
    if (prefs.remindersPausedDay === day) continue;
    for (const h of C.REMINDER_HOURS) {
      const at = localAt(now, k, h); if (at <= now || new Date(at).getDay() === 0) continue;
      if (phases.some(p => p.kind === 'focus' && p.start <= at && at < p.end)) continue; // never during a session
      const done = data.sessions.filter(s => C.dayKey(s.endedAt, tz) === day).reduce((a, s) => a + s.actualMs, 0)
        + phases.filter(p => p.kind === 'focus' && p.end <= at && C.dayKey(p.end, tz) === day).reduce((a, p) => a + (p.end - p.start), 0);
      if (done >= C.REMINDER_GOAL_MS) break; // that day's goal is reached: no more that day
      const m = C.pickReminder(sent, day); sent.push(m.id);
      out.push({ id: `rem-${day}-${h}`, at, channel: 'reminders', title: `${m.emoji} ${m.title}`, body: m.body });
    }
  }
  return out;
}

/** Material reminders: every two hours (8 to 20 h) once the current material has gone 2.5 days without being finished. */
function materialReminders(data: C.GateData, now: number, tz?: string): Alert[] {
  const st = C.batchStatus(data, now), cur = st.current; if (!cur || st.staged > 0 || cur.cleared >= cur.total) return [];
  const from = Math.max(now, cur.releasedAt + C.BATCH_REMINDER_AFTER_MS), out: Alert[] = []; let n = 0;
  for (let k = 0; k < 3; k++) for (const h of C.BATCH_REMINDER_HOURS) {
    const at = localAt(now, k, h); if (at <= from) continue;
    const m = C.BATCH_REMINDER_MESSAGES[n++ % C.BATCH_REMINDER_MESSAGES.length];
    out.push({ id: `mat-${C.dayKey(at, tz)}-${h}`, at, channel: 'reminders', title: m.title, body: m.body.replace(/\{label\}/g, cur.label) });
  }
  return out;
}

/**
 * Practice reminder (its own switch on the phone, off by default): at the focus reminder slots, naming the skill furthest behind its weekly goal.
 * Counts checked work only, as recorded when the plan is made; the plan is made again whenever the app opens or syncs. Never during a focus session.
 */
function practiceReminders(data: C.GateData, now: number, phases: Phase[], prefs: NotifyPrefs, tz?: string): Alert[] {
  const book = C.normalizeBook(data.practiceBook, now), out: Alert[] = [];
  for (let k = 0; k < 3; k++) for (const h of C.REMINDER_HOURS) {
    const at = localAt(now, k, h); if (at <= now) continue;
    const r = C.practiceReminderDecision(book, { now: at, tz, enabled: true, pausedDay: prefs.practicePausedDay, sessionActive: phases.some(p => p.kind === 'focus' && p.start <= at && at < p.end) });
    if (r.send) out.push({ id: `prac-${C.dayKey(at, tz)}-${h}`, at, channel: 'reminders', title: r.send.title, body: r.send.body });
  }
  return out;
}

/** Scheduled Focus sessions: a notification when each one is due (the app asks whether to start it). */
function scheduleAlerts(data: C.GateData, now: number, phases: Phase[], tz?: string): Alert[] {
  const out: Alert[] = [];
  for (let k = 0; k < 3; k++) for (const s of data.schedules) {
    if (!s.enabled) continue; const [hh, mm] = s.start.split(':').map(Number), at = localAt(now, k, hh, mm), day = C.dayKey(at, tz);
    if (at <= now || !s.days.includes(new Date(at).getDay()) || data.fired?.[s.id] === day) continue;
    if (phases.some(p => p.kind === 'focus' && p.start <= at && at < p.end)) continue; // already focusing then
    out.push({ id: `sched-${s.id}-${day}`, at, channel: 'alerts', title: 'Scheduled Focus session', body: `Your ${mins(s.durationMs)}-minute session is due. Open Focus to start it.` });
  }
  return out;
}

export function buildPlan(data: C.GateData, now: number, prefs: NotifyPrefs, tz?: string): NotifyPlan {
  const { phases, transitions, paused } = simulate(data, now, tz);
  const alerts = [
    ...(prefs.alerts ? phaseAlerts(phases, data) : []),
    ...(prefs.alerts ? scheduleAlerts(data, now, phases, tz) : []),
    ...(prefs.focusReminders ? focusReminders(data, now, phases, prefs, tz) : []),
    ...(prefs.materialReminders ? materialReminders(data, now, tz) : []),
    ...(prefs.practiceReminders ? practiceReminders(data, now, phases, prefs, tz) : []),
  ].filter(a => a.at > now).sort((a, b) => a.at - b.at).slice(0, MAX_ALERTS);
  return { sig: timerSig(data), made: now, phases: prefs.timer ? phases : [], paused: prefs.timer ? paused : null, transitions, alerts };
}

/**
 * Applies, in order, the phase changes that happened while the app was closed and that the plan's alarms stood in for (the core only
 * chains Auto-Pomodoro phases it saw end). Only when the saved timer is still the one the plan was made from. Returns true if it changed.
 */
export function replayTransitions(data: C.GateData, plan: NotifyPlan | null | undefined, now: number, tz?: string): boolean {
  if (!plan || !Array.isArray(plan.transitions) || plan.sig !== timerSig(data)) return false;
  let clock = now, changed = false; const core = new C.FocusCore(data, { now: () => clock, commit() {}, tz });
  for (const t of plan.transitions) { if (t > now) break; clock = t; if (core.tick()) changed = true; }
  return changed;
}
