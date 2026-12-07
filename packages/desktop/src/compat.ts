export interface CompatItem { id: string; label?: string; status: 'ok' | 'limited' | 'unsupported'; message: string }
const isWayland = (platform: string, env: Record<string, string | undefined>) => platform === 'linux' && (env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY);
/** Checks that need no probing: they follow from the operating system and session type. */
export function detectCompat(platform: string, env: Record<string, string | undefined>): CompatItem[] {
  if (platform !== 'win32' && platform !== 'linux') return [{ id: 'platform', label: 'System', status: 'unsupported', message: 'Only Windows 10/11 and Ubuntu LTS are supported.' }];
  const wayland = isWayland(platform, env);
  return [
    { id: 'autostart', label: 'Start with the system', status: 'ok', message: platform === 'win32' ? 'Starts with Windows through a login item (you can turn it off in Settings > General).' : 'Starts with your session through an autostart entry (you can turn it off in Settings > General).' },
    platform === 'linux'
      ? { id: 'tray', label: 'Tray icon', status: 'limited', message: 'Needs AppIndicator support, which default Ubuntu includes. If the icon is missing, enable the "AppIndicator and KStatusNotifierItem" extension.' }
      : { id: 'tray', label: 'Tray icon', status: 'ok', message: 'Tray icon available.' },
    wayland
      ? { id: 'alwaysOnTop', label: 'Widget on top', status: 'limited', message: 'Wayland session: the app runs through XWayland so the widget can stay on top. If it does not, log in with an X11 session.' }
      : { id: 'alwaysOnTop', label: 'Widget on top', status: 'ok', message: 'The floating widget can stay on top of other windows.' },
    wayland
      ? { id: 'idleDetection', label: '"Still there?" check', status: 'unsupported', message: 'Wayland hides keyboard and mouse activity from apps, so the "Still there?" check is off. Long sessions run without it.' }
      : { id: 'idleDetection', label: '"Still there?" check', status: 'ok', message: 'Keyboard and mouse idle time can be read for sessions of 90 minutes or more.' },
  ];
}
export interface Probes {
  platform: string; env: Record<string, string | undefined>;
  frontWindow: () => Promise<{ supported: boolean; reason: string }>; screen: () => { supported: boolean; reason: string };
  ocrData: () => boolean; python: () => Promise<string | null>; secureStorage: () => boolean; notifications: () => boolean;
  browsers: () => { browser: string; status: 'registered' | 'browser-not-found' | 'limited' | 'error'; message: string }[]; extensions: () => string[];
}
/** Every feature that depends on the computer, with a plain status and what to do about it. Nothing here is sent anywhere. */
export async function fullCompat(p: Probes): Promise<CompatItem[]> {
  const base = detectCompat(p.platform, p.env); if (base.length === 1 && base[0].id === 'platform') return base;
  const fw = await p.frontWindow(), sc = p.screen(), py = await p.python(), regs = p.browsers().filter(r => r.status !== 'browser-not-found'), ext = p.extensions();
  const items: CompatItem[] = [...base,
    { id: 'notifications', label: 'Notifications', status: p.notifications() ? 'ok' : 'limited', message: p.notifications() ? 'Desktop notifications work.' : 'Notifications are not available here. Prompts still appear as windows.' },
    { id: 'frontWindow', label: 'Practice sessions', status: fw.supported ? 'ok' : 'unsupported', message: fw.reason },
    { id: 'screen', label: 'Screen checks (optional)', status: sc.supported ? 'ok' : 'unsupported', message: sc.reason },
    { id: 'ocr', label: 'Reading scans and images', status: p.ocrData() ? 'ok' : 'unsupported', message: p.ocrData() ? 'Text recognition runs on this computer; its English data is installed with the app.' : 'The text recognition data is missing. Reinstall the app.' },
    { id: 'python', label: 'Python challenges', status: py ? 'ok' : 'limited', message: py ? `Python found (${py}). Python challenges can be checked.` : 'Python is not installed. JavaScript challenges still work; install Python 3 for Python ones.' },
    { id: 'keys', label: 'Saved AI key', status: p.secureStorage() ? 'ok' : 'limited', message: p.secureStorage() ? 'An AI key is encrypted with your system\'s secure storage.' : 'Secure storage is not available, so an AI key is kept only until you quit.' },
  ];
  if (!regs.length) items.push({ id: 'browser', label: 'Browser link', status: 'limited', message: 'No Chrome, Brave or Edge was found. Install one and restart the app to link the extension.' });
  for (const r of regs) items.push({ id: 'browser-' + r.browser, label: `${r.browser} link`, status: r.status === 'registered' ? 'ok' : r.status === 'limited' ? 'limited' : 'unsupported', message: r.message });
  items.push(ext.length ? { id: 'extension', label: 'Extension', status: 'ok', message: `Connected: ${ext.join(', ')}.` } : { id: 'extension', label: 'Extension', status: 'limited', message: 'The browser extension is not connected right now. It keeps blocking sites on its own; load it from the extension folder if you have not yet.' });
  return items;
}
