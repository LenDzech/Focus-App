import * as net from 'node:net'; import * as fs from 'node:fs'; import * as crypto from 'node:crypto';
import type { Engine } from './engine'; import type { IpcPaths } from './ipcPaths';
/** Local socket the native-messaging host connects to. JSON lines; the first line must be an authenticated hello. */
/** A connected client of the hub: a browser extension (through the native host) or a paired phone (through phoneLink.ts). */
export interface HubClient { receive(m: any): void; close(): void }
export interface HostLink { server: net.Server; close(): void; attachPhone(name: string, send: (m: unknown) => void): HubClient; phones(): string[] }
export function startHostLink(engine: Engine, p: IpcPaths, opts: { onOpen?: (view: string, site?: string) => void; onTabMatch?: (host: string | null) => void; practiceHosts?: () => string[]; onListenError?: (e: Error) => void; onPhones?: (names: string[]) => void } = {}): HostLink {
  fs.mkdirSync(p.dir, { recursive: true });
  if (!fs.existsSync(p.token)) fs.writeFileSync(p.token, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
  const token = fs.readFileSync(p.token, 'utf8').trim();
  if (process.platform !== 'win32') fs.rmSync(p.socket, { force: true });
  // Every client gets the same state messages; extensions and phones differ only in which requests they may make.
  interface Client { name: string; kind: 'extension' | 'phone'; send: (m: unknown) => void }
  const clients = new Set<Client>();
  const names = (kind: Client['kind']) => [...new Set([...clients].filter(c => c.kind === kind).map(c => c.name))];
  const changed = (kind: Client['kind']) => { if (kind === 'extension') engine.setExtensions(names('extension')); else opts.onPhones?.(names('phone')); };
  const state = () => ({ type: 'state', gate: engine.gateSnapshot(), sync: engine.syncState(), practice: { hosts: opts.practiceHosts?.() ?? [] } });
  const unsub = engine.subscribe(() => clients.forEach(c => c.send(state())));
  const handle = (c: Client, m: any) => {
    if (m?.type === 'getState') c.send(state());
    else if (m?.type === 'sync' && m.state && typeof m.state === 'object') { try { engine.applySync(m.state); } catch {} c.send(state()); } // always answer, so the sender learns the merged result
    else if (c.kind !== 'extension') return; // what follows is about the browser's tabs, which a phone does not report
    else if (m.type === 'open' && (m.view === 'quiz' || m.view === 'challenge')) opts.onOpen?.(m.view, typeof m.site === 'string' ? m.site : undefined);
    else if (m.type === 'tabMatch') opts.onTabMatch?.(typeof m.match === 'string' ? m.match.slice(0, 200) : null);
    else if (m.type === 'intercept' && typeof m.site === 'string' && Number.isFinite(m.at)) engine.recordInterception(m.site, m.at);
  };
  const attach = (name: string, kind: Client['kind'], send: (m: unknown) => void): HubClient => {
    const c: Client = { name, kind, send }; clients.add(c); changed(kind); send(state());
    return { receive: m => handle(c, m), close: () => { if (clients.delete(c)) changed(kind); } };
  };
  const socks = new Set<net.Socket>();
  const server = net.createServer(sock => {
    socks.add(sock); let buf = '', client: HubClient | null = null;
    const send = (m: unknown) => { if (!sock.destroyed) sock.write(JSON.stringify(m) + '\n'); };
    sock.on('data', d => {
      buf += d.toString('utf8'); if (buf.length > 1_000_000) return sock.destroy();
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let m: any; try { m = JSON.parse(line); } catch { return sock.destroy(); }
        if (!client) {
          if (m.type !== 'hello' || m.token !== token) return sock.destroy();
          client = attach(String(m.browser ?? 'browser').slice(0, 80), 'extension', send); continue;
        }
        client.receive(m);
      }
    });
    const gone = () => { socks.delete(sock); client?.close(); client = null; }; sock.on('close', gone); sock.on('error', gone);
  });
  server.on('error', e => { console.error('Focus browser connection:', e.message); opts.onListenError?.(e); }); // reported in the compatibility check, never a crash
  server.listen(p.socket); if (process.platform !== 'win32') server.on('listening', () => { try { fs.chmodSync(p.socket, 0o600); } catch {} });
  return { server, close() { unsub(); socks.forEach(x => x.destroy()); clients.clear(); server.close(); }, attachPhone: (name, send) => attach(name, 'phone', send), phones: () => names('phone') };
}
