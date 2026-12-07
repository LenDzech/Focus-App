import * as net from 'node:net'; import * as fs from 'node:fs'; import * as crypto from 'node:crypto';
import type { Engine } from './engine'; import type { IpcPaths } from './ipcPaths';
/** Local socket the native-messaging host connects to. JSON lines; the first line must be an authenticated hello. */
export function startHostLink(engine: Engine, p: IpcPaths, opts: { onOpen?: (view: string, site?: string) => void; onTabMatch?: (host: string | null) => void; practiceHosts?: () => string[]; onListenError?: (e: Error) => void } = {}): { server: net.Server; close(): void } {
  fs.mkdirSync(p.dir, { recursive: true });
  if (!fs.existsSync(p.token)) fs.writeFileSync(p.token, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
  const token = fs.readFileSync(p.token, 'utf8').trim();
  if (process.platform !== 'win32') fs.rmSync(p.socket, { force: true });
  const clients = new Map<net.Socket, string>();
  const send = (s: net.Socket, m: unknown) => { if (!s.destroyed) s.write(JSON.stringify(m) + '\n'); };
  const names = () => [...new Set(clients.values())];
  const state = () => ({ type: 'state', gate: engine.gateSnapshot(), sync: engine.syncState(), practice: { hosts: opts.practiceHosts?.() ?? [] } });
  const unsub = engine.subscribe(() => clients.forEach((_, s) => send(s, state())));
  const server = net.createServer(sock => {
    let buf = '', authed = false;
    sock.on('data', d => {
      buf += d.toString('utf8'); if (buf.length > 1_000_000) return sock.destroy();
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); let m: any; try { m = JSON.parse(line); } catch { return sock.destroy(); }
        if (!authed) {
          if (m.type !== 'hello' || m.token !== token) return sock.destroy();
          authed = true; clients.set(sock, String(m.browser ?? 'browser').slice(0, 80)); engine.setExtensions(names()); send(sock, state()); continue;
        }
        if (m.type === 'getState') send(sock, state());
        else if (m.type === 'sync' && m.state && typeof m.state === 'object') { try { engine.applySync(m.state); } catch {} send(sock, state()); } // always answer, so the sender learns the merged result
        else if (m.type === 'open' && (m.view === 'quiz' || m.view === 'challenge')) opts.onOpen?.(m.view, typeof m.site === 'string' ? m.site : undefined);
        else if (m.type === 'tabMatch') opts.onTabMatch?.(typeof m.match === 'string' ? m.match.slice(0, 200) : null);
        else if (m.type === 'intercept' && typeof m.site === 'string' && Number.isFinite(m.at)) engine.recordInterception(m.site, m.at);
      }
    });
    const gone = () => { if (clients.delete(sock)) engine.setExtensions(names()); }; sock.on('close', gone); sock.on('error', gone);
  });
  server.on('error', e => { console.error('Focus browser connection:', e.message); opts.onListenError?.(e); }); // reported in the compatibility check, never a crash
  server.listen(p.socket); if (process.platform !== 'win32') server.on('listening', () => { try { fs.chmodSync(p.socket, 0o600); } catch {} });
  return { server, close() { unsub(); clients.forEach((_, s) => s.destroy()); server.close(); } };
}
