import * as fs from 'node:fs'; import * as path from 'node:path'; import { execFileSync } from 'node:child_process';
import { EXTENSION_ID, NATIVE_HOST_NAME } from '@focus/core';
export type Reg = { browser: string; status: 'registered' | 'browser-not-found' | 'limited' | 'error'; message: string };
export const hostManifest = (hostPath: string) => ({ name: NATIVE_HOST_NAME, description: 'Focus app link', path: hostPath, type: 'stdio', allowed_origins: [`chrome-extension://${EXTENSION_ID}/`] });
const LINUX = [['Chrome', 'google-chrome'], ['Chromium', 'chromium'], ['Brave', 'BraveSoftware/Brave-Browser'], ['Edge', 'microsoft-edge']] as const;
const WIN = [['Chrome', 'Google\\Chrome'], ['Brave', 'BraveSoftware\\Brave-Browser'], ['Edge', 'Microsoft\\Edge']] as const;
/** Writes the launcher + per-browser manifests (HKCU registry keys on Windows). Idempotent; only touches browsers that look installed. */
export function registerNativeHost(o: { platform: string; home: string; env: Record<string, string | undefined>; dir: string; electronPath: string; hostScript: string;
  run?: (cmd: string, args: string[]) => void }): Reg[] {
  const win = o.platform === 'win32', launcher = path.join(o.dir, win ? 'host.bat' : 'host.sh'), run = o.run ?? ((c, a) => { execFileSync(c, a, { stdio: 'ignore' }); });
  fs.mkdirSync(o.dir, { recursive: true });
  // The helper script is copied next to the launcher, so it keeps working when the app is packed (asar) or runs from a temporary folder (AppImage).
  const script = path.join(o.dir, 'native-host.js'); fs.copyFileSync(o.hostScript, script);
  fs.writeFileSync(launcher, win ? `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${o.electronPath}" "${script}"\r\n` : `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${o.electronPath}" "${script}"\n`, { mode: 0o755 });
  const manifestFile = path.join(o.dir, `${NATIVE_HOST_NAME}.json`); fs.writeFileSync(manifestFile, JSON.stringify(hostManifest(launcher), null, 1));
  const out: Reg[] = [];
  if (win) for (const [browser, key] of WIN) {
    const appData = path.join(o.env.LOCALAPPDATA ?? path.join(o.home, 'AppData', 'Local'), key.replace(/\\/g, path.sep));
    if (!fs.existsSync(appData)) { out.push({ browser, status: 'browser-not-found', message: `${browser} not found.` }); continue; }
    try { run('reg', ['add', `HKCU\\Software\\${key}\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`, '/ve', '/t', 'REG_SZ', '/d', manifestFile, '/f']); out.push({ browser, status: 'registered', message: `${browser} connection registered.` }); }
    catch (e: any) { out.push({ browser, status: 'error', message: `${browser}: ${e.message}` }); }
  }
  else for (const [browser, dir] of LINUX) {
    const cfg = path.join(o.env.XDG_CONFIG_HOME ?? path.join(o.home, '.config'), dir);
    if (!fs.existsSync(cfg)) { out.push({ browser, status: 'browser-not-found', message: `${browser} not found.` }); continue; }
    const target = path.join(cfg, 'NativeMessagingHosts'); fs.mkdirSync(target, { recursive: true }); fs.copyFileSync(manifestFile, path.join(target, `${NATIVE_HOST_NAME}.json`));
    const snap = browser === 'Chromium' && fs.existsSync(path.join(o.home, 'snap', 'chromium'));
    out.push(snap ? { browser, status: 'limited', message: 'Chromium installed as a Snap cannot reach native apps, so it cannot talk to this app. The extension still blocks sites and runs quizzes on its own there; for the full connection use the .deb build of Chrome, Brave or Edge.' } : { browser, status: 'registered', message: `${browser} connection registered.` });
  }
  return out;
}
