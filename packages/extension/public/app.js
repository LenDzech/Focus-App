// Page logic for the extension's own screen. Talks to the background worker, which owns all state.
const $ = id => document.getElementById(id), params = new URLSearchParams(location.search);
const api = {
  getState: () => chrome.runtime.sendMessage({ type: 'api', name: 'state' }),
  action: (name, arg) => chrome.runtime.sendMessage({ type: 'api', name, arg }),
  getCompat: async () => [], onOpen: () => {},
};
const TABS = [['sites', 'Sites'], ['study', 'Study'], ['quiz', 'Quiz'], ['insights', 'Insights'], ['settings', 'Settings']];
const ids = TABS.map(t => t[0]); let dirty = false;
// Settings > Appearance for this browser: saved in the extension's own storage and followed by every extension page.
const AP = { apStyle: 'style', apPalette: 'palette', apTheme: 'theme', apBreakRing: 'breakRing', apFinish: 'finish' };
const showAppearance = a => { applyAppearance(a || {}); const cur = currentAppearance(); Object.entries(AP).forEach(([name, key]) => { const r = document.querySelector(`input[name=${name}][value=${cur[key]}]`); if (r) r.checked = true; }); };
chrome.storage.local.get('appearance').then(r => showAppearance(r.appearance)).catch(() => showAppearance(null));
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.appearance) showAppearance(ch.appearance.newValue); });
Object.entries(AP).forEach(([name, key]) => document.querySelectorAll(`input[name=${name}]`).forEach(r => r.addEventListener('change', async () => {
  applyAppearance({ [key]: r.value }); try { await chrome.storage.local.set({ appearance: currentAppearance() }); $('apErr').textContent = ''; } catch (e) { $('apErr').textContent = 'Could not save the appearance setting.'; } })));
const select = makeTabs($('tabs'), TABS, (id, label) => { ids.forEach(i => { $('view-' + i).hidden = i !== id; }); $('pageTitle').textContent = label; document.title = `${label} · Focus`; });
window.selectTab = select;
const h = location.hash.slice(1); select(ids.includes(h) ? h : 'sites');
const site = params.get('site'), back = params.get('url');
const save = async () => { const r1 = await api.action('focusSettings', { focusMs: $('focusMin').value * 60000, rewindMs: $('rewindMin').value * 60000 }), r = r1.ok ? await api.action('quizSettings', { quizLength: +$('quizLen').value, siteUnlockMs: $('siteMin').value * 60000, allUnlockMs: $('allMin').value * 60000 }) : r1; $('err').textContent = r.ok ? '' : r.error; dirty = false; };
const FIELDS = ['focusMin', 'rewindMin', 'quizLen', 'siteMin', 'allMin'];
FIELDS.forEach(i => { $(i).addEventListener('input', () => { dirty = true; }); $(i).addEventListener('change', save); });
let first = true;
// Auto-Pomodoro switch and Settings > Sounds (both synced with the desktop app). sounds.js and soundSettings.js load after this file.
let soundUi = false;
$('autoPomo').addEventListener('change', async () => { const r = await api.action('focusSettings', { autoPomodoro: $('autoPomo').checked }); if (!r.ok) { $('autoPomo').checked = !$('autoPomo').checked; $('err').textContent = r.error; } });
function renderAuto(s) {
  if (document.activeElement !== $('autoPomo')) $('autoPomo').checked = !!s.autoPomodoro;
  if (window.SoundSettingsUI) { if (!soundUi) { soundUi = true; SoundSettingsUI.init(api.action); } SoundSettingsUI.render(s); }
}
function render(s) {
  renderAuto(s);
  if (first && window.setQuizSite) { first = false; if (site) window.setQuizSite(site); }
  window.renderSites(s); window.renderQuiz(s); window.renderSchedule(s); window.renderInsights && window.renderInsights(s); window.renderCelebrate && window.renderCelebrate(s); window.renderExtRich && window.renderExtRich(s, 'app');
  if (!dirty && !FIELDS.includes(document.activeElement && document.activeElement.id)) { $('focusMin').value = s.settings.focusMs / 60000; $('rewindMin').value = s.settings.rewindMs / 60000; $('quizLen').value = s.settings.quizLength; $('siteMin').value = s.settings.siteUnlockMs / 60000; $('allMin').value = s.settings.allUnlockMs / 60000; }
  const chips = $('chips'); chips.replaceChildren(); const c = document.createElement('span'); c.className = 'chip' + (s.connection.connected ? ' ok' : ' warn'); c.innerHTML = '<span class="dot" aria-hidden="true"></span>'; c.append(s.connection.connected ? 'Synced with desktop app' : 'Standalone: this browser only'); chips.append(c);
  const n = document.createElement('span'); n.className = 'chip'; n.textContent = `${s.sites.length} blocked site${s.sites.length === 1 ? '' : 's'}`; chips.append(n); setTabCount('sites', s.sites.length || null);
  $('connText').textContent = s.connection.connected ? 'Connected to the Focus desktop app.' : (s.connection.reason || 'Not connected. Working on this browser only.');
  const open = site && back && s.quiz.unlocks.some(u => u.site === '*' || u.site === site); $('continueRow').hidden = !open; if (open) $('continue').href = back;
}
const poll = async () => { try { render(await api.getState()); } catch {} }; poll(); setInterval(poll, 1000);

$('wipeIn').addEventListener('input', () => { $('wipeGo').disabled = $('wipeIn').value.trim() !== 'DELETE'; });
$('wipeGo').addEventListener('click', async () => { const r = await api.action('deleteAllData'); $('wipeNote').textContent = r.ok ? 'All data in this browser was deleted.' : r.error; $('wipeIn').value = ''; $('wipeGo').disabled = true; });
