import { execFile, spawn, type ChildProcess } from 'node:child_process'; import * as fs from 'node:fs';
export interface ActiveWin { process: string; title: string }
type Run = (cmd: string, args: string[]) => Promise<string>;
const defaultRun: Run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { timeout: 1500, windowsHide: true }, (e, out) => (e ? rej(e) : res(String(out)))));
export const parseActiveId = (out: string) => { const m = /# (0x[0-9a-f]+)/i.exec(out); return m && m[1] !== '0x0' ? m[1] : null; };
export function parseWinProps(out: string): { cls: string; title: string; pid: number | null } {
  const g = (re: RegExp) => re.exec(out)?.[1] ?? '', cls = (/WM_CLASS\(STRING\) = "([^"]*)"/.exec(out)?.[1] ?? '').toLowerCase(), title = g(/_NET_WM_NAME\(UTF8_STRING\) = "([^\n]*)"/) || g(/(?:^|\n)WM_NAME\(STRING\) = "([^\n]*)"/);
  const pid = /_NET_WM_PID\(CARDINAL\) = (\d+)/.exec(out)?.[1]; return { cls, title, pid: pid ? Number(pid) : null };
}
async function linuxActive(run: Run, readComm: (pid: number) => string): Promise<ActiveWin | null> {
  const id = parseActiveId(await run('xprop', ['-root', '_NET_ACTIVE_WINDOW'])); if (!id) return null;
  const p = parseWinProps(await run('xprop', ['-id', id, 'WM_CLASS', '_NET_WM_NAME', 'WM_NAME', '_NET_WM_PID'])); let proc = ''; if (p.pid) try { proc = readComm(p.pid); } catch { /* use the window class instead */ }
  return { process: proc || p.cls, title: p.title };
}
/** One long-running PowerShell that prints the front window once a second (cheaper than starting PowerShell every time). Uses only built-in Windows functions. */
const PS = `Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
while ($true) { try { $h=[W]::GetForegroundWindow(); $p2=0; [void][W]::GetWindowThreadProcessId($h,[ref]$p2); $sb=New-Object System.Text.StringBuilder 512; [void][W]::GetWindowText($h,$sb,512); $n=(Get-Process -Id $p2 -ErrorAction SilentlyContinue).ProcessName; [Console]::Out.WriteLine((@{process="$n";title=$sb.ToString()} | ConvertTo-Json -Compress)) } catch {}; Start-Sleep -Milliseconds 1000 }`;
let watcher: { proc: ChildProcess; latest: ActiveWin | null; at: number } | null = null;
export const parseWatcherLine = (line: string): ActiveWin | null => { try { const j = JSON.parse(line); return typeof j.process === 'string' ? { process: j.process, title: String(j.title ?? '') } : null; } catch { return null; } };
function startWatcher() {
  const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }), w = { proc, latest: null as ActiveWin | null, at: 0 }; let buf = '';
  proc.stdout!.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const a = parseWatcherLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); if (a) { w.latest = a; w.at = Date.now(); } } });
  proc.on('error', () => { watcher = null; }); proc.on('close', () => { if (watcher === w) watcher = null; }); watcher = w;
}
export const stopActiveWindowWatcher = () => { watcher?.proc.kill(); watcher = null; };
export async function getActiveWindow(platform: string = process.platform, deps: { run?: Run; readComm?: (pid: number) => string } = {}): Promise<ActiveWin | null> {
  try {
    if (platform === 'win32') { if (!watcher) startWatcher(); return watcher && Date.now() - watcher.at < 4000 ? watcher.latest : null; }
    if (platform === 'linux') return await linuxActive(deps.run ?? defaultRun, deps.readComm ?? (pid => fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim()));
  } catch { /* treated as "nothing in front" */ } return null;
}
export async function activeWindowSupport(platform: string = process.platform, env: Record<string, string | undefined> = process.env, run: Run = defaultRun): Promise<{ supported: boolean; reason: string }> {
  if (platform === 'win32') return { supported: true, reason: 'Windows: the front window is read with a small built-in PowerShell helper.' };
  if (platform === 'linux') { if (env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY) return { supported: false, reason: 'Wayland does not let apps see which window is in front. Log in with an X11 session to use practice sessions.' };
    try { await run('xprop', ['-version']); return { supported: true, reason: 'X11: the front window is read with xprop.' }; } catch { return { supported: false, reason: 'The "xprop" tool is missing. Install it (package x11-utils) to use practice sessions.' }; } }
  return { supported: false, reason: 'Practice sessions are supported on Windows and Ubuntu (X11).' };
}
