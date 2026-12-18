// Floating timer: a compact pill (ring, time, FOCUS, expand chevron) or an expanded panel (timer, tagline, controls).
// Switching modes only changes the window; the Focus timer is never paused or reset by it.
const $ = id => document.getElementById(id), api = window.focusApi, say = announcer($('sr'));
[['wstart', 'start'], ['wpause', 'pause'], ['wresume', 'resume'], ['wrewind', 'rewind'], ['wstop', 'stop']].forEach(([id, n]) => $(id).addEventListener('click', () => api.action(n)));
let mode = null, cheerUntil = 0, cheerText = null;
const setMode = m => api.action('widgetMode', m);
$('wexpand').addEventListener('click', () => setMode('expanded'));
$('wcollapse').addEventListener('click', () => setMode('mini'));
$('wclose').addEventListener('click', () => api.action('hideWidget'));
const mk = (label, fn, primary) => { const b = document.createElement('button'); b.className = 'btn' + (primary ? ' primary' : ''); b.textContent = label; b.onclick = fn; return b; };
function renderBreak(s) {
  const box = $('wbreak'), btns = $('wbbtns'), o = s.breakOffer, sp = s.schedulePrompt;
  const m = sp ? `p${sp.durationMs}` : s.breakPaused ? 'bp' : s.breakRemainingMs ? (s.breakAuto ? 'ba' : 'b') : o ? `o${o.kind}` : '';
  box.hidden = !m; if (!m) { btns.__sig = ''; return; }
  $('wbtext').textContent = sp ? `Start scheduled ${Math.round(sp.durationMs / 60000)}-min session?` : s.breakPaused ? `Break paused (${fmt(s.breakRemainingMs)} left)` : s.breakRemainingMs ? `${s.breakAuto ? 'Auto break' : 'Break'} ${fmt(s.breakRemainingMs)}` : o.kind === 'short' ? 'Take a 5-min break?' : 'Take a longer break?';
  if (!changed(btns, m)) return; btns.replaceChildren(); // rebuilt only when the choices change, so keyboard focus is kept
  if (sp) btns.append(mk('Start', () => api.action('confirmSchedule'), true), mk('Skip', () => api.action('dismissSchedule')));
  else if (s.breakAuto && (s.breakRemainingMs || s.breakPaused)) btns.append(s.breakPaused ? mk('Resume', () => api.action('resume'), true) : mk('Pause', () => api.action('pause')), mk('End break', () => api.action('endBreak')));
  else if (s.breakRemainingMs) btns.append(mk('End break', () => api.action('endBreak')));
  else { if (o.kind === 'short') btns.append(mk('Start', () => api.action('acceptBreak'), true)); else o.options.forEach((ms, i) => btns.append(mk(`${ms / 60000}m`, () => api.action('acceptBreak', ms), i === 0))); btns.append(mk('Skip', () => api.action('declineBreak'))); }
}
// Time of day for the expanded panel: a small picture and a greeting (morning 5-12, afternoon 12-17, evening 17-21, night 21-5).
const TOD = {
  morning: ['Good morning', '<svg width="58" height="40" viewBox="0 0 58 40"><defs><linearGradient id="todM" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDBA74"/><stop offset="1" stop-color="#FB923C"/></linearGradient></defs><path d="M13 30a16 16 0 0 1 32 0z" fill="url(#todM)"/><g stroke="#FDBA74" stroke-width="3" stroke-linecap="round"><path d="M29 4v5M11 12l3.5 3.5M47 12l-3.5 3.5M4 24h4M50 24h4"/></g><path d="M3 32h52" stroke="#A5B4FC" stroke-width="3" stroke-linecap="round"/><path d="M14 37h30" stroke="#C7D2FE" stroke-width="3" stroke-linecap="round"/></svg>'],
  afternoon: ['Good afternoon', '<svg width="48" height="48" viewBox="0 0 48 48"><defs><radialGradient id="todA" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#FDE68A"/><stop offset="1" stop-color="#F59E0B"/></radialGradient></defs><circle cx="24" cy="24" r="10" fill="url(#todA)"/><g stroke="#FBBF24" stroke-width="3" stroke-linecap="round"><path d="M24 4v5M24 39v5M4 24h5M39 24h5M9.9 9.9l3.5 3.5M34.6 34.6l3.5 3.5M38.1 9.9l-3.5 3.5M13.4 34.6l-3.5 3.5"/></g></svg>'],
  evening: ['Good evening', '<svg width="58" height="40" viewBox="0 0 58 40"><defs><linearGradient id="todE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F9A8D4"/><stop offset="1" stop-color="#F97316"/></linearGradient></defs><path d="M17 30a12 12 0 0 1 24 0z" fill="url(#todE)"/><path d="M3 32h52" stroke="#C084FC" stroke-width="3" stroke-linecap="round"/><path d="M12 37h34" stroke="#DDD6FE" stroke-width="3" stroke-linecap="round"/><g fill="#C4B5FD"><circle cx="9" cy="9" r="1.8"/><circle cx="48" cy="6" r="1.5"/></g></svg>'],
  night: ['Working late. Go easy.', '<svg width="48" height="48" viewBox="0 0 48 48"><defs><linearGradient id="todN" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A5B4FC"/><stop offset="1" stop-color="#6366F1"/></linearGradient></defs><path d="M30 6a17 17 0 1 0 12 26A14 14 0 0 1 30 6z" fill="url(#todN)"/><g fill="#FDE68A"><path d="M38 9l1.3 2.7L42 13l-2.7 1.3L38 17l-1.3-2.7L34 13l2.7-1.3z"/><circle cx="44" cy="22" r="1.6"/></g></svg>'],
};
const partOfDay = (h = new Date().getHours()) => h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night';
let todShown = '';
function renderTod() { const k = partOfDay(); if (k === todShown) return; todShown = k; $('wtod').innerHTML = TOD[k][1]; $('wsub').textContent = TOD[k][0]; }
const tagline = s => s.breakPaused ? 'Break paused. Sites are gated until you resume.' : s.breakRemainingMs ? 'Break time. Rest your eyes.' : !s.focusActive ? 'Ready when you are.' : s.timer.status === 'paused' ? 'Paused. Pick it up when ready.' : 'Stay with one thing.';
function render(s) {
  const m = s.settings.widgetMode === 'mini' ? 'mini' : 'expanded';
  if (m !== mode) { const had = mode !== null, focusWasOn = document.activeElement && document.activeElement.closest && document.activeElement.closest('#wmini, #wfull'); mode = m;
    $('wmini').hidden = m !== 'mini'; $('wfull').hidden = m === 'mini'; document.documentElement.classList.toggle('is-mini', m === 'mini');
    if (had && focusWasOn) (m === 'mini' ? $('wexpand') : $('wcollapse')).focus(); } // keyboard users stay on the control that toggles back
  renderBreak(s); const sc = s.screenCheck || { on: false }; $('wsc').hidden = !sc.on; $('wsc').lastChild.nodeValue = sc.checking ? 'Checking screen now' : 'Screen checks on'; $('wmsc').hidden = !sc.on;
  // Focus or a break (manual or automatic): both rings, the time and the label follow ringView, so the countdown sits in the ring either way
  const rv = ringView(s), onBreak = rv.onBreak, txt = fmt(rv.ms);
  $('wtime').textContent = txt; $('wmtime').textContent = txt; $('wstatus').textContent = statusText(s);
  $('wtime').classList.toggle('long', txt.length > 5); // h:mm:ss gets a smaller size to fit the dial
  $('wtime').setAttribute('aria-label', onBreak ? 'Break time remaining' : 'Time remaining'); $('wmtime').setAttribute('aria-label', onBreak ? 'Break time remaining' : 'Time remaining');
  $('wdlabel').textContent = onBreak ? 'Break' : 'Focus time'; $('wdlabel').classList.toggle('brk', onBreak);
  $('wfbar').setAttribute('stroke-dashoffset', String(314.16 * (1 - rv.frac))); $('wfglow').setAttribute('stroke-dashoffset', String(314.16 * (1 - rv.frac)));
  { const a = 2 * Math.PI * rv.frac; $('wknob').setAttribute('cx', String(60 + 50 * Math.cos(a))); $('wknob').setAttribute('cy', String(60 + 50 * Math.sin(a))); } // the ring is turned -90deg, so angle 0 is the top
  renderTod();
  $('wfull').classList.toggle('onbreak', onBreak); $('wfull').classList.toggle('paused', s.timer.status === 'paused' || !!s.breakPaused);
  $('wmbar').setAttribute('stroke-dashoffset', String(100.53 * (1 - rv.frac))); $('wmini').classList.toggle('paused', s.timer.status === 'paused' || !!s.breakPaused); $('wmini').classList.toggle('onbreak', onBreak);
  $('wmini').setAttribute('aria-label', `Focus timer, compact: ${statusText(s)}, ${txt} left`);
  $('wstart').hidden = s.focusActive; $('wpause').hidden = s.timer.status !== 'running'; $('wresume').hidden = s.timer.status !== 'paused'; $('wrewind').hidden = $('wstop').hidden = !s.focusActive;
  // Encouragement shows here when this widget is the window on screen: in the tagline when expanded, in place of "FOCUS" in the pill.
  if (s.cheerTarget === 'widget') showMoment(s.cheers, { onShow: ({ title, text }) => { cheerText = { title, text }; cheerUntil = Date.now() + 5000; say(`${title} ${text}`); }, host: $(mode === 'mini' ? 'wmini' : 'wtime') });
  const on = Date.now() < cheerUntil && cheerText; $('wtag').textContent = on ? `${cheerText.title} ${cheerText.text}` : tagline(s); $('wtag').classList.toggle('cheering', !!on);
  $('wmlabel').textContent = on ? cheerText.title.replace(/[.!]$/, '!') : onBreak ? (s.breakPaused ? 'BREAK PAUSED' : 'BREAK') : 'FOCUS'; $('wmini').classList.toggle('cheering', !!on);
  if (!on) say(`${statusText(s)}${s.focusActive ? ', ' + Math.ceil(s.remainingMs / 60000) + ' minutes remaining' : ''}`); // the encouragement is read out first
}
api.onState(s => { followAppearance(s); render(s); }); api.getState().then(s => { followAppearance(s); render(s); });
