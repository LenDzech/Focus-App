import type { BlockView } from './viewmodel';
const $ = (id: string) => document.getElementById(id)!;
export const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
/** A short, varied, positive line while a Focus session is running (it changes every ten minutes, not on every visit). */
export const ENCOURAGE = ["You're in a Focus session. Stay with it.", "Deep work in progress. You've got this.", 'Every focused minute counts. Keep going.', 'Nice catch. Back to what matters.'];
export const encouragement = (now: number) => ENCOURAGE[Math.floor(now / 600_000) % ENCOURAGE.length];
const REASON = { site: 'This site is unlocked', all: 'All selected sites are unlocked', break: 'Break in progress: blocks are paused', emergency: 'Emergency bypass is active' } as const;
// A way to unlock: an icon, what it is, one line on how it works, and its button (if it has one).
const ICON: Record<string, [string, string]> = { quiz: ['indigo', '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>'], study: ['yellow', '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/>'], challenge: ['teal', '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>'], break: ['slate', '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>'], app: ['slate', '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'] };
const ROUTE_SUB: Record<string, string> = { quiz: 'Answer questions from your own material.', study: 'Quizzes need usable questions first.', challenge: 'Checked coding or lab work, in the Focus desktop app.' };
function routeRow(id: string, label: string, sub: string | undefined, btn?: HTMLElement) {
  const li = document.createElement('li'), ico = document.createElement('span'), t = document.createElement('span'), [tone, path] = ICON[id] ?? ICON.app;
  ico.className = `badge ${tone}`; ico.setAttribute('aria-hidden', 'true'); ico.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  t.className = 'rtxt'; t.append(Object.assign(document.createElement('b'), { textContent: label })); if (sub) t.append(Object.assign(document.createElement('small'), { textContent: sub }));
  li.append(ico, t); if (btn) li.append(btn); return li;
}
export function renderBlocked(site: string, view: BlockView, now: number, origUrl: string, connected: boolean | undefined, onRoute: (id: string) => void = () => {}) {
  const chips = $('chips'); chips.replaceChildren(); const chip = (t: string, on = false) => { const c = document.createElement('span'); c.className = 'chip' + (on ? ' on' : ''); c.textContent = t; chips.append(c); };
  const enc0 = document.getElementById('encourage'); if (enc0) enc0.hidden = true;
  $('title').textContent = view.kind === 'unlocked' ? `${site} is unlocked` : `${site} is blocked`;
  $('unlocked').hidden = view.kind !== 'unlocked'; $('routes').replaceChildren();
  if (view.kind === 'blocked') {
    $('lead').textContent = 'Selected websites stay blocked whether or not Focus Mode is on. Unlock options are below.';
    chip(view.focusActive ? 'Focus Mode on: only a perfect quiz score unlocks' : 'Focus Mode off', view.focusActive);
    const enc = document.getElementById('encourage'); if (enc) { enc.hidden = !view.focusActive; enc.textContent = view.focusActive ? encouragement(now) : ''; }
    if (view.cooldownUntil) chip(`Cooldown: ${fmt(view.cooldownUntil - now)} left. Quizzes and challenges are paused.`, true);
    view.routes.forEach(r => { const b = document.createElement('button'); b.className = 'btn' + (r.enabled ? ' primary' : ''); b.textContent = r.note; b.disabled = !r.enabled; b.setAttribute('aria-disabled', String(!r.enabled)); b.onclick = () => onRoute(r.id); $('routes').append(routeRow(r.id, r.label, ROUTE_SUB[r.id], b)); });
    $('routes').append(routeRow('break', 'Wait for a break', view.focusActive ? 'Blocking pauses during the break after this Focus session.' : 'Blocking pauses while a Focus break runs.'));
  } else if (view.kind === 'unlocked') {
    $('lead').textContent = REASON[view.reason]; $('count').textContent = fmt(view.until - now); ($('go') as HTMLAnchorElement).href = origUrl; chip('Blocking resumes automatically when the timer ends');
  } else $('lead').textContent = view.kind === 'unknown' ? 'No saved rules yet. Open the Focus desktop app once so it can sync.' : 'This site is not on your blocked list anymore.';
  if (view.kind === 'blocked' && connected) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Open quiz in desktop app'; b.onclick = () => onRoute('quiz-app'); $('routes').append(routeRow('app', 'Prefer the desktop app?', 'Take the same quiz in the Focus desktop app.', b)); }
  $('foot').textContent = connected ? 'Synced with the Focus desktop app.' : 'Working on this browser only (desktop app not connected). Everything works here.';
}
