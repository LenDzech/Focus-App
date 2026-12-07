/**
 * The phone's end of the Wi-Fi link to the desktop app (protocol: @focus/core pairing.ts; desktop end: packages/desktop/src/phoneLink.ts).
 * Network access comes from a Transport: native Android code on the phone (FocusLinkPlugin.java), Node sockets in tests.
 */
import * as C from '@focus/core';

export interface Conn { send(line: string): void; close(): void }
export interface Transport {
  /** Broadcasts `payload` on the local network to UDP `port` and collects the answers for `timeoutMs`. Hosts in `alsoTo` get it directly too. */
  discover(port: number, payload: string, timeoutMs: number, alsoTo?: string[]): Promise<{ address: string; data: string }[]>;
  /** Opens a TCP connection; lines arrive through onLine, and onClose is called once when it ends (or fails to open). */
  connect(host: string, port: number, timeoutMs: number, onLine: (line: string) => void, onClose: (why: string) => void): Promise<Conn>;
}
export interface Pairing { desktopId: string; desktopName: string; phoneId: string; key: string; port: number; hosts: string[]; pairedAt: number }
export interface Found { host: string; port: number; name?: string }
export const UDP_PORT = C.PAIR_UDP_PORT;
const CONNECT_MS = 4000, CHALLENGE_MS = 4000, DISCOVER_MS = 1500;

/** A random id for this phone (kept with the pairing). */
export const newPhoneId = () => 'p' + C.randomB64(24).replace(/[^A-Za-z0-9]/g, '').slice(0, 30).padEnd(24, '0');
/** A readable name for this phone from the WebView's user agent, e.g. "Pixel 9". */
export function phoneName(ua: string): string { const m = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua); const n = m?.[1]?.trim(); return n && n !== 'K' && n.length <= 40 ? n : 'Android phone'; }

/** Finds the desktop that holds `keys`: on the addresses we know first, then by asking the whole local network. */
export async function findDesktop(t: Transport, keys: C.LinkKeys, known: string[], udpPort = UDP_PORT): Promise<Found | null> {
  const hello = await C.makeHello(keys);
  const replies = await t.discover(udpPort, JSON.stringify(hello), DISCOVER_MS, known.filter(C.isLocalAddress)).catch(() => []);
  for (const r of replies) { let here: any; try { here = JSON.parse(r.data); } catch { continue; } if (C.isLocalAddress(r.address) && await C.checkHere(keys, hello, here)) return { host: r.address, port: here.port, name: here.name }; }
  return null;
}

/** Opens a connection and waits for the desktop's challenge; then frames can be sealed for this connection. */
async function handshake(t: Transport, host: string, port: number, keys: C.LinkKeys, id: string, onFrame: (f: C.Frame) => void, onClose: (why: string) => void) {
  let resolveC: (c: string) => void, rejectC: (e: Error) => void; const challenge = new Promise<string>((res, rej) => { resolveC = res; rejectC = rej; });
  challenge.catch(() => { /* a refused connection can close before anyone waits for the challenge; the caller hears it from connect() */ });
  let gotChallenge = false; const timer = setTimeout(() => rejectC(new Error('the desktop did not answer')), CHALLENGE_MS);
  const conn = await t.connect(host, port, CONNECT_MS, line => {
    let m: any; try { m = JSON.parse(line); } catch { return; }
    if (!gotChallenge) { if (m?.t === 'challenge' && typeof m.c === 'string') { gotChallenge = true; clearTimeout(timer); resolveC(m.c); } return; }
    onFrame(m);
  }, why => { clearTimeout(timer); rejectC(new Error(why)); onClose(why); });
  let c: string; try { c = await challenge; } catch (e) { conn.close(); throw e; }
  return { conn, cipher: new C.LinkCipher(keys, id, c, 'p2d') };
}

/** Pairs with the desktop showing `code` (from the QR code, with its addresses and port, or typed, found by broadcast). */
export async function pair(t: Transport, input: { code: string; hosts?: string[]; port?: number }, me: { phoneId: string; name: string }, udpPort = UDP_PORT): Promise<Pairing> {
  const code = C.normalizePairCode(input.code); if (!code) throw new Error('That is not a pairing code. It has 20 letters and numbers.');
  const keys = await C.linkKeys(C.pairSecret(code));
  const tries: Found[] = (input.hosts ?? []).filter(C.isLocalAddress).map(host => ({ host, port: input.port ?? C.PAIR_TCP_PORT }));
  const found = await findDesktop(t, keys, input.hosts ?? [], udpPort); if (found) tries.unshift(found);
  if (!tries.length) throw new Error('No Focus desktop with this code answered on this Wi-Fi. Check that both are on the same network, that the code is still showing, and that your computer allows Focus through its firewall.');
  let last: Error | null = null;
  for (const f of tries) {
    try {
      const grant = await new Promise<C.PairGrant>(async (resolve, reject) => {
        let cipher: C.LinkCipher | null = null; const frames: C.Frame[] = []; let reading: Promise<void> = Promise.resolve();
        const take = (fr: C.Frame) => { reading = reading.then(async () => { try { const g = await cipher!.open(fr); if (g?.kind === 'paired' && typeof g.key === 'string') resolve(g); else reject(new Error('unexpected answer')); } catch { reject(new Error('the desktop\'s answer did not open')); } }); };
        try {
          // the desktop closes right after its answer: finish reading that answer before treating the close as a failure
          const h = await handshake(t, f.host, f.port, keys, C.PAIRING_ID, fr => { if (cipher) take(fr); else frames.push(fr); }, why => { void reading.then(() => reject(new Error(why))); });
          cipher = h.cipher; frames.forEach(take);
          const req: C.PairRequest = { kind: 'pair', phoneId: me.phoneId, name: me.name }; h.conn.send(JSON.stringify(await cipher.seal(req)));
          setTimeout(() => { reject(new Error('the desktop did not confirm the pairing')); h.conn.close(); }, 8000);
        } catch (e) { reject(e as Error); }
      });
      return { desktopId: grant.desktopId, desktopName: String(grant.desktopName || 'Focus desktop').slice(0, 60), phoneId: me.phoneId, key: grant.key, port: f.port, hosts: [f.host], pairedAt: Date.now() };
    } catch (e) { last = e as Error; }
  }
  throw new Error(`Could not pair: ${last?.message ?? 'no answer'}.`);
}

/**
 * A link that behaves like chrome.runtime.connectNative's port, so the extension's logic uses it unchanged: messages posted before the
 * link is up wait for it; onDisconnect fires once if it cannot be opened or when it drops (the logic then retries on its own).
 */
export function tunnelPort(t: Transport, p: Pairing, hooks: { onAddress?: (host: string, port: number) => void; udpPort?: number } = {}) {
  const msgL: ((m: any) => void)[] = [], discL: (() => void)[] = []; let closed = false, conn: Conn | null = null, cipher: C.LinkCipher | null = null;
  let queue: unknown[] = [], out: Promise<void> = Promise.resolve(), inbox: Promise<void> = Promise.resolve();
  const port = { name: 'focus-desktop', lastError: '' as string,
    onMessage: { addListener: (f: (m: any) => void) => msgL.push(f), removeListener() {} }, onDisconnect: { addListener: (f: () => void) => discL.push(f), removeListener() {} },
    postMessage: (m: unknown) => { if (closed) return; if (!cipher) queue.push(m); else send(m); },
    disconnect: () => { if (closed) return; closed = true; conn?.close(); },
    /** Ends the link from this side as if it had dropped, so the logic using it hears about it (e.g. this phone was unpaired). */
    drop: (why: string) => end(why) };
  const end = (why: string) => { if (closed) return; closed = true; port.lastError = why; conn?.close(); for (const f of discL) try { f(); } catch { /* keep going */ } };
  const send = (m: unknown) => { out = out.then(async () => { if (cipher && conn && !closed) conn.send(JSON.stringify(await cipher.seal(m))); }).catch(() => end('Lost the connection to the desktop app. Working on this phone only.')); };
  (async () => {
    const keys = await C.linkKeys(C.fromB64(p.key));
    const tries: Found[] = p.hosts.map(host => ({ host, port: p.port }));
    const tryOne = async (f: Found) => {
      let mine = false; // only the connection that became the link may end it; a failed attempt just moves on to the next address
      const h = await handshake(t, f.host, f.port, keys, p.phoneId, fr => { inbox = inbox.then(async () => { try { const m = await cipher!.open(fr); for (const g of msgL) g(m); } catch { end('A message from the desktop app could not be verified, so the connection was closed. Working on this phone only.'); } }); }, why => { if (mine) end('Disconnected from the desktop app. Working on this phone only.'); });
      if (closed) { h.conn.close(); return true; } mine = true;
      conn = h.conn; cipher = h.cipher; hooks.onAddress?.(f.host, f.port); const q = queue; queue = []; q.forEach(send); return true;
    };
    for (const f of tries) { if (closed) return; try { if (await tryOne(f)) return; } catch { /* next */ } }
    const found = closed ? null : await findDesktop(t, keys, p.hosts, hooks.udpPort ?? UDP_PORT);
    if (found && !closed) { try { if (await tryOne(found)) return; } catch { /* below */ } }
    end(found ? 'The desktop app did not accept the connection. If you removed this phone there, pair again. Working on this phone only.' : 'The desktop app was not found on this Wi-Fi (is it open, on the same network, and allowed through the firewall?). Working on this phone only.');
  })().catch(e => end(`Could not reach the desktop app (${String(e?.message ?? e)}). Working on this phone only.`));
  return port;
}
