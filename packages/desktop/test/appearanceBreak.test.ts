import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import * as vm from 'node:vm';
import * as C from '@focus/core';
import { Engine } from '../src/engine'; import { FileStore } from '../src/store';

const t0 = Date.UTC(2026, 11, 6, 12), R = path.join(__dirname, '..', 'renderer');
/** Runs renderer scripts in a bare window: a root element with a dataset, localStorage (shared, like one app profile across launches) and matchMedia. */
function page(storage: Map<string, string>, dark = false) {
  const root = { dataset: {} as Record<string, string>, classList: { toggle() {} } }, w: any = {
    document: { documentElement: root }, localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); } },
    matchMedia: () => ({ matches: dark, addEventListener() {} }) };
  w.window = w; vm.createContext(w); const run = (f: string) => vm.runInContext(fs.readFileSync(path.join(R, f), 'utf8'), w, { filename: f }); return { w, root, run };
}
const base = (o: any = {}) => ({ focusActive: false, remainingMs: 0, timer: { status: 'idle', originalMs: 25 * C.MIN }, settings: { focusMs: 25 * C.MIN }, breakRemainingMs: 0, breakTotalMs: 0, breakPaused: false, breakAuto: false, ...o });

describe('appearance preferences: break ring and the default look', () => {
  it('desktop: the break ring defaults to the green accent, saves Green blend, refuses other values, and survives a relaunch with the chosen look', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-ap-')), file = path.join(dir, 'state.json');
    const e = new Engine(new FileStore(file), () => t0); expect(e.snapshot().settings).toMatchObject({ breakRing: 'accent', style: 'calm', palette: 'default', theme: 'system' });
    e.updateSettings({ breakRing: 'blend', style: 'bold', palette: 'indigo', theme: 'dark' } as any); expect(() => e.updateSettings({ breakRing: 'neon' } as any)).toThrow(/break ring/);
    const again = new Engine(new FileStore(file), () => t0 + C.HOUR); // the app starts again
    expect(again.snapshot().settings).toMatchObject({ breakRing: 'blend', style: 'bold', palette: 'indigo', theme: 'dark' });
  });
  it('desktop: settings saved before the break ring existed get the green accent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-ap-')), file = path.join(dir, 'state.json'); new Engine(new FileStore(file), () => t0).updateSettings({ theme: 'light' });
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')); delete raw.settings.breakRing; fs.writeFileSync(file, JSON.stringify(raw));
    expect(new Engine(new FileStore(file), () => t0).snapshot().settings).toMatchObject({ breakRing: 'accent', theme: 'light' });
  });
  it('every window and extension page: the saved look (with the break ring) is applied on the first paint of the next launch', () => {
    const store = new Map<string, string>(), a = page(store); a.run('appearance.js');
    expect(a.root.dataset).toMatchObject({ style: 'calm', palette: 'default', mode: 'light', breakRing: 'accent' });
    a.w.applyAppearance({ breakRing: 'blend', style: 'bold' }); expect(a.root.dataset).toMatchObject({ breakRing: 'blend', style: 'bold' });
    const b = page(store, true); b.run('appearance.js'); // relaunch: before the app or extension has sent its settings
    expect(b.root.dataset).toMatchObject({ breakRing: 'blend', style: 'bold', mode: 'dark' }); expect(b.w.currentAppearance()).toMatchObject({ breakRing: 'blend', style: 'bold', theme: 'system' });
    b.w.applyAppearance({ breakRing: 'rainbow' }); expect(b.root.dataset.breakRing).toBe('accent'); // unknown values fall back to the green accent
  });
});

describe('break-state timer rendering (ringView, shared by the Today ring, the floating timer and the popup)', () => {
  const { w, run } = page(new Map()); run('common.js'); const rv = (s: any) => w.ringView(s);
  it('a running break: break countdown, break length as the ring total, Break label', () => {
    expect(rv(base({ breakRemainingMs: 3 * C.MIN, breakTotalMs: 5 * C.MIN }))).toEqual({ onBreak: true, ms: 3 * C.MIN, total: 5 * C.MIN, frac: 0.6, label: 'Break' });
    expect(rv(base({ breakRemainingMs: 2 * C.MIN, breakTotalMs: 5 * C.MIN, breakPaused: true, breakAuto: true }))).toMatchObject({ onBreak: true, ms: 2 * C.MIN, frac: 0.4, label: 'Break paused' });
    expect(rv(base({ breakRemainingMs: 3 * C.MIN, breakTotalMs: 0 }))).toMatchObject({ onBreak: true, frac: 1 }); // an older break without its length: a full ring, never NaN
  });
  it('focus reads exactly as before: the session, or the next session length when idle', () => {
    expect(rv(base({ focusActive: true, remainingMs: 10 * C.MIN, timer: { status: 'running', originalMs: 25 * C.MIN } }))).toEqual({ onBreak: false, ms: 10 * C.MIN, total: 25 * C.MIN, frac: 0.4, label: 'Focus' });
    expect(rv(base())).toEqual({ onBreak: false, ms: 25 * C.MIN, total: 25 * C.MIN, frac: 1, label: 'Focus' });
  });
});

describe('floating timer markup', () => {
  const html = fs.readFileSync(path.join(R, 'widget.html'), 'utf8'), css = fs.readFileSync(path.join(R, 'styles.css'), 'utf8');
  it('uses the extension logo file itself, byte for byte, at square proportions', () => {
    expect(fs.readFileSync(path.join(R, 'extension-logo.png')).equals(fs.readFileSync(path.join(__dirname, '..', '..', 'extension', 'public', 'icon128.png')))).toBe(true);
    expect(html).toMatch(/<img class="wlogo" src="extension-logo.png" width="18" height="18"/); expect(html).toMatch(/img-src 'self'/);
  });
  it('the break label and countdown sit inside the dial well, and break buttons share the controls row so the dial keeps its size', () => {
    expect(html).toMatch(/<div class="wdialwell"><div class="wtime" id="wtime"[^>]*>[^<]*<\/div><span class="wdlabel" id="wdlabel" hidden>Break<\/span><\/div>/);
    expect(html).toMatch(/<div class="wfoot"><div class="wbreak" id="wbreak"/); expect(css).toMatch(/\.widget\.onbreak \.wfoot \{ display: flex;/);
    expect(css).toMatch(/\.widget \.wdialwell \{ display: flex; flex-direction: column; align-items: center; justify-content: center;/);
  });
});
