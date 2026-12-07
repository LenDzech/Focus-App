import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import * as net from 'node:net';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store';
import { NativeDecoder, encodeNative } from '../src/native'; import { ipcPaths } from '../src/ipcPaths';
import { startHostLink } from '../src/hostLink'; import { registerNativeHost, hostManifest } from '../src/registration';

const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
/** A local socket: a named pipe on Windows, a file elsewhere. */
const sockPath = (dir: string) => (process.platform === 'win32' ? `\\\\.\\pipe\\focus-test-${path.basename(dir)}` : path.join(dir, 's.sock'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'focus-'));
const t0 = Date.UTC(2026, 10, 25, 12);

describe('site list in the engine', () => {
  it('normalizes, dedupes, edits and removes sites; rejects invalid input', () => {
    const e = new Engine(mem(), () => t0);
    e.addSite('https://www.YouTube.com/watch?v=1', false); e.addSite('youtube.com', true); e.addSite('www.youtube.com', true);
    expect(e.s.sites).toEqual([{ domain: 'www.youtube.com', includeSubdomains: true }, { domain: 'youtube.com', includeSubdomains: true }]);
    expect(() => e.addSite('not a domain', true)).toThrow(); e.s.unlocks = C.grantSiteUnlock(e.s.unlocks, 'youtube.com', t0, 15 * C.MIN); e.removeSite('youtube.com'); expect(e.s.sites).toHaveLength(1);
  });
  it('gate snapshot carries rules, focus state; interceptions only for listed sites and counted per local day', () => {
    const e = new Engine(mem(), () => t0); e.addSite('a.com', true); e.startFocus();
    expect(e.gateSnapshot()).toMatchObject({ focusActive: true, rules: [{ domain: 'a.com' }] });
    e.recordInterception('a.com', t0); e.recordInterception('other.com', t0);
    expect(e.s.interceptions).toHaveLength(1); expect(e.snapshot().interceptionsToday).toBe(1);
  });
});

describe('native messaging framing', () => {
  it('round-trips and reassembles split / concatenated frames', () => {
    const a = encodeNative({ type: 'x', n: 1 }), b = encodeNative({ type: 'y', s: 'héllo' }), all = Buffer.concat([a, b]), d = new NativeDecoder();
    expect([...d.push(all.subarray(0, 3)), ...d.push(all.subarray(3, 9)), ...d.push(all.subarray(9))]).toEqual([{ type: 'x', n: 1 }, { type: 'y', s: 'héllo' }]);
  });
  it('rejects oversized frames', () => { const h = Buffer.alloc(4); h.writeUInt32LE(5_000_000); expect(() => new NativeDecoder().push(h)).toThrow(); });
});

describe('app <-> host socket', () => {
  const talk = (p: string, first: object) => new Promise<{ sock: net.Socket; lines: any[] }>(res => {
    const sock = net.connect(p), lines: any[] = []; let buf = '';
    sock.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
    sock.on('connect', () => { sock.write(JSON.stringify(first) + '\n'); res({ sock, lines }); });
  });
  const wait = (ms = 80) => new Promise(r => setTimeout(r, ms));
  it('rejects a bad token, pushes state on connect and on every change, records interceptions', async () => {
    const dir = tmp(), p = { dir, socket: sockPath(dir), token: path.join(dir, 't') }, e = new Engine(mem(), () => t0), link = startHostLink(e, p);
    await new Promise(r => link.server.once('listening', r));
    const bad = await talk(p.socket, { type: 'hello', token: 'nope' }); await wait(); expect(bad.lines).toEqual([]); expect(bad.sock.destroyed).toBe(true);
    const good = await talk(p.socket, { type: 'hello', token: fs.readFileSync(p.token, 'utf8').trim(), browser: 'Chrome 131' }); await wait();
    expect(good.lines[0]).toMatchObject({ type: 'state', gate: { rules: [] } }); expect(e.extensions).toEqual(['Chrome 131']);
    e.addSite('a.com', false); await wait(); expect(good.lines.at(-1).gate.rules).toEqual([{ domain: 'a.com', includeSubdomains: false }]);
    good.sock.write(JSON.stringify({ type: 'intercept', site: 'a.com', at: t0 }) + '\n'); await wait(); expect(e.s.interceptions).toHaveLength(1);
    good.sock.destroy(); await wait(); expect(e.extensions).toEqual([]); link.close();
  });
  it('forwards open-in-app requests (quiz / challenges only; the emergency bypass is not reachable from the browser) to the app', async () => {
    const dir = tmp(), p = { dir, socket: sockPath(dir), token: path.join(dir, 't') }, e = new Engine(mem(), () => t0), seen: any[] = [], link = startHostLink(e, p, { onOpen: (v, s) => seen.push([v, s]) });
    await new Promise(r => link.server.once('listening', r));
    const c = await talk(p.socket, { type: 'hello', token: fs.readFileSync(p.token, 'utf8').trim(), browser: 'Edge 131' }); await wait();
    for (const view of ['quiz', 'challenge', 'emergency', 'format-disk']) c.sock.write(JSON.stringify({ type: 'open', view, site: 'a.com' }) + '\n'); await wait();
    expect(seen).toEqual([['quiz', 'a.com'], ['challenge', 'a.com']]); c.sock.destroy(); link.close();
  });
  it('merges what the extension syncs, always answers the sender, and pushes merged state to everyone', async () => {
    const dir = tmp(), p = { dir, socket: sockPath(dir), token: path.join(dir, 't') }, e = new Engine(mem(), () => t0), link = startHostLink(e, p);
    await new Promise(r => link.server.once('listening', r)); const token = fs.readFileSync(p.token, 'utf8').trim();
    const x = await talk(p.socket, { type: 'hello', token, browser: 'Chrome 131' }), y = await talk(p.socket, { type: 'hello', token, browser: 'Edge 131' }); await wait();
    const ext = new C.GateCore(C.emptyGateData(), { now: () => t0, commit() {}, focus: () => false }); ext.addSite('a.com', true);
    ext.addQuestions(Array.from({ length: 30 }, (_, i) => ({ type: 'mc', prompt: `Explain term${i} in context alpha${i}`, options: [`r${i}`, `w${i}`], answer: 0 })));
    x.sock.write(JSON.stringify({ type: 'sync', state: ext.toSync() }) + '\n'); await wait(150);
    expect(e.s.sites).toEqual([{ domain: 'a.com', includeSubdomains: true }]); expect(e.s.bank).toHaveLength(30);
    expect(x.lines.at(-1).sync.bank).toHaveLength(30); expect(y.lines.at(-1).sync.bank).toHaveLength(30); expect(y.lines.at(-1).gate.rules).toHaveLength(1);
    const n = x.lines.length; x.sock.write(JSON.stringify({ type: 'sync', state: e.syncState() }) + '\n'); await wait(); expect(x.lines.length).toBe(n + 1); // answered even though nothing changed
    x.sock.destroy(); y.sock.destroy(); link.close();
  });
  it('computes platform paths', () => {
    expect(ipcPaths('linux', {}, '/home/u').socket).toBe('/home/u/.config/focus-app/host.sock');
    expect(ipcPaths('win32', { APPDATA: 'C:\\A' }, 'C:\\u', 'bob').socket).toBe('\\\\.\\pipe\\focus-app-bob');
  });
});

describe('browser registration', () => {
  it('writes launcher + manifests only for installed browsers and pins the extension origin', () => {
    const home = tmp(), dir = path.join(home, 'app'); fs.mkdirSync(path.join(home, '.config', 'google-chrome'), { recursive: true }); fs.mkdirSync(path.join(home, '.config', 'BraveSoftware', 'Brave-Browser'), { recursive: true });
    const hs = path.join(home, 'native-host.js'); fs.writeFileSync(hs, '// host'); const r = registerNativeHost({ platform: 'linux', home, env: {}, dir, electronPath: '/opt/focus/electron', hostScript: hs });
    expect(r.filter(x => x.status === 'registered').map(x => x.browser)).toEqual(['Chrome', 'Brave']); expect(r.find(x => x.browser === 'Edge')!.status).toBe('browser-not-found');
    const m = JSON.parse(fs.readFileSync(path.join(home, '.config', 'google-chrome', 'NativeMessagingHosts', `${C.NATIVE_HOST_NAME}.json`), 'utf8'));
    expect(m).toMatchObject({ type: 'stdio', allowed_origins: [`chrome-extension://${C.EXTENSION_ID}/`] }); expect(m.path).toBe(path.join(dir, 'host.sh'));
    expect(fs.readFileSync(m.path, 'utf8')).toBe(`#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "/opt/focus/electron" "${path.join(dir, 'native-host.js')}"\n`); expect(fs.readFileSync(path.join(dir, 'native-host.js'), 'utf8')).toBe('// host'); if (process.platform !== 'win32') expect(fs.statSync(m.path).mode & 0o111).not.toBe(0); // Windows has no executable bit
  });
  it('flags Snap Chromium as limited; Windows uses per-user registry keys', () => {
    const home = tmp(); fs.mkdirSync(path.join(home, '.config', 'chromium'), { recursive: true }); fs.mkdirSync(path.join(home, 'snap', 'chromium'), { recursive: true });
    const h1 = path.join(home, 'h.js'); fs.writeFileSync(h1, ''); expect(registerNativeHost({ platform: 'linux', home, env: {}, dir: path.join(home, 'a'), electronPath: 'e', hostScript: h1 }).find(x => x.browser === 'Chromium')!.status).toBe('limited');
    const calls: string[][] = [], wh = tmp(); fs.mkdirSync(path.join(wh, 'AppData', 'Local', 'Microsoft', 'Edge'), { recursive: true });
    const h2 = path.join(wh, 'h.js'); fs.writeFileSync(h2, ''); const r = registerNativeHost({ platform: 'win32', home: wh, env: {}, dir: path.join(wh, 'a'), electronPath: 'e.exe', hostScript: h2, run: (c, a) => calls.push([c, ...a]) });
    expect(r.find(x => x.browser === 'Edge')!.status).toBe('registered'); expect(calls[0].slice(0, 3)).toEqual(['reg', 'add', `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${C.NATIVE_HOST_NAME}`]);
    expect(hostManifest('x').name).toBe(C.NATIVE_HOST_NAME);
  });
});
