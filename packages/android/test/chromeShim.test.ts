import { describe, it, expect } from 'vitest';
import { createChrome, type Store } from '../src/chromeShim';
import { startBackground } from '../../extension/src/background';

/** A store like Android app storage: survives "restarts" (new shims over the same map), with optional slow writes. */
function memStore(map = new Map<string, string>(), delay = 0): Store & { map: Map<string, string> } {
  const later = <T>(v: T) => new Promise<T>(r => setTimeout(() => r(v), delay));
  return { map, load: async () => Object.fromEntries([...map].map(([k, v]) => [k, JSON.parse(v)])), save: async (k, v) => { await later(0); map.set(k, JSON.stringify(v)); }, remove: async k => { await later(0); map.delete(k); } };
}
/** A controllable clock with timers that run when time is moved forward. */
function clock(t0 = Date.UTC(2026, 11, 7, 12)) {
  let t = t0; const timers = new Map<number, { at: number; f: () => void }>(); let id = 0, resume: (() => void) | null = null;
  return { now: () => t, setTimer: (f: () => void, ms: number) => { timers.set(++id, { at: t + ms, f }); return id; }, clearTimer: (h: unknown) => { timers.delete(h as number); },
    onResume: (f: () => void) => { resume = f; },
    advance(ms: number, running = true) { const end = t + ms; for (;;) { const next = [...timers].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!running || !next) break; t = next[1].at; timers.delete(next[0]); next[1].f(); } t = end; },
    resume: () => resume?.(), pending: () => timers.size };
}

describe('phone storage', () => {
  it('keeps values across a restart, returns copies, reports changes, and removes keys', async () => {
    const store = memStore(), c = clock(), a = createChrome({ store, now: c.now, navigate() {}, setTimer: c.setTimer, clearTimer: c.clearTimer });
    const seen: any[] = []; a.chrome.storage.onChanged.addListener((ch: any, area: string) => seen.push([area, Object.keys(ch)]));
    await a.chrome.storage.local.set({ gateData: { sites: ['example.com'] }, appearance: { palette: 'blush' } });
    const got = await a.chrome.storage.local.get('gateData'); got.gateData.sites.push('changed'); // a copy: the stored value is unchanged
    expect((await a.chrome.storage.local.get('gateData')).gateData.sites).toEqual(['example.com']);
    await a.chrome.storage.local.set({ appearance: { palette: 'blush' } }); // unchanged: no write, no event
    await a.chrome.storage.local.remove('appearance'); await a.flush();
    expect(seen).toEqual([['local', ['gateData', 'appearance']], ['local', ['appearance']]]);
    const b = createChrome({ store, now: c.now, navigate() {} }); // the app starts again
    expect(await b.chrome.storage.local.get(['gateData', 'appearance'])).toEqual({ gateData: { sites: ['example.com'] } });
    expect(await b.chrome.storage.local.get({ missing: 7 })).toEqual({ missing: 7 });
  });
  it('a page that reads before the saved data has loaded still gets it', async () => {
    const map = new Map([['status', JSON.stringify({ connected: false })]]), slow: Store = { ...memStore(map), load: () => new Promise(r => setTimeout(() => r({ status: { connected: false } }), 30)) };
    const a = createChrome({ store: slow, now: Date.now, navigate() {} });
    expect(await a.chrome.storage.local.get('status')).toEqual({ status: { connected: false } });
  });
  it('leaving a page waits for pending writes before navigating', async () => {
    const store = memStore(new Map(), 25), went: string[] = [], a = createChrome({ store, now: Date.now, navigate: u => went.push(u + ':' + store.map.has('k')) });
    await a.chrome.storage.local.set({ k: 1 }); await a.chrome.tabs.create({ url: 'app.html#quiz' });
    expect(went).toEqual(['app.html#quiz:true']);
  });
});

describe('phone alarms', () => {
  it('fire on time while the app is open, repeat when periodic, and can be cleared', async () => {
    const c = clock(), a = createChrome({ store: memStore(), now: c.now, navigate() {}, setTimer: c.setTimer, clearTimer: c.clearTimer }), fired: string[] = [];
    a.chrome.alarms.onAlarm.addListener((x: any) => fired.push(x.name));
    a.chrome.alarms.create('auto', { when: c.now() + 5 * 60_000 }); a.chrome.alarms.create('tick', { periodInMinutes: 1 }); a.chrome.alarms.create('gone', { delayInMinutes: 2 });
    await a.chrome.alarms.clear('gone'); c.advance(5 * 60_000);
    expect(fired.filter(n => n === 'auto')).toEqual(['auto']); expect(fired.filter(n => n === 'tick').length).toBe(5); expect(fired).not.toContain('gone');
    a.chrome.alarms.create('auto', { when: c.now() + 60_000 }); a.chrome.alarms.create('auto', { when: c.now() + 120_000 }); // replaced, not doubled
    c.advance(130_000); expect(fired.filter(n => n === 'auto').length).toBe(2);
  });
  it('an alarm that came due while the app was in the background fires as soon as it is back', () => {
    const c = clock(), a = createChrome({ store: memStore(), now: c.now, navigate() {}, setTimer: c.setTimer, clearTimer: c.clearTimer, onResume: c.onResume }), fired: string[] = [];
    a.chrome.alarms.onAlarm.addListener((x: any) => fired.push(x.name)); a.chrome.alarms.create('auto', { when: c.now() + 25 * 60_000 });
    c.advance(40 * 60_000, false); expect(fired).toEqual([]); // timers did not run (phone asleep)
    c.resume(); expect(fired).toEqual(['auto']);
  });
});

describe('late alarms after the background', () => {
  it('an alarm more than a minute late is offered to onOverdue first; held alarms do not fire, others do', () => {
    const c = clock(); let hold = true; const asked: string[] = [];
    const a = createChrome({ store: memStore(), now: c.now, navigate() {}, setTimer: c.setTimer, clearTimer: c.clearTimer, onResume: c.onResume, onOverdue: n => { asked.push(n); return hold; } });
    const fired: string[] = []; a.chrome.alarms.onAlarm.addListener((x: any) => fired.push(x.name));
    a.chrome.alarms.create('auto', { when: c.now() + 25 * 60_000 }); c.advance(30 * 60_000, false); c.resume();
    expect(asked).toEqual(['auto']); expect(fired).toEqual([]); // held: the page replays and reloads instead
    hold = false; a.chrome.alarms.create('auto', { when: c.now() + 60_000 }); c.advance(5 * 60_000, false); c.resume(); expect(fired).toEqual(['auto']);
    a.chrome.alarms.create('soon', { when: c.now() + 1000 }); c.advance(1000); expect(fired).toEqual(['auto', 'soon']); expect(asked).toEqual(['auto', 'auto']); // on time: not asked
  });
});

describe('the extension logic on the phone', () => {
  it('starts, answers the pages, runs a focus session and keeps it across a restart', async () => {
    const store = memStore(), c = clock(), deps = { store, now: c.now, navigate() {}, setTimer: c.setTimer, clearTimer: c.clearTimer };
    const a = createChrome(deps); const early = a.chrome.runtime.sendMessage({ type: 'api', name: 'state' }); // asked before the logic is listening
    await startBackground({ chrome: a.chrome, now: c.now, browser: 'Android phone', tz: 'America/Halifax' });
    const s0 = await early; expect(s0.focusActive).toBe(false); expect(s0.connection.connected).toBe(false);
    const s0b = await a.chrome.runtime.sendMessage({ type: 'api', name: 'state' }); expect(s0b.connection.reason).toMatch(/Wi-Fi .*not set up yet/); // after its first attempt to reach the desktop
    expect((await a.chrome.runtime.sendMessage({ type: 'api', name: 'start' })).ok).not.toBe(false);
    c.advance(10 * 60_000); await a.flush();
    const b = createChrome(deps); await startBackground({ chrome: b.chrome, now: c.now, browser: 'Android phone', tz: 'America/Halifax' });
    const s1 = await b.chrome.runtime.sendMessage({ type: 'api', name: 'state' }); expect(s1.focusActive).toBe(true); expect(s1.remainingMs).toBe(s1.timer.originalMs - 10 * 60_000);
  });
});
