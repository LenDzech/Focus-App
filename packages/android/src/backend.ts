// Loaded first on every page of the phone app: the extension's own logic, running in the page over the phone's storage, with the
// encrypted Wi-Fi link to the desktop app once this phone is paired (Settings > Desktop app sync).
import { Preferences } from '@capacitor/preferences';
import * as C from '@focus/core';
import { startBackground } from '../../extension/src/background';
import { createChrome, type Store } from './chromeShim';
import { pair, tunnelPort, newPhoneId, phoneName, type Pairing } from './phoneTunnel';
import { nativeTransport, ensureLocalNetwork } from './nativeTransport';
import { scanQr } from './qrScan';
import { registerPlugin } from '@capacitor/core';
import { buildPlan, replayTransitions, readNotifyPrefs, type NotifyPlan, type NotifyPrefs } from './notifyPlan';
import { buildRulebook, blockedApp, appKey, validPkg, APP_URL_HOST, SUGGESTED, type PhoneApp } from './blockRules';

interface FocusBlockPlugin { setRules(o: { rules: string }): Promise<void>; status(): Promise<{ enabled: boolean; running: boolean }>; openAccessibility(): Promise<void>; openAppInfo(): Promise<void>;
  listApps(): Promise<{ apps: PhoneApp[] }>; launchApp(o: { pkg: string }): Promise<void>; openUrl(o: { url: string }): Promise<void> }
const FocusBlock = registerPlugin<FocusBlockPlugin>('FocusBlock');

interface FocusNotifyPlugin { setPlan(o: { plan: string }): Promise<void>; status(): Promise<{ granted: boolean; exact: boolean }>; request(): Promise<{ granted: boolean; exact: boolean }> }
const FocusNotify = registerPlugin<FocusNotifyPlugin>('FocusNotify');
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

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
const phoneApps = (): PhoneApp[] => ((shim.data().phoneApps as PhoneApp[]) ?? []).filter(a => a && validPkg(a.pkg));
/** The phase changes that happened while the app was closed or in the background, which the notification alarms stood in for (see notifyPlan.ts). */
function replayStored(): boolean {
  const L = shim.data(), saved = L.gateData as C.GateData | undefined; if (!saved) return false;
  const d = { ...C.emptyGateData(), ...saved }; if (!replayTransitions(d, L.notifyPlan as NotifyPlan, Date.now(), tz)) return false;
  void shim.chrome.storage.local.set({ gateData: d }); return true;
}
let reloading = false;
let link: ReturnType<typeof tunnelPort> | null = null;
const shim = createChrome({
  store: preferencesStore, now: Date.now, navigate: url => { location.href = url; },
  onResume: f => { document.addEventListener('visibilitychange', () => { if (!document.hidden) f(); }); w.addEventListener('pageshow', f); },
  // back from the background with a timer change overdue: replay it from the plan, then start the page afresh on the result
  onOverdue: () => { if (reloading) return true; if (!replayStored()) return false; reloading = true; void shim.flush().then(() => location.reload()); return true; },
  connectNative: () => {
    const p = shim.data()[KEY] as Pairing | undefined; if (!p) throw new Error('this phone is not paired with a desktop app yet; pair it in Settings > Desktop app sync');
    link = tunnelPort(nativeTransport, p, { onAddress: (host, port) => { const cur = shim.data()[KEY] as Pairing | undefined; if (cur && cur.phoneId === p.phoneId && (cur.hosts[0] !== host || cur.port !== port)) void shim.chrome.storage.local.set({ [KEY]: { ...cur, hosts: [host, ...cur.hosts.filter(h => h !== host)].slice(0, 4), port } }); } });
    return link;
  },
});
w.chrome = shim.chrome; w.__focusFlush = shim.flush;
w.__ready = shim.ready.then(async () => { replayStored(); await shim.flush(); await startBackground({ chrome: shim.chrome, now: Date.now, browser: phoneName(navigator.userAgent), tz, extraRules: () => phoneApps().map(a => ({ domain: appKey(a.pkg), includeSubdomains: false, label: a.label })) }); replan(0); askOnce(); return true; });

// ---- notifications: hand Android the plan whenever the timer, the data or the switches change ----
let planTimer: ReturnType<typeof setTimeout> | null = null;
function replan(delay = 400) {
  if (planTimer) clearTimeout(planTimer);
  planTimer = setTimeout(() => {
    const L = shim.data(); if (!L.gateData || reloading) return;
    const plan = buildPlan({ ...C.emptyGateData(), ...(L.gateData as C.GateData) }, Date.now(), readNotifyPrefs(L.phoneNotify), tz);
    void shim.chrome.storage.local.set({ notifyPlan: plan }); FocusNotify.setPlan({ plan: JSON.stringify(plan) }).catch(() => { /* not on Android (tests, previews) */ });
    // the gate's rulebook, with the breaks the plan has ahead (blockRules.ts)
    FocusBlock.setRules({ rules: JSON.stringify(buildRulebook({ ...C.emptyGateData(), ...(L.gateData as C.GateData) }, phoneApps(), plan, Date.now())) }).catch(() => {});
  }, delay);
}
shim.chrome.storage.onChanged.addListener((ch: Record<string, unknown>) => { if (ch.gateData || ch.phoneNotify || ch.phoneApps) replan(); });

// Links to web pages open in your browser (and a gate's Continue for an app opens that app), never inside Focus.
document.addEventListener('click', e => {
  const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null; if (!a || e.defaultPrevented) return;
  let u: URL; try { u = new URL(a.href, location.href); } catch { return; } if (!/^https?:$/.test(u.protocol) || u.origin === location.origin) return;
  e.preventDefault(); void (u.hostname === APP_URL_HOST ? FocusBlock.launchApp({ pkg: u.pathname.slice(1) }) : FocusBlock.openUrl({ url: u.href })).catch(() => {});
}, true);
document.addEventListener('visibilitychange', () => { if (document.hidden) replan(0); }); // leaving the app: plan from this moment
let prefChain: Promise<unknown> = Promise.resolve();
async function askOnce() { if (shim.data().notifyAsked) return; await shim.chrome.storage.local.set({ notifyAsked: true }); FocusNotify.request().catch(() => {}); }
let appChain: Promise<unknown> = Promise.resolve();
w.focusBlock = {
  apps: phoneApps, suggested: SUGGESTED,
  label: (key: string) => { const pkg = key.startsWith('app:') ? key.slice(4) : null; return pkg ? (phoneApps().find(a => a.pkg === pkg)?.label ?? pkg) : key; },
  add: (app: PhoneApp) => (appChain = appChain.then(async () => { if (!validPkg(app.pkg)) throw new Error('That is not an app.'); const list = phoneApps().filter(a => a.pkg !== app.pkg); await shim.chrome.storage.local.set({ phoneApps: [...list, { pkg: app.pkg, label: String(app.label || app.pkg).slice(0, 60) }].sort((a, b) => a.label.localeCompare(b.label)) }); })),
  /** Like a site, a gated app can be taken off the list only while it is unlocked (or during a break). */
  remove: (pkg: string) => (appChain = appChain.then(async () => {
    const L = shim.data(), rb = buildRulebook({ ...C.emptyGateData(), ...(L.gateData as C.GateData) }, phoneApps(), L.notifyPlan as NotifyPlan, Date.now()), a = phoneApps().find(x => x.pkg === pkg);
    if (a && blockedApp(rb, pkg, Date.now())) throw new Error(`${a.label} is gated right now. Unlock it first (take a quiz from its gate, or wait for a break), then remove it, just as with sites.`);
    await shim.chrome.storage.local.set({ phoneApps: phoneApps().filter(x => x.pkg !== pkg) });
  })),
  installed: () => FocusBlock.listApps().then(r => r.apps).catch(() => [] as PhoneApp[]),
  status: () => FocusBlock.status().catch(() => ({ enabled: false, running: false, unavailable: true })),
  openAccessibility: () => FocusBlock.openAccessibility().catch(() => {}), openAppInfo: () => FocusBlock.openAppInfo().catch(() => {}),
};
w.focusNotify = {
  prefs: (): NotifyPrefs => readNotifyPrefs(shim.data().phoneNotify),
  // one change after another, each on top of the last, so quick taps never undo each other
  set: (p: Partial<NotifyPrefs>) => (prefChain = prefChain.then(() => shim.chrome.storage.local.set({ phoneNotify: { ...readNotifyPrefs(shim.data().phoneNotify), ...p } }))),
  status: () => FocusNotify.status().catch(() => ({ granted: false, exact: false, unavailable: true })),
  request: () => FocusNotify.request().catch(() => ({ granted: false, exact: false, unavailable: true })),
  today: () => C.dayKey(Date.now(), tz),
};
/** Practice from the computer, read-only on the phone (web/practice.js). */
w.focusPractice = {
  view() {
    const now = Date.now(), b = C.normalizeBook((shim.data().gateData as C.GateData | undefined)?.practiceBook, now);
    const skills = b.skills.filter(k => !k.deleted && !k.archived).map(k => ({ id: k.id, name: k.name, goal: k.weeklyGoal, nextGoal: k.nextGoal, done: C.doneInWeek(b, k.id, now, tz), streak: k.weeklyGoal ? C.goalStreak(b, k.id, now, tz) : 0,
      tasks: C.liveTasks(b, k.id).map(t => ({ title: t.title, doneAt: t.doneAt, lastRun: t.lastRun, checkable: C.isCheckable(t) })) }));
    const done = b.done.slice().sort((x, y) => y.at - x.at).slice(0, 10).map(d => ({ at: d.at, task: b.tasks.find(t => t.id === d.taskId)?.title ?? 'Removed task', skill: b.skills.find(k => k.id === d.skillId)?.name ?? '' }));
    return { skills, done };
  },
};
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
