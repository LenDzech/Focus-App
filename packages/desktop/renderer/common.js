window.fmt = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
/**
 * What a timer ring shows: the focus session (or the next session's length when idle), or a running or paused break between sessions.
 * Every timer surface uses this, so focus and break read the same everywhere. `frac` is the part of the ring still to go.
 */
window.ringView = s => { const onBreak = !s.focusActive && (s.breakRemainingMs > 0 || !!s.breakPaused);
  if (onBreak) { const ms = s.breakRemainingMs || 0, total = s.breakTotalMs || ms || 1; return { onBreak, ms, total, frac: Math.min(1, ms / total), label: s.breakPaused ? 'Break paused' : 'Break' }; }
  const total = s.focusActive ? s.timer.originalMs : s.settings.focusMs, ms = s.focusActive ? s.remainingMs : s.settings.focusMs; return { onBreak, ms, total, frac: s.focusActive ? ms / total : 1, label: 'Focus' }; };
window.statusText = s => s.breakPaused ? 'Break paused' : !s.focusActive && s.breakRemainingMs ? (s.breakAuto ? 'Auto break' : 'On a break') : !s.focusActive ? 'Idle' : s.timer.status === 'paused' ? 'Paused' : 'Focusing';
window.announcer = el => { let last = ''; return text => { if (text !== last) { el.textContent = text; last = text; } }; };
window.changed = (el, sig) => { if (el.__sig === sig) return false; el.__sig = sig; return true; };
// Sidebar icons (line icons, Bento Minimal set). Shared by the desktop app and the extension page.
window.TAB_ICONS = (() => { const I = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  return { today: I('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>'), focus: I('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), sites: I('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
    study: I('<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'), materials: I('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8"/>'),
    quiz: I('<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>'), challenges: I('<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>'), practice: I('<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>'),
    insights: I('<path d="M18 20V10M12 20V4M6 20v-6"/>'), settings: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>') }; })();
/** Builds a vertical tab list with icons. Returns select(id). Arrow keys (up/down, left/right), Home and End move between tabs. */
window.makeTabs = (el, tabs, onSelect) => {
  const ids = tabs.map(t => t[0]); let current = ids[0];
  tabs.forEach(([id, label]) => { const b = document.createElement('button'); b.role = 'tab'; b.id = 'tab-' + id; b.dataset.id = id; b.setAttribute('aria-controls', 'view-' + id);
    b.innerHTML = (TAB_ICONS[id] || '') + '<span class="lbl"></span><span class="count" hidden></span>'; b.querySelector('.lbl').textContent = label; el.append(b); });
  const select = id => { current = id; el.querySelectorAll('[role=tab]').forEach(b => { const on = b.dataset.id === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }); onSelect(id, tabs.find(t => t[0] === id)[1]); };
  el.addEventListener('click', e => { const b = e.target.closest('[role=tab]'); if (b) select(b.dataset.id); });
  el.addEventListener('keydown', e => { const i = ids.indexOf(current), d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const n = d ? ids[(i + d + ids.length) % ids.length] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : null; if (n) { e.preventDefault(); select(n); document.getElementById('tab-' + n).focus(); } });
  return select;
};
/** Shows a small number next to a sidebar tab (hidden when null). */
window.setTabCount = (id, n) => { const c = document.querySelector(`#tab-${id} .count`); if (!c) return; c.hidden = n === null || n === undefined; c.textContent = n ?? ''; c.setAttribute('aria-label', n == null ? '' : `(${n})`); };
/** Every Focus window follows Settings > Appearance from the app's state. */
window.followAppearance = s => { if (s && s.settings && window.applyAppearance) applyAppearance({ style: s.settings.style, palette: s.settings.palette, theme: s.settings.theme, breakRing: s.settings.breakRing, finish: s.settings.finish }); };

// ---- Encouragement: brief, varied, shown once per moment and on one screen only ----
(() => {
  const KEY = 'focus-cheers-shown', mem = new Set();
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const remember = ids => { const all = new Set(load()); ids.forEach(i => { all.add(i); mem.add(i); }); try { localStorage.setItem(KEY, JSON.stringify([...all].slice(-300))); } catch { /* kept in memory */ } };
  const seen = id => mem.has(id) || load().includes(id);
  const pick = (id, list) => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0; return list[Math.abs(h) % list.length]; };
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const M = {
    'focus-start': c => ({ title: pick(c.id, ['Good luck!', "You've got this.", 'Here we go.', 'Focus time.']), text: pick(c.id + 'x', ['One thing at a time.', 'Small steps add up.', 'Settle in. Your sites are gated.', 'Mind on the task, phone face down.']) }),
    'focus-done': c => ({ title: pick(c.id, ['Good job!', 'Nicely done!', 'Session complete!', 'Well done!']), text: c.inRow >= 3 ? `${c.inRow} sessions in a row today. Keep it up.` : pick(c.id + 'x', [`${c.minutes} focused minutes.`, `${c.minutes} minutes of real progress.`, `${c.minutes} minutes done. Take a breath.`]) }),
    'focus-pair': c => ({ title: 'Congratulations!', text: pick(c.id, ['Two sessions in a row today. Great rhythm.', "Two in a row today. You're building momentum."]), effect: 'small' }),
    'break-start': c => ({ title: pick(c.id, ['Enjoy your break.', 'Break time.']), text: pick(c.id + 'x', ['Stretch, sip some water, rest your eyes.', 'Look at something far away for a minute.', 'Stand up and move a little.']) }),
  };
  /** Message for a recorded moment from the app's state (see core recentCheers). */
  window.cheerFor = c => ({ id: c.id, ...(M[c.kind] ? M[c.kind](c) : { title: 'Good job!', text: '' }) });
  window.cheerSeen = seen; window.cheerRemember = ids => remember([].concat(ids));
  /** Quiz finished (any score). A visual celebration only for a perfect score. */
  window.quizCheer = r => { const sc = `${r.correct}/${r.total}`, V = {
    perfect: { title: 'Congratulations!', text: `Perfect score: ${sc}.`, effect: 'small' }, pass: { title: 'Good job!', text: `Quiz passed with ${sc}.` },
    retry: { title: 'Quiz complete.', text: `${sc}. So close: a retry with new questions is ready.` }, 'hard-retry': { title: 'Quiz complete.', text: `${sc}. One more try with new questions.` },
    cooldown: { title: 'Quiz complete.', text: `${sc}. Review the answers; quizzes return after the cooldown.` } };
    return { id: `quiz-${r.at}`, ...(V[r.verdict] || { title: 'Quiz complete.', text: `${sc}.` }) }; };

  let layer = null, toastBox = null, lastAt = 0, hideT = 0;
  const ensure = () => { if (!toastBox) { toastBox = document.createElement('div'); toastBox.className = 'cheers'; document.body.append(toastBox); }
    if (!layer) { layer = document.createElement('div'); layer.className = 'fx'; layer.setAttribute('aria-hidden', 'true'); document.body.append(layer); } };
  /** Brief burst: 'small' sparkles from a point, 'big' confetti plus fireworks. Nothing moves when reduced motion is on. */
  window.burst = (size, from) => { if (reduce() || !size || size === 'none') return; ensure(); const cols = ['#F27935', '#F6DF4B', '#1E9E7A', '#6366F1', '#E55353', '#38BDF8'];
    const r = from ? from.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight * .6, width: 0, height: 0 }, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const spark = (x, y, n, dist) => { for (let i = 0; i < n; i++) { const p = document.createElement('i'), a = (i / n) * Math.PI * 2 + Math.random() * .4, d = dist * (.6 + Math.random() * .5);
      p.className = 'spark'; p.style.left = `${x}px`; p.style.top = `${y}px`; p.style.background = cols[i % cols.length]; p.style.setProperty('--dx', `${Math.cos(a) * d}px`); p.style.setProperty('--dy', `${Math.sin(a) * d}px`); layer.append(p); } };
    if (size === 'big') { for (let i = 0; i < 64; i++) { const p = document.createElement('i'); p.className = 'conf'; p.style.left = `${Math.random() * 100}%`; p.style.background = cols[i % cols.length]; p.style.animationDelay = `${(Math.random() * .5).toFixed(2)}s`; p.style.setProperty('--rot', `${Math.round(Math.random() * 720)}deg`); layer.append(p); }
      [[.25, .25], [.72, .2], [.5, .38]].forEach(([fx, fy], k) => setTimeout(() => spark(innerWidth * fx, innerHeight * fy, 18, 90), k * 260)); }
    else spark(cx, cy, 14, 56);
    setTimeout(() => { if (layer) layer.replaceChildren(); }, 2600); };
  /** Shows one short message (once per id). It never takes focus, hides by itself, and pauses while hovered or focused. */
  window.cheer = ({ id, title, text = '', effect = 'none', minGapMs = 12000, host = null, onShow = null }) => {
    if (!id || seen(id)) return false; remember([id]);
    if (effect === 'none' && Date.now() - lastAt < minGapMs) return false; // keeps messages rare; celebrations are never dropped
    lastAt = Date.now(); if (onShow) { onShow({ title, text, effect }); if (effect !== 'none') burst(effect, host); return true; }
    ensure(); const t = document.createElement('div'), still = reduce() && effect !== 'none';
    t.className = 'cheer' + (effect !== 'none' ? ' cel' : '') + (still ? ' still' : ''); t.setAttribute('role', 'status');
    t.innerHTML = '<span class="cheer-ico" aria-hidden="true"></span><div class="cheer-txt"><strong></strong><span></span></div><button class="cheer-x" type="button" aria-label="Dismiss message">&times;</button>';
    t.querySelector('.cheer-ico').textContent = effect !== 'none' ? '\u{1F389}' : '✨'; t.querySelector('strong').textContent = title; t.querySelector('.cheer-txt span').textContent = text;
    toastBox.replaceChildren(t); const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 220); };
    t.querySelector('.cheer-x').onclick = close; let left = effect === 'none' ? 5000 : 6500, hold = false;
    t.addEventListener('mouseenter', () => { hold = true; }); t.addEventListener('mouseleave', () => { hold = false; }); t.addEventListener('focusin', () => { hold = true; }); t.addEventListener('focusout', () => { hold = false; });
    clearInterval(hideT); hideT = setInterval(() => { if (!hold) left -= 250; if (left <= 0) { clearInterval(hideT); close(); } }, 250);
    if (effect !== 'none') burst(effect, t); return true; };
  /** Shows the newest moment not seen yet from the app state; older unseen ones are skipped so nothing piles up. */
  window.showMoment = (cheers, opts = {}) => { const fresh = (cheers || []).filter(c => !seen(c.id)); if (!fresh.length) return; const c = fresh[0]; remember(fresh.slice(1).map(x => x.id)); cheer({ ...cheerFor(c), ...opts }); };
})();
// Focus length under the timer: 25 min, 45 min or Custom (25–180, the same rule as the Focus settings field). Shared by the desktop Today card and the extension popup.
// `save(ms)` returns the action result; render(focusMs) keeps the choice in step with the saved setting, which also governs the floating widgets.
window.durationPicker = function (save) {
  const g = id => document.getElementById(id), radios = [...document.querySelectorAll('input[name="durPick"]')], box = g('durCustom'), inp = g('durMin'), err = g('durErr');
  let editing = false, saving = false, last = 0;
  const apply = async ms => { err.textContent = ''; saving = true; try { const r = await save(ms); if (r && r.ok === false) { err.textContent = r.error || 'Could not save the focus length.'; return false; } return true; } catch (e) { err.textContent = String(e && e.message || e); return false; } finally { saving = false; } };
  const show = preset => { radios.forEach(r => { r.checked = r.value === preset; }); box.hidden = preset !== 'custom'; };
  radios.forEach(r => r.addEventListener('change', async () => { if (!r.checked) return;
    if (r.value === 'custom') { editing = true; box.hidden = false; inp.value = String(Math.round(last / 60000) || 30); inp.focus(); inp.select(); return; }
    editing = false; box.hidden = true; if (!(await apply(+r.value * 60000))) render(last, true); }));
  const commit = async () => { const v = Number(inp.value); if (inp.value.trim() === '' || !Number.isInteger(v)) { err.textContent = 'Enter whole minutes from 25 to 180.'; inp.focus(); return; }
    if (await apply(v * 60000)) editing = false; else inp.focus(); };
  g('durSet').addEventListener('click', commit); inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') { editing = false; err.textContent = ''; render(last, true); } });
  inp.addEventListener('input', () => { err.textContent = ''; });
  function render(focusMs, force) { last = focusMs; if (!force && (editing || saving || box.contains(document.activeElement))) return; const m = Math.round(focusMs / 60000);
    const preset = m === 25 ? '25' : m === 45 ? '45' : 'custom'; show(preset); if (preset === 'custom' || document.activeElement !== inp) inp.value = String(m); g('durNote').textContent = preset === 'custom' ? `${m}-minute sessions` : ''; }
  return render;
};

/** Settings: General stays open; the other sections (folding <details class="setsec"> in #setList) start closed and at most one is open at a time.
    Exported for tests as window.setupSettingsFold(list); runs by itself on pages that have #setList. */
window.setupSettingsFold = list => {
  if (!list || list.dataset.fold) return; list.dataset.fold = '1';
  const secs = () => [...list.querySelectorAll(':scope > details.setsec')];
  secs().forEach(d => { d.open = false; });
  list.addEventListener('toggle', e => { const d = e.target; if (!(d instanceof HTMLDetailsElement) || d.parentElement !== list || !d.open) return; secs().forEach(o => { if (o !== d && o.open) o.open = false; }); }, true);
};
if (typeof document.getElementById === 'function' && document.getElementById('setList')) window.setupSettingsFold(document.getElementById('setList'));
