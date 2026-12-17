// Sites tab on the phone: turning the gate on (with the restricted-settings step for apps installed outside a store), and the apps to gate.
(() => {
  const $ = id => document.getElementById(id), B = window.focusBlock; if (!$('blockSetup') || !B) return;
  let installed = null;
  const msg = (t, err) => { $('appsMsg').textContent = t || ''; $('appsMsg').className = err ? 'err' : 'muted'; };
  async function status() {
    const st = await B.status(); const on = !!st.enabled;
    $('blockState').textContent = st.unavailable ? 'Not available here' : on ? (st.running ? 'On' : 'Starting…') : 'Off'; $('blockState').className = 'chip' + (on ? ' ok' : ' warn');
    $('blockNeed').hidden = on || !!st.unavailable; $('blockSteps').hidden = on;
    $('blockText').textContent = st.unavailable ? 'Blocking is not available on this device.' : on ? (st.running ? 'Blocked sites and apps open their gate here.' : 'Turned on; starting…') : 'Nothing is blocked on this phone yet. Turn on the Focus gate in Android settings.';
  }
  function renderList() {
    const list = $('appList'), apps = B.apps(); list.replaceChildren(); $('appsCount').textContent = `${apps.length} app${apps.length === 1 ? '' : 's'} gated`;
    if (!apps.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No apps yet. Add the social media apps you want to gate.'; list.append(li); }
    for (const a of apps) { const li = document.createElement('li'), n = document.createElement('strong'), b = document.createElement('button');
      n.textContent = a.label; b.className = 'btn sm'; b.type = 'button'; b.textContent = 'Remove'; b.setAttribute('aria-label', `Remove ${a.label}`);
      b.onclick = async () => { try { await B.remove(a.pkg); msg(`${a.label} is no longer gated.`); } catch (e) { msg(e.message, true); } renderList(); };
      li.append(n, b); list.append(li); }
  }
  async function openPicker() {
    $('appSheet').hidden = false; $('appSearch').value = ''; $('appSearch').focus(); if (!installed) { $('appChoices').textContent = 'Loading your apps…'; installed = await B.installed(); } drawChoices();
  }
  function drawChoices() {
    const q = $('appSearch').value.trim().toLowerCase(), have = new Set(B.apps().map(a => a.pkg)), box = $('appChoices'); box.replaceChildren();
    const all = (installed || []).filter(a => !have.has(a.pkg) && (!q || a.label.toLowerCase().includes(q)));
    const sug = all.filter(a => B.suggested.includes(a.pkg)), rest = all.filter(a => !B.suggested.includes(a.pkg));
    const group = (title, items) => { if (!items.length) return; const h = document.createElement('h3'); h.textContent = title; box.append(h);
      for (const a of items) { const b = document.createElement('button'); b.type = 'button'; b.className = 'appchoice'; b.textContent = a.label;
        b.onclick = async () => { await B.add(a); renderList(); drawChoices(); msg(`${a.label} is now gated.`); }; box.append(b); } };
    group('Social media on this phone', sug); group(q ? 'Matching apps' : 'All apps', rest);
    if (!box.children.length) box.textContent = installed && installed.length ? 'No other apps match.' : 'No apps found.';
  }
  $('blockOpen').addEventListener('click', () => B.openAccessibility());
  $('blockInfo').addEventListener('click', () => B.openAppInfo());
  $('appAdd').addEventListener('click', openPicker);
  $('appSearch').addEventListener('input', drawChoices);
  $('appDone').addEventListener('click', () => { $('appSheet').hidden = true; $('appAdd').focus(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('appSheet').hidden) $('appDone').click(); });
  status(); renderList(); document.addEventListener('visibilitychange', () => { if (!document.hidden) status(); });
  chrome.storage.onChanged.addListener(ch => { if (ch.phoneApps) renderList(); });
})();
