import { describe, it, expect } from 'vitest';
import * as C from '../src';
const UTC = 'UTC', t0 = Date.UTC(2026, 10, 25, 12, 0, 0); // Wednesday
function rep(clock = { t: t0 }, tz = UTC) { const d = C.emptyGateData(); const g = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => C.isFocusActive(d.timer) }); const f = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz }); return { d, g, f, clock }; }

describe('schedules', () => {
  const sc = (over: object = {}) => C.validateSchedule({ id: 'a', days: [3], start: '12:00', durationMs: 50 * C.MIN, ...over });
  it('local parts follow the requested time zone', () => {
    expect(C.localParts(t0, 'UTC')).toEqual({ dateKey: '2026-11-25', weekday: 3, minutes: 720 }); expect(C.localParts(t0, 'America/Santo_Domingo')).toMatchObject({ weekday: 3, minutes: 480 });
    expect(C.localParts(Date.UTC(2026, 10, 25, 0, 5), 'UTC').minutes).toBe(5);
  });
  it('is due from its start time for five minutes, on its days only, once per day', () => {
    const s = sc(); expect(C.dueSchedules([s], {}, t0, UTC)).toHaveLength(1); expect(C.dueSchedules([s], {}, t0 + 4 * C.MIN + 59000, UTC)).toHaveLength(1);
    expect(C.dueSchedules([s], {}, t0 - 1, UTC)).toHaveLength(0); expect(C.dueSchedules([s], {}, t0 + 5 * C.MIN, UTC)).toHaveLength(0);
    expect(C.dueSchedules([sc({ days: [1, 2] })], {}, t0, UTC)).toHaveLength(0); expect(C.dueSchedules([s], { a: '2026-11-25' }, t0, UTC)).toHaveLength(0); expect(C.dueSchedules([sc({ enabled: false })], {}, t0, UTC)).toHaveLength(0);
  });
  it('validates days, time and duration', () => {
    for (const bad of [{ days: [] }, { days: [9] }, { start: '9:30' }, { start: '25:00' }, { durationMs: 24 * C.MIN }, { durationMs: 181 * C.MIN }]) expect(() => sc(bad)).toThrow();
  });
  it('a due schedule asks first: nothing starts until confirmed, then it runs for the schedule\'s own length', () => {
    const r = rep(); r.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); expect(r.f.tick()).toBe(true);
    expect(r.d.timer.status).toBe('idle'); expect(r.d.schedulePrompt).toMatchObject({ durationMs: 50 * C.MIN, expiresAt: t0 + 10 * C.MIN }); expect(r.f.view().schedulePrompt).toEqual({ durationMs: 50 * C.MIN, remainingMs: 10 * C.MIN });
    r.clock.t += 2 * C.MIN; r.f.confirmSchedule(); expect(r.d.timer).toMatchObject({ status: 'running', originalMs: 50 * C.MIN }); expect(r.d.schedulePrompt).toBeNull();
  });
  it('"Skip today" and an unanswered prompt never ask again that day', () => {
    const r = rep(); r.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); r.f.tick(); r.f.dismissSchedule(); expect(r.d.schedulePrompt).toBeNull(); r.clock.t += C.MIN; expect(r.f.tick()).toBe(false);
    const u = rep(); u.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); u.f.tick(); u.clock.t += 10 * C.MIN; expect(u.f.tick()).toBe(true); expect(u.d.schedulePrompt).toBeNull(); u.clock.t += 20 * C.MIN; u.f.tick(); expect(u.d.schedulePrompt).toBeNull(); expect(u.d.timer.status).toBe('idle');
  });
  it('a running session blocks the prompt; starting manually clears a pending one; a late computer is not asked', () => {
    const busy = rep(); busy.f.startFocus(); busy.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); busy.f.tick(); expect(busy.d.schedulePrompt).toBeNull();
    const m = rep(); m.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); m.f.tick(); m.f.startFocus(); expect(m.d.schedulePrompt).toBeNull(); expect(m.d.timer.originalMs).toBe(25 * C.MIN);
    const late = rep({ t: t0 + 10 * C.MIN }); late.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); late.f.tick(); expect(late.d.schedulePrompt).toBeNull();
  });
  it('a confirmed scheduled session counts like any other', () => {
    const r = rep(); r.f.saveSchedule({ days: [3], start: '12:00', durationMs: 25 * C.MIN }); r.f.tick(); r.f.confirmSchedule(); r.clock.t += 25 * C.MIN; r.f.tick();
    expect(r.d.sessions[0]).toMatchObject({ outcome: 'completed', plannedMs: 25 * C.MIN }); expect(r.d.breakOffer).toMatchObject({ kind: 'short' });
  });
  it('the prompt is shared: confirming in the browser clears it in the app, and the session runs in both', () => {
    const app = rep(), ext = rep(app.clock); app.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); app.f.tick(); ext.g.applySync(app.g.toSync()); expect(ext.d.schedulePrompt).not.toBeNull();
    app.clock.t += 60000; ext.f.confirmSchedule(); app.g.applySync(ext.g.toSync()); expect(app.d.schedulePrompt).toBeNull(); expect(app.d.timer).toMatchObject({ status: 'running', originalMs: 50 * C.MIN });
  });
});

describe('"Still there?" idle check', () => {
  const run = (o: object = {}) => ({ running: true, originalMs: 90 * C.MIN, idleMs: 0, now: t0, ...o });
  it('never applies to sessions under 90 minutes or when not running', () => {
    expect(C.stepIdle(C.newIdleState(), run({ originalMs: 89 * C.MIN, idleMs: 10 * C.MIN })).action).toBe('none'); expect(C.stepIdle(C.newIdleState(), run({ running: false, idleMs: 10 * C.MIN })).action).toBe('none');
  });
  it('prompts after five minutes without OS input, with a five-second countdown', () => {
    expect(C.stepIdle(C.newIdleState(), run({ idleMs: 5 * C.MIN - 1 })).action).toBe('none');
    const r = C.stepIdle(C.newIdleState(), run({ idleMs: 5 * C.MIN })); expect(r.action).toBe('prompt'); expect(r.state.prompt!.deadline).toBe(t0 + 5000);
  });
  it('any input during the prompt keeps the session; no answer in five seconds stops it', () => {
    const p = C.stepIdle(C.newIdleState(), run({ idleMs: 5 * C.MIN })).state;
    expect(C.stepIdle(p, run({ idleMs: 5 * C.MIN + 2000, now: t0 + 2000 })).action).toBe('none');
    expect(C.stepIdle(p, run({ idleMs: 100, now: t0 + 3000 })).action).toBe('cancel');
    expect(C.stepIdle(p, run({ idleMs: 5 * C.MIN + 5000, now: t0 + 5000 })).action).toBe('stop');
  });
  it('after the prompt is confirmed it does not re-prompt until real input is seen', () => {
    const p = C.stepIdle(C.newIdleState(), run({ idleMs: 5 * C.MIN })).state, c = C.confirmPresence(p);
    expect(C.stepIdle(c, run({ idleMs: 5 * C.MIN + 9000, now: t0 + 9000 })).action).toBe('none');
    const rearmed = C.stepIdle(c, run({ idleMs: 1000, now: t0 + 10000 })).state; expect(C.stepIdle(rearmed, run({ idleMs: 5 * C.MIN, now: t0 + 400000 })).action).toBe('prompt');
  });
  it('a paused session or one that ended cancels any prompt', () => {
    const p = C.stepIdle(C.newIdleState(), run({ idleMs: 5 * C.MIN })).state; expect(C.stepIdle(p, run({ running: false, now: t0 + 1000, idleMs: 5 * C.MIN })).action).toBe('cancel');
  });
});

describe('breaks', () => {
  it('end-early returns blocking and does not reset the quiz cooldown', () => {
    const r = rep(); r.g.addSite('a.com', true); r.f.startFocus(); r.clock.t += 25 * C.MIN; r.f.tick(); r.f.acceptBreak(); expect(C.isBlocked('a.com', { rules: r.d.sites, unlocks: r.d.unlocks, brk: r.d.activeBreak, emergency: r.d.emergency }, r.clock.t)).toBe(false);
    r.d.cooldown = C.startCooldown(r.d.cooldown, r.clock.t); r.f.endBreak(); expect(r.d.activeBreak.until).toBeNull(); expect(C.cooldownStatus(r.d.cooldown, r.clock.t)).toBe('cooling');
  });
});

describe('timer replicated between the app and the browser', () => {
  it('the later action wins: a pause in the browser reaches the app, and both then agree', () => {
    const app = rep(), ext = rep(app.clock); app.f.startFocus(); ext.g.applySync(app.g.toSync()); app.clock.t += 5 * C.MIN; ext.f.pause();
    app.g.applySync(ext.g.toSync()); expect(app.d.timer.status).toBe('paused'); expect(C.remainingMs(app.d.timer, app.clock.t + 99 * C.MIN)).toBe(20 * C.MIN); expect(C.canon(app.g.toSync())).toBe(C.canon(ext.g.toSync()));
  });
  it('both replicas finishing the same session on their own converge (one session, one break offer)', () => {
    const app = rep(), ext = rep(app.clock); app.f.startFocus(); ext.g.applySync(app.g.toSync()); app.clock.t += 40 * C.MIN; app.f.tick(); ext.f.tick();
    app.g.applySync(ext.g.toSync()); ext.g.applySync(app.g.toSync()); expect(app.d.sessions).toHaveLength(1); expect(ext.d.sessions).toHaveLength(1); expect(app.d.breakOffer).toMatchObject({ kind: 'short' }); expect(C.canon(app.g.toSync())).toBe(C.canon(ext.g.toSync()));
  });
  it('a stopped timer on one side is not revived by an older running copy', () => {
    const app = rep(), ext = rep(app.clock); app.f.startFocus(); ext.g.applySync(app.g.toSync()); app.clock.t += 60000; app.f.stop(); ext.g.applySync(app.g.toSync()); expect(ext.d.timer.status).toBe('idle'); expect(ext.d.sessions[0].outcome).toBe('stopped');
  });
  it('schedules and focus settings are last-writer-wins; fired markers take the newest day', () => {
    const a = rep(), b = rep(a.clock); a.f.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); a.f.tick(); b.clock.t += 1000; b.f.updateFocusSettings({ focusMs: 60 * C.MIN });
    b.g.applySync(a.g.toSync()); a.g.applySync(b.g.toSync()); expect(b.d.schedules).toHaveLength(1); expect(a.d.focusSettings.focusMs).toBe(60 * C.MIN); expect(Object.values(b.d.fired)).toEqual(['2026-11-25']);
  });
  it('the first-start duration never changes while a session is running', () => {
    const a = rep(); a.f.startFocus(); a.f.updateFocusSettings({ focusMs: 90 * C.MIN }); expect(a.d.timer.originalMs).toBe(25 * C.MIN);
  });
});
