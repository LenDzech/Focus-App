// Phone navigation: a bottom bar with Today (the timer page) and the main page's sections.
(() => {
  const SECTIONS = [['sites', 'Sites'], ['study', 'Study'], ['quiz', 'Quiz'], ['insights', 'Insights'], ['settings', 'Settings']];
  const icon = id => (window.TAB_ICONS && window.TAB_ICONS[id]) || '';
  const link = (href, id, label, current) => { const a = document.createElement('a'); a.href = href; a.className = 'navlink'; a.dataset.id = id;
    a.innerHTML = icon(id) + '<span class="lbl"></span>'; a.querySelector('.lbl').textContent = label; if (current) a.setAttribute('aria-current', 'page'); return a; };
  const go = (e, a) => { e.preventDefault(); const f = window.__focusFlush ? window.__focusFlush() : Promise.resolve(); f.then(() => { location.href = a.getAttribute('href'); }); };
  const tabs = document.getElementById('tabs');
  if (tabs) { // main page: Today goes in front of the section tabs
    const a = link('index.html', 'today', 'Today', false); a.addEventListener('click', e => go(e, a)); tabs.before(a);
  } else { // Today page: its own bar
    const nav = document.createElement('nav'); nav.className = 'pnav'; nav.setAttribute('aria-label', 'Sections');
    nav.append(link('index.html', 'today', 'Today', true), ...SECTIONS.map(([id, label]) => link('app.html#' + id, id, label, false)));
    nav.querySelectorAll('a:not([aria-current])').forEach(a => a.addEventListener('click', e => go(e, a)));
    document.body.append(nav);
  }
})();
