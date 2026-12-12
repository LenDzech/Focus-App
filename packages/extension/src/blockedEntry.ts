import { blockView } from './viewmodel'; import { renderBlocked } from './blocked'; import type { GateSnapshot } from '@focus/core';
const c = (globalThis as any).chrome, q = location.search, site = new URLSearchParams(q.split('&url=')[0]).get('site') ?? '', orig = (q.split('&url=')[1] ?? '') + location.hash || `https://${site}/`;
let gate: GateSnapshot | null = null, connected: boolean | undefined;
// Follow Settings > Appearance saved by the extension page (appearance.js applies it).
const follow = (a: unknown) => (globalThis as any).applyAppearance?.(a || {});
c.storage.local.get('appearance').then((r: any) => follow(r.appearance)).catch(() => {});
c.storage.onChanged.addListener((ch: any, area: string) => { if (area === 'local' && ch.appearance) follow(ch.appearance.newValue); });
const back = () => (orig.startsWith('http') ? orig : `https://${site}/`);
const route = async (id: string) => {
  if (id === 'challenge') { const r = await c.runtime.sendMessage({ type: 'open', view: 'challenge', site }); document.getElementById('msg')!.textContent = r?.ok ? 'Opened in the Focus desktop app. Finish the challenges there; this page updates by itself.' : 'The Focus desktop app is not running. Open it, then try again.'; return; }
  if (id === 'quiz-app') { const r = await c.runtime.sendMessage({ type: 'open', view: 'quiz', site }); document.getElementById('msg')!.textContent = r?.ok ? 'Opened in the Focus desktop app.' : 'The Focus desktop app is not running. Use the quiz here instead.'; return; }
  location.href = `${c.runtime.getURL('app.html')}?site=${encodeURIComponent(site)}&url=${encodeURIComponent(back())}#${id === 'study' ? 'study' : 'quiz'}`;
};
const why = new URLSearchParams(q.split('&url=')[0]).get('why');
const draw = () => { const now = Date.now(), v = blockView(gate, site, now, connected === true); renderBlocked(site, v, now, back(), connected, route);
  // left an allowed YouTube playlist: say so, so it is clear why this page is blocked while the playlist opens
  if (why === 'playlist' && v.kind === 'blocked') document.getElementById('lead')!.textContent = 'Only your allowed playlists are open on YouTube, and this page is outside them. Go back to your playlist, or use the unlock options below.'; };
async function load() { const r = await c.runtime.sendMessage({ type: 'get' }); gate = r.gate; connected = r.status?.connected; draw(); }
c.runtime.sendMessage({ type: 'blocked-view', site }); load();
c.storage.onChanged.addListener(load); setInterval(draw, 1000);
