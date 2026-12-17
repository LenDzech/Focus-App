// Settings > Updates on the desktop app: shows what's installed, what's ready, and runs the check, install and switch.
(() => {
  const $ = id => document.getElementById(id); if (!$('updatesCard') || !window.focusApi) return; const api = window.focusApi;
  const ago = t => { if (!t) return 'Never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const chip = (t, tone = '') => { const c = document.createElement('span'); c.className = 'chip' + (tone ? ' ' + tone : ''); c.textContent = t; return c; };
  let key = '', openedFor = null;
  window.renderUpdates = s => { const u = s && s.updates; $('updatesCard').hidden = !u; if (!u) return;
    $('updAuto').checked = u.enabled; $('updInstalled').textContent = u.installed; $('updChecked').textContent = ago(u.lastChecked);
    const newer = u.status === 'ready' || u.status === 'manual' || u.status === 'downloading'; $('updLatest').textContent = u.latest || '–'; $('updLatestLabel').textContent = u.status === 'ready' ? 'Ready' : newer ? 'Available' : 'Latest';
    if (u.status === 'ready' && u.latest !== openedFor) { openedFor = u.latest; $('updatesCard').open = true; } // opens by itself once per ready version
    $('updChip').hidden = u.status !== 'ready'; $('updReady').hidden = u.status !== 'ready'; $('updReadyText').replaceChildren(Object.assign(document.createElement('b'), { textContent: `Version ${u.latest} is ready.` }), ' It installs when you restart Focus. Your timer, sites and questions are kept.');
    $('updManual').hidden = u.status !== 'manual'; $('updManualText').textContent = u.kind === 'deb' ? `Version ${u.latest} is available. Installs from a .deb package update through the package file: download it and open it to install.` : `Version ${u.latest} is available. Download it from the release page.`;
    const k = [u.status, u.enabled, u.kind, u.latest].join('|'); if (k !== key && $('updChips')) { key = k; const ch = $('updChips'); ch.replaceChildren(u.enabled ? chip('Automatic checks on', 'ok') : chip('Automatic checks off'), chip(u.kind === 'windows' ? 'Installs itself' : u.kind === 'appimage' ? 'Installs itself (AppImage)' : u.kind === 'deb' ? 'Download to update (.deb)' : 'Development build')); }
    $('updStatus').textContent = u.status === 'checking' ? 'Checking…' : u.status === 'downloading' ? `Downloading ${u.latest}… ${u.progress}%` : u.status === 'current' ? 'Focus is up to date.' : u.status === 'error' ? u.error : u.error || '';
    $('updCheck').disabled = u.status === 'checking' || u.status === 'downloading'; $('updNotes').textContent = u.notes || 'No notes for this release.'; $('updNotesBtn').hidden = !u.notes; };
  $('updAuto').addEventListener('change', e => api.action('updatesEnabled', e.target.checked));
  $('updNotesBtn').addEventListener('click', e => { const open = e.currentTarget.getAttribute('aria-expanded') !== 'true'; e.currentTarget.setAttribute('aria-expanded', String(open)); $('updNotes').hidden = !open; });
  $('updCheck').addEventListener('click', () => api.action('updatesCheck'));
  $('updDownload').addEventListener('click', () => api.action('updatesDownload'));
  $('updInstall').addEventListener('click', async () => { const r = await api.action('updatesInstall'); if (!r.ok) $('updStatus').textContent = r.error; });
})();
