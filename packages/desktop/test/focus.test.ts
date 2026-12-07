import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store'; import { handleAction } from '../src/actions';
const t0 = Date.UTC(2026, 10, 25, 12); // Wednesday 12:00 UTC
const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
const make = () => { const clock = { t: t0 }, e = new Engine(mem(), () => clock.t, 'UTC'); return { clock, e }; };

describe('Still there? idle check (desktop)', () => {
  const long = () => { const r = make(); r.e.updateSettings({ focusMs: 90 * C.MIN }); r.e.startFocus(); return r; };
  it('prompts after 5 idle minutes on a 90+ minute session, and any input cancels it', () => {
    const { e, clock } = long(); e.reportIdle(4 * C.MIN); expect(e.snapshot().idlePrompt).toBeNull();
    e.reportIdle(5 * C.MIN); expect(e.snapshot().idlePrompt).toEqual({ remainingMs: 5000 });
    clock.t += 2000; e.reportIdle(5 * C.MIN + 2000); expect(e.snapshot().idlePrompt!.remainingMs).toBe(3000);
    clock.t += 1000; e.reportIdle(50); expect(e.snapshot().idlePrompt).toBeNull(); expect(e.snapshot().focusActive).toBe(true);
  });
  it('unanswered: stops as idle-stopped, resets the break sequence, and blocking is untouched', () => {
    const { e, clock } = long(); e.addSite('a.com', true); e.reportIdle(5 * C.MIN); clock.t += 5000; e.reportIdle(5 * C.MIN + 5000);
    expect(e.snapshot().focusActive).toBe(false); expect(e.s.sessions.at(-1)).toMatchObject({ outcome: 'idle-stopped' }); expect(e.s.breaks.consecutive).toBe(0);
    expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(true); expect(e.snapshot().idlePrompt).toBeNull();
  });
  it('"I\'m here" keeps the session and does not re-prompt until real input is seen', () => {
    const { e, clock } = long(); e.reportIdle(5 * C.MIN); handleAction(e, 'present', {}); expect(e.snapshot().idlePrompt).toBeNull();
    clock.t += 6000; e.reportIdle(5 * C.MIN + 6000); expect(e.snapshot().idlePrompt).toBeNull(); expect(e.snapshot().focusActive).toBe(true);
  });
  it('never applies to short sessions, and is switched off where the platform cannot report idle time', () => {
    const s = make(); s.e.startFocus(); s.e.reportIdle(30 * C.MIN); expect(s.e.snapshot().idlePrompt).toBeNull();
    const u = long(); u.e.idleSupported = false; u.e.reportIdle(30 * C.MIN); expect(u.e.snapshot().idlePrompt).toBeNull(); expect(u.e.snapshot().idleSupported).toBe(false);
    const n = long(); n.e.reportIdle(null); expect(n.e.snapshot().idlePrompt).toBeNull();
  });
  it('a paused session is never stopped for being idle', () => {
    const { e, clock } = long(); e.pause(); e.reportIdle(30 * C.MIN); clock.t += 60000; e.reportIdle(31 * C.MIN); expect(e.snapshot().focusActive).toBe(true); expect(e.snapshot().idlePrompt).toBeNull();
  });
});

describe('scheduled Focus Mode (desktop)', () => {
  it('asks at the scheduled time, starts only when confirmed, and survives a restart', () => {
    const clock = { t: t0 - 60000 }, store = mem(), e = new Engine(store, () => clock.t, 'UTC');
    expect(handleAction(e, 'scheduleSave', { days: [3], start: '12:00', durationMs: 50 * C.MIN })).toEqual({ ok: true, value: undefined }); e.tick(); expect(e.snapshot().schedulePrompt).toBeNull();
    clock.t = t0 + 1000; e.tick(); expect(e.snapshot()).toMatchObject({ focusActive: false, schedulePromptAt: t0 + 1000, schedulePrompt: { durationMs: 50 * C.MIN, remainingMs: 10 * C.MIN } });
    const e2 = new Engine(store, () => clock.t + 2000, 'UTC'); expect(e2.snapshot().schedulePrompt).not.toBeNull(); // the question survives a restart
    expect(handleAction(e2, 'confirmSchedule', {})).toEqual({ ok: true, value: undefined }); expect(e2.snapshot()).toMatchObject({ focusActive: true, schedulePrompt: null }); expect(e2.s.timer.originalMs).toBe(50 * C.MIN);
    e2.stop(); clock.t += 5 * C.MIN; e2.tick(); expect(e2.snapshot()).toMatchObject({ focusActive: false, schedulePrompt: null });
  });
  it('"Skip today" works, and an unanswered question lapses without starting anything', () => {
    const clock = { t: t0 }, e = new Engine(mem(), () => clock.t, 'UTC'); handleAction(e, 'scheduleSave', { days: [3], start: '12:00', durationMs: 50 * C.MIN }); e.tick();
    handleAction(e, 'dismissSchedule', {}); expect(e.snapshot().schedulePrompt).toBeNull(); expect(e.snapshot().focusActive).toBe(false);
    const u = new Engine(mem(), () => clock.t, 'UTC'); handleAction(u, 'scheduleSave', { days: [3], start: '12:00', durationMs: 50 * C.MIN }); u.tick(); clock.t += 11 * C.MIN; u.tick(); expect(u.snapshot()).toMatchObject({ schedulePrompt: null, focusActive: false });
  });
  it('validates schedules and can remove them', () => {
    const { e } = make(); expect(handleAction(e, 'scheduleSave', { days: [], start: '12:00', durationMs: 50 * C.MIN })).toMatchObject({ ok: false }); expect(handleAction(e, 'scheduleSave', { days: [1], start: '12:00', durationMs: 10 * C.MIN })).toMatchObject({ ok: false });
    handleAction(e, 'scheduleSave', { days: [1, 2], start: '08:15', durationMs: 25 * C.MIN }); const id = e.snapshot().schedules[0].id; expect(id).toMatch(/^sc_/); handleAction(e, 'scheduleRemove', id); expect(e.snapshot().schedules).toHaveLength(0);
  });
});

describe('breaks (desktop)', () => {
  it('a break can be ended early; blocking returns immediately', () => {
    const { e, clock } = make(); e.addSite('a.com', true); e.startFocus(); clock.t += 25 * C.MIN; e.tick(); e.acceptBreak(); expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(false);
    handleAction(e, 'endBreak', {}); expect(e.snapshot().breakRemainingMs).toBe(0); expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(true);
  });
});

describe('insights and milestones (desktop)', () => {
  const threeDays = () => { const { e, clock } = make(); for (let i = 0; i < 3; i++) { e.startFocus(); clock.t += 25 * C.MIN; e.tick(); clock.t += 24 * C.HOUR - 25 * C.MIN; e.tick(); } return { e, clock }; };
  it('serves insights from recorded sessions only, and says "no data" for an empty history', () => {
    const empty = make().e; expect((handleAction(empty, 'insights', {}) as any).value).toMatchObject({ month: { hasData: false }, streak: { hasData: false }, rollingHasData: false });
    const { e } = threeDays(); const v = (handleAction(e, 'insights', {}) as any).value; expect(v.streak).toMatchObject({ longest: 3, hasData: true }); expect(v.month.completed).toBe(3);
  });
  it('earns a 3-day streak, shows it once for celebration, and keeps it earned after it was seen and across a restart', () => {
    const { e, clock } = threeDays(); expect(e.snapshot().newAchievements.map(a => a.id)).toEqual(['streak-3']); handleAction(e, 'achievementsSeen', ['streak-3']);
    expect(e.snapshot().newAchievements).toHaveLength(0); const e2 = new Engine((e as any).store, () => clock.t, 'UTC'); expect(e2.snapshot().newAchievements).toHaveLength(0); expect(e2.s.achievements['streak-3']).toMatchObject({ seen: true });
  });
  it('stopped or idle-stopped sessions never create a milestone', () => {
    const { e, clock } = make(); for (let i = 0; i < 4; i++) { e.startFocus(); clock.t += 10 * C.MIN; e.stop(); clock.t += 24 * C.HOUR; e.tick(); } expect(e.snapshot().newAchievements).toHaveLength(0);
  });
});
