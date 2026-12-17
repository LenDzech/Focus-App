(() => {
const siteErr = $('siteErr');
$('siteAdd').addEventListener('click', async () => { const r = await api.action('addSite', { domain: $('siteIn').value, includeSubdomains: $('siteSub').checked }); siteErr.textContent = r.ok ? '' : r.error; if (r.ok) $('siteIn').value = ''; });
$('siteIn').addEventListener('keydown', e => e.key === 'Enter' && $('siteAdd').click());
// Removing a site, or no longer covering its subdomains, needs the same website gate as visiting it (checked again by the core).
const leftOf = ms => { const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const openUntil = (s, domain) => { const u = ((s.quiz && s.quiz.unlocks) || []).filter(x => x.site === domain || x.site === '*'); return u.length ? Math.max(...u.map(x => x.until)) : 0; };
function gateRefused(domain, error) {
  siteErr.replaceChildren(error + ' ');
  const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = `Unlock ${domain} with a quiz`;
  b.onclick = () => { (window.selectTab || (() => {}))('quiz'); window.setQuizSite && window.setQuizSite(domain); const q = document.getElementById('quizStart'); q && q.focus(); };
  siteErr.append(b);
}
// Allowed YouTube playlists (shown while youtube.com is on the blocked list): up to 4; the first opens at once, later ones after 3 hours.
const E = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => k != null && n.append(k)); return n; };
function ytCard() {
  let card = document.getElementById('ytCard'); if (card) return card; const view = document.getElementById('view-sites'); if (!view) return null;
  const android = document.documentElement.classList.contains('android');
  card = E('div', { className: 'card rich', id: 'ytCard' }); card.hidden = true;
  card.innerHTML = '<div class="card-head"><span class="badge orange" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/></svg></span><h2>Allowed playlists</h2></div>';
  const intro = E('div', { className: 'qcall' }); intro.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg><span class="qdiv"></span>';
  intro.append(E('p', { textContent: 'While YouTube is blocked, these playlists stay open: the playlist page and its videos when you play them inside it. Everything else on YouTube stays blocked, and recommendations are hidden. Up to 4.' }));
  card.append(E('div', { className: 'chips', id: 'ytChips' }), E('div', { className: 'qhr' }), intro,
    E('div', { className: 'form' }, E('input', { id: 'ytIn', placeholder: 'https://www.youtube.com/playlist?list=…', size: 30 }), E('button', { className: 'btn primary', id: 'ytAdd', textContent: 'Add playlist' })),
    E('p', { className: 'muted', id: 'ytNote', role: 'status' }), E('p', { className: 'err', id: 'ytErr', role: 'alert' }), E('ul', { className: 'list', id: 'ytList' }),
    E('p', { className: 'muted', textContent: android ? 'This works in Chrome, Brave and Edge on your computer with the Focus extension. On this phone, YouTube stays blocked (app and browser), since Focus can\'t see which playlist is playing.' : 'Works in Chrome, Brave and Edge with the Focus extension. On the phone, the YouTube app stays blocked.' }));
  card.querySelector('#ytIn').setAttribute('aria-label', 'YouTube playlist link'); card.querySelector('#ytIn').setAttribute('aria-describedby', 'ytNote');
  const first = view.querySelector('.card'); first ? first.after(card) : view.append(card);
  const add = async () => { const r = await api.action('ytAdd', $('ytIn').value); $('ytErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('ytIn').value = ''; $('ytNote').textContent = r.value.activeAt > Date.now() + 60000 ? `Added. It takes effect at ${new Date(r.value.activeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'Added. It is open now.'; } };
  card.querySelector('#ytAdd').addEventListener('click', add); card.querySelector('#ytIn').addEventListener('keydown', e => e.key === 'Enter' && add());
  return card;
}
function renderYt(s) {
  const card = ytCard(); if (!card) return; const show = s.sites.some(r => r.domain === 'youtube.com' || r.domain === 'www.youtube.com') || (s.ytPlaylists || []).length > 0; card.hidden = !show; if (!show) return;
  const list = s.ytPlaylists || [], full = list.length >= 4, focus = !!s.focusActive;
  { const ch = $('ytChips'), key = `${list.length}`; if (ch && changed(ch, key)) { const c = E('span', { className: 'chip', textContent: `${list.length} of 4` }); ch.replaceChildren(c); } }
  $('ytAdd').disabled = focus || full; $('ytIn').disabled = focus || full;
  const note = focus ? 'Playlists can\'t be added or changed during Focus Mode. You can still remove one.' : full ? 'You have 4 playlists, the most allowed. Remove one to add another.' : !list.length ? 'The first playlist you add opens right away. Ones added after that take effect 3 hours later.' : 'A playlist added now takes effect 3 hours later.';
  if (!$('ytNote').textContent.startsWith('Added.') || focus) $('ytNote').textContent = note;
  const ul = $('ytList'); if (!changed(ul, JSON.stringify(list.map(p => [p.id, p.name, p.count, p.pending, p.activeAt])))) return; ul.replaceChildren();
  if (!list.length) ul.append(E('li', { className: 'muted', textContent: 'No playlists yet.' }));
  list.forEach(p => { const name = p.name || `Playlist ${p.id}`, when = new Date(p.activeAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), box = E('span', { className: 'rowbtns' });
    if (p.count !== null) box.append(E('span', { className: 'chip', textContent: `${p.count} video${p.count === 1 ? '' : 's'}` }));
    if (p.pending) box.append(E('span', { className: 'chip warn', textContent: `Takes effect at ${when}` })); else if (document.documentElement.classList.contains('android')) box.append(E('span', { className: 'chip ok', textContent: 'open' })); else { const a = E('a', { className: 'chip ok chiplink', textContent: 'open', href: `https://www.youtube.com/playlist?list=${encodeURIComponent(p.id)}`, target: '_blank', rel: 'noopener' }); a.setAttribute('aria-label', `Open ${p.name || 'playlist'} on YouTube`);
      if (window.focusApi) a.addEventListener('click', e => { e.preventDefault(); window.focusApi.action('openPlaylist', p.id); }); box.append(a); } // desktop: your default browser; extension: a new tab
    const rm = E('button', { className: 'btn sm' + (p.pending ? '' : ' danger'), textContent: p.pending ? 'Cancel' : 'Remove' }); rm.setAttribute('aria-label', `${p.pending ? 'Cancel' : 'Remove'} ${name}`);
    rm.onclick = async () => { const r = await api.action('ytRemove', p.id); $('ytErr').textContent = r.ok ? '' : r.error; $('ytNote').textContent = ''; };
    box.append(rm); const a = E('span', { className: 'strong', textContent: name }); if (!p.name) a.title = 'The name and video count appear after you open the playlist once in your browser.';
    ul.append(E('li', {}, a, box)); });
}
window.renderSites = function (s) {
  const ul = $('siteList'), open = s.sites.map(r => (openUntil(s, r.domain) > s.now ? 1 : 0)).join('');
  if (changed(ul, JSON.stringify(s.sites) + open)) {
  ul.replaceChildren();
  if (!s.sites.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No sites yet. Add one above.'; ul.append(li); }
  // unlocked sites first (with a live countdown); the others keep their usual order
  const isOpen = r => openUntil(s, r.domain) > s.now, order = [...s.sites.filter(isOpen), ...s.sites.filter(r => !isOpen(r))];
  order.forEach(r => { const li = document.createElement('li'), name = document.createElement('span'), box = document.createElement('span');
    name.textContent = r.domain; const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = r.includeSubdomains; cb.setAttribute('aria-label', `Include subdomains of ${r.domain}`);
    cb.onchange = async () => { const res = await api.action('setSubdomains', { domain: r.domain, includeSubdomains: cb.checked }); if (res.ok) siteErr.textContent = ''; else { cb.checked = true; gateRefused(r.domain, res.error); } };
    const lab = document.createElement('label'); lab.className = 'switch'; lab.append(cb, ' subdomains ');
    const rm = document.createElement('button'); rm.className = 'btn sm danger'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove ${r.domain}`);
    rm.onclick = () => { // asks first, in the row: removing is for good, not just for the unlock
      const keep = [...box.childNodes], go = document.createElement('button'), no = document.createElement('button'), msg = document.createElement('span');
      go.className = 'btn sm danger'; go.textContent = 'Remove'; no.className = 'btn sm'; no.textContent = 'Cancel'; msg.className = 'cfm'; msg.setAttribute('role', 'alert'); msg.textContent = `Stop blocking ${r.domain} for good? It stays open after the unlock ends.`;
      box.replaceChildren(msg, go, no); li.classList.add('confirming'); no.focus();
      no.onclick = () => { box.replaceChildren(...keep); li.classList.remove('confirming'); rm.focus(); };
      go.onclick = async () => { const res = await api.action('removeSite', r.domain); if (res.ok) siteErr.textContent = ''; else { gateRefused(r.domain, res.error); no.onclick(); } };
    };
    const until = openUntil(s, r.domain); if (until > s.now) { const c = document.createElement('span'); c.className = 'chip ok nocheck'; c.dataset.until = String(until); c.textContent = `unlocked · ${leftOf(until - s.now)} left`; c.title = 'Unlocked by the quiz or challenges: you can remove it or turn its subdomains off now.'; name.append(document.createElement('br'), c); li.classList.add('open'); }
    box.className = 'rowbtns'; name.className = 'strong'; box.append(lab, rm); li.append(name, box); ul.append(li); });
  }
  ul.querySelectorAll('[data-until]').forEach(c => { const t = `unlocked · ${leftOf(+c.dataset.until - s.now)} left`; if (c.textContent !== t) c.textContent = t; });
  renderYt(s);
  const ex = $('extList'); if (!ex) return; ex.replaceChildren(); const li = document.createElement('li');
  li.textContent = s.extensions.length ? [...new Set(s.extensions.map(n => String(n).replace(/\s+\d[\d.]*$/, '')))].join(' · ') : 'No browser extension connected.'; ex.append(li); // names only, no version numbers
  if ($('intercepts')) $('intercepts').textContent = `Blocked-site visits recorded today: ${s.interceptionsToday}`;
};

})();
