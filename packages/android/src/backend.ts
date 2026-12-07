// Loaded first on every page of the phone app: the extension's own logic, running in the page over the phone's storage.
import { Preferences } from '@capacitor/preferences';
import { startBackground } from '../../extension/src/background';
import { createChrome, type Store } from './chromeShim';

const PREFIX = 'focus:';
/** Android app storage (SharedPreferences through Capacitor), one JSON entry per key. Uninstalling the app removes it. */
export const preferencesStore: Store = {
  load: async () => { const { keys } = await Preferences.keys(), out: Record<string, unknown> = {};
    for (const k of keys) if (k.startsWith(PREFIX)) { const { value } = await Preferences.get({ key: k }); if (value != null) try { out[k.slice(PREFIX.length)] = JSON.parse(value); } catch { /* skip a damaged entry */ } }
    return out; },
  save: (k, v) => Preferences.set({ key: PREFIX + k, value: JSON.stringify(v) }),
  remove: k => Preferences.remove({ key: PREFIX + k }),
};
const w = window as any;
const shim = createChrome({ store: preferencesStore, now: Date.now, navigate: url => { location.href = url; },
  onResume: f => { document.addEventListener('visibilitychange', () => { if (!document.hidden) f(); }); w.addEventListener('pageshow', f); } });
w.chrome = shim.chrome; w.__focusFlush = shim.flush;
w.__ready = shim.ready.then(() => startBackground({ chrome: shim.chrome, now: Date.now, browser: 'Android phone', tz: Intl.DateTimeFormat().resolvedOptions().timeZone })).then(() => true);
// Leaving the app or the page: let pending writes reach storage.
document.addEventListener('visibilitychange', () => { if (document.hidden) void shim.flush(); });
