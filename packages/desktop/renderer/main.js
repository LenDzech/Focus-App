const $ = id => document.getElementById(id), api = window.focusApi, say = announcer($('sr'));
const TABS = [['today', 'Today'], ['focus', 'Focus'], ['sites', 'Sites'], ['study', 'Study'], ['materials', 'Materials'], ['quiz', 'Quiz'], ['challenges', 'Challenges'], ['practice', 'Practice'], ['insights', 'Insights'], ['settings', 'Settings']];
let dirty = false;
const select = makeTabs($('tabs'), TABS, (id, label) => { TABS.forEach(([t]) => { $('view-' + t).hidden = t !== id; }); $('pageTitle').textContent = label; document.title = `${label} · Focus`; });
select('today');
const act = (name, arg) => api.action(name, arg).then(r => { if (!r.ok) $('err').textContent = r.error; return r; });
$('schedGo').addEventListener('click', () => act('confirmSchedule')); $('schedSkip').addEventListener('click', () => act('dismissSchedule'));
['start', 'pause', 'resume', 'rewind', 'stop', 'endBreak'].forEach(n => $(n).addEventListener('click', () => act(n)));
$('widgetBtn').addEventListener('click', () => act('toggleWidget'));
// Settings > Appearance: applied to this window at once, saved, and sent to every other Focus window by the app.
const AP = { apStyle: 'style', apPalette: 'palette', apTheme: 'theme', apBreakRing: 'breakRing', apFinish: 'finish' };
Object.entries(AP).forEach(([name, key]) => document.querySelectorAll(`input[name=${name}]`).forEach(r => r.addEventListener('change', async () => {
  applyAppearance({ [key]: r.value }); const res = await api.action('settings', { [key]: r.value }); $('apErr').textContent = res.ok ? '' : res.error; })));
const showAppearance = st => { applyAppearance({ style: st.style, palette: st.palette, theme: st.theme, breakRing: st.breakRing, finish: st.finish }); Object.entries(AP).forEach(([name, key]) => { const r = document.querySelector(`input[name=${name}][value=${st[key]}]`); if (r && !r.checked) r.checked = true; }); };
const saveSettings = async () => { const r = await act('settings', { focusMs: $('focusMin').value * 60000, rewindMs: $('rewindMin').value * 60000, startAtLogin: $('login').checked, quizLength: +$('quizLen').value, siteUnlockMs: $('siteMin').value * 60000, allUnlockMs: $('allMin').value * 60000 }); if (r.ok) $('err').textContent = ''; dirty = false; };
['focusMin', 'rewindMin', 'login', 'quizLen', 'siteMin', 'allMin'].forEach(id => { $(id).addEventListener('input', () => { dirty = true; }); $(id).addEventListener('change', saveSettings); });
function render(s) {
  const t = s.timer, total = s.focusActive ? t.originalMs : s.settings.focusMs, frac = s.focusActive ? s.remainingMs / total : 1;
  const rv = ringView(s); $('time').firstChild.nodeValue = fmt(rv.ms); $('status').textContent = statusText(s); $('status').className = rv.onBreak ? (s.breakPaused ? 'paused' : 'brk') : !s.focusActive ? '' : t.status === 'paused' ? 'paused' : 'on';
  $('time').closest('.ringbox').classList.toggle('onbreak', rv.onBreak); $('time').setAttribute('aria-label', rv.onBreak ? 'Break time remaining' : 'Time remaining');
  $('targetChip').textContent = `${Math.round((s.focusActive ? t.originalMs : s.settings.focusMs) / 60000)}-min session`;
  showAppearance(s.settings);
  if (s.cheerTarget === 'main') showMoment(s.cheers); // session start/finish and breaks: shown here only when this is the most relevant open window
  // header status and Today tiles
  $('tSessions').textContent = String(s.sessionsToday.length); $('tMinutes').textContent = `${Math.round(s.sessionsToday.reduce((a, r) => a + r.actualMs, 0) / 60000)}m`; $('tBank').textContent = String(s.quiz ? s.quiz.bank.usable : 0);
  const emOn = s.quiz && s.quiz.emergency && s.quiz.emergency.activeUntil, gate = $('gateChip');
  gate.className = 'chip ' + (emOn ? 'warn' : s.breakRemainingMs ? 'info' : 'ok'); gate.innerHTML = '<span class="dot" aria-hidden="true"></span>'; gate.append(emOn ? 'Emergency bypass on' : s.breakRemainingMs ? 'On a break' : s.focusActive ? 'Focus Mode on' : 'Sites gated');
  $('sitesChip').textContent = `${s.sites.length} blocked site${s.sites.length === 1 ? '' : 's'}`; setTabCount('sites', s.sites.length || null);
  const ext = s.extensions || []; $('extChip').className = 'chip' + (ext.length ? ' ok' : ''); $('extChip').textContent = ext.length ? 'Extension connected' : 'Extension not connected';
  $('bar').setAttribute('stroke-dashoffset', String(552.9 * (1 - rv.frac)));
  const autoBreak = !s.focusActive && s.breakAuto && (s.breakRemainingMs || s.breakPaused); // Pause/Resume also work on an automatic break
  $('start').disabled = s.focusActive; $('pause').hidden = !(t.status === 'running' || (autoBreak && !s.breakPaused)); $('resume').hidden = !(t.status === 'paused' || (autoBreak && s.breakPaused)); $('rewind').disabled = !s.focusActive; $('stop').disabled = !s.focusActive && !autoBreak;
  $('endBreak').hidden = !s.breakRemainingMs;
  const n = s.sites.length, un = (s.quiz && s.quiz.unlocks) || [], open = un.some(u => u.site === '*') ? 'all sites are unlocked for now' : un.length ? `${un.length} unlocked for now` : '';
  const em = s.quiz && s.quiz.emergency && s.quiz.emergency.activeUntil;
  // A live state (bypass, paused or running break) stays visible under the ring; the usual blocked-sites line shows on hover (ring, Start Focus).
  const liveHint = (em || s.breakPaused || s.breakRemainingMs) ? (em ? `Emergency bypass: blocking is suspended for ${fmt(em - s.now)}.` : s.breakPaused ? `Break paused with ${fmt(s.breakRemainingMs)} left. Sites are gated again until you resume it.` : s.breakRemainingMs ? `${s.breakAuto ? 'Automatic break' : 'Break'}: ${fmt(s.breakRemainingMs)} left. Sites are not blocked until it ends.` : '') : '', sitesHint = !n ? 'No sites are blocked yet. Add some on the Sites tab.' : `${n} site${n === 1 ? ' is' : 's are'} blocked, whether or not Focus Mode is on${open ? `; ${open}` : ''}.`;
  if ($('hint').textContent !== liveHint) $('hint').textContent = liveHint; $('hint').hidden = !liveHint; if ($('focusTip').textContent !== sitesHint) $('focusTip').textContent = sitesHint;
  say(`${statusText(s)}${s.focusActive ? ', ' + Math.ceil(s.remainingMs / 60000) + ' minutes remaining' : ''}`);
  $('schedBox').hidden = !s.schedulePrompt; if (s.schedulePrompt) $('schedText').textContent = `Your scheduled ${Math.round(s.schedulePrompt.durationMs / 60000)}-minute Focus session is due. Start it? (offer ends in ${fmt(s.schedulePrompt.remainingMs)})`;
  const o = s.breakOffer; $('breakOffer').hidden = !o;
  if (o && changed($('breakBtns'), o.kind)) { $('breakText').textContent = o.kind === 'short' ? 'Nice work. Take a 5-minute break?' : 'Two sessions in a row. Take a longer break?'; const b = $('breakBtns'); b.replaceChildren();
    const mk = (label, fn, p) => { const x = document.createElement('button'); x.className = 'btn' + (p ? ' primary' : ''); x.textContent = label; x.onclick = fn; b.append(x); };
    if (o.kind === 'short') mk('Start 5-minute break', () => act('acceptBreak'), true); else o.options.forEach((ms, i) => mk(`${ms / 60000}-minute break`, () => act('acceptBreak', ms), i === 0));
    mk('Skip', () => act('declineBreak')); }
  const ul = $('sessions'); if (changed(ul, JSON.stringify(s.sessionsToday.map(r => r.id + r.outcome)))) {
  ul.replaceChildren();
  if (!s.sessionsToday.length) { const li = document.createElement('li'); li.textContent = 'No sessions recorded today.'; li.className = 'muted'; ul.append(li); }
  s.sessionsToday.forEach(r => { const li = document.createElement('li'), time = new Date(r.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.textContent = `${time} · ${Math.round(r.actualMs / 60000)} min`; const sp = document.createElement('span'); sp.textContent = r.outcome === 'completed' ? 'Completed' : r.outcome === 'idle-stopped' ? 'Stopped (idle)' : 'Stopped'; sp.className = 'chip ' + (r.outcome === 'completed' ? 'ok nocheck' : 'warn'); li.append(sp); ul.append(li); });
  }
  if (!dirty && !['focusMin', 'rewindMin', 'quizLen', 'siteMin', 'allMin'].includes(document.activeElement && document.activeElement.id)) { $('focusMin').value = s.settings.focusMs / 60000; $('rewindMin').value = s.settings.rewindMs / 60000; $('login').checked = s.settings.startAtLogin; $('quizLen').value = s.settings.quizLength; $('siteMin').value = s.settings.siteUnlockMs / 60000; $('allMin').value = s.settings.allUnlockMs / 60000; }
}
const renderAll = s => { lastState = s; render(s); renderEmergency(s); renderReminders(s); renderSoundAndAuto(s); window.renderSites && window.renderSites(s); window.renderSchedule && window.renderSchedule(s); window.renderInsights && window.renderInsights(s); window.renderMaterials && window.renderMaterials(s); window.renderChallenges && window.renderChallenges(s); window.renderPractice && window.renderPractice(s); window.renderScreen && window.renderScreen(s); window.renderCelebrate && window.renderCelebrate(s); window.renderQuiz && window.renderQuiz(s);  window.renderRich && window.renderRich(s); window.renderUpdates && window.renderUpdates(s); };
window.selectTab = select; let lastState = null; window.__gsRefresh = () => { if (lastState && window.renderRich) window.renderRich(lastState); };
api.onState(renderAll); api.getState().then(renderAll);
const STATUS = { ok: 'works', limited: 'limited', unsupported: 'not available' };
function showCompat(items) {
  const ul = $('compat'), chips = $('chips'); ul.replaceChildren(); chips.replaceChildren();
  items.forEach(i => { const li = document.createElement('li'), txt = document.createElement('div'), b = document.createElement('strong'), m = document.createElement('div'), sp = document.createElement('span');
    li.className = 'matrow'; b.textContent = i.label || i.id; m.className = 'muted'; m.textContent = i.message; txt.append(b, m); sp.className = 'chip' + (i.status === 'ok' ? '' : ' warn'); sp.textContent = STATUS[i.status] || i.status; li.append(txt, sp); ul.append(li); });
  const n = items.filter(i => i.status !== 'ok').length;
  if (n) { const c = document.createElement('button'); c.className = 'chip warn linkchip'; c.textContent = `${n} feature${n === 1 ? ' is' : 's are'} limited on this computer`; c.onclick = () => { select('settings'); const sec = $('compat').closest('details'); if (sec) sec.open = true; $('compat').scrollIntoView({ block: 'center' }); }; chips.append(c); }
}
api.getCompat().then(showCompat); setInterval(() => api.getCompat().then(showCompat), 60_000);

api.onOpen(({ view, site }) => { if (view === 'challenges') { select('challenges'); return; } if (view === 'practice') { select('practice'); setTimeout(() => window.renderPractice && window.renderPractice(), 0); return; } select('quiz'); if (site) window.setQuizSite && window.setQuizSite(site); if (view === 'challenge') select('challenges'); });

// ---- Settings > Emergency bypass: a typed reason, a five-minute wait, then an explicit confirmation (the core checks all three) ----
const emLabel = () => $('emMs').selectedOptions[0].textContent;
const showConfirm = on => { $('emConfirm').hidden = !on; $('emWait').hidden = on; if (on) { $('emConfirmLen').textContent = emLabel(); $('emConfirmWhy').textContent = lastEm.reason || ''; $('emConfirmQ').focus(); } };
let lastEm = {};
$('emRequest').addEventListener('click', async () => { const r = await api.action('emergencyRequest', { reason: $('emReason').value }); $('emErr').textContent = r.ok ? '' : r.error; if (r.ok) { lastEm.reason = $('emReason').value.trim(); $('emReason').value = ''; } });
$('emCancel').addEventListener('click', () => api.action('emergencyCancel'));
$('emGo').addEventListener('click', () => showConfirm(true));
$('emNo').addEventListener('click', () => { showConfirm(false); $('emGo').focus(); });
$('emYes').addEventListener('click', async () => { const r = await api.action('emergencyActivate', { ms: +$('emMs').value, confirmed: true }); $('emErr').textContent = r.ok ? '' : r.error; $('emConfirm').hidden = true; });
// ---- Settings > Focus reminders ----
$('remTimes').textContent = new Intl.ListFormat(undefined, { type: 'conjunction' }).format([8, 11, 14, 17, 20].map(h => new Date(2026, 0, 5, h).toLocaleTimeString([], { hour: 'numeric' })));
$('remOn').addEventListener('change', async () => { const r = await api.action('settings', { remindersOn: $('remOn').checked }); $('remErr').textContent = r.ok ? '' : r.error; });
$('remPause').addEventListener('click', async () => { const r = await api.action('remindersPauseToday', { paused: $('remPause').dataset.paused !== '1' }); $('remErr').textContent = r.ok ? '' : r.error; });
$('matRemOn').addEventListener('change', async () => { const r = await api.action('settings', { materialRemindersOn: $('matRemOn').checked }); $('remErr').textContent = r.ok ? '' : r.error; });
function renderReminders(s) { if (document.activeElement !== $('matRemOn')) $('matRemOn').checked = s.settings.materialRemindersOn !== false; const r = s.reminders; if (!r) return; $('remOn').checked = r.on; const p = $('remPause'); p.dataset.paused = r.pausedToday ? '1' : ''; p.textContent = r.pausedToday ? 'Resume today' : 'Pause for today'; p.disabled = !r.on;
  $('remState').textContent = !r.on ? 'Reminders are off.' : r.pausedToday ? 'Paused for the rest of today. They start again tomorrow.' : r.focusedTodayMs >= 3_600_000 ? 'You have recorded 60 minutes today, so no more reminders today.' : `On. Recorded today: ${Math.round(r.focusedTodayMs / 60000)} of 60 minutes.`; }
function renderEmergency(s) { const em = s.quiz.emergency, confirming = !$('emConfirm').hidden;
  if (em.reason) lastEm.reason = em.reason;
  $('emIdle').hidden = em.hasPending || !!em.activeUntil; $('emActive').hidden = !em.activeUntil;
  if (!em.hasPending && confirming) $('emConfirm').hidden = true; $('emWait').hidden = !em.hasPending || !$('emConfirm').hidden;
  $('emLeft').textContent = fmt(em.waitRemainingMs); $('emGo').disabled = em.waitRemainingMs > 0; if (em.activeUntil) $('emEnds').textContent = fmt(em.activeUntil - s.now); }

// ---- Focus tab: auto-Pomodoro (synced with the extension) ----
const renderDur = durationPicker(ms => api.action('settings', { focusMs: ms }));
$('autoPomo').addEventListener('change', async () => { const r = await act('focusSettings', { autoPomodoro: $('autoPomo').checked }); if (r && !r.ok) $('autoPomo').checked = !$('autoPomo').checked; });
// ---- Settings > Sounds (synced with the extension) and "Still there?" for auto-Pomodoro (this computer) ----
SoundSettingsUI.init(api.action);
const aiSave = async () => { const r = await act('settings', { autoIdleOn: $('aiOn').checked, autoIdleMin: Math.round(+$('aiMin').value) }); $('aiErr').textContent = r && !r.ok ? r.error : ''; };
$('aiOn').addEventListener('change', aiSave); $('aiMin').addEventListener('change', aiSave);
function renderSoundAndAuto(s) {
  if (document.activeElement !== $('autoPomo')) $('autoPomo').checked = !!s.autoPomodoro; renderDur(s.settings.focusMs);
  SoundSettingsUI.render(s); const a = document.activeElement && document.activeElement.id;
  if (a !== 'aiOn') $('aiOn').checked = !!s.settings.autoIdleOn; if (a !== 'aiMin') $('aiMin').value = s.settings.autoIdleMin; $('aiMin').disabled = !s.settings.autoIdleOn;
}
