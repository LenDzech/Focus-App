import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { buildPlan, replayTransitions, defaultNotifyPrefs, localAt, timerSig } from '../src/notifyPlan';

// Tuesday 2026-12-08, local time of the test run's zone (the planner uses the device's zone, like the phone)
const day0 = new Date(2026, 11, 8, 0, 0, 0, 0).getTime(), at = (h: number, m = 0) => day0 + (h * 60 + m) * C.MIN;
const fresh = (auto = false, focusMin = 25) => { const d = C.emptyGateData(); d.focusSettings = { ...d.focusSettings, autoPomodoro: auto, focusMs: focusMin * C.MIN }; return d; };
const start = (d: C.GateData, now: number) => { const core = new C.FocusCore(d, { now: () => now, commit() {} }); core.startFocus(); return core; };
const prefs = (o = {}) => ({ ...defaultNotifyPrefs(), focusReminders: false, materialReminders: false, ...o });

describe('the timer in advance', () => {
  it('a plain session: one phase, an alert at its end, nothing after', () => {
    const d = fresh(false); start(d, at(9)); const p = buildPlan(d, at(9, 5), prefs());
    expect(p.phases).toEqual([{ kind: 'focus', start: at(9), end: at(9, 25), auto: false, title: 'Focus' }]);
    expect(p.transitions).toEqual([]); expect(p.alerts).toEqual([expect.objectContaining({ at: at(9, 25), title: 'Focus session complete', body: 'Nice work. Open Focus to take your break.' })]);
  });
  it('Auto-Pomodoro: focus, break, focus… follow each other with the core\'s break lengths, and each change is an alert', () => {
    const d = fresh(true); start(d, at(9)); const p = buildPlan(d, at(9), prefs());
    expect(p.phases.slice(0, 4).map(x => [x.kind, (x.start - at(9)) / C.MIN, (x.end - x.start) / C.MIN])).toEqual([['focus', 0, 25], ['break', 25, 5], ['focus', 30, 25], ['break', 55, 10]]); // the core's sequence: a short break, then a longer one after the second session
    expect(p.transitions.slice(0, 3)).toEqual([at(9, 25), at(9, 30), at(9, 55)]);
    expect(p.alerts[0]).toMatchObject({ at: at(9, 25), body: 'Nice work. Your 5-minute break starts now.' }); expect(p.alerts[1]).toMatchObject({ at: at(9, 30), title: 'Break over', body: 'Your next 25-minute focus session starts now.' });
  });
  it('a paused session shows as paused, with no countdown and no alert', () => {
    const d = fresh(true), core = start(d, at(9)); let now = at(9, 10); (core as any).env.now = () => now; core.pause();
    const p = buildPlan(d, at(9, 12), prefs()); expect(p.phases).toEqual([]); expect(p.paused).toEqual({ kind: 'focus', remainingMs: 15 * C.MIN, title: 'Focus paused' }); expect(p.alerts).toEqual([]);
  });
  it('switches: no countdown or no alerts when turned off', () => {
    const d = fresh(false); start(d, at(9));
    expect(buildPlan(d, at(9), prefs({ timer: false })).phases).toEqual([]); expect(buildPlan(d, at(9), prefs({ alerts: false })).alerts).toEqual([]);
  });
});

describe('replaying when the app opens again', () => {
  it('applies the Auto-Pomodoro changes that happened while it was closed, exactly as if it had been open', () => {
    const d = fresh(true); start(d, at(9)); const plan = buildPlan(d, at(9), prefs());
    const closed = JSON.parse(JSON.stringify(d)); expect(replayTransitions(closed, plan, at(9, 40))).toBe(true);
    const open = JSON.parse(JSON.stringify(d)); for (const t of [at(9, 25), at(9, 30), at(9, 40)]) new C.FocusCore(open, { now: () => t, commit() {} }).tick();
    expect(closed.timer).toEqual(open.timer); expect(closed.sessions).toEqual(open.sessions); expect(closed.timer.status).toBe('running'); expect(closed.timer.startedAt).toBe(at(9, 30));
    // without the replay, the core would not chain a phase it did not see end
    const plain = JSON.parse(JSON.stringify(d)); new C.FocusCore(plain, { now: () => at(9, 40), commit() {} }).tick(); expect(plain.timer.status).toBe('idle');
  });
  it('does nothing when the timer changed since the plan (for example on the desktop)', () => {
    const d = fresh(true); start(d, at(9)); const plan = buildPlan(d, at(9), prefs());
    const changed = JSON.parse(JSON.stringify(d)); new C.FocusCore(changed, { now: () => at(9, 3), commit() {} }).stop(); expect(timerSig(changed)).not.toBe(plan.sig);
    const before = JSON.stringify(changed); expect(replayTransitions(changed, plan, at(10))).toBe(false); expect(JSON.stringify(changed)).toBe(before);
  });
});

describe('reminders in advance', () => {
  it('focus reminders: the desktop\'s slots from now, none on Sunday, none during a session, none after the day\'s 60 minutes', () => {
    const d = fresh(false), p = buildPlan(d, at(9), prefs({ focusReminders: true }));
    const today = p.alerts.filter(a => a.at < localAt(at(9), 1, 0)).map(a => new Date(a.at).getHours()); expect(today).toEqual([11, 14, 17, 20]);
    const sunday = new Date(2026, 11, 13).getDay(); expect(sunday).toBe(0); const p2 = buildPlan(d, new Date(2026, 11, 12, 21).getTime(), prefs({ focusReminders: true }));
    expect(p2.alerts.some(a => new Date(a.at).getDay() === 0)).toBe(false);
    start(d, at(10, 50)); expect(buildPlan(d, at(10, 50), prefs({ focusReminders: true })).alerts.filter(a => a.id.startsWith('rem-')).map(a => new Date(a.at).getHours()).slice(0, 2)).toEqual([14, 17]); // 11 h falls in the session
    const done = fresh(false); done.sessions = [{ id: 's1', startedAt: at(8), endedAt: at(9), plannedMs: 60 * C.MIN, actualMs: 60 * C.MIN, outcome: 'completed' }];
    expect(buildPlan(done, at(9, 30), prefs({ focusReminders: true })).alerts.filter(a => a.at < localAt(at(9), 1, 0))).toEqual([]);
    expect(buildPlan(fresh(false), at(9), prefs({ focusReminders: true, remindersPausedDay: C.dayKey(at(9)) })).alerts.filter(a => a.at < localAt(at(9), 1, 0))).toEqual([]); // paused for today
  });
  it('practice reminder: off by default; on, the slots name the skill furthest behind, stop for the day once its checked number is reached, and skip focus sessions and a paused day', () => {
    const d = fresh(false), core = new C.GateCore(d, { now: () => at(9), commit() {}, focus: () => false });
    core.editBook((b, now) => { b.skills.push({ id: 'ccna', name: 'CCNA labs', toolIds: [], weeklyGoal: 3, archived: false, lastLengthMs: 45 * C.MIN, nextGoal: '', quizSource: null, at: now }); });
    expect(defaultNotifyPrefs().practiceReminders).toBe(false); expect(buildPlan(d, at(9), prefs()).alerts.filter(a => a.id.startsWith('prac-'))).toEqual([]);
    const today = (p: ReturnType<typeof buildPlan>) => p.alerts.filter(a => a.id.startsWith('prac-') && a.at < localAt(at(9), 1, 0));
    const on = buildPlan(d, at(9), prefs({ practiceReminders: true })); expect(today(on).map(a => new Date(a.at).getHours())).toEqual([11, 14, 17, 20]); expect(today(on)[0]).toMatchObject({ title: 'Time for some CCNA labs?', channel: 'reminders' });
    core.editBook((b, now) => { b.done.push({ id: 'd1', skillId: 'ccna', taskId: 't1', at: now, how: 'checks' }); }); expect(today(buildPlan(d, at(9), prefs({ practiceReminders: true })))).toEqual([]); // 1 a day reached
    const e = fresh(false); new C.GateCore(e, { now: () => at(9), commit() {}, focus: () => false }).editBook((b, now) => { b.skills.push({ id: 'py', name: 'Python', toolIds: [], weeklyGoal: 2, archived: false, lastLengthMs: 45 * C.MIN, nextGoal: '', quizSource: null, at: now }); });
    start(e, at(10, 50)); expect(today(buildPlan(e, at(10, 50), prefs({ practiceReminders: true }))).map(a => new Date(a.at).getHours())).toEqual([14, 17, 20]); // 11 h falls in the session
    expect(today(buildPlan(fresh(false), at(9), prefs({ practiceReminders: true, practicePausedDay: C.dayKey(at(9)) })))).toEqual([]);
  });
  it('scheduled sessions: an alert at each one\'s time on its days', () => {
    const d = fresh(false); d.schedules = [{ id: 'a', days: [2], start: '18:30', durationMs: 45 * C.MIN, enabled: true }, { id: 'b', days: [2], start: '19:00', durationMs: 25 * C.MIN, enabled: false }];
    const p = buildPlan(d, at(9), prefs()); expect(p.alerts.map(a => [a.at, a.body])).toEqual([[at(18, 30), 'Your 45-minute session is due. Open Focus to start it.']]);
  });
  it('keeps the plan to a sensible size', () => { const d = fresh(true); start(d, at(9)); expect(buildPlan(d, at(9), { ...defaultNotifyPrefs() }).alerts.length).toBeLessThanOrEqual(48); });
});
