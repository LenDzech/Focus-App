(() => {
// Materials screen (desktop only): files and topics, optional AI helper, per-upload consent, draft review, privacy log, delete-all.
const M = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
let chOpen = null, mat = null, matBusy = false, pending = null, editing = null, aiLoaded = false, matSig = '', editKey = '';
const kb = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)), KIND = { markdown: 'Markdown', text: 'Text', code: 'Source code', pdf: 'PDF', docx: 'Word', image: 'Image (OCR)', topic: 'Typed topic' };
async function pull(force) { if (force) matSig = ''; if (matBusy && !force) return; matBusy = true; try { const r = await api.action('studyState'); if (r.ok) { mat = r.value; const sig = JSON.stringify({ m: mat.materials, d: mat.drafts, a: mat.ai, l: mat.consentLog, r: mat.requiresConsent, b: !!mat.busy }); if (sig !== matSig) { matSig = sig; draw(); } else $('busy').textContent = mat.busy ? `${mat.busy.label}${mat.busy.total > 1 ? ` (${mat.busy.done} of ${mat.busy.total})` : ''}` : $('busy').textContent; } } finally { matBusy = false; } }
const visible = () => !$('view-materials').hidden;
window.renderMaterials = () => { if (visible()) pull(false); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-materials') setTimeout(() => pull(true), 0); });

$('matPick').addEventListener('click', async () => { $('matErr').textContent = ''; const r = await api.action('studyPickFile'); if (!r.ok) $('matErr').textContent = r.error; pull(true); });
$('topicAdd').addEventListener('click', async () => { const r = await api.action('studyAddTopic', { text: $('topicIn').value }); $('matErr').textContent = r.ok ? '' : r.error; if (r.ok) $('topicIn').value = ''; pull(true); });
$('topicIn').addEventListener('keydown', e => e.key === 'Enter' && $('topicAdd').click());

// ---- AI helper ----
const PRESETS = { local: { format: 'openai', baseUrl: 'http://127.0.0.1:11434/v1' }, cloud: { format: 'anthropic', baseUrl: 'https://api.anthropic.com' } };
function drawAi() {
  const ai = mat.ai, k = $('aiKind'); if (!aiLoaded) { aiLoaded = true; k.value = ai.kind === 'cloud' && ai.baseUrl && !ai.baseUrl.startsWith('http://127') ? 'cloud' : ai.kind; $('aiFormat').value = ai.format; $('aiUrl').value = ai.baseUrl; $('aiModel').value = ai.model; }
  $('aiFields').hidden = k.value === 'none'; $('aiKeyRow').hidden = k.value === 'none'; $('aiDetect').hidden = k.value !== 'local'; $('aiClearKey').hidden = !ai.hasKey;
  $('aiKeyNote').textContent = ai.hasKey ? (ai.keyStoredSecurely ? 'A key is saved, encrypted by your operating system.' : 'A key is held in memory only (secure storage is not available here) and is forgotten when you quit.') : '';
  $('aiNote').textContent = ai.kind === 'none' ? 'No AI helper: use manual entry on the Study tab.' : ai.kind === 'local' ? 'Questions are generated on this computer. Nothing leaves it.' : 'Online service: you will be asked to agree before each upload is sent.';
}
$('aiKind').addEventListener('change', () => { const p = PRESETS[$('aiKind').value]; if (p) { $('aiFormat').value = p.format; $('aiUrl').value = p.baseUrl; } drawAi(); });
$('aiDetect').addEventListener('click', async () => { const r = await api.action('aiDetect', { baseUrl: $('aiUrl').value || undefined }); const dl = $('aiModels'); dl.replaceChildren(); if (r.ok && r.value.length) { r.value.forEach(m => dl.append(M('option', { value: m }))); if (!$('aiModel').value) $('aiModel').value = r.value[0]; $('aiErr').textContent = ''; $('aiNote').textContent = `Found ${r.value.length} model(s) on this computer.`; } else $('aiErr').textContent = 'No models found. Start Ollama (or a similar app) and pull a model first.'; });
$('aiSave').addEventListener('click', async () => { const kind = $('aiKind').value, r = await api.action('aiSet', { config: kind === 'none' ? { kind: 'none' } : { kind, format: $('aiFormat').value, baseUrl: $('aiUrl').value, model: $('aiModel').value }, apiKey: $('aiKey').value || undefined }); $('aiErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('aiKey').value = ''; aiLoaded = false; } pull(true); });
$('aiClearKey').addEventListener('click', async () => { await api.action('aiSet', { config: {}, clearKey: true }); pull(true); });

// ---- material list and consent ----
function drawMaterials() {
  window.setTabCount && setTabCount('materials', mat.materials.length || null); const ul = $('matList'); ul.replaceChildren(); if (!mat.materials.length) ul.append(M('li', { className: 'muted', textContent: 'No material yet.' }));
  mat.materials.forEach(m => { const li = M('li', { className: 'matrow' }), info = M('div', {}, M('strong', { textContent: m.name }), M('div', { className: 'muted', textContent: `${KIND[m.kind]} · ${m.sections} section${m.sections === 1 ? '' : 's'}${m.pages ? ` · ${m.pages} pages` : ''} · ${kb(m.chars)} characters${m.activated ? ` · ${m.activated} questions activated` : ''}` }));
    m.warnings.forEach(w => info.append(M('div', { className: 'muted', textContent: w })));
    info.append(M('div', { className: 'muted', textContent: m.challenge && m.challenge.enabled ? `Challenges are ON for this material (${m.challenge.kinds.join(', ')}).` : 'Challenges: off. This material is not used to unlock sites.' }));
    const cnt = M('input', { type: 'number', min: 3, max: 60, value: 20 }); cnt.setAttribute('aria-label', `Number of questions from ${m.name}`); cnt.style.width = '70px';
    const go = M('button', { className: 'btn primary', textContent: 'Generate questions', disabled: mat.ai.kind === 'none' || !!mat.busy }); go.setAttribute('aria-label', `Generate questions from ${m.name}`);
    if (mat.ai.kind === 'none') go.title = 'Choose an AI helper first, or enter questions on the Study tab';
    go.onclick = () => ask(m, +cnt.value || 20); const del = M('button', { className: 'btn', textContent: 'Delete' }); del.setAttribute('aria-label', `Delete ${m.name}`); del.onclick = async () => { await api.action('studyDelete', m.id); pull(true); };
    const chBtn = M('button', { className: 'btn', textContent: 'Challenges' }); chBtn.setAttribute('aria-label', `Challenges for ${m.name}`); chBtn.setAttribute('aria-expanded', String(chOpen === m.id)); chBtn.onclick = () => { chOpen = chOpen === m.id ? null : m.id; matSig = ''; draw(); };
    li.append(info, M('div', { className: 'rowbtns' }, cnt, go, chBtn, del)); if (chOpen === m.id) li.append(challengePanel(m)); ul.append(li); });
}
const KINDS = [['code', 'Coding'], ['math', 'Math'], ['networking', 'Networking labs'], ['other', 'Other']];
function challengePanel(m) {
  const on = m.challenge && m.challenge.enabled, box = M('div', { className: 'chpanel' }), kinds = M('div', { className: 'kinds', role: 'group' }), err = M('p', { className: 'err', role: 'alert' }); kinds.setAttribute('aria-label', 'Kinds of challenge for this material');
  const boxes = KINDS.map(([k, label]) => { const cb = M('input', { type: 'checkbox', checked: on ? m.challenge.kinds.includes(k) : false, disabled: !!on }); cb.dataset.kind = k; kinds.append(M('label', {}, cb, ` ${label}`)); return cb; });
  box.append(M('p', { className: 'muted', textContent: 'You decide whether this material is suitable for challenges. Nothing is switched on for you. When it is on, challenges made from it can unlock a site (not during Focus Mode or a cooldown).' }), kinds);
  const btn = M('button', { className: on ? 'btn' : 'btn primary', textContent: on ? 'Turn challenges off' : 'Turn challenges on' }); btn.onclick = async () => { const r = await api.action('challengeUse', { id: m.id, enabled: !on, kinds: boxes.filter(b => b.checked).map(b => b.dataset.kind) }); if (r.ok) { matSig = ''; pull(true); } else err.textContent = r.error; };
  const row = M('div', { className: 'form' }, btn); if (on && mat.ai.kind !== 'none') { const n = M('input', { type: 'number', min: 1, max: 10, value: 3 }); n.setAttribute('aria-label', 'How many challenges to generate'); n.style.width = '64px'; const g = M('button', { className: 'btn primary', textContent: 'Generate challenges', disabled: !!mat.busy }); g.onclick = () => ask(m, +n.value || 3, 'challenge'); row.append(n, g); }
  box.append(row, err); return box;
}
function ask(m, count, mode = 'questions') { $('matErr').textContent = ''; if (!mat.requiresConsent) { run(m, count, false, mode); return; } pending = { m, count, mode };
  const host = (() => { try { return new URL(mat.ai.baseUrl).host; } catch { return mat.ai.baseUrl; } })();
  $('consentText').textContent = `You are about to send "${m.name}" (${m.sections} section${m.sections === 1 ? '' : 's'}, about ${kb(m.chars)} characters of text) to ${host} using the model ${mat.ai.model}. It will be handled under that service's own terms. Nothing else from your computer is sent.`;
  $('consentLabel').textContent = `I agree to send this ${m.kind === 'topic' ? 'topic' : 'upload'} to ${host}`; $('consentBox').checked = false; $('consentGo').disabled = true; $('consentCard').hidden = false; $('consentBox').focus(); }
$('consentBox').addEventListener('change', () => { $('consentGo').disabled = !$('consentBox').checked; });
$('consentCancel').addEventListener('click', () => { pending = null; $('consentCard').hidden = true; });
$('consentGo').addEventListener('click', () => { const p = pending; pending = null; $('consentCard').hidden = true; if (p) run(p.m, p.count, true, p.mode); });
async function run(m, count, consent, mode = 'questions') { $('busy').textContent = `Generating ${mode === 'challenge' ? 'challenges' : 'questions'} from ${m.name}…`; const r = await api.action(mode === 'challenge' ? 'challengeGenerate' : 'studyGenerate', { id: m.id, count, consent }); $('busy').textContent = ''; $('matErr').textContent = r.ok ? '' : r.error; pull(true); }

// ---- drafts ----
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
function qView(d, q, i) {
  const li = M('li', { className: 'dq' }); if (editing && editing.id === d.id && editing.i === i) return editForm(d, q, i);
  li.append(M('div', {}, M('span', { className: 'chip', textContent: q.type === 'mc' ? 'choice' : 'short answer' }), ' ', M('strong', { textContent: q.prompt })));
  if (q.type === 'mc') { const ol = M('ul', { className: 'opts' }); q.options.forEach((o, k) => ol.append(M('li', { className: k === q.answer ? 'good' : '', textContent: (k === q.answer ? '✓ ' : '') + o }))); li.append(ol); } else li.append(M('div', { className: 'good', textContent: `Accepted: ${q.answers.join(' / ')}` }));
  if (q.explanation) li.append(M('div', { className: 'muted', textContent: q.explanation })); if (q.source) li.append(M('div', { className: 'muted', textContent: `Source: ${q.source}` }));
  const ed = M('button', { className: 'btn', textContent: 'Edit' }); ed.setAttribute('aria-label', `Edit question: ${q.prompt.slice(0, 40)}`); ed.onclick = () => { editing = { id: d.id, i }; editKey = ''; draw(); };
  const rm = M('button', { className: 'btn', textContent: 'Remove' }); rm.setAttribute('aria-label', `Remove question: ${q.prompt.slice(0, 40)}`); rm.onclick = async () => { await api.action('draftRemove', { id: d.id, index: i }); pull(true); };
  li.append(M('div', { className: 'form' }, ed, rm)); return li;
}
function editForm(d, q, i) {
  const li = M('li', { className: 'dq' }), p = M('textarea', { rows: 2, value: q.prompt }), o = M('textarea', { rows: 4, value: q.type === 'mc' ? q.options.join('\n') : q.answers.join('\n') }), c = M('input', { type: 'number', min: 1, max: 6, value: q.type === 'mc' ? q.answer + 1 : 1 }), e = M('textarea', { rows: 2, value: q.explanation || '' }), s = M('input', { value: q.source || '' });
  p.setAttribute('aria-label', 'Question'); o.setAttribute('aria-label', q.type === 'mc' ? 'Options, one per line' : 'Accepted answers, one per line'); c.setAttribute('aria-label', 'Correct option number'); e.setAttribute('aria-label', 'Explanation'); s.setAttribute('aria-label', 'Source reference');
  const err = M('p', { className: 'err', role: 'alert' }), save = M('button', { className: 'btn primary', textContent: 'Save' }), cancel = M('button', { className: 'btn', textContent: 'Cancel' });
  save.onclick = async () => { const input = q.type === 'mc' ? { type: 'mc', prompt: p.value, options: lines(o.value), answer: +c.value - 1, explanation: e.value, source: s.value } : { type: 'short', prompt: p.value, answers: lines(o.value), explanation: e.value, source: s.value };
    const r = await api.action('draftUpdate', { id: d.id, index: i, input }); if (r.ok) { editing = null; editKey = ''; matSig = ''; pull(true); } else err.textContent = r.error; }; cancel.onclick = () => { editing = null; draw(); };
  li.append(p, o, ...(q.type === 'mc' ? [M('label', { textContent: 'Correct option number ' }, c)] : []), e, s, err, M('div', { className: 'form' }, save, cancel)); return li;
}
function drawDrafts() {
  const box = $('draftList'), key = editing ? `${editing.id}:${editing.i}` : ''; if (editing && key === editKey) return; editKey = key; box.replaceChildren(); $('draftsCard').hidden = !mat.drafts.length; if (!mat.drafts.length) return;
  mat.drafts.forEach(d => { const wrap = M('div', { className: 'draft' }); wrap.append(M('h3', { textContent: `${d.name} · ${d.questions.length} question${d.questions.length === 1 ? '' : 's'}` }), M('p', { className: 'muted', textContent: `Made by ${d.provider.kind === 'local' ? 'a model on this computer' : d.provider.host} (${d.provider.model})` }));
    d.warnings.forEach(w => wrap.append(M('p', { className: 'muted', textContent: w }))); if (d.dropped.length) wrap.append(M('details', {}, M('summary', { textContent: `${d.dropped.length} suggestion(s) were dropped` }), M('ul', { className: 'list' }, ...d.dropped.slice(0, 20).map(x => M('li', { className: 'muted', textContent: `${x.reason}${x.prompt ? `: ${x.prompt}` : ''}` })))));
    const ul = M('ul', { className: 'dqs' }); d.questions.forEach((q, i) => ul.append(qView(d, q, i))); wrap.append(ul);
    const act = M('button', { className: 'btn primary', textContent: `Activate ${d.questions.length} question${d.questions.length === 1 ? '' : 's'}`, disabled: !d.questions.length }), dis = M('button', { className: 'btn', textContent: 'Discard draft' }), err = M('p', { className: 'err', role: 'alert' });
    act.onclick = async () => { const r = await api.action('draftActivate', d.id); if (r.ok) { err.textContent = ''; $('matErr').textContent = r.value && r.value.rejected && r.value.rejected.length ? r.value.summary : ''; } else err.textContent = r.error; pull(true); }; dis.onclick = async () => { await api.action('draftDiscard', d.id); pull(true); };
    wrap.append(M('div', { className: 'form' }, act, dis), err, M('p', { className: 'muted', textContent: 'Activating adds these to your quiz bank and counts as new material for the 2.5-day rule.' })); box.append(wrap); });
}
function drawLog() { const ul = $('logList'); ul.replaceChildren(); if (!mat.consentLog.length) ul.append(M('li', { className: 'muted', textContent: 'Nothing has been sent to any AI service.' }));
  mat.consentLog.forEach(l => ul.append(M('li', {}, M('span', { textContent: `${new Date(l.at).toLocaleString()} · ${l.materialName} · ${kb(l.bytes)} characters` }), M('span', { className: 'chip' + (l.provider === 'cloud' ? ' warn' : ''), textContent: l.provider === 'cloud' ? `online: ${l.host}` : 'this computer' })))); }
function draw() {
  drawAi(); drawMaterials(); drawDrafts(); drawLog(); $('busy').textContent = mat.busy ? `${mat.busy.label}${mat.busy.total > 1 ? ` (${mat.busy.done} of ${mat.busy.total})` : ''}` : $('busy').textContent;
  $('matPick').disabled = $('topicAdd').disabled = !!mat.busy;
}
$('wipeIn').addEventListener('input', () => { $('wipeGo').disabled = $('wipeIn').value.trim() !== 'DELETE'; });
$('wipeGo').addEventListener('click', async () => { const r = await api.action('deleteAllData'); $('wipeNote').textContent = r.ok ? 'All data was deleted.' : r.error; $('wipeIn').value = ''; $('wipeGo').disabled = true; aiLoaded = false; pull(true); });

})();
