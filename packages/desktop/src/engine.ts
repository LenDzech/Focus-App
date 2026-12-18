import * as C from '@focus/core';
import type { Rect } from './bounds';
import type { Store } from './store';
export type { QuizResult, QuizEvent, ReviewItem, Interception } from '@focus/core';

export type AppearanceStyle = 'calm' | 'bold'; export type AccentPalette = 'default' | 'indigo' | 'blush'; export type BreakRing = 'accent' | 'blend'; export type SurfaceFinish = 'soft' | 'glass' | 'glassBlend';
export type WidgetMode = 'mini' | 'expanded';
export interface Settings { startAtLogin: boolean; theme: 'system' | 'light' | 'dark'; style: AppearanceStyle; palette: AccentPalette; breakRing: BreakRing; finish: SurfaceFinish; widgetBounds: Rect | null; widgetSoftUi?: boolean; widgetSized?: boolean; widgetMode: WidgetMode; widgetMiniPos: { x: number; y: number } | null; remindersOn: boolean; remindersPausedDay: string | null; autoIdleOn: boolean; autoIdleMin: number; materialRemindersOn: boolean }
export interface AppState extends C.GateData { version: 1; settings: Settings; reminders: C.ReminderState; batchReminders: C.BatchReminderState }
export const defaultState = (): AppState => ({ version: 1, ...C.emptyGateData(), settings: { startAtLogin: true, theme: 'system', style: 'calm', palette: 'default', breakRing: 'accent', finish: 'soft', widgetBounds: null, widgetMode: 'expanded', widgetMiniPos: null, remindersOn: true, remindersPausedDay: null, autoIdleOn: true, autoIdleMin: 90, materialRemindersOn: true }, reminders: C.emptyReminderState(), batchReminders: C.emptyBatchReminderState() });

export type Snapshot = ReturnType<C.FocusCore['view']> & {
  now: number; sites: C.SiteRule[]; ytPlaylists: ReturnType<C.GateCore['ytView']>; extensions: string[]; phoneSync: unknown; interceptionsToday: number; settings: Settings & C.QuizSettings & C.FocusSettings; bankRev: number; quiz: C.QuizView;
  idlePrompt: { remainingMs: number } | null; idleSupported: boolean; reminders: { on: boolean; pausedToday: boolean; focusedTodayMs: number };
};

/** Owns persistence and the desktop-only bits (idle check, window settings). Timer, quiz, unlock and sync logic live in the shared core. */
export class Engine {
  s: AppState; core: C.GateCore; focus: C.FocusCore; extensions: string[] = []; idleSupported = true;
  private idle = C.newIdleState(); private subs = new Set<() => void>(); private lastPersist = 0;
  constructor(private store: Store<AppState>, private now: () => number = Date.now, private tz?: string) {
    const saved: any = store.load(), d = defaultState();
    this.s = saved && saved.version === 1 ? { ...d, ...saved, settings: { ...d.settings, ...saved.settings } } : d;
    const old = saved?.settings ?? {}; // migrate earlier saves that kept these in `settings`
    if (saved && !saved.quizSettings) this.s.quizSettings = { ...C.defaultQuizSettings(), ...Object.fromEntries((['quizLength', 'siteUnlockMs', 'allUnlockMs'] as const).filter(k => old[k] !== undefined).map(k => [k, old[k]])) };
    if (saved && !saved.focusSettings) this.s.focusSettings = { focusMs: old.focusMs ?? C.DEFAULTS.focusMs, rewindMs: old.rewindMs ?? C.DEFAULTS.rewindMs };
    if (Array.isArray(this.s.deletedQ)) this.s.deletedQ = {};
    if (!this.s.reminders) this.s.reminders = C.emptyReminderState(); if (!this.s.batchReminders) this.s.batchReminders = C.emptyBatchReminderState();
    const commit = () => this.commit();
    this.core = new C.GateCore(this.s, { now: () => this.now(), commit, focus: () => this.focus.active });
    this.focus = new C.FocusCore(this.s, { now: () => this.now(), commit, tz });
    this.tick(); // settles anything whose deadline passed while the app was closed
  }
  subscribe(fn: () => void) { this.subs.add(fn); return () => this.subs.delete(fn); }
  private notify() { this.subs.forEach(f => f()); }
  private commit() { this.lastPersist = this.now(); this.store.save(this.s); this.notify(); }
  get bankRev() { return this.core.bankRev; }

  tick() {
    const a = this.focus.tick(), b = this.core.tick(), now = this.now();
    if (a || b || now - this.lastPersist > 30_000) this.commit();
  }
  /** `idleMs` = milliseconds since the last OS keyboard/mouse input, or null where the platform cannot report it. */
  // Recognized activity besides keyboard/mouse input: an attempt to open a gated site (reported by the extension). It resets the
  // inactivity clock of the auto-Pomodoro safeguard; it never shows the prompt by itself, and the site stays gated as usual.
  private lastActivityAt = 0;
  noteActivity(at = this.now()) { this.lastActivityAt = Math.max(this.lastActivityAt, Math.min(at, this.now())); }
  /** True while an auto-Pomodoro phase is running (focus, or an automatic break), the state the safeguard watches. */
  autoPhaseRunning() { const ph = this.focus.view().phase, s = this.s; return !!s.focusSettings.autoPomodoro && !ph.paused && ((ph.kind === 'focus' && s.timer.status === 'running') || (ph.kind === 'break' && ph.auto)); }
  reportIdle(idleMs: number | null) {
    const t = this.s.timer, had = !!this.idle.prompt, now = this.now();
    if (idleMs === null || !this.idleSupported) { if (had) { this.idle = C.newIdleState(); this.notify(); } return; }
    const idle = Math.min(idleMs, now - this.lastActivityAt);
    const r = C.stepIdle(this.idle, { running: t.status === 'running', originalMs: t.originalMs, idleMs: idle, now, auto: { active: this.s.settings.autoIdleOn && this.autoPhaseRunning(), afterMs: this.s.settings.autoIdleMin * C.MIN } }); this.idle = r.state;
    if (r.action === 'stop') { if (t.status !== 'idle') this.focus.stop('idle-stopped'); else this.focus.endBreak(); } // no answer: the session (or the automatic break) stops, so the gate is back
    else if (!!this.idle.prompt !== had) this.notify();
  }
  /** Any interaction with the prompt. */
  confirmPresence() { this.idle = C.confirmPresence(this.idle); this.notify(); }

  startFocus() { this.focus.startFocus(); } pause() { this.focus.pause(); } resume() { this.focus.resume(); } rewind() { this.focus.rewind(); }
  stop(o: 'stopped' | 'idle-stopped' = 'stopped') { this.focus.stop(o); }
  acceptBreak(ms?: number) { this.focus.acceptBreak(ms); } declineBreak() { this.focus.declineBreak(); } endBreak() { this.focus.endBreak(); }
  updateSettings(p: Partial<Settings & C.QuizSettings & C.FocusSettings>) {
    const { quizLength, siteUnlockMs, allUnlockMs, challengeCount, reuse, focusMs, rewindMs, ...rest } = p, n = { ...this.s.settings, ...rest } as Settings;
    if (!['system', 'light', 'dark'].includes(n.theme)) throw new RangeError('Invalid theme');
    if (!['calm', 'bold'].includes(n.style)) throw new RangeError('Invalid style'); if (!['default', 'indigo', 'blush'].includes(n.palette)) throw new RangeError('Invalid accent palette');
    if (!['accent', 'blend'].includes(n.breakRing)) throw new RangeError('Invalid break ring');
    if (!['soft', 'glass', 'glassBlend'].includes(n.finish)) throw new RangeError('Invalid surface look');
    if (!['mini', 'expanded'].includes(n.widgetMode)) throw new RangeError('Invalid widget mode');
    if (typeof n.remindersOn !== 'boolean') throw new RangeError('Invalid reminder setting');
    if (typeof n.autoIdleOn !== 'boolean') throw new RangeError('Invalid "Still there?" setting');
    if (typeof n.materialRemindersOn !== 'boolean') throw new RangeError('Invalid material reminder setting');
    if (!(Number.isInteger(n.autoIdleMin) && n.autoIdleMin * C.MIN >= C.AUTO_IDLE_MIN_MS && n.autoIdleMin * C.MIN <= C.AUTO_IDLE_MAX_MS)) throw new RangeError('The inactivity time must be 5-240 minutes');
    if (n.remindersPausedDay !== null && n.remindersPausedDay !== this.today()) throw new RangeError('Reminders can only be paused for today');
    const pick = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
    const q = pick({ quizLength, siteUnlockMs, allUnlockMs, challengeCount, reuse }), f = pick({ focusMs, rewindMs });
    if (Object.keys(q).length) this.core.validateQuizSettings(q); if (Object.keys(f).length) this.focus.validateFocusSettings(f); // validate everything before changing anything
    this.s.settings = n; if (Object.keys(f).length) this.focus.updateFocusSettings(f); if (Object.keys(q).length) this.core.updateQuizSettings(q); if (!Object.keys(f).length && !Object.keys(q).length) this.commit();
  }

  // ---- focus reminders (scheduling rules in the shared core: reminders.ts) ----
  private today() { return C.dayKey(this.now(), this.tz); }
  /** Focus time recorded today on this device's calendar (sessions are counted on the day they ended, as on the Today tab). */
  focusedTodayMs() { const t = this.today(); return this.s.sessions.filter(r => C.dayKey(r.endedAt, this.tz) === t).reduce((a, r) => a + r.actualMs, 0); }
  pauseRemindersToday(paused: boolean) { this.updateSettings({ remindersPausedDay: paused ? this.today() : null }); }
  /** Called every second by the app. Returns the reminder to show now, if any. Decisions are saved at once; "last seen" with the 30-second save. */
  reminderTick(): C.ReminderStep['send'] {
    const r = C.reminderStep(this.s.reminders, { now: this.now(), tz: this.tz, enabled: this.s.settings.remindersOn, pausedDay: this.s.settings.remindersPausedDay, focusActive: this.focus.active, todayFocusMs: this.focusedTodayMs() });
    this.s.reminders = r.state; if (r.send || r.skipped) this.commit(); return r.send;
  }
  /** Material reminders (every two hours, 8 AM-8 PM) while the current material is unpassed for 2.5 days and nothing newer was added. */
  batchReminderTick() {
    const b = this.core.quizView().batch, overdue = !!b.current && b.current.overdue && b.staged === 0;
    const r = C.batchReminderStep(this.s.batchReminders, { now: this.now(), tz: this.tz, enabled: this.s.settings.materialRemindersOn, overdue, quizActive: !!this.s.activeQuiz });
    this.s.batchReminders = r.state; if (r.send || r.skipped) this.commit(); return r.send;
  }
  // ---- delegated to the shared core ----
  addSite(input: string, sub: boolean) { this.core.addSite(input, sub); } removeSite(d: string) { this.core.removeSite(d); }
  /** An attempt to open a gated site (from the extension): recorded as before, and it counts as activity for the auto-Pomodoro safeguard. */
  recordInterception(site: string, at: number) { this.core.recordInterception(site, at); this.noteActivity(at); }
  addQuestions(i: unknown, label?: string) { return this.core.addQuestions(i, label); } importQuestions(j: string, label?: string) { return this.core.importQuestions(j, label); }
  listQuestions() { return this.core.listQuestions(); } getQuestion(id: string) { return this.core.getQuestion(id); }
  updateQuestion(id: string, i: unknown) { this.core.updateQuestion(id, i); } removeQuestion(id: string) { this.core.removeQuestion(id); }
  startQuiz(site: string) { this.core.startQuiz(site); } answerQuiz(r: string | number, i: number) { this.core.answerQuiz(r, i); } getReview() { return this.core.getReview(); }
  requestEmergency(r: string) { this.core.requestEmergency(r); } cancelEmergency() { this.core.cancelEmergency(); } activateEmergency(ms: number, confirmed = false) { this.core.activateEmergency(ms, confirmed); }
  setExtensions(list: string[]) { this.extensions = list; this.notify(); }
  /** Settings > Phone sync: paired phones, a pairing in progress, and whether the desktop is listening (set by phoneLink.ts). */
  phoneSync: unknown = null;
  setPhoneSync(v: unknown) { this.phoneSync = v; this.notify(); }
  /** Lets other services (practice sessions) ask connected views to refresh. */
  ping() { this.notify(); }
  syncState() { return C.trimSync(this.core.toSync()); }
  applySync(remote: C.SyncState) { return this.core.applySync(remote); }

  gateSnapshot(): C.GateSnapshot {
    const now = this.now(), t = this.s.timer;
    return { rules: this.s.sites, unlocks: this.s.unlocks, brk: this.s.activeBreak, emergency: this.s.emergency, focusActive: this.focus.active, at: now, quiz: this.core.quizGate(),
      focusUntil: t.status === 'running' ? t.endsAt : t.status === 'paused' ? now + t.remainingMs! : null };
  }
  snapshot(): Snapshot {
    const now = this.now(), s = this.s, p = this.idle.prompt;
    return { ...this.focus.view(), now, sites: s.sites, ytPlaylists: this.core.ytView(), extensions: this.extensions, phoneSync: this.phoneSync, interceptionsToday: this.core.interceptionsToday(),
      settings: { ...s.settings, ...s.quizSettings, siteUnlockMs: C.siteUnlockMsOf(s.quizSettings), ...s.focusSettings }, bankRev: this.core.bankRev, quiz: this.core.quizView(),
      idlePrompt: p ? { remainingMs: Math.max(0, p.deadline - now) } : null, idleSupported: this.idleSupported,
      reminders: { on: s.settings.remindersOn, pausedToday: s.settings.remindersPausedDay === this.today(), focusedTodayMs: this.focusedTodayMs() } };
  }
}
