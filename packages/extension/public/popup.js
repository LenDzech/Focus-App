// Toolbar popup: displays and controls the one timer saved by the background worker.
const $ = id => document.getElementById(id), say = announcer($('sr'));
chrome.storage.local.get('appearance').then(r => applyAppearance(r.appearance || {})).catch(() => {});
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.appearance) applyAppearance(ch.appearance.newValue || {}); });
const send = (name, arg) => chrome.runtime.sendMessage({ type: 'api', name, arg });
['start', 'pause', 'resume', 'rewind', 'stop'].forEach(n => $(n).addEventListener('click', () => send(n).then(poll)));
$('showTimer').addEventListener('click', () => send('pipShow').then(poll));
$('open').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('app.html') }));
const renderDur = durationPicker(ms => send('focusSettings', { focusMs: ms }).then(r => { poll(); return r; }));
$('autoPomo').addEventListener('change', () => send('focusSettings', { autoPomodoro: $('autoPomo').checked }).then(poll));
const mk = (label, fn, primary) => { const b = document.createElement('button'); b.className = 'btn' + (primary ? ' primary' : ''); b.textContent = label; b.onclick = () => fn().then(poll); return b; };
function render(s) {
  const t = s.timer, total = s.focusActive ? t.originalMs : s.settings.focusMs, frac = s.focusActive ? s.remainingMs / total : 1;
  const rv = ringView(s); $('time').firstChild.nodeValue = fmt(rv.ms); $('status').textContent = statusText(s); $('status').className = rv.onBreak ? (s.breakPaused ? 'paused' : 'brk') : !s.focusActive ? '' : t.status === 'paused' ? 'paused' : 'on'; $('bar').setAttribute('stroke-dashoffset', String(552.9 * (1 - rv.frac)));
  $('time').closest('.ringbox').classList.toggle('onbreak', rv.onBreak); $('time').setAttribute('aria-label', rv.onBreak ? 'Break time remaining' : 'Time remaining');
  $('showRow').hidden = !(s.focusActive || rv.onBreak) || !s.pip || s.pip.visible; // the in-page countdown was hidden with its X: offer it again
  $('start').hidden = s.focusActive; $('pause').hidden = t.status !== 'running'; $('resume').hidden = t.status !== 'paused'; $('rewind').hidden = $('stop').hidden = !s.focusActive;
  if (document.activeElement !== $('autoPomo')) $('autoPomo').checked = !!s.autoPomodoro; renderDur(s.settings.focusMs);
  const chips = $('chips'); chips.replaceChildren(); const c = document.createElement('span'); c.className = 'chip' + (s.connection.connected ? ' ok' : ' warn'); c.textContent = s.connection.connected ? 'Synced with desktop app' : 'This browser only'; chips.append(c);
  const sp = s.schedulePrompt, sb = $('schedBtns'); $('schedBox').hidden = !sp;
  if (sp) { $('schedText').textContent = `Your scheduled ${Math.round(sp.durationMs / 60000)}-minute session is due. Start it?`; if (changed(sb, 'p')) { sb.replaceChildren(); sb.append(mk('Start now', () => send('confirmSchedule'), true), mk('Skip today', () => send('dismissSchedule'))); } } else sb.__sig = '';
  const o = s.breakOffer, box = $('breakBox'), bb = $('breakBtns'); box.hidden = !o && !s.breakRemainingMs; const mode = s.breakPaused ? 'bp' : s.breakRemainingMs ? (s.breakAuto ? 'ba' : 'b') : o ? `o${o.kind}` : '', fresh = changed(bb, mode); if (fresh) bb.replaceChildren();
  if (s.breakPaused) { $('breakText').textContent = `Break paused with ${fmt(s.breakRemainingMs)} left. Sites are gated until you resume.`; if (fresh) bb.append(mk('Resume break', () => send('resume'), true), mk('End break', () => send('endBreak'))); }
  else if (s.breakRemainingMs) { $('breakText').textContent = `${s.breakAuto ? 'Automatic break' : 'Break'}: ${fmt(s.breakRemainingMs)} left. Blocking is paused.`; if (fresh) { if (s.breakAuto) bb.append(mk('Pause break', () => send('pause'))); bb.append(mk('End break', () => send('endBreak'))); } }
  else if (o) { $('breakText').textContent = o.kind === 'short' ? 'Nice work. Take a 5-minute break?' : 'Two sessions in a row. Take a longer break?'; if (fresh) {
    if (o.kind === 'short') bb.append(mk('Start break', () => send('acceptBreak'), true)); else o.options.forEach((ms, i) => bb.append(mk(`${ms / 60000}-min break`, () => send('acceptBreak', ms), i === 0))); bb.append(mk('Skip', () => send('declineBreak'))); } }
  $('today').textContent = s.sessionsToday.length ? `${s.sessionsToday.filter(r => r.outcome === 'completed').length} completed today` : 'No sessions recorded today.';
  if (!s.connection.connected) showMoment(s.cheers); // when the desktop app is connected it shows these moments instead, so they never appear twice
  say(`${statusText(s)}${s.focusActive ? ', ' + Math.ceil(s.remainingMs / 60000) + ' minutes remaining' : ''}`);
}
const poll = async () => { try { render(await send('state')); } catch {} }; poll(); setInterval(poll, 1000);
