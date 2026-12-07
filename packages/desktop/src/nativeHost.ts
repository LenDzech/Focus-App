// Runs as the process the browser launches (via ELECTRON_RUN_AS_NODE). Relays between the extension (stdio) and the app (local socket).
import * as net from 'node:net'; import * as fs from 'node:fs'; import * as os from 'node:os';
import { NativeDecoder, encodeNative } from './native'; import { ipcPaths } from './ipcPaths';
const p = ipcPaths(process.platform, process.env, os.homedir(), os.userInfo().username);
const dec = new NativeDecoder(); let sock: net.Socket | null = null, hello: any = null, offlineSent = false;
const out = (m: unknown) => process.stdout.write(encodeNative(m));
function connect() {
  let token = ''; try { token = fs.readFileSync(p.token, 'utf8').trim(); } catch {}
  const s = net.connect(p.socket); let buf = '';
  s.on('connect', () => { sock = s; offlineSent = false; if (hello) s.write(JSON.stringify({ ...hello, token }) + '\n'); });
  s.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { try { out(JSON.parse(buf.slice(0, i))); } catch {} buf = buf.slice(i + 1); } });
  const lost = () => { sock = null; if (!offlineSent) { out({ type: 'app-offline' }); offlineSent = true; } setTimeout(connect, 3000); };
  s.on('error', () => {}); s.on('close', lost);
}
process.stdin.on('data', d => {
  for (const m of dec.push(d) as any[]) {
    if (m.type === 'hello') { hello = { type: 'hello', browser: m.browser }; if (sock) sock.write(JSON.stringify({ ...hello, token: fs.readFileSync(p.token, 'utf8').trim() }) + '\n'); }
    else if (sock) sock.write(JSON.stringify(m) + '\n');
  }
});
process.stdin.on('end', () => process.exit(0)); connect();
