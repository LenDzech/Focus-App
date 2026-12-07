// Loaded first on every page of the phone app: the extension's own logic, running in the page over the phone's storage, with the
// encrypted Wi-Fi link to the desktop app once this phone is paired (Settings > Desktop app sync).
import { Preferences } from '@capacitor/preferences';
import * as C from '@focus/core';
import { startBackground } from '../../extension/src/background';
import { createChrome, type Store } from './chromeShim';
import { pair, tunnelPort, newPhoneId, phoneName, type Pairing } from './phoneTunnel';
import { nativeTransport, ensureLocalNetwork } from './nativeTransport';
import { scanQr } from './qrScan';

const PREFIX = 'focus:';
/** Android app storage (SharedPreferences through Capacitor), one JSON entry per key. Uninstalling the app removes it. */
export const preferencesStore: Store = {
  load: async () => { const { keys } = await Preferences.keys(), out: Record<string, unknown> = {};
    for (const k of keys) if (k.startsWith(PREFIX)) { const { value } = await Preferences.get({ key: k }); if (value != null) try { out[k.slice(PREFIX.length)] = JSON.parse(value); } catch { /* skip a damaged entry */ } }
    return out; },
  save: (k, v) => Preferences.set({ key: PREFIX + k, value: JSON.stringify(v) }),
  remove: k => Preferences.remove({ key: PREFIX + k }),
};
const w = window as any, KEY = 'phonePairing';
let link: ReturnType<typeof tunnelPort> | null = null;
const shim = createChrome({
  store: preferencesStore, now: Date.now, navigate: url => { location.href = url; },
  onResume: f => { document.addEventListener('visibilitychange', () => { if (!document.hidden) f(); }); w.addEventListener('pageshow', f); },
  connectNative: () => {
    const p = shim.data()[KEY] as Pairing | undefined; if (!p) throw new Error('this phone is not paired with a desktop app yet; pair it in Settings > Desktop app sync');
    link = tunnelPort(nativeTransport, p, { onAddress: (host, port) => { const cur = shim.data()[KEY] as Pairing | undefined; if (cur && cur.phoneId === p.phoneId && (cur.hosts[0] !== host || cur.port !== port)) void shim.chrome.storage.local.set({ [KEY]: { ...cur, hosts: [host, ...cur.hosts.filter(h => h !== host)].slice(0, 4), port } }); } });
    return link;
  },
});
w.chrome = shim.chrome; w.__focusFlush = shim.flush;
w.__ready = shim.ready.then(() => startBackground({ chrome: shim.chrome, now: Date.now, browser: phoneName(navigator.userAgent), tz: Intl.DateTimeFormat().resolvedOptions().timeZone })).then(() => true);
document.addEventListener('visibilitychange', () => { if (document.hidden) void shim.flush(); });
// Coming back to the app: if the desktop link is down, try again at once rather than at the next half-minute retry.
document.addEventListener('visibilitychange', () => { if (!document.hidden && shim.data()[KEY]) void shim.chrome.alarms.get('reconnect').then((a: any) => { if (a) shim.chrome.alarms.create('reconnect', { when: Date.now() }); }); });

/** Pairing, for the Settings page (web/pair.js). */
const reconnectNow = () => shim.chrome.alarms.create('reconnect', { when: Date.now() });
w.focusPhone = {
  pairing: (): Pairing | null => (shim.data()[KEY] as Pairing) ?? null,
  /** Pairs from a scanned QR text or a typed code. Resolves with the desktop's name. */
  async pair(input: string): Promise<string> {
    const qr = C.parsePairQr(input), code = qr ? qr.code : C.normalizePairCode(input);
    if (!code) throw new Error(/^FOCUS1:/.test(input.trim()) || input.length > 30 ? 'That QR code is not a Focus pairing code.' : 'That is not a pairing code. It has 20 letters and numbers, as shown on your computer.');
    if (!(await ensureLocalNetwork())) throw new Error('Focus needs the local network permission to reach your computer. Allow it in Android settings > Apps > Focus > Permissions.');
    const old = shim.data()[KEY] as Pairing | undefined;
    const p = await pair(nativeTransport, qr ?? { code }, { phoneId: old?.phoneId ?? newPhoneId(), name: phoneName(navigator.userAgent) });
    link?.drop('Paired again. Reconnecting.'); await shim.chrome.storage.local.set({ [KEY]: p }); await shim.flush(); reconnectNow();
    return p.desktopName;
  },
  /** Stops syncing with the paired computer (nothing is deleted on either side). */
  async forget(): Promise<void> { await shim.chrome.storage.local.remove(KEY); await shim.flush(); link?.drop('This phone was unpaired. Working on this phone only.'); link = null; },
  scan: (video: HTMLVideoElement) => scanQr(video),
  localNetwork: ensureLocalNetwork,
};
