import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import * as P from '../src/pip';
import { startBackground } from '../src/background'; import { fake } from './fakeChrome';
const t0 = Date.UTC(2026, 11, 6, 14), F = 25 * C.MIN, S = 5 * C.MIN;
const running = (startedAt = t0, ms = F): P.PipTimer => ({ status: 'running', endsAt: startedAt + ms, remainingMs: null, originalMs: ms, startedAt, rewindMs: 5 * C.MIN, brk: null });
const onBreak = (startedAt = t0 + F, ms = S, o: { auto?: boolean; pausedMs?: number } = {}): P.PipTimer => P.pipTimerOf({ status: 'idle' }, 5 * C.MIN, o.pausedMs !== undefined ? { until: null, pausedMs: o.pausedMs, startedAt, lengthMs: ms, auto: true } : { until: startedAt + ms, startedAt, lengthMs: ms, ...(o.auto ? { auto: true } : {}) });
async function boot() { const f = fake(), clock = { t: t0 }, bg = await startBackground({ chrome: f.chrome, now: () => clock.t, browser: 'Chrome 131', tz: 'UTC' }); return { f, clock, bg }; }
const api = (bg: any, name: string, arg?: any) => bg.handle({ type: 'api', name, arg }, {});
const page = (bg: any, m: object) => bg.handle(m, { tab: { id: 7 }, url: 'https://news.example/' });
const settle = () => new Promise(r => setTimeout(r, 10));
const alarm = async (f: any, name: string) => { for (const h of f.L.alarm) await h({ name }); await settle(); };

describe('in-browser countdown during a break (pip.ts)', () => {
  it('a break is its own phase: label, countdown and ring come from the break, paused or running', () => {
    const b = onBreak(); expect(P.pipPhase(b, t0 + F + 2 * C.MIN)).toEqual({ kind: 'break', id: t0 + F, ms: 3 * C.MIN, total: S, paused: false });
    expect(P.pipPhase(onBreak(t0 + F, S, { pausedMs: 2 * C.MIN }), t0 + F + 9 * C.MIN)).toMatchObject({ kind: 'break', ms: 2 * C.MIN, paused: true });
    expect(P.pipPhase(running(), t0 + C.MIN)).toMatchObject({ kind: 'focus', id: t0, ms: 24 * C.MIN, total: F });
    expect(P.pipPhase(b, t0 + F + S + 1)).toMatchObject({ kind: null }); // the break is over
    expect(P.pipTagline(b, t0 + F + C.MIN)).toBe('Break time. Rest your eyes.'); expect(P.pipTagline(running(), t0)).not.toMatch(/Break/);
    expect(P.pipTimerOf(JSON.parse(JSON.stringify(b))).brk).toEqual(b.brk); // the stored copy keeps the break
  });
  it('stays on screen from the session it showed for into that break, and into the next automatic session', () => {
    const p = P.pipReduce(P.defaultPipPrefs(), { type: 'started-here', startedAt: t0 });
    const intoBreak = P.carryVisibility(p, running(), onBreak()); expect(intoBreak.visibleFor).toBe(t0 + F); expect(P.pipVisible(intoBreak, onBreak(), t0 + F + C.MIN)).toBe(true);
    const auto = onBreak(t0 + F, S, { auto: true }), next = running(t0 + F + S); expect(P.carryVisibility({ ...p, visibleFor: t0 + F }, auto, next).visibleFor).toBe(t0 + F + S);
    expect(P.carryVisibility({ ...p, visibleFor: t0 + F }, onBreak(), next).visibleFor).toBe(t0 + F); // a session started by hand after a manual break: as before
    const hidden = P.pipReduce(p, { type: 'hide' }); expect(P.carryVisibility(hidden, running(), onBreak())).toBe(hidden); // hidden with X stays hidden
    expect(P.pipVisible(p, onBreak(), t0 + F + C.MIN)).toBe(false); // not visible for the break unless carried or shown
  });
});

describe('in-browser countdown during a break (background worker)', () => {
  it('a manual break: the countdown follows the session into the break; End break from the page ends it', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'start'); clock.t = t0 + F + 1000; await api(bg, 'state'); await api(bg, 'acceptBreak');
    expect(f.local.pipTimer.brk).toMatchObject({ until: clock.t + S, lengthMs: S, auto: false }); expect(f.local.pip.visibleFor).toBe(clock.t);
    expect((await api(bg, 'state')).pip.visible).toBe(true);
    await page(bg, { type: 'pip', op: 'hide' }); expect(await api(bg, 'pipShow')).toMatchObject({ ok: true }); expect((await api(bg, 'state')).pip.visible).toBe(true); // Show timer works during a break
    await page(bg, { type: 'pip', op: 'endBreak' }); const s = await api(bg, 'state'); expect(s.breakRemainingMs).toBe(0); expect(s.pip.visible).toBe(false);
  });
  it('auto-Pomodoro: focus, its break, the next focus session, with the countdown throughout', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'focusSettings', { autoPomodoro: true }); await api(bg, 'start'); await settle();
    clock.t = t0 + F + 1000; await alarm(f, 'auto'); expect(await api(bg, 'state')).toMatchObject({ breakAuto: true, pip: { visible: true } });
    await page(bg, { type: 'pip', op: 'pause' }); expect(f.local.pipTimer.brk).toMatchObject({ until: null, pausedMs: S - 1000 }); expect((await api(bg, 'state')).pip.visible).toBe(true);
    await page(bg, { type: 'pip', op: 'resume' }); clock.t = bg.data.activeBreak.until! + 500; await alarm(f, 'auto');
    const s = await api(bg, 'state'); expect(s.focusActive).toBe(true); expect(s.pip.visible).toBe(true); expect(f.local.pip.visibleFor).toBe(bg.data.timer.startedAt);
  });
});
