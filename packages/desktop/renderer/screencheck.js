(() => {
// Optional screen checks (desktop only). Everything shown here comes from the screen-check service; no picture or text ever reaches this page.
let sc = null, busy = false; const LABEL = { related: 'Related', 'possibly-unrelated': 'Possibly unrelated', unreadable: 'Unreadable', 'on-task': 'On task (your correction)', 'off-task': 'Off task (you confirmed)' };
const S = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
async function pull() { if (busy) return; busy = true; try { const r = await api.action('screenState'), st = await api.action('studyState'); if (r.ok && st.ok) { sc = r.value; sc.materials = st.value.materials; draw(); } } finally { busy = false; } }
window.renderScreen = s => { const on = !!(s.screenCheck && s.screenCheck.on); $('scChip').hidden = !on; if (on) $('scChip').lastChild.nodeValue = s.screenCheck.checking ? 'Checking screen now' : 'Screen checks on'; const p = $('view-focus'); if (p && !p.hidden) pull(); };
$('scOn').addEventListener('click', async () => { const r = await api.action('screenEnable', { kind: $('scKind').value, materialId: $('scMat').value, words: $('scWords').value, intervalMin: +$('scInt').value }); $('scErr').textContent = r.ok ? '' : r.error; pull(); });
$('scStop').addEventListener('click', async () => { await api.action('screenDisable'); pull(); });
$('scClear').addEventListener('click', async () => { await api.action('screenClear'); pull(); });
function draw() {
  $('scSupport').textContent = sc.supported ? sc.supportNote : `Not available here: ${sc.supportNote}`; $('scOn').disabled = !sc.supported;
  const on = !!sc.session; $('scOff').hidden = on; $('scOnBox').hidden = !on;
  if (on) $('scText').textContent = `${sc.checking ? 'Checking now.' : `On for this ${sc.session.kind === 'focus' ? 'Focus' : 'practice'} session. Next check in about ${Math.max(1, Math.ceil(sc.session.nextInMs / 60000))} min.`} Comparing with ${sc.session.source} (${sc.session.keywords} words).`;
  const ints = $('scInt'); if (changed(ints, JSON.stringify(sc.intervals))) { ints.replaceChildren(...sc.intervals.map(m => S('option', { value: m, textContent: `${m} minutes` }))); ints.value = sc.intervalMin; }
  const mat = $('scMat'); if (changed(mat, JSON.stringify(sc.materials.map(m => m.id)))) { const cur = mat.value; mat.replaceChildren(S('option', { value: '', textContent: 'Only the task words below' }), ...sc.materials.map(m => S('option', { value: m.id, textContent: m.name }))); mat.value = cur; }
  const ul = $('scFlags'); if (!changed(ul, JSON.stringify(sc.flags))) return; ul.replaceChildren(); if (!sc.flags.length) ul.append(S('li', { className: 'muted', textContent: 'No checks recorded.' }));
  sc.flags.forEach(f => { const li = S('li', { className: 'matrow' }), when = new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.append(S('div', {}, S('strong', { textContent: `${when} · ${LABEL[f.effective]}` }), S('div', { className: 'muted', textContent: f.label === 'unreadable' ? 'Too little readable text on screen to compare.' : `${f.hits} of ${f.checked} material words were visible.` })));
    if (f.label !== 'unreadable') { const box = S('div', { className: 'rowbtns' }), mk = (t, c, aria) => { const b = S('button', { className: 'btn', textContent: t }); b.setAttribute('aria-label', aria); b.setAttribute('aria-pressed', String(f.correction === c)); b.onclick = async () => { const r = await api.action('screenReview', { id: f.id, correction: f.correction === c ? null : c }); if (!r.ok) $('scErr').textContent = r.error; pull(); }; return b; };
      box.append(mk('Label is right', 'right', `The ${when} label is right`), mk('Label is wrong', 'wrong', `The ${when} label is wrong`)); li.append(box); }
    ul.append(li); });
}
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-focus') setTimeout(pull, 0); });
})();
