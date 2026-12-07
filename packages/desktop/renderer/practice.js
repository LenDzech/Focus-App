(() => {
// Practice screen (desktop): a separate 90-active-minute session in chosen tools. Never an unlock route.
let pr = null, prBusy = false;
const P = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
const pm = ms => `${Math.floor(ms / 60000)} min ${String(Math.floor(ms / 1000) % 60).padStart(2, '0')} s`;
async function prPull() { if (prBusy) return; prBusy = true; try { const r = await api.action('practiceState'); if (r.ok) { pr = r.value; prDraw(); } } finally { prBusy = false; } }
window.renderPractice = () => { const p = $('view-practice'); if (p && !p.hidden) prPull(); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-practice') setTimeout(prPull, 0); });
$('prStart').addEventListener('click', async () => { const r = await api.action('practiceStart'); $('prErr').textContent = r.ok ? '' : r.error; prPull(); });
$('prStop').addEventListener('click', async () => { await api.action('practiceStop'); prPull(); });
$('aaAdd').addEventListener('click', async () => { const r = await api.action('practiceToolAdd', { kind: 'app', name: $('aaName').value, process: $('aaProc').value }); $('prToolErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('aaName').value = $('aaProc').value = ''; prPull(); } });
$('awAdd').addEventListener('click', async () => { const r = await api.action('practiceToolAdd', { kind: 'website', name: $('awName').value, host: $('awHost').value }); $('prToolErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('awName').value = $('awHost').value = ''; prPull(); } });
function prDraw() {
  const s = pr.session; $('prSupport').textContent = pr.supported ? pr.supportNote : `Not available here: ${pr.supportNote}`; $('prBar').style.width = `${s ? Math.min(100, (s.activeMs / pr.target) * 100) : 0}%`;
  $('prText').textContent = s ? `${Math.floor(s.activeMs / 60000)} of ${Math.round(pr.target / 60000)} active minutes` : 'No session running.';
  $('prState').textContent = !s ? '' : s.paused === 'idle' ? 'Paused: no keyboard or mouse activity for 5 minutes.' : s.paused === 'outside' ? 'Paused: the front window is not one of your selected tools.' : s.paused === 'unsupported' ? 'Paused: this system cannot show which window is in front.' : `Counting${s.current ? ` in ${s.current}` : ''}.`;
  $('prStart').hidden = !!s; $('prStart').disabled = !pr.supported; $('prStop').hidden = !s;
  const per = $('prPer'); if (changed(per, JSON.stringify(s ? s.perTool.map(t => t.name + Math.floor(t.ms / 1000)) : []))) { per.replaceChildren(); if (s) s.perTool.forEach(t => per.append(P('li', {}, P('span', { textContent: t.name }), P('span', { className: 'chip', textContent: pm(t.ms) })))); }
  const tools = $('prTools'); if (changed(tools, JSON.stringify(pr.tools.map(t => [t.id, t.selected])))) { tools.replaceChildren();
    pr.tools.forEach(t => { const cb = P('input', { type: 'checkbox', checked: t.selected }); cb.setAttribute('aria-label', `Count time in ${t.name}`); cb.onchange = async () => { const r = await api.action('practiceToolToggle', { id: t.id, selected: cb.checked }); if (!r.ok) $('prToolErr').textContent = r.error; };
      const li = P('li', {}, P('label', {}, cb, ` ${t.name} `, P('span', { className: 'chip', textContent: t.kind === 'website' ? `website: ${t.hosts.join(', ')}` : t.preset ? 'built in' : `app: ${t.processes.join(', ')}` })));
      if (!t.preset) { const rm = P('button', { className: 'btn', textContent: 'Remove' }); rm.setAttribute('aria-label', `Remove ${t.name}`); rm.onclick = async () => { await api.action('practiceToolRemove', t.id); prPull(); }; li.append(rm); } tools.append(li); }); }
  const rec = $('prRecent'); if (changed(rec, JSON.stringify(pr.recent))) { rec.replaceChildren(); if (!pr.recent.length) rec.append(P('li', { className: 'muted', textContent: 'Nothing recorded yet.' }));
    pr.recent.forEach(x => rec.append(P('li', {}, P('span', { textContent: new Date(x.endedAt).toLocaleString() }), P('span', { className: 'chip' + (x.completed ? ' ok' : ' warn'), textContent: `${Math.round(x.activeMs / 60000)} min${x.completed ? ' (completed)' : ' (stopped early)'}` })))); }
}
})();
