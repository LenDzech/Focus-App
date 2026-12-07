// Settings > Phone sync: pair a phone (QR code and typed code), see paired phones and whether each is connected, forget one.
(() => {
  const $ = id => document.getElementById(id), api = window.focusApi; if (!$('phoneCard')) return;
  let view = null, tick = null;
  const ago = t => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
  const setQr = svg => { const img = $('phoneQr'), src = 'data:image/svg+xml;base64,' + btoa(svg); if (img.getAttribute('src') !== src) img.src = src; };
  function render(v) {
    view = v; if (!v) return;
    const list = $('phoneList'), sig = JSON.stringify(v.phones.map(p => [p.id, p.name, p.connected, ago(p.lastSeen)]));
    if (list.__sig !== sig) { list.__sig = sig; list.replaceChildren();
      if (!v.phones.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No phone is paired yet.'; list.append(li); }
      for (const p of v.phones) { const li = document.createElement('li'), name = document.createElement('strong'), chip = document.createElement('span'), when = document.createElement('span'), b = document.createElement('button');
        name.textContent = p.name; chip.className = 'chip' + (p.connected ? ' ok' : ''); chip.textContent = p.connected ? 'Connected' : 'Not connected'; when.className = 'muted'; when.textContent = p.connected ? '' : `Last seen ${ago(p.lastSeen)}`;
        b.className = 'btn sm'; b.type = 'button'; b.textContent = 'Forget'; b.setAttribute('aria-label', `Forget ${p.name}`);
        b.onclick = async () => { if (!confirm(`Forget ${p.name}? It will stop syncing until you pair it again. Nothing is deleted from either device.`)) return; const r = await api.action('phoneForget', p.id); $('phoneErr').textContent = r.ok ? '' : r.error; };
        li.append(name, ' ', chip, ' ', when, b); list.append(li); } }
    const pr = v.pairing; $('phonePairBox').hidden = !pr; $('phonePairRow').hidden = !!pr;
    if (pr) { setQr(pr.qrSvg); $('phoneCode').textContent = pr.display; }
    clearInterval(tick); const when = () => { if (!view?.pairing) return; const s = Math.max(0, Math.round((view.pairing.expiresAt - Date.now()) / 1000)); $('phonePairWhen').textContent = `This code works once and expires in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.`; };
    if (pr) { when(); tick = setInterval(when, 1000); }
    $('phoneNet').textContent = v.error ? v.error : v.listening ? `Listening on your local network${pr && pr.hosts.length ? ` at ${pr.hosts.join(', ')}` : ''}, port ${pr ? pr.port : ''}`.replace(/, port $/, '') + '.' : 'Not listening on the network (no phone is paired).';
  }
  $('phonePair').addEventListener('click', async () => { const r = await api.action('phonePair'); $('phoneErr').textContent = r.ok ? '' : r.error; if (r.ok) { render(r.value); $('phoneCode').focus?.(); } });
  $('phonePairCancel').addEventListener('click', async () => { await api.action('phonePairCancel'); $('phonePair').focus(); });
  api.onState(s => render(s.phoneSync)); api.getState().then(s => render(s.phoneSync));
})();
