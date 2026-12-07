// Browser preview of the extension: the real background code runs inside each page, with a stand-in for the chrome.* APIs.
// Saved data lives in this browser's storage so the popup, the extension page and the block page share it.
// The desktop app is treated as not running, so this shows the extension working on its own.
import { startBackground } from '../packages/extension/src/background';
import { blockView } from '../packages/extension/src/viewmodel';
import { fake } from '../packages/extension/test/fakeChrome';
import { QUESTIONS, pastSessions } from './seed';

const KEY = 'focus-preview-ext';
let saved: Record<string, any> = {}; try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch {}
const first = !saved.gateData; if (first) saved.gateData = { sessions: pastSessions(Date.now()) };
const f = fake(saved); f.failConnect(); const c: any = f.chrome;
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(f.local)); } catch {} };
const { set, remove } = c.storage.local; c.storage.local.set = async (o: any) => { await set(o); persist(); }; c.storage.local.remove = async (k: any) => { await remove(k); persist(); };
const send = c.runtime.sendMessage; c.runtime.sendMessage = async (m: any) => { while (!f.L.msg.length) await new Promise(r => setTimeout(r, 20)); return send(m); };
const rel = (u: string) => u.replace(/^chrome-extension:\/\/[^/]+\//, '');
c.runtime.getURL = (p: string) => p;
c.tabs.create = async (o: any) => { location.href = rel(o.url); }; c.tabs.update = async (_id: number, p: any) => { if (p?.url) location.href = rel(p.url); };
c.windows.create = async (o: any) => { location.href = rel(o.url); };
// Browser notifications appear as a small note at the bottom of the page.
c.notifications.create = (a: any, b?: any) => { const o = typeof a === 'string' ? b : a; const n = document.createElement('div'); n.className = 'pv-toast'; n.setAttribute('role', 'status');
  n.innerHTML = '<strong></strong><span></span>'; n.querySelector('strong')!.textContent = o?.title ?? 'Focus'; n.querySelector('span')!.textContent = o?.message ?? ''; document.body.appendChild(n); setTimeout(() => n.remove(), 6000); };
(window as any).chrome = c;
(window as any).__ready = startBackground({ chrome: c, now: Date.now, browser: 'Chrome (preview)' }).then(async () => {
  if (first) { const api = (name: string, arg: any) => c.runtime.sendMessage({ type: 'api', name, arg });
    for (const d of ['youtube.com', 'reddit.com', 'instagram.com']) await api('addSite', { domain: d, includeSubdomains: true });
    await api('addQuestions', { inputs: QUESTIONS, label: 'OSPF notes (week 3)' });
    const st = await api('state', null); const ids = (st?.newAchievements ?? []).map((a: any) => a.id ?? a); if (ids.length) await api('achievementsSeen', ids); persist(); }
  return true;
});
/** "Visit" a site in the preview: opens the block page when the extension would block it. */
(window as any).__previewVisit = async (input: string): Promise<string> => {
  await (window as any).__ready; const host = input.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '');
  if (!host || !host.includes('.')) return 'Type a site such as youtube.com.';
  const r = await c.runtime.sendMessage({ type: 'get' }), v = blockView(r.gate, host, Date.now(), false);
  if (v.kind === 'blocked') { location.href = `blocked.html?site=${encodeURIComponent(host)}&url=${encodeURIComponent('https://' + host + '/')}`; return ''; }
  return v.kind === 'unlocked' ? `${host} is unlocked right now, so it would open normally.` : `${host} is not on your blocked list, so it would open normally.`;
};
(window as any).__previewReset = () => { try { localStorage.removeItem(KEY); } catch {} location.reload(); };
