(() => {
const siteErr = $('siteErr');
$('siteAdd').addEventListener('click', async () => { const r = await api.action('addSite', { domain: $('siteIn').value, includeSubdomains: $('siteSub').checked }); siteErr.textContent = r.ok ? '' : r.error; if (r.ok) $('siteIn').value = ''; });
$('siteIn').addEventListener('keydown', e => e.key === 'Enter' && $('siteAdd').click());
// Removing a site, or no longer covering its subdomains, needs the same website gate as visiting it (checked again by the core).
const openUntil = (s, domain) => { const u = ((s.quiz && s.quiz.unlocks) || []).filter(x => x.site === domain || x.site === '*'); return u.length ? Math.max(...u.map(x => x.until)) : 0; };
function gateRefused(domain, error) {
  siteErr.replaceChildren(error + ' ');
  const b = document.createElement('button'); b.className = 'btn sm'; b.textContent = `Unlock ${domain} with a quiz`;
  b.onclick = () => { (window.selectTab || (() => {}))('quiz'); window.setQuizSite && window.setQuizSite(domain); const q = document.getElementById('quizStart'); q && q.focus(); };
  siteErr.append(b);
}
window.renderSites = function (s) {
  const ul = $('siteList'), open = s.sites.map(r => (openUntil(s, r.domain) > s.now ? 1 : 0)).join('');
  if (changed(ul, JSON.stringify(s.sites) + open)) {
  ul.replaceChildren();
  if (!s.sites.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No sites yet. Add one above.'; ul.append(li); }
  s.sites.forEach(r => { const li = document.createElement('li'), name = document.createElement('span'), box = document.createElement('span');
    name.textContent = r.domain; const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = r.includeSubdomains; cb.setAttribute('aria-label', `Include subdomains of ${r.domain}`);
    cb.onchange = async () => { const res = await api.action('setSubdomains', { domain: r.domain, includeSubdomains: cb.checked }); if (res.ok) siteErr.textContent = ''; else { cb.checked = true; gateRefused(r.domain, res.error); } };
    const lab = document.createElement('label'); lab.className = 'switch'; lab.append(cb, ' subdomains ');
    const rm = document.createElement('button'); rm.className = 'btn sm danger'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove ${r.domain}`);
    rm.onclick = async () => { const res = await api.action('removeSite', r.domain); if (res.ok) siteErr.textContent = ''; else gateRefused(r.domain, res.error); };
    const unlocked = openUntil(s, r.domain) > s.now; if (unlocked) { const c = document.createElement('span'); c.className = 'chip ok nocheck'; c.textContent = 'unlocked'; c.title = 'Unlocked by the quiz or challenges: you can remove it or turn its subdomains off now.'; box.append(c); }
    box.className = 'rowbtns'; name.className = 'strong'; box.append(lab, rm); li.append(name, box); ul.append(li); });
  }
  const ex = $('extList'); if (!ex) return; ex.replaceChildren(); const li = document.createElement('li');
  li.textContent = s.extensions.length ? `Connected: ${s.extensions.join(', ')}` : 'No browser extension connected.'; const chip = document.createElement('span'); chip.className = 'chip' + (s.extensions.length ? '' : ' warn'); chip.textContent = s.extensions.length ? 'connected' : 'not connected'; li.append(chip); ex.append(li);
  if ($('intercepts')) $('intercepts').textContent = `Blocked-site visits recorded today: ${s.interceptionsToday}`;
};

})();
