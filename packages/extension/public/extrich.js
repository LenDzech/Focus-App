// The extension's app page and popup, and the phone's Today and Settings (built from them): Get started, today's numbers as boxes,
// the Blocked sites chips, and the Updates notice. Read-only over the state each page already polls; nothing here changes data
// except "Hide this" (kept on this device) and the update switch.
(() => {
  const $ = id => document.getElementById(id), phone = document.documentElement.classList.contains('android');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const chip = (t, tone) => el('span', 'chip' + (tone ? ' ' + tone : ''), t);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const sig = new WeakMap(), same = (node, key) => { if (sig.get(node) === key) return true; sig.set(node, key); return false; };
  const INFO = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';
  const CAL = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  const UPD = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/></svg>';

  const gsState = s => { const names = s.sites.slice(0, 2).map(r => r.domain), q = s.quiz || {}, lr = q.lastResult;
    return { sites: s.sites.length + (s.phoneApps ? s.phoneApps.length : 0), sitesLabel: names.length ? names.join(' and ') + (s.sites.length > 2 ? ` and ${s.sites.length - 2} more` : '') : '', usable: q.bank ? q.bank.usable : 0, quizzed: !!lr,
      lastVerdict: lr ? (['pass', 'perfect', 'grace'].includes(lr.verdict) ? 'passed' : 'not passed') : '', unlockMin: Math.round(s.settings.siteUnlockMs / 60000) }; };

  /** Today's numbers (popup on a computer; Today on the phone, as the "Recorded today" card). */
  function today(s) {
    const old = $('today'); if (!old) return; let box = $('todayStats');
    if (!box) { box = el('div', 'statrow'); box.id = 'todayStats'; box.setAttribute('aria-label', 'Recorded today');
      if (phone) { const card = el('section', 'card rich'); card.id = 'phToday'; card.setAttribute('aria-labelledby', 'phTodayTitle'); const head = el('div', 'card-head'), b = el('span', 'badge teal'); b.setAttribute('aria-hidden', 'true'); b.innerHTML = CAL; const h = el('h2', '', 'Recorded today'); h.id = 'phTodayTitle'; head.append(b, h);
        const ch = el('div', 'chips'); ch.id = 'phTodayChips'; card.append(head, ch, el('div', 'qhr'), box); old.replaceWith(card); }
      else old.replaceWith(box); }
    const done = s.sessionsToday.filter(r => r.outcome === 'completed').length, mins = Math.round(s.sessionsToday.reduce((a, r) => a + (r.actualMs || 0), 0) / 60000), streak = s.streakDays || 0;
    const key = [done, mins, streak, s.goalMs].join('|'); if (same(box, key)) return;
    const stat = (v, label) => { const d = el('div'); d.append(el('strong', '', v), el('span', '', label)); return d; };
    box.replaceChildren(stat(String(done), 'Sessions'), stat(`${mins}m`, 'Focus time'), stat(streak ? plural(streak, 'day') : '–', 'Streak'));
    const ch = $('phTodayChips'); if (ch) { const goal = Math.round((s.goalMs || 3600000) / 60000); ch.replaceChildren(mins >= goal ? chip('Goal reached', 'ok') : chip(`${mins} of ${goal} min today`), chip(streak ? `${plural(streak, 'day')} streak` : 'No streak yet', streak ? 'ok' : '')); }
  }

  /** Get started: the extension's Sites tab, or the phone's Today above the timer. */
  function getStarted(s, surface) {
    let host = $('gsCard'); if (!window.renderGetStarted) return;
    if (!host) { if (surface !== 'phone') return; const ring = document.querySelector('.ringbox'); const anchor = ring && (ring.closest('.card') || ring); if (!anchor) return; host = el('section', 'card rich gs'); host.id = 'gsCard'; host.hidden = true; anchor.before(host); }
    const go = surface === 'phone' ? { sites: () => { location.href = 'app.html#sites'; }, material: () => { location.href = 'app.html#study'; }, quiz: () => { location.href = 'app.html#quiz'; } }
      : { sites: () => { window.selectTab('sites'); const i = $('siteIn'); i && i.focus(); }, material: () => window.selectTab('study'), quiz: () => window.selectTab('quiz') };
    window.renderGetStarted(host, gsState(s), { surface, go });
  }

  /** Blocked sites chips on the Sites tab. */
  function sites(s) { const c = $('bsChips'); if (!c) return; const open = (s.quiz && s.quiz.unlocks || []).filter(u => u.site !== '*').length, all = (s.quiz && s.quiz.unlocks || []).some(u => u.site === '*');
    const key = [s.sites.length, open, all].join('|'); if (same(c, key)) return; c.replaceChildren(chip(plural(s.sites.length, 'blocked site')), ...(all ? [chip('All open now', 'ok')] : open ? [chip(`${open} open now`, 'ok')] : [])); }

  // Updates: the extension can't update itself outside the Chrome Web Store, and the phone app is installed from a file, so both
  // check the project's public GitHub releases for a newer version number and offer the download. Nothing else is sent.
  const API = 'https://api.github.com/repos/LenDzech/Focus-App/releases/latest', KEY = 'focus.updates', EVERY = 6 * 3600000;
  const load = () => { try { return { on: true, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { on: true }; } };
  const store = u => { try { localStorage.setItem(KEY, JSON.stringify(u)); } catch { /* storage unavailable */ } };
  const installed = () => window.FOCUS_VERSION || (window.chrome && chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '0.0.0');
  const cmp = (a, b) => { const p = v => { const [m, pre = ''] = String(v).replace(/^v/, '').split('-', 2); return { n: m.split('.').map(x => parseInt(x, 10) || 0), pre }; }, x = p(a), y = p(b);
    for (let i = 0; i < 3; i++) { const d = (x.n[i] || 0) - (y.n[i] || 0); if (d) return Math.sign(d); } return x.pre === y.pre ? 0 : !x.pre ? 1 : !y.pre ? -1 : x.pre < y.pre ? -1 : 1; };
  let checking = false, upMsg = '';
  async function check(force) { const u = load(); if (checking || (!force && (!u.on || (u.at && Date.now() - u.at < EVERY)))) return; if (!force && window.__focusActive) return; checking = true; upMsg = 'Checking…'; paintUpdates();
    try { const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } }); if (!r.ok) throw new Error(r.status === 404 ? 'No public release found yet.' : `GitHub answered ${r.status}.`); const j = await r.json();
      const want = phone ? /\.apk$/i : /^focus-extension-.*\.zip$/i, a = (j.assets || []).find(x => want.test(x.name));
      store({ ...load(), at: Date.now(), latest: String(j.tag_name || '').replace(/^v/, ''), url: a ? a.browser_download_url : j.html_url, notes: String(j.body || '').replace(/\r/g, '').replace(/^#+\s*/gm, '').trim().slice(0, 3000) }); upMsg = '';
    } catch (e) { upMsg = e && e.message ? e.message : 'The check failed.'; } finally { checking = false; paintUpdates(); } }
  function paintUpdates() {
    const card = $('extUpdates'); if (!card) return; const u = load(), v = installed(), newer = u.latest && cmp(u.latest, v) > 0;
    $('euInstalled').textContent = v; $('euLatest').textContent = u.latest || '–'; $('euChecked').textContent = u.at ? new Date(u.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never';
    $('euAuto').checked = !!u.on; $('euNote').hidden = !newer; $('euChip').hidden = !newer; $('euMsg').textContent = upMsg || (u.latest && !newer ? 'Focus is up to date.' : '');
    if (newer) { $('euText').replaceChildren(el('b', '', `Version ${u.latest} is available.`), phone ? ' Download it, then open the file. Android asks you to confirm the install; your data stays on this phone.' : ' Download it, unzip it over your current Focus extension folder, then press Reload on the browser\'s extensions page. Your sites and questions are kept.');
      const a = $('euGet'); a.href = u.url || 'https://github.com/LenDzech/Focus-App/releases/latest'; $('euNotes').textContent = u.notes || ''; $('euNotesBtn').hidden = !u.notes; } }
  function updates() {
    const list = $('setList'); if (!list || $('extUpdates')) return;
    const d = el('details', 'card setsec rich'); d.id = 'extUpdates';
    d.innerHTML = `<summary class="card-head"><span class="badge teal" aria-hidden="true">${UPD}</span><h2>Updates</h2><span class="chip ok" id="euChip" hidden>Update available</span></summary><div class="setbody">
      <div class="qnote ok" id="euNote" hidden><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg><span class="qdiv"></span><div><p id="euText"></p><div class="form"><a class="btn primary" id="euGet" target="_blank" rel="noopener">${phone ? 'Download update' : 'Download extension'}</a><button class="btn" id="euNotesBtn" type="button" aria-expanded="false" aria-controls="euNotes">What's new</button></div><pre class="updnotes" id="euNotes" hidden></pre></div></div>
      <div class="statrow"><div><strong id="euInstalled">–</strong><span>Installed</span></div><div><strong id="euLatest">–</strong><span>Latest</span></div><div><strong id="euChecked">Never</strong><span>Last checked</span></div></div>
      <label class="row">Check for updates automatically<input id="euAuto" type="checkbox" role="switch" /></label>
      <div class="form"><button class="btn" id="euCheck" type="button">Check now</button><span class="muted" id="euMsg" role="status" aria-live="polite"></span></div>
      <div class="qcall">${INFO}<span class="qdiv"></span><p>${phone ? 'Focus for Android is installed from a file, so it can\'t update itself: it checks for a newer version and downloads it for you to install.' : 'Extensions installed outside the Chrome Web Store can\'t update themselves, so Focus checks for a newer version and offers the download.'} Only the version number is checked, from the project's public releases on GitHub; nothing about you or your data is sent.</p></div></div>`;
    const after = [...list.querySelectorAll(':scope > details.setsec')].find(x => (x.querySelector('h2') || {}).textContent > 'Updates'); after ? after.before(d) : list.append(d); // sections stay in alphabetical order, folded
    $('euAuto').addEventListener('change', e => { store({ ...load(), on: e.target.checked }); if (e.target.checked) check(false); });
    $('euCheck').addEventListener('click', () => check(true));
    $('euNotesBtn').addEventListener('click', e => { const open = e.currentTarget.getAttribute('aria-expanded') !== 'true'; e.currentTarget.setAttribute('aria-expanded', String(open)); $('euNotes').hidden = !open; });
    paintUpdates(); check(false);
  }
  /** The Settings switch to show Get started again. */
  function gsSwitch(surface) { const list = $('setList'); if (!list || $('gsShow') || !window.bindGetStartedSwitch) return; const c = el('div', 'card'); c.id = 'gsSwitchCard';
    const l = el('label', 'row', surface === 'phone' ? 'Show Get started on Today' : 'Show Get started on Sites'), i = el('input'); i.type = 'checkbox'; i.id = 'gsShow'; i.setAttribute('role', 'switch'); l.append(i); c.append(l); list.before(c); window.bindGetStartedSwitch(i); }

  /** where: 'app' (app page: Sites and Settings) or 'popup' (popup / phone Today). */
  window.renderExtRich = (s, where) => { if (!s) return; window.__focusActive = !!s.focusActive;
    if (where === 'popup') { today(s); if (phone) getStarted(s, 'phone'); return; }
    sites(s); updates(); gsSwitch(phone ? 'phone' : 'extension'); if (!phone) getStarted(s, 'extension'); };
})();
