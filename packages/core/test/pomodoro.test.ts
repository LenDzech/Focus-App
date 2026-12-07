import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 11, 4, 14);
function setup(auto = true) {
  const d = C.emptyGateData(), clock = { t: t0 }, f = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz: 'UTC' });
  d.sites = [{ domain: 'a.com', includeSubdomains: true }]; if (auto) f.updateFocusSettings({ autoPomodoro: true });
  /** Moves the clock in small steps, as the running app does (it looks every second; here every 10 s). */
  const run = (ms: number) => { const end = clock.t + ms; while (clock.t < end) { clock.t = Math.min(end, clock.t + 10_000); f.tick(); } };
  const blocked = () => C.isBlocked('a.com', { rules: d.sites, unlocks: d.unlocks, brk: d.activeBreak, emergency: d.emergency }, clock.t);
  return { d, f, clock, run, blocked };
}
const F = 25 * C.MIN, S = 5 * C.MIN, L = 10 * C.MIN;

describe('auto-Pomodoro: the cycle', () => {
  it('is off by default; then a completed session only offers a break, as before', () => {
    const r = setup(false); expect(r.d.focusSettings.autoPomodoro).toBe(false); r.f.startFocus(); r.run(F + 30_000);
    expect(r.d.breakOffer).toMatchObject({ kind: 'short' }); expect(r.d.activeBreak.until).toBeNull(); expect(r.f.view().nextAuto).toBeNull();
  });
  it('runs focus, the short break, focus, the long break and focus again, with the existing lengths and exactly at the deadlines', () => {
    const r = setup(); r.f.startFocus(); expect(r.f.view().nextAuto).toEqual({ at: t0 + F, to: 'break' });
    r.run(F + 5000); expect(r.d.activeBreak).toMatchObject({ auto: true, kind: 'short', startedAt: t0 + F, until: t0 + F + S, lengthMs: S }); expect(r.d.breakOffer).toBeNull();
    expect(r.f.view()).toMatchObject({ phase: { kind: 'break', auto: true }, nextAuto: { at: t0 + F + S, to: 'focus' } });
    r.run(S); expect(r.d.timer).toMatchObject({ status: 'running', startedAt: t0 + F + S, endsAt: t0 + 2 * F + S });
    r.run(F); expect(r.d.activeBreak).toMatchObject({ kind: 'long', until: t0 + 2 * F + S + L });
    r.run(L); expect(r.d.timer).toMatchObject({ status: 'running', startedAt: t0 + 2 * F + S + L });
    expect(r.d.sessions.map(s => s.outcome)).toEqual(['completed', 'completed']);
  });
  it('turning it off mid-focus lets that session finish, then only offers the break (existing behaviour)', () => {
    const r = setup(); r.f.startFocus(); r.run(10 * C.MIN); r.f.updateFocusSettings({ autoPomodoro: false }); r.run(16 * C.MIN);
    expect(r.d.sessions).toHaveLength(1); expect(r.d.activeBreak.until).toBeNull(); expect(r.d.breakOffer).toMatchObject({ kind: 'short' });
  });
  it('turning it off during a break lets the break finish, puts the gate back, and starts nothing', () => {
    const r = setup(); r.f.startFocus(); r.run(F + 5000); expect(r.blocked()).toBe(false);
    r.f.updateFocusSettings({ autoPomodoro: false }); r.run(60_000); expect(r.blocked()).toBe(false); // the break goes on
    r.run(S); expect(r.d.timer.status).toBe('idle'); expect(r.d.activeBreak.until).toBeNull(); expect(r.blocked()).toBe(true);
  });
  it('does not chain phases the app did not see end (closed or asleep): existing behaviour applies', () => {
    const r = setup(); r.f.startFocus(); r.clock.t += F + 10 * C.MIN; r.f.tick();
    expect(r.d.sessions).toHaveLength(1); expect(r.d.activeBreak.until).toBeNull(); expect(r.d.breakOffer).toMatchObject({ kind: 'short' });
    const s = setup(); s.f.startFocus(); s.run(F + 5000); s.clock.t += S + 10 * C.MIN; s.f.tick(); expect(s.d.timer.status).toBe('idle'); expect(s.blocked()).toBe(true);
  });
  it('stopping a session ends the chain; stopping during a break ends the break and the chain', () => {
    const r = setup(); r.f.startFocus(); r.run(5 * C.MIN); r.f.stop(); r.run(30 * C.MIN); expect(r.d.activeBreak.until).toBeNull(); expect(r.d.timer.status).toBe('idle');
    const s = setup(); s.f.startFocus(); s.run(F + 5000); s.f.stop(); expect(s.d.activeBreak.until).toBeNull(); s.run(10 * C.MIN); expect(s.d.timer.status).toBe('idle');
  });
  it('no manual Break or Long Break action was added: the only break actions are the existing ones', () => {
    const r = setup(), g = new C.GateCore(r.d, { now: () => r.clock.t, commit() {}, focus: () => r.f.active });
    for (const n of ['startBreak', 'longBreak', 'break']) expect(C.routeAction(g, r.f, n, null)).toBeNull(); // unknown actions
  });
});

describe('auto-Pomodoro: the website gate during breaks', () => {
  it('gated sites are allowed only while the automatic break actually runs', () => {
    const r = setup(); r.f.startFocus(); expect(r.blocked()).toBe(true); r.run(F + 5000); expect(r.blocked()).toBe(false);
    r.run(S); expect(r.d.timer.status).toBe('running'); expect(r.blocked()).toBe(true); // focus resumed: gate back
  });
  it('pausing the break puts the gate back at once; resuming lifts it again for the time left', () => {
    const r = setup(); r.f.startFocus(); r.run(F + 60_000); const left = r.d.activeBreak.until! - r.clock.t;
    r.f.pause(); expect(r.blocked()).toBe(true); expect(r.f.view()).toMatchObject({ breakPaused: true, breakRemainingMs: left, nextAuto: null });
    r.run(10 * C.MIN); expect(r.blocked()).toBe(true); expect(r.d.timer.status).toBe('idle'); // paused: no time passes and nothing starts
    r.f.resume(); expect(r.blocked()).toBe(false); expect(r.d.activeBreak.until).toBe(r.clock.t + left);
  });
  it('an interrupted break (stopped, or focus started early) puts the gate back at once', () => {
    const r = setup(); r.f.startFocus(); r.run(F + 5000); r.f.endBreak(); expect(r.blocked()).toBe(true);
    const s = setup(); s.f.startFocus(); s.run(F + 5000); s.f.pause(); s.f.stop(); expect(s.blocked()).toBe(true); expect(s.d.activeBreak.until).toBeNull(); expect(s.d.activeBreak.pausedMs ?? null).toBeNull();
    const u = setup(); u.f.startFocus(); u.run(F + 5000); u.f.startFocus(); expect(u.blocked()).toBe(true); expect(u.d.timer.status).toBe('running');
  });
  it('an offered break you start yourself keeps lifting the gate as before; it is not pausable', () => {
    const r = setup(false); r.f.startFocus(); r.run(F + 5000); r.f.acceptBreak(); expect(r.blocked()).toBe(false); r.f.pause(); expect(r.d.activeBreak.until).not.toBeNull(); r.run(S); expect(r.blocked()).toBe(true);
  });
});

describe('sound settings', () => {
  it('on by default at a restrained volume, six-second lead-in, synced with the focus settings', () => {
    const r = setup(false); expect(r.f.view().sound).toEqual({ on: true, volume: 0.35, focusCue: 'chime', breakCue: 'bell', leadInSec: 6, custom: null }); expect(C.SYNC_KEYS).toContain('focusSettings');
  });
  it('validates and never changes focus or break lengths', () => {
    const r = setup(); r.f.updateSound({ volume: 0.5, leadInSec: 3, breakCue: 'marimba' }); expect(r.d.focusSettings).toMatchObject({ focusMs: F, sound: { volume: 0.5, leadInSec: 3, breakCue: 'marimba' } });
    for (const bad of [{ volume: 2 }, { leadInSec: 11 }, { leadInSec: 2.5 }, { focusCue: 'siren' }, { focusCue: 'custom' }]) expect(() => r.f.updateSound(bad as any)).toThrow();
    r.f.startFocus(); r.run(F + 5000); expect(r.d.activeBreak.until! - r.d.activeBreak.startedAt!).toBe(S);
  });
  it('accepts a small imported audio clip and refuses anything else', () => {
    const r = setup(); const clip = { name: 'gong.mp3', dataUrl: 'data:audio/mpeg;base64,' + 'A'.repeat(4000) };
    r.f.updateSound({ custom: clip, focusCue: 'custom' }); expect(r.f.view().sound.custom?.name).toBe('gong.mp3');
    expect(() => r.f.updateSound({ custom: { name: 'x', dataUrl: 'data:text/html;base64,AAAA' } })).toThrow(/audio/);
    expect(() => r.f.updateSound({ custom: { name: 'big', dataUrl: 'data:audio/wav;base64,' + 'A'.repeat(300_000) } })).toThrow(/200 KB/);
  });
  it('lead-in beats: one per second over the last N seconds before an automatic transition', () => {
    expect(C.leadInBeats(60_000, 6)).toEqual([54_000, 55_000, 56_000, 57_000, 58_000, 59_000]); expect(C.leadInBeats(60_000, 0)).toEqual([]);
  });
});

describe('"Still there?" for auto-Pomodoro', () => {
  const step = (st: C.IdleState, idleMs: number, now: number, active = true, afterMs = C.AUTO_IDLE_DEFAULT_MS, running = true) => C.stepIdle(st, { running, originalMs: 25 * C.MIN, idleMs, now, auto: { active, afterMs } });
  it('asks after 90 minutes of continuous inactivity (not before), in focus or in an automatic break', () => {
    expect(step(C.newIdleState(), 89 * C.MIN, t0).action).toBe('none'); expect(step(C.newIdleState(), 90 * C.MIN, t0).action).toBe('prompt');
    expect(step(C.newIdleState(), 90 * C.MIN, t0, true, C.AUTO_IDLE_DEFAULT_MS, false).action).toBe('prompt'); // a break: the focus timer is idle
    expect(step(C.newIdleState(), 120 * C.MIN, t0, false).action).toBe('none'); // not an active auto-Pomodoro phase (off, or paused)
  });
  it('uses the adjustable threshold and the existing prompt: input keeps going, no answer in 5 s stops', () => {
    const a = step(C.newIdleState(), 30 * C.MIN, t0, true, 30 * C.MIN); expect(a.action).toBe('prompt');
    expect(step(a.state, 30 * C.MIN + 6000, t0 + 6000, true, 30 * C.MIN).action).toBe('stop');
    expect(step(a.state, 1000, t0 + 2000, true, 30 * C.MIN).action).toBe('cancel');
  });
  it('recognized activity resets the clock: idle time that dropped never prompts at the old total', () => {
    let st = C.newIdleState(); st = step(st, 80 * C.MIN, t0).state; st = step(st, 0, t0 + 1000).state; // activity
    expect(step(st, 80 * C.MIN, t0 + 80 * C.MIN).action).toBe('none'); expect(step(st, 90 * C.MIN, t0 + 90 * C.MIN).action).toBe('prompt');
  });
  it('the existing rule for long sessions is unchanged (5 minutes idle in sessions of 90+ minutes)', () => {
    expect(C.stepIdle(C.newIdleState(), { running: true, originalMs: 90 * C.MIN, idleMs: 5 * C.MIN, now: t0, auto: { active: true, afterMs: C.AUTO_IDLE_DEFAULT_MS } }).action).toBe('prompt');
    expect(C.stepIdle(C.newIdleState(), { running: true, originalMs: 90 * C.MIN, idleMs: 5 * C.MIN, now: t0 }).action).toBe('prompt');
  });
});
