import { type GateData, type GateSnapshot, type SiteRule, type SyncState, GateCore, FocusCore, routeAction, NATIVE_HOST_NAME, DEFAULTS, FRESH_MATERIAL_MS, canon, emptyGateData, siteUnlockMsOf, findRule, isBlocked, planSync, tryNotify, type NotifyLog, ytVerdict, nextYtActivation, YT_HOST, isYoutubeHost } from '@focus/core';
import { type PipEvent, type PipTabs, type PipTimer, adoptTab, carryVisibility, phaseIdOf, pipPhase, pipReduce, pipTabEvent, pipTimerOf, pipVisible, readPrefs, readTabs, startCompact } from './pip';
/** `extraRules`: more gate entries than the synced site list (the phone passes its blocked apps as "app:<package>" rules). */
export interface Deps { chrome: any; now: () => number; browser?: string; tz?: string; extraRules?: () => (SiteRule & { label?: string })[] }

/**
 * The extension is a complete replica: it can run quizzes and unlocks on its own (the emergency bypass lives only in the desktop app's
 * Settings, though one started there is honoured here), and merges with the
 * desktop app when that is connected. MV3 workers die at any time, so everything durable lives in chrome.storage and DNR rules.
 */
export async function startBackground({ chrome, now, browser = 'Chromium browser', tz, extraRules }: Deps) {
  const origin = `chrome-extension://${chrome.runtime.id}`;
  const get = async (k: string) => (await chrome.storage.local.get(k))?.[k];
  const saved = (await get('gateData')) ?? {}, data: GateData = { ...emptyGateData(), ...saved };
  if (Array.isArray(data.deletedQ)) data.deletedQ = {};
  let port: any = null, status: { connected: boolean; reason?: string } = (await get('status')) ?? { connected: false };
  let chain: Promise<void> = Promise.resolve(), merging = false, promptShown: number | null = (await get('promptNotified')) ?? null;

  // In-page countdown (pip.ts / pipContent.ts): its preferences and a copy of the timer that content scripts read from storage.
  let pip = readPrefs(await get('pip')), pipTabs: PipTabs = readTabs(await get('pipTabs')), pipTimerSig = '';
  let lastPipTimer: PipTimer | null = (await get('pipTimer')) ? pipTimerOf(await get('pipTimer')) : null; // the last published copy survives a worker restart
  const pipTimerNow = () => pipTimerOf(data.timer, data.focusSettings.rewindMs, data.activeBreak);
  const publishTimer = () => { const t = pipTimerNow(), sig = JSON.stringify(t);
    if (lastPipTimer) { const c = carryVisibility(pip, lastPipTimer, t); if (c !== pip) { pip = c; chrome.storage.local.set({ pip }); } }
    if (phaseIdOf(t) !== null) lastPipTimer = t; // session -> (break offer) -> its break -> the auto session: the gap while a break is offered is skipped
    if (sig !== pipTimerSig) { pipTimerSig = sig; chrome.storage.local.set({ pipTimer: t }); } };
  const pipEvent = (e: PipEvent) => { pip = pipReduce(pip, e); if (e.type === 'started-here') { pipTabs = startCompact(pipTabs); chrome.storage.local.set({ pip, pipTabs }); } else chrome.storage.local.set({ pip }); };
  const pipLayoutEvent = (tabId: number | null, e: Extract<PipEvent, { type: 'mode' | 'pos' | 'size' }>) => { const r = pipTabEvent(pip, pipTabs, tabId, e); pip = r.prefs; pipTabs = r.tabs; chrome.storage.local.set({ pip, pipTabs }); };
  const forgetTab = (tabId: number) => { if (pipTabs[String(tabId)]) { const { [String(tabId)]: _gone, ...rest } = pipTabs; pipTabs = rest; chrome.storage.local.set({ pipTabs }); } };
  // Sounds (offscreen document): lead-in beats and the new phase's cue at automatic transitions, and a cue at a manual start. When the desktop
  // app is connected it plays them instead, so they are never heard twice. The offscreen page closes itself after 30 s of silence, so it is
  // opened shortly before an automatic transition (alarm 'sound') and when a phase starts.
  let lastPhaseId: string | null = (await chrome.storage.session?.get('soundPhase').catch(() => ({})))?.soundPhase ?? null;
  async function soundTick() {
    try {
      const v = focusCore.view(), ph = v.phase, n = v.nextAuto, prev = lastPhaseId; if (ph.id !== lastPhaseId) { lastPhaseId = ph.id; chrome.storage.session?.set({ soundPhase: ph.id }).catch(() => {}); }
      if (n) chrome.alarms.create('auto', { when: n.at }); else chrome.alarms.clear('auto'); // the transition itself (gate and next phase) happens on time
      if (!chrome.offscreen || status.connected || !v.sound.on) return;
      const soon = !!n && n.at - now() <= 30_000, started = prev !== null && prev !== ph.id && ph.kind !== 'idle';
      if (n && !soon) chrome.alarms.create('sound', { when: Math.max(now() + 30_000, n.at - 25_000) });
      if (!soon && !started) return;
      if (!(await chrome.offscreen.hasDocument?.())) await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK'], justification: 'Gentle timer cues for Focus sessions and breaks' });
      chrome.runtime.sendMessage({ target: 'focus-sound', state: { phase: ph, nextAuto: n, sound: v.sound }, prevPhaseId: prev }).catch(() => {});
    } catch { /* sounds are optional */ }
  }
  /** Settings > Sounds > Test: the countdown and a cue through the offscreen sound page, the same way transitions play. */
  async function soundTest() {
    if (!chrome.offscreen) return { ok: false, error: 'No sound page here' };
    if (!(await chrome.offscreen.hasDocument?.())) await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK'], justification: 'Gentle timer cues for Focus sessions and breaks' });
    await new Promise(r => setTimeout(r, 150)); chrome.runtime.sendMessage({ target: 'focus-sound', test: focusCore.view().sound }).catch(() => {}); return { ok: true };
  }
  const commit = () => { chrome.storage.local.set({ gateData: data }); publishTimer(); applySoon(); promptNotice(); soundTick(); if (!merging) pushSync(); };
  /** One notification per due-schedule prompt, with Start / Skip buttons; cleared when answered anywhere (app, popup, here). */
  function promptNotice() {
    const p = data.schedulePrompt;
    if (p && promptShown !== p.expiresAt) { promptShown = p.expiresAt; chrome.storage.local.set({ promptNotified: promptShown });
      chrome.notifications.create('sched', { type: 'basic', iconUrl: 'icon128.png', title: 'Scheduled Focus session', message: `Start your ${Math.round(p.durationMs / 60000)}-minute session? Nothing starts until you confirm.`, buttons: [{ title: 'Start now' }, { title: 'Skip today' }], requireInteraction: true }); }
    else if (!p && promptShown !== null) { promptShown = null; chrome.storage.local.set({ promptNotified: null }); chrome.notifications.clear('sched'); }
  }
  let focusCore: FocusCore;
  const core: GateCore = new GateCore(data, { now, focus: () => focusCore.active, commit, extraSites: () => (extraRules?.() ?? []).map(r => r.domain) });
  focusCore = new FocusCore(data, { now, commit, tz });
  /** Settles the Focus timer, breaks, schedules, lapsed quiz questions and expired unlocks. Persists when something changed. */
  const tickAll = () => { const a = focusCore.tick(), b = core.tick(); if (a || b) chrome.storage.local.set({ gateData: data }); publishTimer(); promptNotice(); soundTick(); return a || b; };
  function effectiveGate(): GateSnapshot {
    const t = now(), q = core.quizGate();
    return { ytActive: core.ytActiveIds(), ytNextAt: nextYtActivation(data.ytPlaylists, t), rules: extraRules ? [...data.sites, ...extraRules()] : data.sites, unlocks: data.unlocks, brk: data.activeBreak.until !== null && data.activeBreak.until > t ? data.activeBreak : { until: null }, emergency: data.emergency, focusActive: focusCore.active, at: t, quiz: q };
  }
  async function apply() {
    const plan = planSync(effectiveGate(), now(), origin), old = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map((r: any) => r.id), addRules: plan.rules });
    if (plan.nextAt) chrome.alarms.create('resync', { when: plan.nextAt }); else chrome.alarms.clear('resync');
  }
  function applySoon() { chain = chain.then(apply).catch(() => {}); return chain; }
  const setStatus = (s: typeof status) => { status = s; chrome.storage.local.set({ status: s }); };
  function pushSync() { if (port) try { port.postMessage({ type: 'sync', state: core.toSync() }); } catch {} }

  // Website practice tools: tell the app ONLY that the front tab is one of the sites it asked about, and only while a practice session runs.
  let practiceHosts: string[] = [], lastTab: { m: string | null; at: number } = { m: null, at: 0 };
  async function reportTab(force = false) {
    if (!port) return;
    if (!practiceHosts.length) { if (lastTab.m !== null) { lastTab = { m: null, at: now() }; port.postMessage({ type: 'tabMatch', match: null }); } return; }
    let m: string | null = null;
    try { const w = await chrome.windows?.getLastFocused?.(); if (w?.focused) { const [t] = (await chrome.tabs.query({ active: true, windowId: w.id })) ?? []; if (t?.url) { const h = new URL(t.url).hostname.toLowerCase(); if (practiceHosts.some(x => h === x || h.endsWith('.' + x))) m = h; } } } catch { /* no tab info: report no match */ }
    if (force || m !== lastTab.m || now() - lastTab.at > 30_000) { lastTab = { m, at: now() }; port.postMessage({ type: 'tabMatch', match: m }); }
  }
  chrome.tabs.onActivated?.addListener(() => reportTab()); chrome.tabs.onUpdated?.addListener((_id: number, info: any) => (info?.url ? reportTab() : undefined)); chrome.windows?.onFocusChanged?.addListener(() => reportTab());
  function connect() {
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      port.onMessage.addListener(async (m: any) => {
        if (m?.type === 'state') {
          setStatus({ connected: true }); practiceHosts = Array.isArray(m.practice?.hosts) ? m.practice.hosts.filter((x: unknown) => typeof x === 'string') : []; await reportTab(true);
          if (m.sync) { merging = true; try { core.applySync(m.sync as SyncState); } finally { merging = false; } if (canon(core.toSync()) !== canon(m.sync)) pushSync(); } // only answer when we hold something the app lacks
          await applySoon();
        } else if (m?.type === 'app-offline') setStatus({ connected: false, reason: 'The desktop app is not running. Working on this browser only.' });
      });
      port.onDisconnect.addListener(() => { port = null; setStatus({ connected: false, reason: chrome.runtime.lastError?.message ?? 'Disconnected from the desktop app. Working on this browser only.' }); chrome.alarms.create('reconnect', { delayInMinutes: 0.5 }); });
      port.postMessage({ type: 'hello', browser }); pushSync();
    } catch (e: any) { port = null; setStatus({ connected: false, reason: `Desktop app link unavailable (${e.message}). Working on this browser only.` }); chrome.alarms.create('reconnect', { delayInMinutes: 0.5 }); }
  }

  /** Backstop: if a deadline passed before the resync alarm ran, re-check at navigation time and redirect ourselves. */
  chrome.webNavigation.onBeforeNavigate.addListener(async (d: any) => {
    if (d.frameId !== 0) return;
    let host = ''; try { host = new URL(d.url).hostname; } catch { return; }
    const g = effectiveGate(), rule = findRule(host, g.rules);
    if (rule && isBlocked(rule.domain, g, now())) { const v = ytMode() ? ytVerdict(d.url, ytMode()!) : null; if (v && v.kind !== 'block') { if (v.kind === 'check') ytCheckLater(d.tabId, d.url, v); return; }
      await applySoon(); chrome.tabs.update(d.tabId, { url: `${origin}/blocked.html?site=${rule.domain}${v ? '&why=playlist' : ''}&url=${d.url}` }); }
  });
  // ---- Allowed YouTube playlists: YouTube moves between videos without loading a new page, so every move inside the tab is checked here. ----
  /** The allowed playlists that apply right now, or null when YouTube is not blocked (not listed, unlocked, a break or a bypass). */
  function ytMode(): string[] | null { const g = effectiveGate(), rule = findRule(YT_HOST, g.rules); return rule && isBlocked(rule.domain, g, now()) ? g.ytActive ?? [] : null; }
  const ytSeen = new Map<string, number>(); // "list|video" confirmed by the page, for 6 hours (this browser only)
  const seenKey = (l: string, v: string) => `${l}|${v}`, isSeen = (l: string, v: string) => (ytSeen.get(seenKey(l, v)) ?? 0) > now();
  const ytBlock = (tabId: number, url: string) => { chrome.tabs.update(tabId, { url: `${origin}/blocked.html?site=${YT_HOST}&why=playlist&url=${url}` }); };
  const ytPending = new Map<number, ReturnType<typeof setTimeout>>();
  /** A video inside an allowed playlist opens, and the page confirms it is really in that playlist; without an answer in 20 s it is blocked. */
  function ytCheckLater(tabId: number, url: string, v: { list?: string; video?: string }) {
    if (!v.list || !v.video || isSeen(v.list, v.video)) return; clearTimeout(ytPending.get(tabId));
    ytPending.set(tabId, setTimeout(async () => { ytPending.delete(tabId); const t = await chrome.tabs.get(tabId).catch(() => null), m = ytMode(); if (!t?.url || !m) return;
      const w = ytVerdict(t.url, m); if (w?.kind === 'check' && w.list === v.list && w.video === v.video && !isSeen(v.list!, v.video!)) ytBlock(tabId, t.url); }, 20_000));
  }
  function ytNavigated(tabId: number, url: string) {
    const m = ytMode(); if (!m) return; const v = ytVerdict(url, m); if (!v) return;
    if (v.kind === 'block') ytBlock(tabId, url); else if (v.kind === 'check') ytCheckLater(tabId, url, v);
  }
  chrome.webNavigation.onHistoryStateUpdated?.addListener((d: any) => { if (d.frameId === 0) ytNavigated(d.tabId, d.url); });
  chrome.tabs.onUpdated?.addListener((id: number, info: any) => { if (info?.url) ytNavigated(id, info.url); });
  /** Messages from the small YouTube helper (ytContent.ts): whether to hide recommendations, and what the page shows. Nothing else. */
  function ytMessage(m: any, tabId: number | null) {
    const mode = ytMode();
    if (m.op === 'state') return { on: !!mode, lists: mode ?? [] };
    if (!mode || tabId === null || typeof m.list !== 'string' || !mode.includes(m.list)) return { ok: true };
    if (typeof m.name === 'string' || Number.isInteger(m.count)) core.ytInfo(m.list, m.name, m.count);
    if (m.op === 'watch' && typeof m.video === 'string') {
      if (m.inList === true) { ytSeen.set(seenKey(m.list, m.video), now() + 6 * 3600_000); clearTimeout(ytPending.get(tabId)); ytPending.delete(tabId); if (ytSeen.size > 3000) ytSeen.clear(); }
      else if (m.inList === false && typeof m.url === 'string') ytBlock(tabId, m.url);
    }
    return { ok: true };
  }
  chrome.alarms.onAlarm.addListener((a: any) => { if (a.name === 'resync' || a.name === 'tick' || a.name === 'auto' || a.name === 'sound') { tickAll(); applySoon(); if (a.name === 'tick') reportTab(); } else if (a.name === 'reconnect' && !port) connect(); });
  chrome.notifications.onButtonClicked?.addListener((id: string, i: number) => { if (id !== 'sched') return; tickAll(); if (i === 0) { focusCore.confirmSchedule(); startedHere(); } else focusCore.dismissSchedule(); chrome.notifications.clear('sched'); });
  chrome.action?.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }));

  function uiSnapshot() {
    const q = core.quizView(), newest = data.bank.reduce((m, x) => Math.max(m, x.updatedAt ?? 0), 0);
    return { ...focusCore.view(), now: now(), sites: data.sites, ytPlaylists: core.ytView(), ...(extraRules ? { extraSites: extraRules().map(r => ({ domain: r.domain, label: r.label ?? r.domain })) } : {}), extensions: status.connected ? ['Focus desktop app'] : [], interceptionsToday: core.interceptionsToday(), settings: { ...data.quizSettings, siteUnlockMs: siteUnlockMsOf(data.quizSettings), ...data.focusSettings }, quiz: q,
      bankRev: `${core.bankRev}-${data.bank.length}-${newest}`, connection: status, pip: { visible: pipVisible(pip, pipTimerNow(), now()) } };
  }
  /** A session that the extension itself started opens the in-page countdown, in mini mode. */
  const startedHere = () => { if (focusCore.active && data.timer.startedAt !== null) pipEvent({ type: 'started-here', startedAt: data.timer.startedAt }); };
  /** Commands from the countdown inside web pages: only these few, nothing else the extension can do. */
  function pipCommand(m: any, tabId: number | null) {
    switch (m?.op) {
      case 'whoami': return { ok: true, tabId };
      case 'adopt': if (tabId !== null && !pipTabs[String(tabId)]) { pipTabs = adoptTab(pip, pipTabs, tabId); chrome.storage.local.set({ pipTabs }); } break;
      case 'pause': focusCore.pause(); break; case 'resume': focusCore.resume(); break; case 'rewind': focusCore.rewind(); break; case 'stop': focusCore.stop(); break; case 'endBreak': focusCore.endBreak(); break;
      case 'hide': pipEvent({ type: 'hide' }); break; case 'mode': pipLayoutEvent(tabId, { type: 'mode', mode: m.mode }); break;
      case 'pos': pipLayoutEvent(tabId, { type: 'pos', x: Number(m.x), y: Number(m.y) }); break; case 'size': pipLayoutEvent(tabId, { type: 'size', w: Number(m.w), h: Number(m.h) }); break;
      default: return { ok: false, error: 'Unknown command' };
    }
    return { ok: true };
  }
  async function handle(m: any, sender: any) {
    tickAll();
    // Messages from web pages come only from our content script (the countdown). They may control the timer and the overlay, nothing more.
    const fromPage = !!sender?.tab && !String(sender?.url ?? sender?.origin ?? '').startsWith(origin);
    if (m?.type === 'pip') return pipCommand(m, typeof sender?.tab?.id === 'number' ? sender.tab.id : null);
    if (m?.type === 'yt' && fromPage) { let h = ''; try { h = new URL(String(sender?.url ?? sender?.tab?.url ?? '')).hostname; } catch {} return isYoutubeHost(h) ? ytMessage(m, typeof sender?.tab?.id === 'number' ? sender.tab.id : null) : { ok: false, error: 'Not available from web pages' }; }
    if (fromPage) return { ok: false, error: 'Not available from web pages' };
    if (m?.type === 'get') return { gate: effectiveGate(), status, now: now() };
    if (m?.type === 'api') { if (m.name === 'state') return uiSnapshot(); if (m.name === 'soundTest') return soundTest();
      // The emergency bypass is reached only from the desktop app's Settings; a bypass started there still arrives here by sync.
      if (typeof m.name === 'string' && m.name.startsWith('emergency')) return { ok: false, error: 'The emergency bypass is only in the Focus desktop app, under Settings.' }; if (m.name === 'pipShow') { const ph = pipPhase(pipTimerNow(), now()); pipEvent({ type: 'show', startedAt: ph.id }); await injectActiveTab(); return { ok: ph.id !== null }; }
      const wasActive = focusCore.active, r = routeAction(core, focusCore, m.name, m.arg) ?? { ok: false, error: 'Unknown action' };
      if (r.ok && !wasActive && (m.name === 'start' || m.name === 'confirmSchedule')) startedHere(); if (m.name === 'deleteAllData' && r.ok) { await chrome.storage.local.remove(['notifyLog', 'promptNotified']); promptShown = null; } return r; }
    if (m?.type === 'open' && (m.view === 'quiz' || m.view === 'challenge')) { if (!port) return { ok: false }; port.postMessage({ type: 'open', view: m.view, site: m.site }); return { ok: true }; }
    if (m?.type === 'blocked-view' && typeof m.site === 'string') {
      const at = now(), log: NotifyLog = (await get('notifyLog')) ?? {}, r = tryNotify(log, sender?.tab?.id ?? -1, m.site, at);
      await chrome.storage.local.set({ notifyLog: Object.fromEntries(Object.entries(r.log).filter(([, t]) => at - t < DEFAULTS.notifyIntervalMs)) });
      if (r.allowed) chrome.notifications.create({ type: 'basic', iconUrl: 'icon128.png', title: 'Site blocked', message: `${m.site} is blocked. Open the tab for unlock options.` });
      core.recordInterception(m.site, at); return { notified: r.allowed };
    }
    return undefined;
  }
  chrome.runtime.onMessage.addListener((m: any, s: any, reply: any) => { handle(m, s).then(reply); return true; });
  /** Pages that were already open when the extension was installed or updated have no content script yet; add it there. */
  async function inject(tabs: any[]) { for (const t of tabs) if (t?.id !== undefined && /^(https?|file):/.test(t.url ?? '')) try { await chrome.scripting?.executeScript({ target: { tabId: t.id }, files: ['pip.js'] }); } catch { /* a page the browser does not let extensions draw on */ } }
  async function injectActiveTab() { try { await inject(await chrome.tabs.query({ active: true, lastFocusedWindow: true })); } catch {} }
  chrome.tabs?.onRemoved?.addListener((id: number) => forgetTab(id));
  chrome.runtime.onStartup.addListener(() => { applySoon(); connect(); pipTabs = {}; chrome.storage.local.set({ pipTabs }); }); // tab ids are new after a restart: every tab starts from the last-used layout chrome.runtime.onInstalled.addListener(async () => { applySoon(); connect(); try { await inject(await chrome.tabs.query({})); } catch {} });
  tickAll(); publishTimer(); // a session or quiz that ended while the browser was closed is settled and saved now
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  await applySoon(); connect();
  return { handle, core, focus: focusCore, data, effectiveGate, FRESH_MATERIAL_MS, pipPrefs: () => pip };
}
