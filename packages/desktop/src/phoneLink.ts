// Phone sync over Wi-Fi (Settings > Phone sync). The desktop listens on the local network only while a phone is paired or a pairing
// is in progress, accepts connections only from local addresses, and speaks to a phone only through the encrypted link in
// @focus/core's pairing.ts. Inside that link the phone is one more client of the extension hub (hostLink.ts), so syncing works exactly
// as it does for the browser extension.
import * as dgram from 'node:dgram'; import * as fs from 'node:fs'; import * as net from 'node:net'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
import qrcode from 'qrcode-generator';
import type { HostLink, HubClient } from './hostLink';

export interface PairedPhone { id: string; name: string; key: string; pairedAt: number; lastSeen: number | null }
interface Saved { desktopId: string; phones: PairedPhone[] }
export interface PhoneView {
  pairing: { code: string; display: string; qrSvg: string; expiresAt: number; hosts: string[]; port: number } | null;
  phones: { id: string; name: string; pairedAt: number; lastSeen: number | null; connected: boolean }[];
  listening: boolean; error: string | null;
}
export interface PhoneLinkDeps { dir: string; hub: () => HostLink | null; now?: () => number; name?: string; tcpPort?: number; udpPort?: number; onChange?: (v: PhoneView) => void; log?: (m: string) => void }

/** The computer's addresses on local networks (what a phone on the same Wi-Fi can reach), IPv4 first. */
export function localAddresses(ifs = os.networkInterfaces()): string[] {
  const out: string[] = [];
  for (const list of Object.values(ifs)) for (const a of list ?? []) if (!a.internal && a.family === 'IPv4' && C.isLocalAddress(a.address) && !a.address.startsWith('169.254.')) out.push(a.address);
  return [...new Set(out)];
}
/** The QR code as an SVG (dark modules on white, with the quiet zone readers need). */
export function qrSvg(text: string): string { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 5, margin: 4, scalable: true }); }

export function startPhoneLink(d: PhoneLinkDeps) {
  const now = d.now ?? Date.now, file = path.join(d.dir, 'phones.json'), name = (d.name ?? os.hostname()).slice(0, 60) || 'Focus desktop';
  const log = d.log ?? (() => {});
  let saved: Saved = { desktopId: C.randomB64(18).replace(/[^A-Za-z0-9]/g, 'x'), phones: [] };
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (j && typeof j.desktopId === 'string' && Array.isArray(j.phones)) saved = { desktopId: j.desktopId, phones: j.phones.filter((p: any) => C.validPhoneId(p?.id) && typeof p.key === 'string') }; } catch { /* first use */ }
  const save = () => { fs.mkdirSync(d.dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(saved, null, 1), { mode: 0o600 }); try { fs.chmodSync(file, 0o600); } catch { /* Windows */ } };

  let pending: { code: string; expiresAt: number; keys: C.LinkKeys; fails: number; offer: NonNullable<PhoneView['pairing']> } | null = null;
  const keyCache = new Map<string, Promise<C.LinkKeys>>(); // phone id -> keys
  const keysFor = (p: PairedPhone) => { let k = keyCache.get(p.id); if (!k) { k = C.linkKeys(C.fromB64(p.key)); keyCache.set(p.id, k); } return k; };
  const live = new Map<string, Set<net.Socket>>(); // phone id -> open links
  let tcp: net.Server | null = null, udp: dgram.Socket | null = null, port = 0, udpPort = 0, error: string | null = null, expiryTimer: NodeJS.Timeout | null = null;

  const view = (): PhoneView => ({
    pairing: pending && pending.expiresAt > now() ? pending.offer : null,
    phones: saved.phones.map(p => ({ id: p.id, name: p.name, pairedAt: p.pairedAt, lastSeen: p.lastSeen, connected: (live.get(p.id)?.size ?? 0) > 0 })),
    listening: !!tcp?.listening, error,
  });
  const changed = () => d.onChange?.(view());

  // ---- the encrypted link ----
  function serve(sock: net.Socket) {
    const remote = sock.remoteAddress ?? ''; if (!C.isLocalAddress(remote)) { sock.destroy(); return; }
    sock.setKeepAlive(true, 30_000); sock.setNoDelay(true); sock.setTimeout(15_000); // until the phone has proved its key
    const challenge = C.randomB64(16); let buf = '', cipher: C.LinkCipher | null = null, phone: PairedPhone | null = null, client: HubClient | null = null, pairing = false;
    let inbox: Promise<void> = Promise.resolve(), outbox: Promise<void> = Promise.resolve();
    const write = (line: unknown) => { if (!sock.destroyed) sock.write(JSON.stringify(line) + '\n'); };
    const sendSealed = (body: unknown) => { outbox = outbox.then(async () => { if (cipher && !sock.destroyed) write(await cipher.seal(body)); }).catch(() => { sock.destroy(); }); return outbox; };
    const fail = (why: string) => { log(`phone link from ${remote}: ${why}`); if (pairing && pending) { pending.fails++; if (pending.fails >= 10) { log('pairing cancelled after repeated failures'); cancelPairing(); } } sock.destroy(); };
    write({ t: 'challenge', v: 1, c: challenge });
    const onFrame = async (f: C.Frame) => {
      if (!cipher) { // the first frame says who is talking; it must open with that phone's key (or the pairing code's)
        if (f?.id === C.PAIRING_ID) { if (!pending || pending.expiresAt <= now()) return fail('no pairing in progress'); pairing = true; cipher = new C.LinkCipher(pending.keys, C.PAIRING_ID, challenge, 'd2p'); }
        else { phone = saved.phones.find(p => p.id === f?.id) ?? null; if (!phone) return fail('unknown phone'); cipher = new C.LinkCipher(await keysFor(phone), phone.id, challenge, 'd2p'); }
      }
      let body: any; try { body = await cipher.open(f); } catch { return fail('frame did not open'); }
      sock.setTimeout(0);
      if (pairing) {
        const r = body as C.PairRequest; if (r?.kind !== 'pair' || !C.validPhoneId(r.phoneId) || !pending) return fail('not a pairing request');
        const p: PairedPhone = { id: r.phoneId, name: String(r.name || 'Phone').slice(0, 60), key: C.randomB64(32), pairedAt: now(), lastSeen: now() };
        saved.phones = [...saved.phones.filter(x => x.id !== p.id), p]; keyCache.delete(p.id); save();
        pending = null; if (expiryTimer) clearTimeout(expiryTimer); // the code is spent
        const grant: C.PairGrant = { kind: 'paired', desktopId: saved.desktopId, desktopName: name, key: p.key };
        await sendSealed(grant); log(`paired ${p.name}`); changed(); sock.end(); return;
      }
      if (!client) { // the first message on a phone link is its hello, as from the extension
        if (body?.type !== 'hello') return fail('expected hello');
        phone!.lastSeen = now(); save(); let set = live.get(phone!.id); if (!set) live.set(phone!.id, (set = new Set())); set.add(sock);
        client = d.hub()?.attachPhone(phone!.name, m => { void sendSealed(m); }) ?? null; if (!client) return fail('desktop hub not running');
        changed(); return;
      }
      client.receive(body);
    };
    sock.on('data', chunk => {
      buf += chunk.toString('utf8'); if (buf.length > C.LINK_MAX_FRAME) return fail('frame too large');
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let f: any; try { f = JSON.parse(line); } catch { return fail('not JSON'); }
        inbox = inbox.then(() => onFrame(f)).catch(() => fail('error'));
      }
    });
    sock.on('timeout', () => fail('too slow to identify itself'));
    const gone = () => { client?.close(); client = null; if (phone) { const set = live.get(phone.id); set?.delete(sock); if (set && !set.size) live.delete(phone.id); phone.lastSeen = now(); try { save(); } catch { /* best effort */ } changed(); } };
    sock.on('close', gone); sock.on('error', () => {});
  }

  // ---- being found: answer only hellos made with a key we hold ----
  let replies: number[] = [];
  async function onHello(msg: Buffer, rinfo: dgram.RemoteInfo) {
    if (msg.length > 2048 || !C.isLocalAddress(rinfo.address) || !tcp?.listening) return;
    const t = now(); replies = replies.filter(x => t - x < 10_000); if (replies.length >= 30) return; // a flood is not answered
    let hello: any; try { hello = JSON.parse(msg.toString('utf8')); } catch { return; }
    const candidates: C.LinkKeys[] = []; if (pending && pending.expiresAt > t) candidates.push(pending.keys); for (const p of saved.phones) candidates.push(await keysFor(p));
    for (const k of candidates) if (await C.checkHello(k, hello)) { replies.push(t); const here = await C.makeHere(k, hello, port, name); udp?.send(JSON.stringify(here), rinfo.port, rinfo.address); return; }
  }

  // ---- listening only while there is someone to listen for ----
  function ensureListening() {
    if (tcp) return;
    error = null; const server = net.createServer(serve); tcp = server; let retried = false;
    const listen = (p: number) => server.listen(p, '0.0.0.0');
    server.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE' && !retried) { retried = true; listen(0); return; } // another program has the usual port: take any free one (the phone learns it when it finds the desktop)
      error = `Phone sync could not listen on the network (${e.code ?? e.message}).`; log(error); changed();
    });
    server.on('listening', () => { port = (server.address() as net.AddressInfo).port; if (pending) pending.offer = offerFor(pending.code); changed(); });
    listen(d.tcpPort ?? C.PAIR_TCP_PORT);
    const u = dgram.createSocket({ type: 'udp4', reuseAddr: true }); udp = u;
    u.on('message', (m, r) => { void onHello(m, r); }); u.on('error', e => { log(`phone discovery: ${e.message}`); });
    u.bind(d.udpPort ?? C.PAIR_UDP_PORT, '0.0.0.0', () => { udpPort = u.address().port; try { u.setBroadcast(true); } catch { /* fine */ } });
  }
  function stopIfIdle() {
    if (pending || saved.phones.length) return;
    tcp?.close(); tcp = null; try { udp?.close(); } catch { /* closed */ } udp = null; port = 0; udpPort = 0; changed();
  }
  const offerFor = (code: string): NonNullable<PhoneView['pairing']> => { const hosts = localAddresses(); const o = { code, port: port || (d.tcpPort ?? C.PAIR_TCP_PORT), hosts };
    return { code, display: C.formatPairCode(code), qrSvg: qrSvg(C.pairQrText(o)), expiresAt: pending?.expiresAt ?? now() + C.PAIR_CODE_TTL_MS, hosts, port: o.port }; };

  async function startPairing(): Promise<PhoneView> {
    const code = C.newPairCode(), expiresAt = now() + C.PAIR_CODE_TTL_MS;
    pending = { code, expiresAt, keys: await C.linkKeys(C.pairSecret(code)), fails: 0, offer: null as any }; pending.offer = offerFor(code);
    if (expiryTimer) clearTimeout(expiryTimer); expiryTimer = setTimeout(() => { if (pending && pending.code === code) { pending = null; stopIfIdle(); changed(); } }, C.PAIR_CODE_TTL_MS);
    ensureListening(); changed(); return view();
  }
  function cancelPairing() { pending = null; if (expiryTimer) clearTimeout(expiryTimer); stopIfIdle(); changed(); }
  function forget(id: string) {
    const before = saved.phones.length; saved.phones = saved.phones.filter(p => p.id !== id); if (saved.phones.length === before) return false;
    keyCache.delete(id); save(); live.get(id)?.forEach(s => s.destroy()); live.delete(id); stopIfIdle(); changed(); return true;
  }
  if (saved.phones.length) ensureListening();
  return { view, startPairing, cancelPairing, forget, close() { if (expiryTimer) clearTimeout(expiryTimer); live.forEach(set => set.forEach(s => s.destroy())); tcp?.close(); try { udp?.close(); } catch { /* closed */ } tcp = null; udp = null; }, port: () => port, udpPort: () => udpPort };
}
export type PhoneLink = ReturnType<typeof startPhoneLink>;
