import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import * as P from '../src/pip';
import { startBackground } from '../src/background'; import { fake } from './fakeChrome';

const t0 = Date.UTC(2026, 11, 3, 14);
const running = (startedAt = t0, ms = 25 * C.MIN): P.PipTimer => ({ status: 'running', endsAt: startedAt + ms, remainingMs: null, originalMs: ms, startedAt, rewindMs: 5 * C.MIN });

describe('countdown overlay rules (pip.ts)', () => {
  it('starts in mini mode for a session started here, and shows only for that session', () => {
    const p = P.pipReduce({ ...P.defaultPipPrefs(), mode: 'expanded' }, { type: 'started-here', startedAt: t0 });
    expect(p.mode).toBe('mini'); expect(P.pipVisible(p, running(), t0 + 1000)).toBe(true);
    expect(P.pipVisible(p, running(t0 + C.HOUR), t0 + C.HOUR + 1)).toBe(false); // a later session does not inherit it
  });
  it('switching modes changes only the overlay, never the timer, and both modes share one anchor', () => {
    let p = P.pipReduce(P.defaultPipPrefs(), { type: 'started-here', startedAt: t0 }); p = P.pipReduce(p, { type: 'pos', x: 100, y: 80 });
    const before = running(); p = P.pipReduce(p, { type: 'mode', mode: 'expanded' });
    expect(P.pipPlace(p, 1280, 800)).toMatchObject({ x: 100, y: 80, w: P.PIP_EXPANDED_DEFAULT.w, h: P.PIP_EXPANDED_DEFAULT.h });
    p = P.pipReduce(p, { type: 'mode', mode: 'mini' }); expect(P.pipPlace(p, 1280, 800)).toEqual({ x: 100, y: 80, w: 216, h: 56 }); expect(running()).toEqual(before);
  });
  it('mini uses the preset size; the expanded size is kept within limits', () => {
    let p = P.pipReduce(P.defaultPipPrefs(), { type: 'size', w: 330, h: 210 }); expect(P.pipBox(p)).toEqual({ w: 216, h: 56 });
    p = P.pipReduce(p, { type: 'mode', mode: 'expanded' }); expect(P.pipBox(p)).toEqual({ w: 330, h: 210 });
    expect(P.pipReduce(p, { type: 'size', w: 9999, h: 1 }).size).toEqual({ w: P.PIP_EXPANDED_MAX.w, h: P.PIP_EXPANDED_MIN.h });
  });
  it('X hides it while the timer goes on; Show timer restores the same mode, size and place', () => {
    let p = P.pipReduce(P.defaultPipPrefs(), { type: 'started-here', startedAt: t0 });
    p = P.pipReduce(P.pipReduce(P.pipReduce(p, { type: 'mode', mode: 'expanded' }), { type: 'size', w: 300, h: 200 }), { type: 'pos', x: 40, y: 50 });
    const hidden = P.pipReduce(p, { type: 'hide' }); expect(P.pipVisible(hidden, running(), t0 + 5000)).toBe(false);
    const back = P.pipReduce(hidden, { type: 'show', startedAt: t0 }); expect(P.pipVisible(back, running(), t0 + 5000)).toBe(true); expect(back).toEqual(p);
  });
  it('stays on screen when the window shrinks, without forgetting where it was', () => {
    const p = P.pipReduce(P.pipReduce(P.defaultPipPrefs(), { type: 'pos', x: 1200, y: 700 }), { type: 'mode', mode: 'expanded' });
    expect(P.pipPlace(p, 800, 500)).toEqual({ x: 800 - P.PIP_EXPANDED_DEFAULT.w - 4, y: 500 - P.PIP_EXPANDED_DEFAULT.h - 4, ...{ w: P.PIP_EXPANDED_DEFAULT.w, h: P.PIP_EXPANDED_DEFAULT.h } }); expect(p.pos).toEqual({ x: 1200, y: 700 });
    expect(P.pipPlace(P.defaultPipPrefs(), 1280, 800)).toEqual({ x: 1280 - 216 - 16, y: 800 - 56 - 16, w: 216, h: 56 }); // default: bottom right
  });
  it('ends with the session: paused still shows, a passed deadline does not', () => {
    const p = P.pipReduce(P.defaultPipPrefs(), { type: 'started-here', startedAt: t0 });
    expect(P.pipVisible(p, { ...running(), status: 'paused', endsAt: null, remainingMs: 60_000 }, t0 + C.HOUR)).toBe(true);
    expect(P.pipVisible(p, running(), t0 + 25 * C.MIN)).toBe(false); expect(P.pipVisible(p, P.pipTimerOf(null), t0)).toBe(false);
  });
  it('reads damaged saved values safely', () => {
    expect(P.readPrefs({ visibleFor: 'x', mode: 'huge', pos: { x: NaN, y: 1 }, size: { w: 'a' } })).toEqual(P.defaultPipPrefs());
  });
});

describe('countdown overlay in the extension (background worker)', () => {
  const boot = async (f = fake(), clock = { t: t0 }) => ({ f, clock, bg: await startBackground({ chrome: f.chrome, now: () => clock.t, tz: 'UTC' }) });
  const popup = (bg: any, name: string, arg?: any) => bg.handle({ type: 'api', name, arg }, {});
  const page = (bg: any, m: object) => bg.handle(m, { tab: { id: 7 }, url: 'https://news.example/' });
  it('a session started from the popup shows it in mini mode; the timer copy is published for pages', async () => {
    const { f, bg } = await boot(); await popup(bg, 'start');
    expect(f.local.pip).toMatchObject({ visibleFor: t0, mode: 'mini' }); expect(f.local.pipTimer).toMatchObject({ status: 'running', startedAt: t0, endsAt: t0 + 25 * C.MIN });
    expect((await popup(bg, 'state')).pip).toEqual({ visible: true });
  });
  it('page buttons: Pause/Resume and Rewind keep their usual behaviour; Stop alone ends Focus Mode; mode changes touch nothing else', async () => {
    const { f, clock, bg } = await boot(); await popup(bg, 'start'); clock.t += 10 * C.MIN;
    await page(bg, { type: 'pip', op: 'mode', mode: 'expanded' }); await page(bg, { type: 'pip', op: 'mode', mode: 'mini' }); await page(bg, { type: 'pip', op: 'pos', x: 30, y: 40 });
    expect(bg.data.timer).toMatchObject({ status: 'running', endsAt: t0 + 25 * C.MIN });
    await page(bg, { type: 'pip', op: 'pause' }); expect(f.local.pipTimer).toMatchObject({ status: 'paused', remainingMs: 15 * C.MIN });
    await page(bg, { type: 'pip', op: 'rewind' }); expect(f.local.pipTimer.remainingMs).toBe(20 * C.MIN);
    await page(bg, { type: 'pip', op: 'resume' }); expect(bg.focus.active).toBe(true);
    await page(bg, { type: 'pip', op: 'hide' }); expect(bg.focus.active).toBe(true); expect(f.local.pip.visibleFor).toBeNull();
    await page(bg, { type: 'pip', op: 'stop' }); expect(bg.focus.active).toBe(false); expect(bg.data.sessions.at(-1)?.outcome).toBe('stopped');
  });
  it('Show timer restores a hidden overlay as it was; there is nothing to show without a session', async () => {
    const { f, bg } = await boot(); expect(await popup(bg, 'pipShow')).toMatchObject({ ok: false }); expect(f.local.pip?.visibleFor ?? null).toBeNull();
    await popup(bg, 'start'); await page(bg, { type: 'pip', op: 'mode', mode: 'expanded' }); await page(bg, { type: 'pip', op: 'size', w: 320, h: 200 }); await page(bg, { type: 'pip', op: 'hide' });
    expect((await popup(bg, 'state')).pip.visible).toBe(false);
    expect(await popup(bg, 'pipShow')).toMatchObject({ ok: true }); expect(f.local.pip).toMatchObject({ visibleFor: t0, mode: 'expanded', size: { w: 320, h: 200 } });
  });
  it('web pages can use the overlay commands but nothing else', async () => {
    const { bg } = await boot(); await bg.handle({ type: 'api', name: 'addSite', arg: { domain: 'a.com', includeSubdomains: true } }, {});
    for (const m of [{ type: 'api', name: 'removeSite', arg: 'a.com' }, { type: 'api', name: 'state' }, { type: 'api', name: 'start' }, { type: 'get' }]) expect(await page(bg, m)).toMatchObject({ ok: false });
    expect(await page(bg, { type: 'pip', op: 'deleteAllData' })).toMatchObject({ ok: false }); expect(bg.data.sites).toHaveLength(1); expect(bg.focus.active).toBe(false);
    expect(await bg.handle({ type: 'api', name: 'state' }, { tab: { id: 3 }, url: 'chrome-extension://abc/app.html' })).toHaveProperty('sites'); // the extension's own pages are trusted
  });
  it('a session that the desktop app starts does not open it by itself', async () => {
    const { f, clock, bg } = await boot(); const d = C.emptyGateData(), app = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz: 'UTC' }), gate = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => app.active });
    app.startFocus(); await f.getPort().h({ type: 'state', gate: {}, sync: gate.toSync() });
    expect(bg.focus.active).toBe(true); expect(f.local.pipTimer).toMatchObject({ status: 'running' }); expect((await popup(bg, 'state')).pip.visible).toBe(false);
  });
  it('after a browser restart: back if it was visible and the session still runs; stays hidden if X was used', async () => {
    const a = await boot(); await popup(a.bg, 'start'); await page(a.bg, { type: 'pip', op: 'pos', x: 12, y: 34 });
    a.clock.t += 5 * C.MIN; const b = await boot(fake(a.f.local), a.clock); expect((await popup(b.bg, 'state')).pip.visible).toBe(true); expect(b.f.local.pip.pos).toEqual({ x: 12, y: 34 });
    await page(b.bg, { type: 'pip', op: 'hide' }); const c = await boot(fake(b.f.local), b.clock); expect((await popup(c.bg, 'state')).pip.visible).toBe(false);
    c.clock.t += 30 * C.MIN; const d = await boot(fake(c.f.local), c.clock); expect(d.f.local.pipTimer.status).toBe('idle'); // the session ended while the browser was closed
  });
});

import { dayPart, DAY_GREETING } from '../src/pip';
describe('expanded timer: part of the day', () => {
  it('picks morning, afternoon, evening and night by the hour', () => {
    expect([4, 5, 11, 12, 16, 17, 20, 21, 23, 0].map(dayPart)).toEqual(['night', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'night', 'night', 'night']);
    expect(DAY_GREETING.night).toBe('Working late. Go easy.');
  });
});
