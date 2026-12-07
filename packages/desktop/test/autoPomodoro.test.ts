import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store'; import { handleAction } from '../src/actions';
const t0 = Date.UTC(2026, 11, 4, 14), MIN = C.MIN;
const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
function setup(o: { auto?: boolean; focusMin?: number } = {}) {
  const clock = { t: t0 }, e = new Engine(mem(), () => clock.t, 'UTC'); e.addSite('a.com', true);
  if (o.focusMin) e.updateSettings({ focusMs: o.focusMin * MIN }); if (o.auto !== false) handleAction(e, 'focusSettings', { autoPomodoro: true });
  /** The app's loop: a tick and an OS idle report every `step` (default 1 min); `idle(t)` gives the OS idle time. */
  const run = (ms: number, idle: (t: number) => number, step = MIN) => { const end = clock.t + ms; while (clock.t < end) { clock.t = Math.min(end, clock.t + step); e.tick(); e.reportIdle(idle(clock.t)); } };
  const blocked = () => C.isBlocked('a.com', e.gateSnapshot(), clock.t);
  return { clock, e, run, blocked };
}

describe('"Still there?" for auto-Pomodoro (desktop)', () => {
  it('on by default at 90 minutes; asks after 90 minutes without input during an auto-Pomodoro run, not before', () => {
    const r = setup(); expect(r.e.s.settings).toMatchObject({ autoIdleOn: true, autoIdleMin: 90 }); r.e.startFocus(); const start = r.clock.t;
    r.run(89 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).toBeNull(); // focus, break, focus... and nobody touched anything
    r.run(1 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).not.toBeNull();
  });
  it('no answer stops the phase that is on and puts the gate back (here an automatic break)', () => {
    const r = setup(); r.e.startFocus(); const start = r.clock.t, away = (t: number) => (t < start + 22 * MIN ? 0 : t - start - 22 * MIN); // away from minute 22
    r.run(26 * MIN + 30_000, away); expect(r.e.snapshot()).toMatchObject({ breakAuto: true }); expect(r.blocked()).toBe(false);
    r.e.updateSettings({ autoIdleMin: 5 }); r.run(30_000, away, 1000); expect(r.e.snapshot().idlePrompt).not.toBeNull(); // 5 minutes away, during the break
    r.run(6000, away, 1000); expect(r.e.snapshot().idlePrompt).toBeNull(); expect(r.e.snapshot().breakRemainingMs).toBe(0); expect(r.blocked()).toBe(true);
    r.run(20 * MIN, () => 0); expect(r.e.s.timer.status).toBe('idle'); // the chain ended
  });
  it('an attempt to open a gated site counts as activity: it resets the clock and never asks by itself', () => {
    const r = setup(); r.e.startFocus(); const start = r.clock.t; r.run(80 * MIN, t => t - start);
    r.e.recordInterception('a.com', r.clock.t); expect(r.e.snapshot().idlePrompt).toBeNull(); expect(r.blocked()).toBe(r.e.s.timer.status === 'running');
    r.run(20 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).toBeNull(); // 100 min without input, but the attempt was 20 min ago
    r.run(70 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).not.toBeNull(); // 90 min after the attempt
    expect(r.e.s.interceptions.at(-1)).toMatchObject({ site: 'a.com' }); expect(r.e.s.sites).toHaveLength(1); // still recorded and still gated
  });
  it('the threshold is adjustable (5-240 min) and the safeguard can be turned off', () => {
    const r = setup(); expect(handleAction(r.e, 'settings', { autoIdleMin: 4 })).toMatchObject({ ok: false }); expect(handleAction(r.e, 'settings', { autoIdleMin: 241 })).toMatchObject({ ok: false });
    expect(handleAction(r.e, 'settings', { autoIdleMin: 30 })).toEqual({ ok: true }); r.e.startFocus(); const start = r.clock.t; r.run(30 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).not.toBeNull();
    const off = setup(); off.e.updateSettings({ autoIdleOn: false }); off.e.startFocus(); const s2 = off.clock.t; off.run(200 * MIN, t => t - s2); expect(off.e.snapshot().idlePrompt).toBeNull();
  });
  it('does not apply when auto-Pomodoro is off or the phase is paused; the existing 90-minute-session rule is unchanged', () => {
    const r = setup({ auto: false }); r.e.startFocus(); const start = r.clock.t; r.run(24 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).toBeNull();
    const p = setup(); p.e.startFocus(); p.e.pause(); const s2 = p.clock.t; p.run(120 * MIN, t => t - s2); expect(p.e.snapshot().idlePrompt).toBeNull();
    const long = setup({ auto: false, focusMin: 90 }); long.e.startFocus(); const s3 = long.clock.t; long.run(5 * MIN, t => t - s3); expect(long.e.snapshot().idlePrompt).not.toBeNull();
  });
  it('answering keeps the run going', () => {
    const r = setup(); r.e.updateSettings({ autoIdleMin: 30 }); r.e.startFocus(); const start = r.clock.t; r.run(30 * MIN, t => t - start); expect(r.e.snapshot().idlePrompt).not.toBeNull();
    handleAction(r.e, 'present', null); expect(r.e.snapshot().idlePrompt).toBeNull(); r.run(10_000, () => 0, 1000); expect(r.e.snapshot().breakAuto || r.e.s.timer.status === 'running').toBe(true);
  });
});

describe('auto-Pomodoro settings in the desktop app', () => {
  it('the switch is off by default and syncs as a focus setting; sound settings sync the same way', () => {
    const r = setup({ auto: false }); expect(r.e.snapshot()).toMatchObject({ autoPomodoro: false, sound: { on: true, volume: 0.35, leadInSec: 6 } });
    handleAction(r.e, 'focusSettings', { autoPomodoro: true }); handleAction(r.e, 'soundSettings', { volume: 0.2 });
    const sync = r.e.core.toSync() as any; expect(sync.focusSettings).toMatchObject({ autoPomodoro: true, sound: { volume: 0.2 } });
  });
});
