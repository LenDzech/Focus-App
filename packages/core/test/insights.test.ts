import { describe, it, expect } from 'vitest';
import * as C from '../src';
const UTC = 'UTC', now = Date.UTC(2026, 10, 25, 15, 0, 0); // Wed 25 Nov 2026
const at = (day: string, h = 12) => Date.parse(`${day}T${String(h).padStart(2, '0')}:00:00Z`);
const rec = (day: string, outcome: C.Outcome = 'completed', mins = 25, h = 12): C.SessionRecord => ({ id: `${day}-${h}-${outcome}`, startedAt: at(day, h) - mins * C.MIN, endedAt: at(day, h), plannedMs: mins * C.MIN, actualMs: mins * C.MIN, outcome });
const data = (over: Partial<C.GateData> = {}) => ({ ...C.emptyGateData(), ...over });
const ins = (d: Partial<C.GateData>, opts = {}, n = now) => C.buildInsights(data(d), n, opts, UTC);

describe('insights show "no data" instead of inventing numbers', () => {
  it('everything reports no data when nothing was recorded', () => {
    const i = ins({});
    expect(i.month.hasData).toBe(false); expect(i.month.cells.every(c => !c.hasRecords && !c.active)).toBe(true); expect(i.streak).toEqual({ current: 0, longest: 0, hasData: false });
    expect(i.rollingHasData).toBe(false); expect(i.quiz.hasData).toBe(false); expect(i.sites.hasData).toBe(false); expect(i.challenges).toMatchObject({ total: 0, hasData: false }); expect(i.practice).toMatchObject({ sessions: 0, hasData: false });
  });
  it('an earlier month without records says so, and navigation limits stop at the current month', () => {
    const d = { sessions: [rec('2026-11-20')] }; expect(ins(d, { year: 2026, month: 9 }).month.hasData).toBe(false); expect(ins(d, { year: 2026, month: 9 }).selected).toMatchObject({ label: 'September 2026', canNext: true, isCurrent: false });
    expect(ins(d).selected).toMatchObject({ label: 'November 2026', canNext: false, isCurrent: true });
  });
  it('a day with only a stopped session has records but is not an active day', () => {
    const c = ins({ sessions: [rec('2026-11-03', 'stopped'), rec('2026-11-04', 'completed', 24)] }).month.cells; expect(c[2]).toMatchObject({ hasRecords: true, active: false, completed: 0, other: 1 }); expect(c[3]).toMatchObject({ hasRecords: true, active: false, completed: 1 });
  });
});

describe('month and week analytics', () => {
  const sessions = [rec('2026-11-02'), rec('2026-11-02', 'completed', 50, 16), rec('2026-11-03', 'stopped', 10), rec('2026-11-24'), rec('2026-11-25', 'completed', 30), rec('2026-10-31')];
  it('counts only completed sessions toward totals and active days; weekday offset is right', () => {
    const m = ins({ sessions }).month; expect(m).toMatchObject({ hasData: true, completed: 4, totalMin: 130, activeDays: 3, daysInMonth: 30, firstWeekday: 0 });
    expect(m.cells[1]).toMatchObject({ completed: 2, minutes: 75, active: true }); expect(ins({ sessions }, { year: 2026, month: 10 }).month).toMatchObject({ completed: 1, activeDays: 1 });
  });
  it('rolling seven days: records vs none, completed minutes only', () => {
    const r = ins({ sessions }).rolling; expect(r).toHaveLength(7); expect(r[6]).toMatchObject({ key: '2026-11-25', label: 'Wed', completed: 1, minutes: 30, hasRecords: true }); expect(r[5]).toMatchObject({ completed: 1, minutes: 25 }); expect(r[0].hasRecords).toBe(false);
    expect(ins({ sessions: [rec('2026-11-23', 'stopped')] }).rolling[4]).toMatchObject({ hasRecords: true, completed: 0, other: 1 });
  });
  it('day details list every recorded session with its outcome', () => {
    expect(ins({ sessions }).dayDetails['2026-11-03']).toEqual([{ startedAt: at('2026-11-03') - 10 * C.MIN, endedAt: at('2026-11-03'), plannedMin: 10, actualMin: 10, outcome: 'stopped' }]);
  });
  it('uses the device time zone for day and month boundaries', () => {
    const late = { ...rec('2026-12-01'), endedAt: Date.parse('2026-12-01T02:00:00Z'), startedAt: Date.parse('2026-12-01T01:00:00Z') };
    expect(C.buildInsights(data({ sessions: [late] }), now, { year: 2026, month: 11 }, 'America/Santo_Domingo').month.activeDays).toBe(1); expect(C.buildInsights(data({ sessions: [late] }), now, { year: 2026, month: 11 }, 'UTC').month.hasData).toBe(false);
  });
  it('streaks follow the same 25-minute completed-session rule as the active-day calendar', () => {
    const s = ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-25'].map(d => rec(d)); expect(ins({ sessions: s }).streak).toEqual({ current: 1, longest: 3, hasData: true });
  });
});

describe('quiz outcomes and blocked-site activity', () => {
  const ev = (day: string, site: string, verdict: string, unlock?: 'site' | 'all' | 'none'): C.QuizEvent => ({ at: at(day), mode: 'normal', site, correct: 18, total: 20, verdict, unlock });
  it('counts verdicts, visits and unlocks per site from recorded events only', () => {
    const i = ins({ interceptions: [{ at: at('2026-11-02'), site: 'a.com' }, { at: at('2026-11-03'), site: 'a.com' }, { at: at('2026-11-03'), site: 'b.com' }, { at: at('2026-10-30'), site: 'a.com' }],
      quizHistory: [ev('2026-11-02', 'a.com', 'pass', 'site'), ev('2026-11-03', 'b.com', 'perfect', 'all'), ev('2026-11-04', 'a.com', 'cooldown', 'none'), ev('2026-11-05', 'a.com', 'pass'), ev('2026-10-01', 'a.com', 'pass', 'site')],
      emergency: { ...C.emptyEmergency(), log: [{ at: at('2026-11-10'), reason: 'x', ms: 1000 }] } });
    expect(i.quiz).toMatchObject({ total: 4, hasData: true, verdicts: { pass: 2, perfect: 1, cooldown: 1 } });
    expect(i.sites.rows).toEqual([{ site: 'a.com', visits: 2, unlocks: 1 }, { site: 'b.com', visits: 1, unlocks: 0 }]); expect(i.sites).toMatchObject({ allUnlocks: 1, unknownUnlocks: 1, emergencyUses: 1, hasData: true });
  });
});

describe('milestones', () => {
  const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => rec(C.addDays(from, i)));
  it('earns 3, 7 and 15-day streaks once, retroactively, only from qualifying sessions', () => {
    const have: Record<string, C.Achievement> = {}; expect(C.addNewAchievements(have, run('2026-11-01', 2), now, UTC)).toEqual([]);
    expect(C.addNewAchievements(have, run('2026-11-01', 7), now, UTC)).toEqual(['streak-3', 'streak-7']); expect(C.addNewAchievements(have, run('2026-11-01', 15), now, UTC)).toEqual(['streak-15']); expect(C.addNewAchievements(have, run('2026-11-01', 15), now, UTC)).toEqual([]);
    expect(C.addNewAchievements({}, Array.from({ length: 10 }, (_, i) => rec(C.addDays('2026-11-01', i), 'completed', 24)), now, UTC)).toEqual([]);
  });
  it('adds a 30-day streak; 3, 15 and 30 days get the big celebration, 7 days and a full month the smaller one', () => {
    expect(C.earnedIds(run('2026-10-27', 30), '2026-11-25', UTC)).toEqual(['streak-3', 'streak-7', 'streak-15', 'streak-30']); expect(C.earnedIds(run('2026-10-28', 29), '2026-11-25', UTC)).not.toContain('streak-30');
    expect(['streak-3', 'streak-7', 'streak-15', 'streak-30', 'full-month-2026-02'].map(C.celebrationSize)).toEqual(['big', 'small', 'big', 'big', 'small']);
    expect(C.achievementInfo('streak-30')).toMatchObject({ label: '30-day streak', size: 'big' });
  });
  it('celebrates only milestones reached just now; ones found in older history are recorded as already seen', () => {
    const live: Record<string, C.Achievement> = {}; C.addNewAchievements(live, run('2026-11-23', 3), now, UTC); expect(live['streak-3'].seen).toBe(false); // streak ends today
    const y: Record<string, C.Achievement> = {}; C.addNewAchievements(y, run('2026-11-22', 3), now, UTC); expect(y['streak-3'].seen).toBe(false); // ends yesterday: still running
    const gone: Record<string, C.Achievement> = {}; C.addNewAchievements(gone, run('2026-11-21', 3), now, UTC); expect(gone['streak-3'].seen).toBe(true); // ended two days ago
    const old: Record<string, C.Achievement> = {}; expect(C.addNewAchievements(old, run('2026-11-01', 7), now, UTC)).toEqual(['streak-3', 'streak-7']); expect(Object.values(old).every(a => a.seen)).toBe(true);
    const mo: Record<string, C.Achievement> = {}; C.addNewAchievements(mo, run('2026-02-01', 28), now, UTC); expect(mo['full-month-2026-02'].seen).toBe(true);
    const mNow: Record<string, C.Achievement> = {}; C.addNewAchievements(mNow, run('2026-10-01', 31), Date.UTC(2026, 10, 1, 9), UTC); expect(mNow['full-month-2026-10'].seen).toBe(false); // month ended yesterday
    // a restart re-reads the same history: nothing new, nothing celebrated again
    expect(C.addNewAchievements(live, run('2026-11-23', 3), now, UTC)).toEqual([]); expect(live['streak-3'].seen).toBe(false);
  });
  it('a calendar-month milestone needs a qualifying session on every day of that month', () => {
    expect(C.earnedIds(run('2026-02-01', 28), '2026-03-02', UTC)).toContain('full-month-2026-02'); expect(C.earnedIds(run('2026-02-01', 27), '2026-03-02', UTC)).not.toContain('full-month-2026-02');
    const gap = run('2026-02-01', 28).filter(s => !s.id.startsWith('2026-02-14')); expect(C.earnedIds(gap, '2026-03-02', UTC)).not.toContain('full-month-2026-02');
  });
  it('explains each rule in plain words, and the list shows progress', () => {
    expect(C.achievementInfo('streak-7')).toEqual({ label: '7-day streak', rule: expect.stringContaining('7 calendar days in a row'), size: 'small' }); expect(C.achievementInfo('full-month-2026-02').label).toBe('Every day of February 2026');
    const m = ins({ sessions: run('2026-11-24', 2) }).milestones; expect(m.map(x => x.id)).toEqual(['streak-3', 'streak-7', 'streak-15', 'streak-30']); expect(m[0]).toMatchObject({ earned: false, progress: { have: 2, need: 3 } });
  });
  it('FocusCore records a new milestone once, flags it unseen, and remembers it was celebrated (also across replicas)', () => {
    const clock = { t: Date.UTC(2026, 10, 1, 12) }, d = C.emptyGateData(), g = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false }), f = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz: UTC });
    for (let i = 0; i < 3; i++) { f.startFocus(); clock.t += 25 * C.MIN; f.tick(); clock.t += 24 * C.HOUR - 25 * C.MIN; f.tick(); }
    expect(f.view().newAchievements.map(a => a.id)).toEqual(['streak-3']); expect(f.view().newAchievements[0].rule).toContain('3 calendar days in a row');
    const other = C.emptyGateData(), og = new C.GateCore(other, { now: () => clock.t, commit() {}, focus: () => false }); og.applySync(g.toSync()); expect(other.achievements['streak-3'].seen).toBe(false);
    f.markAchievementsSeen(['streak-3']); expect(f.view().newAchievements).toHaveLength(0); og.applySync(g.toSync()); expect(other.achievements['streak-3'].seen).toBe(true);
    f.tick(); expect(f.view().newAchievements).toHaveLength(0); // never celebrated twice
  });
  it('the router serves insights and marks milestones seen', () => {
    const clock = { t: now }, d = C.emptyGateData(); d.sessions = run('2026-11-23', 3); const g = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false }), f = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz: UTC });
    f.tick(); const r = C.routeAction(g, f, 'insights', { year: 2026, month: 11 }) as any; expect(r.ok).toBe(true); expect(r.value.streak.longest).toBe(3);
    expect(C.routeAction(g, f, 'achievementsSeen', ['streak-3'])).toEqual({ ok: true, value: undefined }); expect(f.view().newAchievements).toHaveLength(0);
  });
});

describe('encouragement moments (cheers)', () => {
  const T = Date.UTC(2026, 10, 25, 15), s = (id: string, end: number, outcome: C.Outcome = 'completed', mins = 25): C.SessionRecord => ({ id, startedAt: end - mins * C.MIN, endedAt: end, plannedMs: mins * C.MIN, actualMs: mins * C.MIN, outcome });
  const base = { timer: C.idleTimer(), activeBreak: { until: null } } as any;
  it('a just-completed session, then the second in a row the same day, then nothing once the moment has passed', () => {
    expect(C.recentCheers({ ...base, sessions: [s('a', T - C.MIN)] }, T, 'UTC')).toEqual([expect.objectContaining({ id: 'done-a', kind: 'focus-done', minutes: 25, inRow: 1 })]);
    expect(C.recentCheers({ ...base, sessions: [s('a', T - 40 * C.MIN), s('b', T - C.MIN)] }, T, 'UTC')[0]).toMatchObject({ id: 'done-b', kind: 'focus-pair', inRow: 2 });
    expect(C.recentCheers({ ...base, sessions: [s('a', T - 70 * C.MIN), s('b', T - 40 * C.MIN), s('c', T - C.MIN)] }, T, 'UTC')[0]).toMatchObject({ kind: 'focus-done', inRow: 3 });
    expect(C.recentCheers({ ...base, sessions: [s('a', T - 10 * C.MIN)] }, T, 'UTC')).toEqual([]);
  });
  it('a stopped session breaks the run, and so does a new day', () => {
    expect(C.recentCheers({ ...base, sessions: [s('a', T - 70 * C.MIN), s('x', T - 40 * C.MIN, 'stopped'), s('b', T - C.MIN)] }, T, 'UTC')[0]).toMatchObject({ kind: 'focus-done', inRow: 1 });
    const mid = Date.UTC(2026, 10, 25, 0, 1); expect(C.recentCheers({ ...base, sessions: [s('a', mid - 30 * C.MIN), s('b', mid - 30 * C.SEC)] }, mid, 'UTC')[0]).toMatchObject({ kind: 'focus-done', inRow: 1 });
    expect(C.recentCheers({ ...base, sessions: [s('x', T - C.MIN, 'stopped')] }, T, 'UTC')).toEqual([]);
  });
  it('starting a session and starting a break are moments too, with stable ids', () => {
    const t = { ...C.idleTimer(), status: 'running', startedAt: T - 20 * C.SEC, originalMs: 50 * C.MIN } as any;
    expect(C.recentCheers({ ...base, timer: t, sessions: [] }, T, 'UTC')).toEqual([{ id: `start-${T - 20 * C.SEC}`, kind: 'focus-start', at: T - 20 * C.SEC, minutes: 50 }]);
    expect(C.recentCheers({ ...base, activeBreak: { until: T + 5 * C.MIN }, sessions: [] }, T, 'UTC')[0]).toMatchObject({ id: `break-${T + 5 * C.MIN}`, kind: 'break-start' });
  });
});
