/** Minimal in-memory stand-in for the chrome.* APIs the background worker uses. */
export function fake(local: Record<string, any> = {}) {
  const rules: any[] = [], alarms: Record<string, any> = {}, notes: any[] = [], tabUpdates: any[] = [], tabsCreated: any[] = [], sent: any[] = [], cleared: string[] = [], L: any = { alarm: [], nav: [], msg: [], btn: [], act: [], upd: [], foc: [], storage: [] }, tabState = { url: '', focused: true };
  let port: any = null, failConnect = false;
  const chrome: any = {
    runtime: { id: 'abc', lastError: undefined, getURL: (p: string) => `chrome-extension://abc/${p}`, onStartup: { addListener: (f: any) => { (L.startup ??= []).push(f); } }, onInstalled: { addListener() {} }, onMessage: { addListener: (f: any) => L.msg.push(f) },
      sendMessage: (m: any) => new Promise(res => L.msg.forEach((f: any) => f(m, {}, res))),
      connectNative: () => { if (failConnect) throw new Error('Specified native messaging host not found.'); port = { h: null as any, d: null as any, onMessage: { addListener: (f: any) => (port.h = f) }, onDisconnect: { addListener: (f: any) => (port.d = f) }, postMessage: (m: any) => sent.push(m) }; return port; } },
    storage: { local: { get: async (k: string) => (k in local ? { [k]: JSON.parse(JSON.stringify(local[k])) } : {}), set: async (o: any) => { Object.assign(local, JSON.parse(JSON.stringify(o))); }, remove: async (keys: string | string[]) => { for (const k of ([] as string[]).concat(keys)) delete local[k]; } }, onChanged: { addListener: (fn: any) => L.storage.push(fn) } },
    declarativeNetRequest: { getDynamicRules: async () => [...rules], updateDynamicRules: async ({ removeRuleIds = [], addRules = [] }: any) => { for (const id of removeRuleIds) rules.splice(rules.findIndex(r => r.id === id), 1); rules.push(...addRules); } },
    alarms: { create: (n: string, i: any) => { alarms[n] = i; }, clear: (n: string) => { delete alarms[n]; }, onAlarm: { addListener: (f: any) => L.alarm.push(f) } },
    notifications: { create: (a: any, b?: any) => notes.push(typeof a === 'string' ? { id: a, ...b } : a), clear: (id: string) => { cleared.push(id); }, onButtonClicked: { addListener: (fn: any) => L.btn.push(fn) } }, webNavigation: { onBeforeNavigate: { addListener: (f: any) => L.nav.push(f) } },
    tabs: { update: async (id: number, p: any) => { tabUpdates.push({ id, p }); }, create: async (o: any) => { tabsCreated.push(o); }, query: async () => (tabState.url ? [{ url: tabState.url }] : []), onActivated: { addListener: (fn: any) => L.act.push(fn) }, onUpdated: { addListener: (fn: any) => L.upd.push(fn) } },
    windows: { getLastFocused: async () => ({ id: 1, focused: tabState.focused }), onFocusChanged: { addListener: (fn: any) => L.foc.push(fn) } }, action: { onClicked: { addListener() {} } },
  };
  return { chrome, local, rules, alarms, notes, cleared, tabState, tabUpdates, tabsCreated, sent, L, getPort: () => port, failConnect: () => { failConnect = true; } };
}
