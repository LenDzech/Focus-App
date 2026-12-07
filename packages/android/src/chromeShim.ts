/**
 * The extension's logic (packages/extension/src/background.ts) talks to the browser through chrome.* APIs. On the phone, this file
 * provides them:
 * - storage.local: kept in memory and written through to a durable store (Capacitor Preferences, i.e. Android app storage),
 *   one entry per key, so the app reopens with everything it had;
 * - alarms: timers while the app is on screen, and any that came due while it was away fire as soon as it is back
 *   (the timer and gate state are wall-clock based, so nothing drifts);
 * - runtime messaging: in-page, queued until the logic has registered its listener;
 * - the desktop native link: the encrypted Wi-Fi tunnel to a paired desktop (phoneTunnel.ts), passed in as connectNative;
 * - blocking, tabs and offscreen sound pages: present but inactive for now (blocking arrives in a later version).
 */
export interface Store { load(): Promise<Record<string, unknown>>; save(key: string, value: unknown): Promise<void>; remove(key: string): Promise<void> }
export interface ShimDeps { store: Store; now: () => number; navigate: (url: string) => void; /** The desktop link (the Wi-Fi tunnel once paired); throws while there is none. */ connectNative?: () => any;
  /** An alarm is firing more than a minute late (the app was in the background). Return true to hold it: the page then reloads after replaying what happened. */ onOverdue?: (name: string, scheduledAt: number) => boolean; setTimer?: (f: () => void, ms: number) => unknown; clearTimer?: (h: unknown) => void; onResume?: (f: () => void) => void }

const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
/** Longest single wait; longer alarms are re-armed in steps, so a sleeping device never leaves one far in the past. */
const MAX_WAIT = 60_000;

export function createChrome(d: ShimDeps) {
  const setT = d.setTimer ?? ((f: () => void, ms: number) => setTimeout(f, ms)), clearT = d.clearTimer ?? ((h: unknown) => clearTimeout(h as any));
  let local: Record<string, unknown> = {}; const changeL: ((c: any, area: string) => void)[] = [];
  const loaded = d.store.load().then(v => { local = { ...v, ...local }; }, () => { /* nothing saved yet, or unreadable: start empty */ });
  const msgL: ((m: any, s: any, res: (r: any) => void) => void)[] = [], queued: { m: any; res: (r: any) => void }[] = [];
  const alarms = new Map<string, { when: number; periodMs?: number; h?: unknown }>(), alarmL: ((a: { name: string }) => void)[] = [];
  // Each write goes to the store at once (the store keeps call order), so leaving the page never strands queued writes.
  const pending = new Set<Promise<unknown>>();
  const persist = (k: string, v: unknown) => { const w = (v === undefined ? d.store.remove(k) : d.store.save(k, v)).catch(() => {}); pending.add(w); w.finally(() => pending.delete(w)); };
  const flush = () => Promise.allSettled([...pending]);
  const emit = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => { if (Object.keys(changes).length) for (const f of changeL) try { f(changes, 'local'); } catch { /* a listener's error stays its own */ } };
  const keysOf = (k: any): string[] | null => (k == null ? null : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k));

  const storageLocal = {
    get: async (k?: any) => { await loaded; const ks = keysOf(k), out: Record<string, unknown> = {}; for (const key of ks ?? Object.keys(local)) if (key in local) out[key] = clone(local[key]); else if (k && typeof k === 'object' && !Array.isArray(k)) out[key] = k[key]; return out; },
    set: async (o: Record<string, unknown>) => { await loaded; const ch: Record<string, any> = {}; for (const [key, v] of Object.entries(o)) { const nv = clone(v), ov = local[key]; if (JSON.stringify(ov) === JSON.stringify(nv)) continue; local[key] = nv; persist(key, nv); ch[key] = { oldValue: ov, newValue: clone(nv) }; } emit(ch); },
    remove: async (k: string | string[]) => { await loaded; const ch: Record<string, any> = {}; for (const key of ([] as string[]).concat(k)) if (key in local) { ch[key] = { oldValue: local[key] }; delete local[key]; persist(key, undefined); } emit(ch); },
    clear: async () => storageLocal.remove(Object.keys(local)),
  };
  const session: Record<string, unknown> = {};
  const storageSession = { get: async (k?: any) => { const out: Record<string, unknown> = {}; for (const key of keysOf(k) ?? Object.keys(session)) if (key in session) out[key] = clone(session[key]); return out; }, set: async (o: Record<string, unknown>) => { Object.assign(session, clone(o)); } };

  const fire = (name: string) => { const a = alarms.get(name); if (!a) return; if (d.onOverdue && d.now() - a.when > 60_000 && d.onOverdue(name, a.when)) return; if (a.periodMs) { a.when = d.now() + a.periodMs; arm(name); } else alarms.delete(name); for (const f of alarmL) try { f({ name }); } catch { /* keep going */ } };
  const arm = (name: string) => { const a = alarms.get(name); if (!a) return; if (a.h !== undefined) clearT(a.h); const wait = a.when - d.now(); a.h = setT(() => { a.h = undefined; if (d.now() >= a.when) fire(name); else arm(name); }, Math.max(0, Math.min(wait, MAX_WAIT))); };
  const catchUp = () => { for (const [name, a] of [...alarms]) if (d.now() >= a.when) fire(name); else arm(name); };
  d.onResume?.(catchUp);

  const deliver = (m: any) => new Promise<any>(res => { let answered = false; const done = (r: any) => { if (!answered) { answered = true; res(r); } }; for (const f of msgL) { const r: any = f(m, { id: 'focus-android' }, done); if (r !== true) { /* a listener that does not answer asynchronously */ } } });
  const inactive = { addListener() {}, removeListener() {} };

  const chrome: any = {
    runtime: {
      id: 'focus-android', lastError: undefined,
      getURL: (p: string) => p.replace(/^\//, ''),
      onStartup: inactive, onInstalled: inactive,
      onMessage: { addListener: (f: any) => { msgL.push(f); for (const q of queued.splice(0)) deliver(q.m).then(q.res); }, removeListener() {} },
      sendMessage: (m: any) => (msgL.length ? deliver(m) : new Promise(res => queued.push({ m, res }))),
      connectNative: () => { if (!d.connectNative) throw new Error('pairing with the desktop app over Wi-Fi is not set up yet'); const p = d.connectNative(); p.onDisconnect.addListener(() => { chrome.runtime.lastError = p.lastError ? { message: p.lastError } : undefined; queueMicrotask(() => { chrome.runtime.lastError = undefined; }); }); return p; },
    },
    storage: { local: storageLocal, session: storageSession, onChanged: { addListener: (f: any) => changeL.push(f), removeListener() {} } },
    alarms: {
      create: (name: string, info: { when?: number; delayInMinutes?: number; periodInMinutes?: number }) => {
        const periodMs = info.periodInMinutes ? info.periodInMinutes * 60_000 : undefined, when = info.when ?? d.now() + (info.delayInMinutes ?? info.periodInMinutes ?? 0) * 60_000;
        const old = alarms.get(name); if (old?.h !== undefined) clearT(old.h); alarms.set(name, { when, periodMs }); arm(name);
      },
      clear: async (name: string) => { const a = alarms.get(name); if (a?.h !== undefined) clearT(a.h); return alarms.delete(name); },
      get: async (name: string) => { const a = alarms.get(name); return a ? { name, scheduledTime: a.when, periodInMinutes: a.periodMs ? a.periodMs / 60_000 : undefined } : undefined; },
      onAlarm: { addListener: (f: any) => alarmL.push(f), removeListener() {} },
    },
    // Not on the phone yet: notifications arrive with the reminders work, blocking with the accessibility service.
    notifications: { create: (_a: any, _b?: any, cb?: (id: string) => void) => { cb?.(typeof _a === 'string' ? _a : ''); }, clear: () => {}, onButtonClicked: inactive, onClicked: inactive },
    declarativeNetRequest: { getDynamicRules: async () => [], updateDynamicRules: async () => {} },
    webNavigation: { onBeforeNavigate: inactive },
    tabs: { query: async () => [], update: async () => {}, create: async (o: { url?: string }) => { if (o?.url) { await flush(); d.navigate(o.url); } }, onActivated: inactive, onUpdated: inactive, onRemoved: inactive },
    windows: { getLastFocused: async () => ({ id: 1, focused: true }), onFocusChanged: inactive },
    action: { onClicked: inactive },
  };
  return { chrome, ready: loaded, flush, catchUp, alarms, data: () => local };
}
