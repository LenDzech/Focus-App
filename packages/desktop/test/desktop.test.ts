import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import { FileStore, type Store } from '../src/store';
import { clampBounds, miniBounds, shrinkBigWidget, WIDGET_DEFAULT, WIDGET_MINI } from '../src/bounds'; import { detectCompat, fullCompat } from '../src/compat'; import { linuxDesktopEntry } from '../src/autostart';

const t0 = Date.UTC(2026, 10, 25, 12);
const mem = (): Store<AppState> & { data: string | null } => ({ data: null, load() { return this.data ? JSON.parse(this.data) : null; }, save(s) { this.data = JSON.stringify(s); } });
const make = (store = mem(), clock = { t: t0 }) => ({ store, clock, e: new Engine(store, () => clock.t) });

describe('engine: persisted timer', () => {
  it('start, pause, resume and rewind (capped) work from the saved deadline', () => {
    const { e, clock } = make(); e.startFocus(); clock.t += 10 * C.MIN;
    expect(e.snapshot().remainingMs).toBe(15 * C.MIN);
    e.pause(); clock.t += 99 * C.MIN; expect(e.snapshot().remainingMs).toBe(15 * C.MIN); expect(e.snapshot().focusActive).toBe(true);
    e.resume(); e.rewind(); expect(e.snapshot().remainingMs).toBe(20 * C.MIN);
    e.rewind(); e.rewind(); expect(e.snapshot().remainingMs).toBe(25 * C.MIN);
  });
  it('a restarted engine continues the same timer from storage', () => {
    const { store, clock, e } = make(); e.startFocus(); clock.t += 5 * C.MIN;
    const e2 = new Engine(store, () => clock.t); expect(e2.snapshot().remainingMs).toBe(20 * C.MIN);
  });
  it('deadline passing while the app is closed records a completed session at the deadline', () => {
    const { store, clock, e } = make(); e.startFocus(); clock.t += 3 * C.HOUR;
    const e2 = new Engine(store, () => clock.t);
    expect(e2.s.sessions).toHaveLength(1);
    expect(e2.s.sessions[0]).toMatchObject({ outcome: 'completed', endedAt: t0 + 25 * C.MIN, actualMs: 25 * C.MIN });
    expect(e2.snapshot().breakOffer).toMatchObject({ kind: 'short' }); expect(e2.snapshot().focusActive).toBe(false);
  });
  it('break sequence: short, long, then stopped session resets it', () => {
    const { e, clock } = make();
    const run = () => { e.startFocus(); clock.t += 25 * C.MIN; e.tick(); };
    run(); expect(e.snapshot().breakOffer?.kind).toBe('short'); e.declineBreak();
    run(); expect(e.snapshot().breakOffer?.kind).toBe('long'); e.acceptBreak(15 * C.MIN);
    expect(e.snapshot().breakRemainingMs).toBe(15 * C.MIN);
    run(); expect(e.snapshot().breakOffer?.kind).toBe('short'); e.declineBreak();
    e.startFocus(); clock.t += 5 * C.MIN; e.stop(); expect(e.s.sessions.at(-1)).toMatchObject({ outcome: 'stopped', actualMs: 5 * C.MIN });
    expect(e.s.breaks.consecutive).toBe(0);
  });
  it('idle-stop is recorded; starting focus ends an active break; break expires by itself', () => {
    const { e, clock } = make(); e.startFocus(); e.stop('idle-stopped'); expect(e.s.sessions[0].outcome).toBe('idle-stopped');
    e.startFocus(); clock.t += 25 * C.MIN; e.tick(); e.acceptBreak(); clock.t += 5 * C.MIN; e.tick();
    expect(e.snapshot().breakRemainingMs).toBe(0);
  });
  it('validates settings (focus 25-180, rewind 1-60) and keeps them across restarts', () => {
    const { store, e } = make();
    expect(() => e.updateSettings({ focusMs: 24 * C.MIN })).toThrow(); expect(() => e.updateSettings({ rewindMs: 0 })).toThrow();
    e.updateSettings({ focusMs: 50 * C.MIN, theme: 'dark' }); expect(new Engine(store).snapshot().settings).toMatchObject({ focusMs: 50 * C.MIN, theme: 'dark' });
    // Appearance: defaults for older saves, saved and reloaded, invalid values refused without changing anything
    expect(e.snapshot().settings).toMatchObject({ style: 'calm', palette: 'default' });
    e.updateSettings({ style: 'bold', palette: 'indigo', theme: 'light' }); expect(new Engine(store).snapshot().settings).toMatchObject({ style: 'bold', palette: 'indigo', theme: 'light' });
    expect(e.snapshot().settings).toMatchObject({ widgetMode: 'expanded', widgetMiniPos: null }); e.updateSettings({ widgetMode: 'mini', widgetMiniPos: { x: 5, y: 6 } });
    expect(new Engine(store).snapshot().settings).toMatchObject({ widgetMode: 'mini', widgetMiniPos: { x: 5, y: 6 } }); expect(() => e.updateSettings({ widgetMode: 'tiny' as any })).toThrow(/widget mode/);
    expect(() => e.updateSettings({ style: 'loud' as any })).toThrow(/style/); expect(() => e.updateSettings({ palette: 'pink' as any })).toThrow(/palette/);
    expect(e.snapshot().settings).toMatchObject({ style: 'bold', palette: 'indigo' });
  });
  it('today list only includes sessions from today', () => {
    const { e, clock } = make(); e.startFocus(); clock.t += 25 * C.MIN; e.tick(); expect(e.snapshot().sessionsToday).toHaveLength(1);
    clock.t += 48 * C.HOUR; expect(e.snapshot().sessionsToday).toHaveLength(0);
  });
});

describe('file store', () => {
  it('round-trips atomically and survives a corrupt file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-')), f = path.join(dir, 'state.json'), s = new FileStore<{ a: number }>(f);
    expect(s.load()).toBeNull(); s.save({ a: 1 }); expect(s.load()).toEqual({ a: 1 }); expect(fs.existsSync(f + '.tmp')).toBe(false);
    fs.writeFileSync(f, '{oops'); expect(s.load()).toBeNull(); expect(fs.existsSync(f + '.corrupt')).toBe(true);
  });
});

describe('platform helpers', () => {
  const d = [{ x: 0, y: 0, width: 1920, height: 1080 }];
  it('keeps the widget on screen, enforces min size, restores a good position', () => {
    expect(clampBounds({ x: 100, y: 100, width: 300, height: 230 }, d)).toEqual({ x: 100, y: 100, width: 300, height: 230 });
    expect(clampBounds({ x: 5000, y: 100, width: 300, height: 230 }, d)).toMatchObject({ x: 1920 - 300 - 24, y: 1080 - 230 - 24 });
    expect(clampBounds({ x: 10, y: 10, width: 50, height: 50 }, d)).toMatchObject({ width: 210, height: 150 });
    expect(clampBounds(null, d)).toMatchObject({ width: 260, height: 180 });
    // compact pill: fixed preset size, its own saved spot, else next to the expanded widget; never off-screen
    const ex = { x: 1500, y: 800, width: 300, height: 210 };
    expect(shrinkBigWidget({ x: 1340, y: 720, width: 460, height: 290 })).toEqual({ x: 1540, y: 830, ...WIDGET_DEFAULT }); // back once, same bottom-right corner
    expect(shrinkBigWidget({ x: 10, y: 10, width: 520, height: 300 })).toEqual({ x: 10, y: 10, width: 520, height: 300 }); expect(shrinkBigWidget(null)).toBeNull();
    expect(miniBounds(null, ex, d)).toEqual({ x: 1800 - WIDGET_MINI.width, y: 800, ...WIDGET_MINI });
    expect(miniBounds({ x: 40, y: 60 }, ex, d)).toEqual({ x: 40, y: 60, ...WIDGET_MINI });
    expect(miniBounds({ x: 9000, y: 60 }, ex, d)).toEqual({ x: 1920 - WIDGET_MINI.width - 24, y: 1080 - WIDGET_MINI.height - 24, ...WIDGET_MINI });
  });
  it('flags Wayland limits honestly', () => {
    const w = detectCompat('linux', { XDG_SESSION_TYPE: 'wayland' });
    expect(w.find(i => i.id === 'idleDetection')!.status).toBe('unsupported'); expect(w.find(i => i.id === 'alwaysOnTop')!.status).toBe('limited');
    expect(detectCompat('win32', {}).every(i => i.status === 'ok')).toBe(true);
    expect(detectCompat('darwin', {})[0].status).toBe('unsupported');
  });
  it('writes a quoted autostart entry that starts hidden', () => {
    const e = linuxDesktopEntry(['/opt/Focus App/focus']);
    expect(e).toContain('Exec="/opt/Focus App/focus" --hidden'); expect(e).toContain('Type=Application');
  });
});

describe('full compatibility check', () => {
  const probes = (o: Partial<import('../src/compat').Probes> = {}): import('../src/compat').Probes => ({ platform: 'linux', env: {}, frontWindow: async () => ({ supported: true, reason: 'X11 ok' }), screen: () => ({ supported: true, reason: 'X11 screen ok' }),
    ocrData: () => true, python: async () => 'python3', secureStorage: () => true, notifications: () => true, browsers: () => [{ browser: 'Chrome', status: 'registered', message: 'Chrome connection registered.' }], extensions: () => ['Chrome 131'], ...o });
  it('lists every computer-dependent feature with a label, status and message', async () => {
    const r = await fullCompat(probes()); expect(r.map(i => i.id)).toEqual(['autostart', 'tray', 'alwaysOnTop', 'idleDetection', 'notifications', 'frontWindow', 'screen', 'ocr', 'python', 'keys', 'browser-Chrome', 'extension']);
    expect(r.every(i => i.label && i.message && ['ok', 'limited', 'unsupported'].includes(i.status))).toBe(true);
  });
  it('explains what is missing and how to fix it', async () => {
    const r = await fullCompat(probes({ env: { XDG_SESSION_TYPE: 'wayland' }, frontWindow: async () => ({ supported: false, reason: 'Wayland does not let apps see which window is in front.' }), screen: () => ({ supported: false, reason: 'Wayland asks you to pick the screen every time.' }), ocrData: () => false, python: async () => null, secureStorage: () => false, browsers: () => [{ browser: 'Chromium', status: 'limited', message: 'Snap Chromium cannot reach native apps.' }], extensions: () => [] }));
    const by = Object.fromEntries(r.map(i => [i.id, i])); expect(by.idleDetection.status).toBe('unsupported'); expect(by.frontWindow).toMatchObject({ status: 'unsupported', message: expect.stringContaining('Wayland') }); expect(by.screen.status).toBe('unsupported');
    expect(by.ocr).toMatchObject({ status: 'unsupported', message: expect.stringContaining('Reinstall') }); expect(by.python).toMatchObject({ status: 'limited', message: expect.stringContaining('JavaScript challenges still work') }); expect(by.keys.status).toBe('limited'); expect(by['browser-Chromium'].status).toBe('limited'); expect(by.extension.status).toBe('limited');
    expect((await fullCompat(probes({ browsers: () => [{ browser: 'Edge', status: 'browser-not-found', message: '' }] }))).find(i => i.id === 'browser')!.message).toMatch(/No Chrome, Brave or Edge/);
    expect(await fullCompat(probes({ platform: 'darwin' }))).toEqual([expect.objectContaining({ id: 'platform', status: 'unsupported' })]);
  });
});

describe('stable launch command (AppImage and packaged builds)', () => {
  it('uses the AppImage file itself when running from an AppImage, the app binary when packaged, and electron + app folder in development', async () => {
    const { stableLaunch } = await import('../src/autostart');
    expect(stableLaunch({ packaged: true, execPath: '/tmp/.mount_FocusX/focus', appPath: '/tmp/.mount_FocusX/resources/app.asar', env: { APPIMAGE: '/home/u/Apps/Focus.AppImage' } })).toEqual(['/home/u/Apps/Focus.AppImage']);
    expect(stableLaunch({ packaged: true, execPath: '/opt/Focus/focus', appPath: '/opt/Focus/resources/app.asar', env: {} })).toEqual(['/opt/Focus/focus']);
    expect(stableLaunch({ packaged: false, execPath: '/repo/node_modules/electron/dist/electron', appPath: '/repo/packages/desktop', env: {} })).toEqual(['/repo/node_modules/electron/dist/electron', '/repo/packages/desktop']);
  });
});
