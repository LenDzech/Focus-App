// In-page countdown. Runs as a content script on web pages (and is included in the extension's own pages). It draws a small overlay
// inside the page, in a closed shadow root so the page can neither restyle nor script it. It is not a window or a tab.
// All state comes from chrome.storage (written by the background worker); the buttons send a few allowed commands back to it.
import { type PipPrefs, type PipTabs, type PipTimer, prefsForTab, readTabs, PIP_EXPANDED_MAX, PIP_EXPANDED_MIN, PIP_MINI, defaultPipPrefs, fmtClock, pipPhase, pipPlace, pipTagline, pipTimerOf, pipVisible, readPrefs } from './pip';

(() => {
  const g = globalThis as any; if (g.__focusPip) return; g.__focusPip = true; // injected at most once per page
  const c = g.chrome; if (!c?.runtime?.id || !c.storage?.local) return;
  // `shared` = visibility and the last-used layout; `tabs` = each tab's own layout (side-by-side panes move independently); `prefs` = what this tab draws.
  let shared: PipPrefs = defaultPipPrefs(), tabs: PipTabs = {}, myTab: number | null = null, adopted = false, prefs: PipPrefs = defaultPipPrefs(), timer: PipTimer = pipTimerOf(null), look: { style?: string; palette?: string; theme?: string; breakRing?: string } = {};
  let host: HTMLElement | null = null, root: ShadowRoot | null = null, ticker: number | undefined, shownMode: string | null = null;
  const alive = () => { try { return !!c.runtime?.id; } catch { return false; } }; // false once the extension is updated or removed
  const send = (m: object) => { if (!alive()) { destroy(); return; } try { c.runtime.sendMessage({ type: 'pip', ...m }).catch(() => {}); } catch { destroy(); } };

  // ---- look: the app's own tokens (Calm/Bold, Default/Indigo Blue, light/dark/system from Settings › Appearance) ----
  const dark = () => (look.theme === 'dark' ? true : look.theme === 'light' ? false : matchMedia('(prefers-color-scheme: dark)').matches);
  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; } [hidden] { display: none !important; }
.pip { --surface:#FFFFFF; --surface-2:#F6F7FA; --edge:rgba(29,31,36,.12); --ink:#1D1F24; --ink2:#5F6472; --track:#E6E8EE; --accent:#22242A; --on-accent:#FFFFFF; --focus:#4F46E5;
  --g1:#8B8DF8; --g2:#F6DF4B; --g3:#F27935; --shadow:0 12px 32px rgba(29,31,36,.20), 0 2px 6px rgba(29,31,36,.10); --r:18px;
  font: 500 13px/1.4 "Focus Plus Jakarta Sans", "Plus Jakarta Sans", system-ui, "Segoe UI", Ubuntu, sans-serif; color: var(--ink); -webkit-font-smoothing: antialiased; user-select: none; }
.pip[data-mode="dark"] { --surface:#21242C; --surface-2:#2A2E38; --edge:rgba(255,255,255,.10); --ink:#F3F4F7; --ink2:#B3B8C5; --track:#363B48; --accent:#F3F4F7; --on-accent:#181A20; --focus:#A5B4FC; --shadow:0 12px 32px rgba(0,0,0,.55), 0 2px 6px rgba(0,0,0,.4); }
.pip[data-palette="indigo"] { --accent:#4338CA; --on-accent:#FFFFFF; --focus:#4F46E5; --g1:#38BDF8; --g2:#6366F1; --g3:#8B5CF6; }
.pip[data-palette="indigo"][data-mode="dark"] { --accent:#A5B4FC; --on-accent:#161A2E; --focus:#A5B4FC; --g1:#7DD3FC; --g2:#818CF8; --g3:#A78BFA; }
.pip[data-style="bold"] { --r:22px; }
.pip[data-style="bold"]:not([data-palette="indigo"]):not([data-palette="blush"]) { --accent:#F97316; --on-accent:#1D1F24; --track:#FBE3CF; --surface-2:#FFF5EC; --g1:#818CF8; --g2:#FACC15; --g3:#F97316; }
.pip[data-style="bold"]:not([data-palette="indigo"]):not([data-palette="blush"])[data-mode="dark"] { --surface:#262230; --surface-2:#2E2939; --accent:#FDBA74; --on-accent:#1D1F24; --track:#3A3346; }
.pip[data-style="bold"][data-palette="indigo"] { --accent:#4F46E5; --track:#DDE3FB; }
.pip[data-style="bold"][data-palette="indigo"][data-mode="dark"] { --surface:#1F2338; --surface-2:#262B44; --accent:#A5B4FC; --on-accent:#161A2E; --track:#323858; }
/* Soft Blush: blush and pastel pink in both styles; Deep Pink #F53DBE only as Bold highlights */
.pip[data-palette="blush"] { --accent:#F7C2D1; --on-accent:#4A1D33; --focus:#B8457A; --track:#F6E3EA; --g1:#F7C2D1; --g2:#EFA3BE; --g3:#D97AA0; }
.pip[data-palette="blush"][data-mode="dark"] { --accent:#F7C2D1; --on-accent:#3A1528; --focus:#F7C2D1; --track:#3E2E36; --g1:#FFE5EC; --g2:#F7C2D1; --g3:#E9A0B9; }
.pip[data-style="bold"][data-palette="blush"] { --surface-2:#FFF0F4; --track:#FBDCE6; --focus:#F53DBE; --g1:#F7C2D1; --g2:#F08DB7; --g3:#F53DBE; }
.pip[data-style="bold"][data-palette="blush"][data-mode="dark"] { --surface:#2A1F26; --surface-2:#33262E; --track:#46323D; --focus:#F53DBE; --g1:#FFE5EC; --g2:#F7C2D1; --g3:#F53DBE; }
/* break ring (Settings › Appearance): the app's green, or the soft green blend */
.pip { --b1:#1E9E7A; --b2:#1E9E7A; --b3:#1E9E7A; --bfg:#11715A; } .pip[data-mode="dark"] { --b1:#3FBF95; --b2:#3FBF95; --b3:#3FBF95; --bfg:#6FDDB8; }
.pip[data-break-ring="blend"] { --b1:#5CC6C0; --b2:#7FD9A8; --b3:#B5D86A; } .pip[data-break-ring="blend"][data-mode="dark"] { --b1:#6ED6D0; --b2:#8FE3B5; --b3:#C3E27E; }
.onbreak .g1 { stop-color: var(--b1); } .onbreak .g2 { stop-color: var(--b2); } .onbreak .g3 { stop-color: var(--b3); } .onbreak .label { color: var(--bfg); }
.box { background: var(--surface); border: 1px solid var(--edge); box-shadow: var(--shadow); cursor: grab; touch-action: none; }
.box.dragging { cursor: grabbing; }
.ring { flex: none; transform: rotate(-90deg); } .ring .t { stroke: var(--track); } .ring .b { stroke-linecap: round; transition: stroke-dashoffset .4s; }
.g1 { stop-color: var(--g1); } .g2 { stop-color: var(--g2); } .g3 { stop-color: var(--g3); }
.time { font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.label { font-size: 11px; font-weight: 700; letter-spacing: .12em; color: var(--ink2); }
.paused .time { color: var(--ink2); }
button { font: inherit; color: inherit; margin: 0; cursor: pointer; }
.icon { display: inline-grid; place-items: center; width: 32px; height: 32px; flex: none; border-radius: 10px; border: 1px solid transparent; background: transparent; color: var(--ink2); }
.icon:hover { background: var(--surface-2); color: var(--ink); border-color: var(--edge); }
.handle { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1; border-radius: 12px; }
:focus { outline: none; } :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
/* compact pill */
.mini { width: ${PIP_MINI.w}px; height: ${PIP_MINI.h}px; border-radius: 999px; display: flex; align-items: center; gap: 6px; padding: 0 8px 0 10px; }
.mini .time { font-size: 19px; } .mini .handle { height: 44px; padding-right: 4px; }
/* expanded panel (resizable from its bottom-right corner) */
.full { border-radius: var(--r); padding: 12px 12px 12px 14px; display: flex; flex-direction: column; gap: 8px; overflow: hidden; resize: both;
  min-width: ${PIP_EXPANDED_MIN.w}px; min-height: ${PIP_EXPANDED_MIN.h}px; max-width: min(${PIP_EXPANDED_MAX.w}px, calc(100vw - 8px)); max-height: min(${PIP_EXPANDED_MAX.h}px, calc(100vh - 8px)); }
.full .top { display: flex; align-items: center; gap: 4px; } .full .time { font-size: clamp(24px, 9cqw, 40px); } .full .handle { padding: 2px 2px 2px 0; }
.full { container-type: inline-size; }
.tag { margin: 0; flex: 1; min-height: 0; font-style: italic; font-size: 13px; line-height: 1.4; color: var(--ink2); overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.btns { display: flex; gap: 8px; align-items: center; }
.btn { min-height: 36px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--edge); background: var(--surface-2); color: var(--ink); font-weight: 700; display: inline-grid; place-items: center; }
.btn.primary { flex: 1; background: var(--accent); color: var(--on-accent); border-color: transparent; }
.btn.sq { width: 40px; padding: 0; flex: none; }
.btn:hover { filter: brightness(1.06); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .ring .b { transition: none; } }`;
  const I = {
    up: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>',
    down: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    rewind: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    stop: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg>',
  };
  const ring = (size: number, id: string) => `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" class="g1"/><stop offset="55%" class="g2"/><stop offset="100%" class="g3"/></linearGradient></defs><circle class="t" cx="20" cy="20" r="16" fill="none" stroke-width="5"/><circle class="b" cx="20" cy="20" r="16" fill="none" stroke="url(#${id})" stroke-width="5" stroke-dasharray="100.53" stroke-dashoffset="0"/></svg>`; // one gradient per ring: a gradient inside the hidden mode would not paint
  const MOVE = 'Drag to move, or use the arrow keys';
  const HTML = `<style>${CSS}</style><div class="pip" role="region" aria-label="Focus timer">
  <div class="box mini" id="mini">
    <div class="handle" id="mh" tabindex="0" role="group" aria-roledescription="movable timer" title="${MOVE}">${ring(34, 'pipGradM')}<span class="time" id="mt" role="timer" aria-live="off">25:00</span><span class="label" id="ml" aria-hidden="true">FOCUS</span></div>
    <button class="icon" id="expand" type="button" aria-label="Expand the timer" aria-expanded="false" title="Expand">${I.up}</button>
  </div>
  <div class="box full" id="full" hidden>
    <div class="top"><div class="handle" id="fh" tabindex="0" role="group" aria-roledescription="movable timer" title="${MOVE}">${ring(28, 'pipGradF')}<span class="time" id="ft" role="timer" aria-live="off">25:00</span><span class="label" id="fl" aria-hidden="true">FOCUS</span></div>
      <button class="icon" id="collapse" type="button" aria-label="Collapse to the compact timer" aria-expanded="true" title="Collapse">${I.down}</button>
      <button class="icon" id="close" type="button" aria-label="Hide the timer (it keeps running)" title="Hide (the timer keeps running)">${I.x}</button></div>
    <p class="tag" id="tag"></p>
    <div class="btns"><button class="btn primary" id="pause" type="button">Pause</button>
      <button class="btn sq" id="rewind" type="button">${I.rewind}</button><button class="btn sq" id="stop" type="button" aria-label="Stop Focus Mode" title="Stop Focus Mode">${I.stop}</button><button class="btn" id="endbrk" type="button" hidden>End break</button></div>
  </div><div class="sr" id="sr" aria-live="polite"></div></div>`;
  const $ = (id: string) => root!.getElementById(id) as HTMLElement;

  // ---- fonts: the app's typeface, added from the extension's own files (falls back to the system font if a page forbids it) ----
  let fontTried = false;
  const loadFont = () => { if (fontTried) return; fontTried = true; try {
    fetch(c.runtime.getURL('fonts/plus-jakarta-sans-latin-wght-normal.woff2')).then(r => r.arrayBuffer()).then(b => { const f = new (g.FontFace)('Focus Plus Jakarta Sans', b, { weight: '200 800' }); (document as any).fonts.add(f); return f.load(); }).catch(() => {});
  } catch { /* system font */ } };

  function build() {
    if (host) return; loadFont();
    host = document.createElement('focus-timer-overlay'); // Every property set one by one (an "all" shorthand would swallow the position set later), so page styles can't move or hide it.
    for (const [k, v] of Object.entries({ position: 'fixed', left: '0px', top: '0px', right: 'auto', bottom: 'auto', 'z-index': '2147483647', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible', width: 'auto', height: 'auto', 'max-width': 'none', 'max-height': 'none', display: 'block', transform: 'none', filter: 'none', opacity: '1', visibility: 'visible', 'pointer-events': 'auto', 'color-scheme': 'normal', inset: 'auto' }))
      if (k !== 'inset') host.style.setProperty(k, v, 'important');
    root = host.attachShadow({ mode: 'closed' }); root.innerHTML = HTML;
    if ((host as any).showPopover) host.setAttribute('popover', 'manual'); // the top layer keeps it above page dialogs and stacking contexts
    (document.body ?? document.documentElement).appendChild(host); raise();
    $('expand').onclick = () => setMode('expanded'); $('collapse').onclick = () => setMode('mini'); $('close').onclick = () => send({ op: 'hide' });
    $('pause').onclick = () => send({ op: pipPhase(timer, Date.now()).paused ? 'resume' : 'pause' }); $('endbrk').onclick = () => send({ op: 'endBreak' }); $('rewind').onclick = () => send({ op: 'rewind' }); $('stop').onclick = () => send({ op: 'stop' });
    for (const id of ['mini', 'full']) dragOn($(id)); for (const id of ['mh', 'fh']) keysOn($(id));
    new ResizeObserver(() => onResize()).observe($('full'));
  }
  function raise() { try { if (host && (host as any).showPopover) { if (host.matches(':popover-open')) (host as any).hidePopover(); (host as any).showPopover(); } } catch { /* plain fixed position */ } }
  function destroy() { clearInterval(ticker); ticker = undefined; host?.remove(); host = null; root = null; shownMode = null; }

  // ---- mode, place, size ----
  function setMode(mode: 'mini' | 'expanded') { prefs = { ...prefs, mode }; send({ op: 'mode', mode }); update(true); }
  let cur = { x: 0, y: 0 };
  function place() { if (!host) return; const p = pipPlace(prefs, innerWidth, innerHeight); cur = { x: p.x, y: p.y }; host.style.setProperty('left', p.x + 'px', 'important'); host.style.setProperty('top', p.y + 'px', 'important'); }
  let sizing = false, sizeTimer: number | undefined;
  function applySize() { const f = $('full'); sizing = true; f.style.width = prefs.size.w + 'px'; f.style.height = prefs.size.h + 'px'; requestAnimationFrame(() => { sizing = false; }); }
  function onResize() {
    if (!root || sizing || prefs.mode !== 'expanded' || $('full').hidden) return; const r = $('full').getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
    if (Math.abs(w - prefs.size.w) < 2 && Math.abs(h - prefs.size.h) < 2) return;
    prefs = { ...prefs, size: { w, h } }; clearTimeout(sizeTimer); sizeTimer = setTimeout(() => send({ op: 'size', w, h }), 300) as unknown as number;
  }
  function moveTo(x: number, y: number, save: boolean) { prefs = { ...prefs, pos: { x, y } }; place(); if (save) send({ op: 'pos', x: cur.x, y: cur.y }); }
  function dragOn(el: HTMLElement) {
    let d: { sx: number; sy: number; x: number; y: number; moved: boolean } | null = null;
    el.addEventListener('pointerdown', e => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; const r = el.getBoundingClientRect();
      if (el.id === 'full' && e.clientX > r.right - 18 && e.clientY > r.bottom - 18) return; // the resize corner
      d = { sx: e.clientX, sy: e.clientY, x: cur.x, y: cur.y, moved: false }; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); e.preventDefault(); });
    el.addEventListener('pointermove', e => { if (!d) return; const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return; d.moved = true; moveTo(d.x + dx, d.y + dy, false); });
    const end = () => { if (d?.moved) send({ op: 'pos', x: cur.x, y: cur.y }); d = null; el.classList.remove('dragging'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  function keysOn(el: HTMLElement) {
    el.addEventListener('keydown', e => { const step = e.shiftKey ? 64 : 16, k = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!k) return; e.preventDefault(); e.stopPropagation(); moveTo(cur.x + k[0], cur.y + k[1], true); });
  }

  // ---- drawing ----
  let lastSecond = -1;
  function draw(now: number) {
    if (!root) return; const ph = pipPhase(timer, now), brk = ph.kind === 'break', ms = ph.ms, total = ph.total, txt = fmtClock(ms), paused = ph.paused;
    const sec = Math.ceil(ms / 1000); if (sec === lastSecond && !paused) return; lastSecond = sec;
    $('mt').textContent = txt; $('ft').textContent = txt; root.querySelectorAll('.ring .b').forEach(b => b.setAttribute('stroke-dashoffset', String(100.53 * (1 - Math.min(1, ms / total)))));
    const what = brk ? 'Break timer' : 'Focus timer', mins = Math.ceil(ms / 60000), label = `${what}: ${paused ? 'paused, ' : ''}${mins} minute${mins === 1 ? '' : 's'} left`;
    $('mh').setAttribute('aria-label', `${label}. ${MOVE}.`); $('fh').setAttribute('aria-label', `${label}. ${MOVE}.`);
    $('mini').classList.toggle('paused', paused); $('full').classList.toggle('paused', paused); $('mini').classList.toggle('onbreak', brk); $('full').classList.toggle('onbreak', brk);
    $('ml').textContent = brk ? 'BREAK' : 'FOCUS'; $('fl').textContent = brk ? 'BREAK' : 'FOCUS';
    // during a break: Pause/Resume only for an automatic break (as in the app), and End break; Rewind and Stop belong to a session
    $('pause').hidden = brk && !timer.brk?.auto; $('rewind').hidden = brk; $('stop').hidden = brk; $('endbrk').hidden = !brk; $('endbrk').classList.toggle('primary', brk && !timer.brk?.auto);
    $('pause').textContent = paused ? 'Resume' : 'Pause'; $('tag').textContent = pipTagline(timer, now);
    const rw = Math.round(timer.rewindMs / 60000); $('rewind').setAttribute('aria-label', `Rewind: add back up to ${rw} minute${rw === 1 ? '' : 's'}`); $('rewind').title = `Rewind ${rw} min`;
  }
  function update(fromHere = false) {
    const now = Date.now();
    if (!pipVisible(prefs, timer, now)) { destroy(); return; }
    if (myTab !== null && !adopted && !tabs[String(myTab)]) { adopted = true; send({ op: 'adopt' }); } // this pane keeps its own layout from now on
    build(); const pip = root!.querySelector('.pip') as HTMLElement;
    pip.dataset.mode = dark() ? 'dark' : 'light'; pip.dataset.palette = look.palette === 'indigo' || look.palette === 'blush' ? look.palette : 'default'; pip.dataset.style = look.style === 'bold' ? 'bold' : 'calm'; pip.dataset.breakRing = look.breakRing === 'blend' ? 'blend' : 'accent';
    if (prefs.mode !== shownMode) { // switching modes only changes the overlay; the timer is never touched
      const hadFocus = !!root!.activeElement, first = shownMode === null; shownMode = prefs.mode;
      $('mini').hidden = prefs.mode !== 'mini'; $('full').hidden = prefs.mode === 'mini'; if (prefs.mode === 'expanded') applySize();
      if (!first && (hadFocus || fromHere)) (prefs.mode === 'mini' ? $('expand') : $('collapse')).focus(); // keyboard users stay on the control that toggles back
      if (!first) $('sr').textContent = prefs.mode === 'mini' ? 'Timer collapsed' : 'Timer expanded';
    } else if (prefs.mode === 'expanded' && !sizing) { const r = $('full').getBoundingClientRect(); if (Math.abs(r.width - prefs.size.w) > 2 || Math.abs(r.height - prefs.size.h) > 2) applySize(); }
    place(); lastSecond = -1; draw(now);
    if (ticker === undefined && document.visibilityState === 'visible') ticker = setInterval(() => { const t = Date.now(); if (!pipVisible(prefs, timer, t)) destroy(); else draw(t); }, 250) as unknown as number;
  }

  // ---- state from the extension ----
  const recompute = () => { prefs = prefsForTab(shared, tabs, myTab); };
  Promise.all([c.storage.local.get(['pip', 'pipTabs', 'pipTimer', 'appearance']), c.runtime.sendMessage({ type: 'pip', op: 'whoami' }).catch(() => null)]).then(([r, who]: any[]) => {
    shared = readPrefs(r.pip); tabs = readTabs(r.pipTabs); myTab = typeof who?.tabId === 'number' ? who.tabId : null; timer = pipTimerOf(r.pipTimer); look = r.appearance || {}; recompute(); update();
  }).catch(() => {});
  c.storage.onChanged.addListener((ch: any, area: string) => {
    if (area !== 'local' || !(ch.pip || ch.pipTabs || ch.pipTimer || ch.appearance)) return;
    if (ch.pip) shared = readPrefs(ch.pip.newValue); if (ch.pipTabs) tabs = readTabs(ch.pipTabs.newValue); if (ch.pipTimer) timer = pipTimerOf(ch.pipTimer.newValue); if (ch.appearance) look = ch.appearance.newValue || {};
    if (ch.pip || ch.pipTabs) recompute(); update();
  });
  addEventListener('resize', () => place());
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => update());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { clearInterval(ticker); ticker = undefined; } else update(); });
  document.addEventListener('fullscreenchange', () => setTimeout(raise, 50));
})();
