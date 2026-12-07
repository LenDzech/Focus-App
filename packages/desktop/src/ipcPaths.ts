import * as nodePath from 'node:path';
export interface IpcPaths { dir: string; socket: string; token: string }
/** Shared by the app and the native host so both find the same socket and token without arguments. */
export function ipcPaths(platform: string, env: Record<string, string | undefined>, home: string, user = 'user'): IpcPaths {
  const path = platform === 'win32' ? nodePath.win32 : nodePath.posix; // paths follow the target system, whatever system runs this
  const dir = platform === 'win32' ? path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'focus-app') : path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), 'focus-app');
  return { dir, token: path.join(dir, 'host.token'), socket: platform === 'win32' ? `\\\\.\\pipe\\focus-app-${user}` : path.join(dir, 'host.sock') };
}
