import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store'; import { handleAction } from '../src/actions';
const mon = (h: number, m = 0) => Date.UTC(2026, 10, 30, h, m); // Monday 30 Nov 2026
const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
const make = (t = mon(7, 50), store = mem()) => { const clock = { t }, e = new Engine(store, () => clock.t, 'UTC'); return { clock, e, store }; };
/** Keeps the app running (a tick every minute) until `to`, returning what it would show. */
const runTo = (r: ReturnType<typeof make>, to: number) => { const out: string[] = []; for (; r.clock.t <= to; r.clock.t += C.MIN) { r.e.tick(); const s = r.e.reminderTick(); if (s) out.push(`${s.kind}@${s.slotHour}`); } return out; };

describe('focus reminders in the desktop app', () => {
  it('are on by default and arrive at the scheduled slots', () => {
    const r = make(); expect(r.e.snapshot().reminders).toEqual({ on: true, pausedToday: false, focusedTodayMs: 0 }); expect(runTo(r, mon(11, 5))).toEqual(['scheduled@8', 'scheduled@11']);
  });
  it('the switch in Settings turns them off for good, and on again', () => {
    const r = make(); expect(handleAction(r.e, 'settings', { remindersOn: false })).toEqual({ ok: true }); expect(runTo(r, mon(21))).toEqual([]);
    expect(handleAction(r.e, 'settings', { remindersOn: 'yes' })).toMatchObject({ ok: false }); expect(r.e.snapshot().reminders.on).toBe(false);
    const next = make(Date.UTC(2026, 11, 1, 7, 50), r.store); next.e.updateSettings({ remindersOn: true }); expect(runTo(next, Date.UTC(2026, 11, 1, 8, 1))).toEqual(['scheduled@8']);
  });
  it('"pause for today" stops them until tomorrow only', () => {
    const r = make(); runTo(r, mon(8, 30)); expect(handleAction(r.e, 'remindersPauseToday', { paused: true })).toEqual({ ok: true }); expect(r.e.snapshot().reminders.pausedToday).toBe(true);
    expect(runTo(r, mon(23, 59))).toEqual([]); expect(r.e.snapshot().reminders.pausedToday).toBe(false); // it is tomorrow now
    expect(runTo(r, Date.UTC(2026, 11, 1, 8, 1))).toEqual(['scheduled@8']);
    expect(() => r.e.updateSettings({ remindersPausedDay: '2026-11-15' })).toThrow(/today/);
    r.e.pauseRemindersToday(true); r.e.pauseRemindersToday(false); expect(r.e.snapshot().reminders.pausedToday).toBe(false);
  });
  it('count recorded focus time for the local day and stop once it reaches 60 minutes', () => {
    const r = make(mon(9)); expect(runTo(r, mon(9, 1))).toEqual(['catch-up@8']); r.e.updateSettings({ focusMs: 60 * C.MIN }); r.e.startFocus(); expect(runTo(r, mon(10, 5))).toEqual([]);
    expect(r.e.snapshot().reminders.focusedTodayMs).toBe(60 * C.MIN); expect(runTo(r, mon(21))).toEqual([]);
  });
  it('skip a slot during a Focus session and do not send it when the session ends', () => {
    const r = make(); runTo(r, mon(10, 50)); r.e.startFocus(); expect(runTo(r, mon(11, 20))).toEqual([]); expect(r.e.snapshot().focusActive).toBe(false); expect(runTo(r, mon(14, 0))).toEqual(['scheduled@14']);
  });
  it('remember what was decided across a restart, and catch up once after time away', () => {
    const store = mem(), a = make(mon(7, 50), store); expect(runTo(a, mon(9))).toEqual(['scheduled@8']); a.e.tick();
    const b = make(mon(9, 1), store); expect(runTo(b, mon(9, 5))).toEqual([]); // restarted quickly: 8:00 is not sent twice
    const c = make(mon(15, 30), store); expect(runTo(c, mon(15, 31))).toEqual(['catch-up@14']); expect(new Set(c.e.s.reminders.sent).size).toBe(2);
  });
});
