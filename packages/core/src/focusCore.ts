import { DEFAULTS, MIN } from './constants';
import { type GateData, type FocusSettings } from './gateCore';
import { type Outcome, focusActiveAt, pause, remainingMs, resume, rewind, settle, startTimer, idleTimer, validateFocusDuration } from './timer';
import { isBreakActive, onSessionEnd, startBreak } from './breaks';
import { AUTO_LATE_MS, type SoundSettings, currentPhase, nextAutoTransition, soundOf, validateSound } from './pomodoro';
import { SCHEDULE_GRACE_MIN, dueSchedules, localParts, nextSchedule, validateSchedule } from './schedule';
import { activeDays, dayKey, streaks } from './history';
import { REMINDER_GOAL_MS } from './reminders';
import { addNewAchievements, achievementInfo } from './achievements';
import { recentCheers } from './cheers';
import { buildInsights } from './analytics';

export interface FocusEnv { now(): number; commit(): void; tz?: string }
/** Focus timer, breaks, history and schedules. The same code runs in the desktop app and the browser extension; both persist a wall-clock deadline. */
export class FocusCore {
  schedulePromptAt = 0; // transient: lets the UI show a cue when a schedule becomes due
  /** How long a due-schedule prompt stays answerable. */
  static PROMPT_VALID_MS = 10 * MIN;
  constructor(public d: GateData, private env: FocusEnv) {}
  private get now() { return this.env.now(); }
  private achSeen = -1;
  /** Records newly earned milestones from the saved sessions (also catches ones earned before this feature existed). */
  private refreshAchievements(): boolean {
    const d = this.d; if (d.sessions.length === this.achSeen) return false; this.achSeen = d.sessions.length;
    if (!d.achievements) d.achievements = {}; return addNewAchievements(d.achievements, d.sessions, this.now, this.env.tz).length > 0;
  }
  markAchievementsSeen(ids: string[]) { let c = false; for (const id of ids) if (this.d.achievements[id] && !this.d.achievements[id].seen) { this.d.achievements[id].seen = true; c = true; } if (c) this.env.commit(); }
  insights(opts: { year?: number; month?: number } = {}) { return buildInsights(this.d, this.now, opts, this.env.tz); }
  get active() { return focusActiveAt(this.d.timer, this.now); }
  private touch(at = this.now) { this.d.timerAt = Math.max(this.d.timerAt, at); }

  private finish(outcome: Outcome, endedAt: number) {
    const d = this.d, t = d.timer;
    const actualMs = outcome === 'completed' ? t.originalMs : Math.max(0, Math.min(t.originalMs, t.originalMs - remainingMs(t, endedAt)));
    d.sessions.push({ id: `s${t.startedAt}`, startedAt: t.startedAt!, endedAt, plannedMs: t.originalMs, actualMs, outcome });
    const r = onSessionEnd(d.breaks, outcome); d.breaks = r.tracker; d.breakOffer = r.offer; d.timer = idleTimer(); this.touch(endedAt);
    // Auto-Pomodoro: the break the sequence calls for starts by itself, from the moment focus ended (only if the app saw it end).
    if (outcome === 'completed' && d.focusSettings.autoPomodoro && r.offer && this.now - endedAt <= AUTO_LATE_MS) {
      const o = r.offer, ms = o.kind === 'short' ? o.ms : o.defaultMs; d.activeBreak = startBreak(endedAt, ms, { auto: true, kind: o.kind }); d.breakOffer = null;
    }
  }
  /** Settles a finished session / break and fires due schedules. Returns true when state needs saving. */
  tick(): boolean {
    const d = this.d, now = this.now; let changed = this.refreshAchievements();
    const { ended } = settle(d.timer, now);
    if (ended) { this.finish('completed', d.timer.endsAt!); changed = true; }
    else if (d.activeBreak.until !== null && !isBreakActive(d.activeBreak, now)) {
      const u = d.activeBreak.until, chain = !!d.activeBreak.auto && !!d.focusSettings.autoPomodoro && now - u <= AUTO_LATE_MS; d.activeBreak = { until: null }; this.touch(u); changed = true;
      if (chain && d.timer.status === 'idle') { d.timer = startTimer(u, d.focusSettings.focusMs); d.breakOffer = null; d.schedulePrompt = null; this.touch(u); } // the next focus phase, from the break's end
    }
    const sp = d.schedulePrompt;
    if (sp && (now >= sp.expiresAt || d.timer.status !== 'idle')) { d.schedulePrompt = null; this.touch(Math.min(now, sp.expiresAt)); changed = true; } // unanswered or already focusing: it lapses
    if (d.timer.status === 'idle' && !d.schedulePrompt) for (const s of dueSchedules(d.schedules, d.fired, now, this.env.tz)) {
      d.fired = { ...d.fired, [s.id]: localParts(now, this.env.tz).dateKey }; // marked now, so skipping or ignoring it never re-asks today
      d.schedulePrompt = { scheduleId: s.id, durationMs: s.durationMs, expiresAt: now + FocusCore.PROMPT_VALID_MS }; this.schedulePromptAt = now; this.touch(); changed = true; break;
    }
    if (this.refreshAchievements()) changed = true;
    return changed;
  }
  private begin(ms: number) { const d = this.d; d.timer = startTimer(this.now, ms); d.breakOffer = null; d.activeBreak = { until: null }; d.schedulePrompt = null; this.touch(); }
  /** "Start now" on a scheduled-session prompt. */
  confirmSchedule() { const sp = this.d.schedulePrompt; if (!sp) return; if (this.d.timer.status === 'idle') this.begin(sp.durationMs); else { this.d.schedulePrompt = null; this.touch(); } this.env.commit(); }
  /** "Skip today". */
  dismissSchedule() { if (!this.d.schedulePrompt) return; this.d.schedulePrompt = null; this.touch(); this.env.commit(); }
  startFocus() { if (this.d.timer.status !== 'idle') return; this.begin(this.d.focusSettings.focusMs); this.env.commit(); }
  /** Pause/Resume act on the focus timer, or on a running auto-Pomodoro break (a paused break puts the website gate back at once). */
  pause() { const d = this.d, b = d.activeBreak; if (d.timer.status === 'idle' && b.auto && b.until !== null && b.until > this.now) d.activeBreak = { ...b, until: null, pausedMs: b.until - this.now }; else d.timer = pause(d.timer, this.now); this.touch(); this.env.commit(); }
  resume() { const d = this.d, b = d.activeBreak; if (d.timer.status === 'idle' && b.auto && b.until === null && (b.pausedMs ?? null) !== null) d.activeBreak = { ...b, until: this.now + b.pausedMs!, pausedMs: null }; else d.timer = resume(d.timer, this.now); this.touch(); this.env.commit(); }
  rewind() { this.d.timer = rewind(this.d.timer, this.now, this.d.focusSettings.rewindMs); this.touch(); this.env.commit(); }
  /** Stops the focus session, or, between sessions, the break that is on (which ends the auto-Pomodoro chain). */
  stop(outcome: 'stopped' | 'idle-stopped' = 'stopped') { if (this.d.timer.status === 'idle') { this.endBreak(); return; } this.finish(outcome, this.now); this.touch(); this.env.commit(); }
  acceptBreak(ms?: number) {
    const d = this.d, o = d.breakOffer; if (!o) return;
    const len = o.kind === 'short' ? o.ms : o.options.includes(ms ?? -1) ? ms! : o.defaultMs;
    d.activeBreak = startBreak(this.now, len, { kind: o.kind }); d.breakOffer = null; this.touch(); this.env.commit();
  }
  declineBreak() { this.d.breakOffer = null; this.touch(); this.env.commit(); }
  endBreak() { const b = this.d.activeBreak; if (b.until === null && (b.pausedMs ?? null) === null) return; this.d.activeBreak = { until: null }; this.touch(); this.env.commit(); }
  validateFocusSettings(p: Partial<FocusSettings>): FocusSettings {
    const n = { ...this.d.focusSettings, ...p }; validateFocusDuration(n.focusMs);
    if (n.autoPomodoro !== undefined && typeof n.autoPomodoro !== 'boolean') throw new RangeError('Auto-Pomodoro must be on or off');
    n.sound = validateSound(soundOf(this.d.focusSettings), p.sound ?? {});
    if (!(n.rewindMs >= MIN && n.rewindMs <= 60 * MIN)) throw new RangeError('Rewind must be 1-60 minutes'); return n;
  }
  /** Sound settings (synced). They never change focus or break lengths. */
  updateSound(p: Partial<SoundSettings>) { this.updateFocusSettings({ sound: { ...soundOf(this.d.focusSettings), ...p } }); }
  updateFocusSettings(p: Partial<FocusSettings>) { this.d.focusSettings = this.validateFocusSettings(p); this.d.focusSettingsAt = this.now; this.env.commit(); }
  saveSchedule(x: unknown) {
    const s = validateSchedule(x), id = s.id || `sc_${this.now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.d.schedules = [...this.d.schedules.filter(o => o.id !== id), { ...s, id }].sort((a, b) => a.start.localeCompare(b.start)); this.d.schedulesAt = this.now; this.env.commit();
  }
  removeSchedule(id: string) { this.d.schedules = this.d.schedules.filter(s => s.id !== id); this.d.schedulesAt = this.now; this.env.commit(); }
  sessionsToday() { const t = dayKey(this.now); return this.d.sessions.filter(r => dayKey(r.endedAt) === t); }
  view() {
    const d = this.d, now = this.now;
    return { timer: d.timer, remainingMs: remainingMs(d.timer, now), focusActive: this.active, breakOffer: d.breakOffer, breakRemainingMs: d.activeBreak.until ? Math.max(0, d.activeBreak.until - now) : d.activeBreak.pausedMs ?? 0,
      breakTotalMs: d.activeBreak.lengthMs ?? 0, breakPaused: d.activeBreak.until === null && (d.activeBreak.pausedMs ?? null) !== null, breakAuto: !!d.activeBreak.auto, autoPomodoro: !!d.focusSettings.autoPomodoro,
      phase: currentPhase(d, now), nextAuto: nextAutoTransition(d, now), sound: soundOf(d.focusSettings),
      sessionsToday: this.sessionsToday(), streakDays: streaks(activeDays(d.sessions, this.env.tz), dayKey(now, this.env.tz)).current, goalMs: REMINDER_GOAL_MS, nextSchedule: nextSchedule(d.schedules, now, this.env.tz),
      focusSettings: d.focusSettings, schedules: d.schedules, newAchievements: Object.entries(d.achievements ?? {}).filter(([, a]) => !a.seen).map(([id]) => ({ id, ...achievementInfo(id) })), cheers: recentCheers(d, this.now, this.env.tz), schedulePromptAt: this.schedulePromptAt,
      schedulePrompt: d.schedulePrompt ? { durationMs: d.schedulePrompt.durationMs, remainingMs: Math.max(0, d.schedulePrompt.expiresAt - now) } : null };
  }
}
