import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import * as P from '../src/pip';
import { startBackground } from '../src/background'; import { fake } from './fakeChrome';
const t0 = Date.UTC(2026, 11, 4, 14), F = 25 * C.MIN, S = 5 * C.MIN;
async function boot() { const f = fake(), clock = { t: t0 }, bg = await startBackground({ chrome: f.chrome, now: () => clock.t, browser: 'Chrome 131', tz: 'UTC' }); return { f, clock, bg }; }
const api = (bg: any, name: string, arg?: any) => bg.handle({ type: 'api', name, arg }, {});
const settle = () => new Promise(r => setTimeout(r, 10));
const alarm = async (f: any, name: string) => { for (const h of f.L.alarm) await h({ name }); await settle(); };

describe('auto-Pomodoro in the extension on its own', () => {
  it('the switch is off by default and saves as a synced focus setting', async () => {
    const { bg } = await boot(); expect((await api(bg, 'state')).autoPomodoro).toBe(false);
    expect(await api(bg, 'focusSettings', { autoPomodoro: true })).toMatchObject({ ok: true }); expect(bg.core.toSync().focusSettings).toMatchObject({ autoPomodoro: true });
  });
  it('an alarm fires at the transition; gated sites open only during the automatic break, and close again when it is paused or ends', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'focusSettings', { autoPomodoro: true });
    await api(bg, 'start'); await settle(); expect(f.alarms.auto).toEqual({ when: t0 + F }); expect(f.rules).toHaveLength(1);
    clock.t = t0 + F + 1000; await alarm(f, 'auto'); expect(await api(bg, 'state')).toMatchObject({ breakAuto: true, focusActive: false }); expect(f.rules).toHaveLength(0);
    await api(bg, 'pause'); await settle(); expect(f.rules).toHaveLength(1); expect((await api(bg, 'state')).breakPaused).toBe(true); // paused: gated at once
    await api(bg, 'resume'); await settle(); expect(f.rules).toHaveLength(0);
    clock.t = bg.data.activeBreak.until! + 500; await alarm(f, 'auto'); expect(await api(bg, 'state')).toMatchObject({ focusActive: true }); expect(f.rules).toHaveLength(1); // focus again: gated
  });
  it('stopping during the break closes the gate at once and ends the cycle', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'focusSettings', { autoPomodoro: true });
    await api(bg, 'start'); clock.t = t0 + F + 1000; await alarm(f, 'auto'); expect(f.rules).toHaveLength(0);
    await api(bg, 'stop'); await settle(); expect(f.rules).toHaveLength(1); clock.t += S + C.MIN; await alarm(f, 'tick'); expect((await api(bg, 'state')).focusActive).toBe(false);
  });
});

describe('countdown in side-by-side panes', () => {
  const t1 = 101, t2 = 202, page = (bg: any, tab: number, m: object) => bg.handle({ type: 'pip', ...m }, { tab: { id: tab }, url: 'https://x.example/' });
  it('each pane keeps its own place, size and compact/expanded state; both follow the one timer', async () => {
    const { f, bg } = await boot(); await api(bg, 'start');
    expect(await page(bg, t1, { op: 'whoami' })).toEqual({ ok: true, tabId: t1 }); await page(bg, t1, { op: 'adopt' }); await page(bg, t2, { op: 'adopt' });
    await page(bg, t1, { op: 'pos', x: 40, y: 50 }); await page(bg, t1, { op: 'mode', mode: 'expanded' }); await page(bg, t1, { op: 'size', w: 320, h: 200 });
    const prefs = P.readPrefs(f.local.pip), tabs = P.readTabs(f.local.pipTabs);
    expect(P.prefsForTab(prefs, tabs, t1)).toMatchObject({ mode: 'expanded', pos: { x: 40, y: 50 }, size: { w: 320, h: 200 } });
    expect(P.prefsForTab(prefs, tabs, t2)).toMatchObject({ mode: 'mini', pos: null }); // the other pane did not move or expand
    await page(bg, t2, { op: 'pause' }); expect(bg.data.timer.status).toBe('paused'); // controls act on the shared session
    await page(bg, t1, { op: 'hide' }); expect((await api(bg, 'state')).pip.visible).toBe(false); // hiding is shared
  });
  it('a new tab and the next browser start use the last-used layout; a new session starts compact in every pane', async () => {
    const { f, bg } = await boot(); await api(bg, 'start'); await page(bg, t1, { op: 'adopt' }); await page(bg, t1, { op: 'pos', x: 10, y: 20 }); await page(bg, t1, { op: 'mode', mode: 'expanded' });
    expect(P.prefsForTab(P.readPrefs(f.local.pip), P.readTabs(f.local.pipTabs), 999)).toMatchObject({ pos: { x: 10, y: 20 }, mode: 'expanded' });
    await api(bg, 'stop'); await api(bg, 'start'); expect(Object.values(P.readTabs(f.local.pipTabs)).every(l => l.mode === 'mini')).toBe(true);
    for (const h of f.L.startup ?? []) await h(); if (f.L.startup?.length) expect(f.local.pipTabs).toEqual({});
  });
  it('pure rules: a change in one tab never touches another tab\'s layout', () => {
    const p = P.defaultPipPrefs(), tabs = P.adoptTab(p, P.adoptTab(p, {}, 1), 2), r = P.pipTabEvent(p, tabs, 1, { type: 'pos', x: 5, y: 6 });
    expect(r.tabs['2']).toEqual(tabs['2']); expect(r.tabs['1'].pos).toEqual({ x: 5, y: 6 }); expect(r.prefs.pos).toEqual({ x: 5, y: 6 });
  });
});

describe('extension popup', () => {
  it('has no pop-out button any more', async () => {
    const fs = await import('node:fs'), html = fs.readFileSync(new URL('../public/popup.html', import.meta.url), 'utf8'), js = fs.readFileSync(new URL('../public/popup.js', import.meta.url), 'utf8');
    expect(html).not.toMatch(/popout|Pop out/i); expect(js).not.toMatch(/windows\.create/); expect(html).toMatch(/id="autoPomo"/);
  });
});
