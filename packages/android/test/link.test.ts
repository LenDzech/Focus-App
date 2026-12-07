// End to end over real sockets: the desktop's phone link and hub (packages/desktop) against the phone's tunnel and the extension logic
// running in the phone shim (this package). Only the transport differs from the phone: Node sockets instead of FocusLinkPlugin.java.
import { describe, it, expect, afterEach } from 'vitest';
import * as dgram from 'node:dgram'; import * as fs from 'node:fs'; import * as net from 'node:net'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
import { Engine, type AppState } from '../../desktop/src/engine'; import type { Store as DStore } from '../../desktop/src/store';
import { startHostLink } from '../../desktop/src/hostLink'; import { startPhoneLink, localAddresses, qrSvg } from '../../desktop/src/phoneLink';
import { startBackground } from '../../extension/src/background';
import { createChrome, type Store } from '../src/chromeShim';
import { pair, tunnelPort, findDesktop, newPhoneId, phoneName, type Transport, type Pairing } from '../src/phoneTunnel';

const mem = (): DStore<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
const memStore = (map = new Map<string, string>()): Store => ({ load: async () => Object.fromEntries([...map].map(([k, v]) => [k, JSON.parse(v)])), save: async (k, v) => { map.set(k, JSON.stringify(v)); }, remove: async k => { map.delete(k); } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'focus-link-'));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean | Promise<boolean>, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await wait(25); } return false; };

/** The phone's network access, done with Node: broadcasts stand in as a direct send to this machine (`lan`). */
function nodeTransport(lan: string[] = ['127.0.0.1'], log: string[] = []): Transport {
  return {
    discover: (port, payload, timeoutMs, alsoTo = []) => new Promise(res => {
      const s = dgram.createSocket('udp4'), out: { address: string; data: string }[] = [];
      s.on('message', (m, r) => out.push({ address: r.address, data: m.toString('utf8') })); s.on('error', () => {});
      s.bind(0, () => { for (const h of new Set([...lan, ...alsoTo])) s.send(payload, port, h); log.push(`discover:${port}`); });
      setTimeout(() => { s.close(); res(out); }, Math.min(timeoutMs, 400));
    }),
    connect: (host, port, timeoutMs, onLine, onClose) => new Promise((res, rej) => {
      const sock = net.connect({ host, port }); let buf = '', opened = false, done = false; const fin = (why: string) => { if (!done) { done = true; onClose(why); } };
      const t = setTimeout(() => { sock.destroy(); if (!opened) rej(new Error('timed out')); }, timeoutMs);
      sock.on('connect', () => { opened = true; clearTimeout(t); log.push(`connect:${host}:${port}`); res({ send: l => { sock.write(l + '\n'); }, close: () => sock.destroy() }); });
      sock.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); onLine(l); } });
      sock.on('error', e => { clearTimeout(t); if (!opened) rej(e); }); sock.on('close', () => fin('closed'));
    }),
  };
}

const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) try { cleanups.pop()!(); } catch { /* already closed */ } });
function desktop() {
  const dir = tmp(), engine = new Engine(mem(), () => Date.now()); let phonesNow: string[] = [];
  const hub = startHostLink(engine, { dir, token: path.join(dir, 'host.token'), socket: path.join(dir, 'h.sock') }, { onPhones: n => { phonesNow = n; } });
  const link = startPhoneLink({ dir, hub: () => hub, tcpPort: 0, udpPort: 0, name: 'Desk' });
  cleanups.push(() => link.close(), () => hub.close());
  return { dir, engine, hub, link, phones: () => phonesNow };
}

describe('pairing a phone', () => {
  it('scanning the QR code: pairs over the listed address, spends the code, and the desktop lists the phone', async () => {
    const d = desktop(); expect(d.link.view().listening).toBe(false); // nothing listens until a pairing starts
    const offer = (await d.link.startPairing()).pairing!; await until(() => d.link.port() > 0);
    expect(offer.display).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){4}$/); expect(offer.qrSvg).toMatch(/^<svg/);
    const qr = C.parsePairQr(C.pairQrText({ code: offer.code, port: d.link.port(), hosts: ['127.0.0.1'] }))!;
    const me = { phoneId: newPhoneId(), name: 'Pixel 9' }, p = await pair(nodeTransport([]), qr, me, d.link.udpPort());
    expect(p).toMatchObject({ desktopName: 'Desk', phoneId: me.phoneId, port: d.link.port(), hosts: ['127.0.0.1'] }); expect(C.fromB64(p.key)).toHaveLength(32);
    const v = d.link.view(); expect(v.pairing).toBeNull(); expect(v.phones).toEqual([expect.objectContaining({ id: me.phoneId, name: 'Pixel 9', connected: false })]);
    const saved = JSON.parse(fs.readFileSync(path.join(d.dir, 'phones.json'), 'utf8')); expect(saved.phones[0].key).toBe(p.key);
    if (process.platform !== 'win32') expect(fs.statSync(path.join(d.dir, 'phones.json')).mode & 0o077).toBe(0); // readable by this user only
    await expect(pair(nodeTransport([]), qr, { phoneId: newPhoneId(), name: 'Other' }, d.link.udpPort())).rejects.toThrow(); // the code is spent
  });
  it('typing the code: finds the desktop by asking the network, with the right code only', async () => {
    const d = desktop(), offer = (await d.link.startPairing()).pairing!; await until(() => d.link.udpPort() > 0 && d.link.port() > 0);
    const wrong = offer.code.slice(0, 19) + (offer.code.endsWith('0') ? '1' : '0');
    await expect(pair(nodeTransport(), { code: wrong }, { phoneId: newPhoneId(), name: 'P' }, d.link.udpPort())).rejects.toThrow(/No Focus desktop with this code/);
    const p = await pair(nodeTransport(), { code: offer.display.toLowerCase().replace(/-/g, ' ') }, { phoneId: newPhoneId(), name: 'P' }, d.link.udpPort());
    expect(p.port).toBe(d.link.port());
    await expect(pair(nodeTransport(), { code: 'not a code' }, { phoneId: newPhoneId(), name: 'P' })).rejects.toThrow(/20 letters and numbers/);
  });
  it('a wrong key or a stranger gets nothing: the connection is closed without an answer', async () => {
    const d = desktop(); await d.link.startPairing(); await until(() => d.link.port() > 0);
    const got: string[] = []; const s = net.connect({ host: '127.0.0.1', port: d.link.port() }); s.on('data', x => got.push(x.toString()));
    await until(() => got.length > 0); s.write(JSON.stringify({ id: 'pair', iv: C.randomB64(12), ct: C.randomB64(40) }) + '\n');
    expect(await until(() => s.destroyed || s.readyState === 'closed')).toBe(true); expect(got.join('')).toMatch(/^\{"t":"challenge","v":1,"c":"[^"]+"\}\n$/);
    const k = await C.linkKeys(C.fromB64(C.randomB64(32))); expect(await findDesktop(nodeTransport(), k, [], d.link.udpPort())).toBeNull(); // no answer to a stranger's hello
  });
});

describe('syncing over the link', () => {
  async function paired() {
    const d = desktop(), offer = (await d.link.startPairing()).pairing!; await until(() => d.link.port() > 0);
    const p: Pairing = await pair(nodeTransport([]), { code: offer.code, hosts: ['127.0.0.1'], port: d.link.port() }, { phoneId: newPhoneId(), name: 'Pixel 9' }, d.link.udpPort());
    return { d, p };
  }
  async function phone(p: Pairing, udpPort: number, map = new Map<string, string>()) {
    const t = nodeTransport(); let ports: any[] = [];
    const shim = createChrome({ store: memStore(map), now: Date.now, navigate() {}, connectNative: () => { const x = tunnelPort(t, p, { udpPort }); ports.push(x); return x; } });
    await startBackground({ chrome: shim.chrome, now: Date.now, browser: 'Pixel 9', tz: 'UTC' });
    cleanups.push(() => ports.forEach(x => x.disconnect()));
    const api = (name: string, arg?: unknown) => shim.chrome.runtime.sendMessage({ type: 'api', name, arg });
    return { shim, api, ports };
  }
  it('the phone connects automatically, shows as connected, and changes flow both ways within moments', async () => {
    const { d, p } = await paired(), ph = await phone(p, d.link.udpPort());
    expect(await until(async () => (await ph.api('state')).connection.connected)).toBe(true);
    expect(d.phones()).toEqual(['Pixel 9']); expect(d.link.view().phones[0].connected).toBe(true); expect(d.engine.snapshot().extensions).toEqual([]); // a phone is not a browser extension
    await ph.api('addSite', { domain: 'example.com', includeSubdomains: true });
    expect(await until(() => d.engine.s.sites.some(s => s.domain === 'example.com'))).toBe(true);
    d.engine.addSite('news.example.org', true);
    expect(await until(async () => (await ph.api('state')).sites?.some((s: any) => s.domain === 'news.example.org') ?? (await ph.shim.chrome.storage.local.get('gateData')).gateData.sites.some((s: any) => s.domain === 'news.example.org'))).toBe(true);
  });
  it('when the desktop forgets the phone, the link drops and the phone works on its own again', async () => {
    const { d, p } = await paired(), ph = await phone(p, d.link.udpPort());
    expect(await until(async () => (await ph.api('state')).connection.connected)).toBe(true);
    expect(d.link.forget(p.phoneId)).toBe(true);
    expect(await until(async () => !(await ph.api('state')).connection.connected)).toBe(true);
    expect((await ph.api('state')).connection.reason).toMatch(/Working on this phone only/);
    expect(d.link.view().listening).toBe(false); // no phones and no pairing: the desktop stops listening
  });
  it('finds the desktop again by asking the network when its address has changed', async () => {
    const { d, p } = await paired(), free = await new Promise<number>(r => { const s = net.createServer().listen(0, () => { const pt = (s.address() as net.AddressInfo).port; s.close(() => r(pt)); }); });
    const moved: Pairing = { ...p, port: free }; // where the desktop was before (e.g. it had to take another port, or got a new address)
    const log: string[] = [], t = nodeTransport(['127.0.0.1'], log); let found = '';
    const port = tunnelPort(t, moved, { udpPort: d.link.udpPort(), onAddress: (h, pt) => { found = `${h}:${pt}`; } }); cleanups.push(() => port.disconnect());
    const got: any[] = []; port.onMessage.addListener(m => got.push(m)); port.postMessage({ type: 'hello', browser: 'Pixel 9' });
    expect(await until(() => got.some(m => m.type === 'state'))).toBe(true); expect(found).toBe(`127.0.0.1:${d.link.port()}`); expect(log.some(l => l.startsWith('discover'))).toBe(true);
  });
});

describe('small parts', () => {
  it('names the phone from the WebView user agent', () => {
    expect(phoneName('Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/BP2A.250605.031; wv) AppleWebKit/537.36')).toBe('Pixel 9');
    expect(phoneName('Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36')).toBe('Android phone'); expect(phoneName('')).toBe('Android phone');
  });
  it('the desktop offers only its local-network addresses, and draws a QR code', () => {
    expect(localAddresses({ eth0: [{ address: '192.168.1.20', family: 'IPv4', internal: false } as any, { address: 'fe80::1', family: 'IPv6', internal: false } as any], lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true } as any], tun0: [{ address: '100.64.3.2', family: 'IPv4', internal: false } as any] })).toEqual(['192.168.1.20']);
    expect(qrSvg('FOCUS1:X')).toMatch(/^<svg[^>]*viewBox/);
  });
});
