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
  $('wdlabel').hidden = !onBreak; // "Break" in the dial; the header and the compact pill say when it is paused
  $('wfbar').setAttribute('stroke-dashoffset', String(314.16 * (1 - rv.frac)));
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
