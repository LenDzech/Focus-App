import type { BlockView } from './viewmodel';
const $ = (id: string) => document.getElementById(id)!;
export const fmt = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
/** A short, varied, positive line while a Focus session is running (it changes every ten minutes, not on every visit). */
export const ENCOURAGE = ["You're in a Focus session. Stay with it.", "Deep work in progress. You've got this.", 'Every focused minute counts. Keep going.', 'Nice catch. Back to what matters.'];
export const encouragement = (now: number) => ENCOURAGE[Math.floor(now / 600_000) % ENCOURAGE.length];
const REASON = { site: 'This site is unlocked', all: 'All selected sites are unlocked', break: 'Break in progress: blocks are paused', emergency: 'Emergency bypass is active' } as const;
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
    view.routes.forEach(r => { const li = document.createElement('li'), b = document.createElement('button'); li.append(Object.assign(document.createElement('span'), { textContent: r.label })); b.className = 'btn' + (r.enabled ? ' primary' : ''); b.textContent = r.note; b.disabled = !r.enabled; b.setAttribute('aria-disabled', String(!r.enabled)); b.onclick = () => onRoute(r.id); li.append(b); $('routes').append(li); });
  } else if (view.kind === 'unlocked') {
    $('lead').textContent = REASON[view.reason]; $('count').textContent = fmt(view.until - now); ($('go') as HTMLAnchorElement).href = origUrl; chip('Blocking resumes automatically when the timer ends');
  } else $('lead').textContent = view.kind === 'unknown' ? 'No saved rules yet. Open the Focus desktop app once so it can sync.' : 'This site is not on your blocked list anymore.';
  if (view.kind === 'blocked' && connected) { const li = document.createElement('li'), b = document.createElement('button'); li.append(Object.assign(document.createElement('span'), { textContent: 'Prefer the desktop app?' })); b.className = 'btn'; b.textContent = 'Open quiz in desktop app'; b.onclick = () => onRoute('quiz-app'); li.append(b); $('routes').append(li); }
  $('foot').textContent = connected ? 'Synced with the Focus desktop app.' : 'Working on this browser only (desktop app not connected). Everything works here.';
}
