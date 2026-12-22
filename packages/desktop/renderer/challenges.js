(() => {
// Challenges screen (desktop): the per-material opt-in is on the Materials tab; here you work through a set, or manage the pool.
let ch = null, chBusy = false, chSig = '', sites = '[]';
const fb = {}, files = {};
const Q = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
const kindLabel = { code: 'Code', math: 'Math', networking: 'Networking', other: 'Other' }, gradeLabel = { code: 'auto-tested', answer: 'auto-graded', match: 'output checked', evidence: 'self-reported (unverified)' };
async function chPull(force) {
  if (chBusy && !force) return; chBusy = true;
  try { const r = await api.action('challengeState'), st = await api.action('studyState'); if (!r.ok || !st.ok) return; ch = r.value; ch.materials = st.value.materials;
    const sig = JSON.stringify({ o: ch.opened, l: ch.line, g: ch.getLink, rm: ch.reminder, ru: ch.reuse, r: ch.ready + (ch.reason || ''), e: ch.eligible, p: ch.pool, d: ch.drafts, run: ch.run && ch.run.items.map(i => [i.id, i.done && i.done.method, i.attemptsLeft]), a: ch.run && ch.run.allDone, b: ch.run && ch.run.block, c: ch.count, m: ch.materials.map(m => m.id + (m.challenge ? m.challenge.enabled : '')), s: sites });
    if (force || sig !== chSig) { chSig = sig; draw(); } } finally { chBusy = false; }
}
window.renderChallenges = s => { sites = JSON.stringify(s.sites); const p = $('view-challenges'); if (p && !p.hidden) chPull(false); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-challenges') setTimeout(() => chPull(true), 0); });
$('chalStart').addEventListener('click', async () => { const r = await api.action('challengeStart', { site: $('chalSite').value }); $('chalErr').textContent = r.ok ? '' : r.error; chPull(true); });
$('chalCount').addEventListener('change', async () => { const r = await api.action('settings', { challengeCount: +$('chalCount').value }); $('chalErr').textContent = r.ok ? '' : r.error; chPull(true); });
// "Get challenges": to where challenges are added (the chatbot buttons of a switched-on material, or the Materials tab to switch one on)
$('chalGet').addEventListener('click', e => { e.preventDefault(); const b = document.querySelector('#poolList .ptools button'); if (b) { b.scrollIntoView({ block: 'center' }); b.focus(); } else if (window.selectTab) window.selectTab('materials'); else document.getElementById('tab-materials')?.click(); });
$('runAbandon').addEventListener('click', async () => { for (const k of Object.keys(fb)) delete fb[k]; await api.action('challengeAbandon'); chPull(true); });
$('runFinish').addEventListener('click', async () => { const r = await api.action('challengeFinish'); $('runErr').textContent = r.ok ? '' : r.error; chPull(true); });

function draw() {
  if (document.activeElement !== $('chalCount')) $('chalCount').value = ch.count;
  drawOpen();
  const busy = !!ch.run; $('chalWhy').textContent = busy ? `Finish or abandon the current set for ${ch.run.site} first.` : ch.line; $('chalGet').hidden = busy || !ch.getLink; const sel = $('chalSite'), cur = sel.value, list = JSON.parse(sites);
  if (changed(sel, sites)) { sel.replaceChildren(...list.map(x => Q('option', { value: x.domain, textContent: x.domain }))); if (cur) sel.value = cur; }
  $('chalStart').disabled = !ch.ready || !!ch.run || !list.length; drawRun(); drawPool(); drawWriter(); drawDrafts(); drawSettings();
}
function drawRun() {
  const run = ch.run; $('runCard').hidden = !run; if (!run) return; $('runTitle').textContent = `Your challenges (unlocking ${run.site})`;
  const done = run.items.filter(i => i.done).length; $('runNote').textContent = `${done} of ${run.items.length} completed. All must be completed.` + (run.allDone && run.block ? ` The unlock is on hold: ${run.block}` : '');
  $('runFinish').hidden = !(run.allDone && run.block);
  // Rebuild only when the set or a challenge's state changes, so what you type and where your cursor is are never lost.
  const box = $('runList'); if (!changed(box, JSON.stringify(run.items.map(i => [i.id, !!i.done, i.attemptsLeft])))) return; box.replaceChildren(); run.items.forEach(it => box.append(item(it)));
}
// A short progress message as each challenge is completed, and one celebration when the whole set is done (ids make retries harmless).
function progressCheer(run, it, res) {
  if (!run || !res || !res.passed || !window.cheer) return; const total = run.items.length, done = run.items.filter(i => i.done && i.id !== it.id).length + 1;
  if (res.allDone || done >= total) cheer({ id: `chal-all-${run.id}`, title: 'Congratulations!', text: `All ${total} challenges complete.`, effect: 'small' });
  else cheer({ id: `chal-${run.id}-${it.id}`, title: done === 1 ? 'Good job!' : 'Nice work!', text: `Challenge ${done} of ${total} done. Keep going.`, minGapMs: 0 });
}
function item(it, practice = false) {
  const w = Q('section', { className: 'chal' }); w.append(Q('h3', {}, it.title, ' ', Q('span', { className: 'chip', textContent: kindLabel[it.kind] }), ' ', Q('span', { className: 'chip' + (it.grading === 'evidence' ? ' warn' : ''), textContent: gradeLabel[it.grading] })), Q('div', { className: 'ctask', textContent: it.prompt }));
  it.additions.forEach(a => w.append(Q('div', { className: 'ctask', textContent: `New part: ${a}` })));
  if (it.done) { w.append(Q('div', { className: 'fb ok', textContent: it.done.method === 'unverified' ? 'Done (self-reported, unverified)' : 'Done (checked)' }), Q('div', { className: 'muted', textContent: it.done.detail })); return w; }
  const msg = Q('div', { className: 'fb', role: 'status' }), show = r => { fb[it.id] = r; msg.className = 'fb ' + (r.passed ? 'ok' : 'bad'); msg.textContent = r.message + (r.failures ? '\n' + r.failures.map(f => f.hidden ? `Hidden test ${f.index} failed.` : `Test ${f.index}: ${JSON.stringify(f.args)} expected ${JSON.stringify(f.expected)}, got ${f.error ? f.error : JSON.stringify(f.got)}`).join('\n') : ''); };
  if (!practice && fb[it.id]) show(fb[it.id]); let input, go;
  const send = async body => { go.disabled = true; const run = ch.run, r = await api.action(practice ? 'challengePractice' : 'challengeSubmit', { id: it.id, ...body }); go.disabled = false; if (!r.ok) { msg.className = 'fb bad'; msg.textContent = r.error; } else { show(r.value); if (!practice) progressCheer(run, it, r.value); } if (!practice) chPull(true); };
  if (it.grading === 'code') { input = Q('textarea', { className: 'code', rows: 8, value: it.starter || '', spellcheck: false }); input.setAttribute('aria-label', `Your ${it.language} solution`); go = Q('button', { className: 'btn primary', textContent: 'Run tests' });
    w.append(Q('div', { className: 'muted', textContent: `Language: ${it.language}. Your code runs on this computer, in a separate process, with a 10-second limit.` })); (it.examples || []).forEach(e => w.append(Q('div', { className: 'ex', textContent: `Example: arguments ${JSON.stringify(e.args)} should give ${JSON.stringify(e.expected)}` })));
    if (it.hiddenTests) w.append(Q('div', { className: 'muted', textContent: `${it.hiddenTests} more test(s) are hidden.` })); w.append(input, Q('div', { className: 'form' }, go)); go.onclick = () => send({ code: input.value }); }
  else if (it.grading === 'answer') { input = Q('input', { type: 'text', autocomplete: 'off', size: 30 }); input.setAttribute('aria-label', `Your answer to ${it.title}`); go = Q('button', { className: 'btn primary', textContent: 'Submit answer' }); w.append(Q('div', { className: 'muted', textContent: (practice ? 'Unlimited tries in practice.' : `${it.attemptsLeft} attempt(s) left`) }), Q('div', { className: 'form' }, input, go)); go.onclick = () => send({ text: input.value }); input.addEventListener('keydown', e => e.key === 'Enter' && go.click()); }
  else if (it.grading === 'match') { input = Q('textarea', { rows: 6, spellcheck: false }); input.setAttribute('aria-label', 'Paste your device output or configuration'); go = Q('button', { className: 'btn primary', textContent: 'Check output' }); w.append(Q('div', { className: 'muted', textContent: `Paste the output of your lab. ${it.expectedLines} expected line(s) are checked. This checks the text, not that you did the work live.` }), input, Q('div', { className: 'form' }, go)); go.onclick = () => send({ text: input.value }); }
  else { input = Q('textarea', { rows: 5 }); input.setAttribute('aria-label', 'Describe your work'); const att = Q('button', { className: 'btn', textContent: files[it.id] ? 'Change attached file' : 'Attach a file (optional)' }), nm = Q('span', { className: 'muted', textContent: files[it.id] ? files[it.id].split(/[\\/]/).pop() : '' });
    att.onclick = async () => { const r = await api.action('challengePickFile'); if (r.ok && r.value) { files[it.id] = r.value; nm.textContent = r.value.split(/[\\/]/).pop(); att.textContent = 'Change attached file'; } }; go = Q('button', { className: 'btn primary', textContent: 'Submit as self-reported' });
    w.append(Q('div', { className: 'muted', textContent: `${it.instructions} This is recorded as self-reported and unverified.` }), input, Q('div', { className: 'form' }, att, nm, go)); go.onclick = () => send({ text: input.value, file: files[it.id] }); }
  w.append(msg); return w;
}
// The pool, grouped by material (newest first): READY then DONE; materials past "recent materials" days fold into "Older materials".
const SVG = (d, cls) => { const w = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); w.setAttribute('viewBox', '0 0 24 24'); w.setAttribute('width', '18'); w.setAttribute('height', '18'); w.setAttribute('fill', 'none'); w.setAttribute('stroke', 'currentColor'); w.setAttribute('stroke-width', '2'); w.setAttribute('stroke-linecap', 'round'); w.setAttribute('stroke-linejoin', 'round'); w.setAttribute('aria-hidden', 'true'); if (cls) w.setAttribute('class', cls); w.innerHTML = d; return w; };
const IC = { redo: '<path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/>', chev: '<path d="m9 6 6 6-6 6"/>', file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', plus: '<path d="M12 5v14M5 12h14"/>', spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>', check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  networking: '<circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M11 7 6 16M13 7l5 9M7.2 18h9.6"/>', code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>', math: '<path d="M18 5H7l6 7-6 7h11"/>', other: '<path d="M4 12h2M8 8v8M12 5v14M16 9v6M20 11v2"/>' };
const openState = (() => { try { return JSON.parse(localStorage.getItem('focus.chGroups') || '{}'); } catch { return {}; } })();
const rememberOpen = (key, on) => { openState[key] = on; try { localStorage.setItem('focus.chGroups', JSON.stringify(openState)); } catch { /* storage unavailable: forget */ } };
function confirmIn(box, text, yes, onYes) { // asks in place, instead of a browser dialog
  const keep = [...box.childNodes], go = Q('button', { className: 'btn sm danger', textContent: yes }), no = Q('button', { className: 'btn sm', textContent: 'Cancel' }), msg = Q('span', { className: 'cfm', textContent: text, role: 'alert' });
  box.replaceChildren(msg, go, no); no.focus(); no.onclick = () => { box.replaceChildren(...keep); keep.find(n => n.tagName === 'BUTTON')?.focus(); }; go.onclick = onYes;
}
function row(c) {
  const li = Q('li', { className: 'pit' }), tile = Q('span', { className: 'ptile' + (c.variant === 'added' ? ' ok' : '') }); tile.append(SVG(c.variant === 'added' ? IC.check : IC[c.kind] || IC.other));
  const meta = Q('span', { className: 'pmeta' }); if (c.grading !== 'evidence') meta.append(SVG(IC.check, 'okmark')); meta.append(`${kindLabel[c.kind]} · ${gradeLabel[c.grading]}${c.struggled && c.used ? ' · struggled' : ''}`);
  const box = Q('div', { className: 'pacts' }), info = Q('div', { className: 'ptx' }, Q('strong', { textContent: c.title }), meta);
  if (c.variant === 'can' || c.variant === 'pending') { const cp = Q('button', { className: 'btn sm' }), ps = Q('button', { className: 'btn sm', textContent: 'Paste variant' }); cp.append(SVG(IC.spark), 'Make a variant');
    cp.dataset.help = 'chVariantTip'; cp.setAttribute('aria-describedby', 'chVariantTip'); cp.setAttribute('aria-label', `Make a variant: ${c.title}`); ps.setAttribute('aria-label', `Paste variant: ${c.title}`);
    const msg = Q('span', { className: 'muted', role: 'status' }); cp.onclick = async () => { const r = await api.action('challengeVariantPrompt', c.id); if (!r.ok) { msg.textContent = r.error; return; } await api.action('copyText', r.value.text); msg.textContent = 'Copied.'; };
    ps.onclick = () => { const t = Q('textarea', { rows: 6 }), ok = Q('button', { className: 'btn primary', textContent: 'Read variant' }), cancel = Q('button', { className: 'btn', textContent: 'Cancel' }), err = Q('span', { className: 'err', role: 'alert' }); t.setAttribute('aria-label', `Paste the chatbot's answer for a variant of ${c.title}`);
      li.append(Q('div', { className: 'ppaste' }, t, Q('div', { className: 'form' }, ok, cancel), err)); t.focus(); cancel.onclick = () => { $('poolList').__sig = ''; drawPool(); };
      ok.onclick = async () => { const r = await api.action('challengeVariantPaste', { id: c.id, text: t.value }); if (r.ok) { $('poolList').__sig = ''; chPull(true); setTimeout(() => $('chDraftCard') && $('chDraftCard').scrollIntoView({ block: 'nearest' }), 300); } else err.textContent = r.error; }; };
    box.append(cp, ps, msg); if (c.variant === 'pending') box.append(Q('span', { className: 'chip info', textContent: 'Variant waiting for review' })); }
  else if (c.variant === 'added') { const v = Q('span', { className: 'chip ok vadded' }); v.append(SVG(IC.check), 'Variant added'); box.append(v); }
  if (c.redo) { const rd = Q('button', { className: 'btn sm' }); rd.append(SVG(IC.redo), 'Redo'); rd.setAttribute('aria-label', `Redo for practice: ${c.title}`);
    if (c.redo === 'in-set') { rd.disabled = true; rd.title = 'In your current set'; box.append(rd, Q('span', { className: 'muted pnote', textContent: 'In your current set' })); } else { rd.onclick = () => openRedo(c.id); box.append(rd); } }
  if (c.inRun) box.append(Q('span', { className: 'muted pnote', textContent: 'In your current set: finish or abandon it to remove this.' }));
  else { const rm = Q('button', { className: 'btn sm', textContent: 'Remove' }); rm.setAttribute('aria-label', `Remove challenge ${c.title}`);
    rm.onclick = () => confirmIn(box, `Remove '${c.title}'? It won't come back.`, 'Remove', async () => { const r = await api.action('challengeRemove', c.id); if (!r.ok) $('chMsg').textContent = r.error; $('poolList').__sig = ''; chPull(true); }); box.append(rm); }
  li.append(tile, info, box); return li;
}
function group(g, byId, older) {
  const d = Q('details', { className: 'pgrp' }), key = 'm:' + g.id; d.open = key in openState ? openState[key] : g.first; d.addEventListener('toggle', () => rememberOpen(key, d.open));
  const sum = Q('summary'); sum.append(SVG(IC.chev, 'chev'), SVG(IC.file, 'ficon'), Q('span', { className: 'pname', textContent: g.name }), Q('span', { className: 'chip ' + (g.ready.length ? 'acc' : ''), textContent: `${g.ready.length} ready` }), Q('span', { className: 'chip', textContent: `${g.done.length} done` })); d.append(sum);
  const body = Q('div', { className: 'pbody' }), cp = Q('button', { className: 'btn sm' }), ps = Q('button', { className: 'btn sm' }); cp.append(SVG(IC.copy), 'Copy chatbot prompt'); ps.append(SVG(IC.plus), 'Paste challenges');
  cp.dataset.help = 'chPromptTip'; cp.setAttribute('aria-describedby', 'chPromptTip'); cp.setAttribute('aria-label', `Copy chatbot prompt: ${g.name}`); ps.setAttribute('aria-label', `Paste challenges: ${g.name}`);
  cp.onclick = async () => { const r = await api.action('challengePrompt', g.id); if (!r.ok) { $('chMsg').textContent = r.error; return; } await api.action('copyText', r.value.text); $('chMsg').textContent = r.value.truncated ? 'Copied. The material was long, so only its first part is included.' : 'Copied.'; };
  ps.onclick = () => { pasteFor = g.id; $('chPasteLabel').textContent = `Paste the chatbot's answer for ${g.name}`; $('chPasteErr').textContent = ''; const box = $('chPasteBox'); body.insertBefore(box, tools.nextSibling); box.hidden = false; $('chPasteText').focus(); };
  const tools = Q('div', { className: 'ptools' }, cp, ps); body.append(tools);
  for (const [label, ids] of [['READY', g.ready], ['DONE', g.done]]) { if (!ids.length) continue; body.append(Q('p', { className: 'psec', textContent: label })); const ul = Q('ul', { className: 'plist' }); ids.forEach(id => byId.has(id) && ul.append(row(byId.get(id)))); body.append(ul); }
  if (!g.ready.length && !g.done.length) body.append(Q('p', { className: 'muted', textContent: 'No challenges from this material yet. Copy the chatbot prompt, or write one below.' }));
  d.append(body); return d;
}
let pasteFor = null;
function drawPool() {
  const host = $('poolList'); if (host.__sig && host.querySelector('.pacts .cfm, .ppaste')) return; // keep an open Remove question or paste box until it is answered
  if (!changed(host, JSON.stringify([ch.groups, ch.pool]))) return; const pb = $('chPasteBox'); pb.hidden = true; host.parentNode.insertBefore(pb, host); host.replaceChildren();
  const byId = new Map(ch.pool.map(c => [c.id, c])), recent = ch.groups.filter(g => !g.older), older = ch.groups.filter(g => g.older);
  if (!ch.groups.length) { host.append(Q('p', { className: 'muted', textContent: 'Turn on challenges for a material (Materials tab) to get challenges from a chatbot, or write some below.' })); return; }
  recent.forEach((g, i) => host.append(group({ ...g, first: i === 0 }, byId)));
  if (older.length) { const d = Q('details', { className: 'pgrp older' }); d.open = !!openState.older; d.addEventListener('toggle', () => rememberOpen('older', d.open)); const n = older.reduce((a, g) => a + g.ready.length + g.done.length, 0), sum = Q('summary');
    sum.append(SVG(IC.chev, 'chev'), SVG(IC.box, 'ficon'), Q('span', { className: 'pname', textContent: `Older materials (${older.length}) · no longer come back` }), Q('span', { className: 'chip', textContent: `${n} challenge${n === 1 ? '' : 's'}` })); d.append(sum);
    const body = Q('div', { className: 'pbody' }); older.forEach(g => body.append(group({ ...g, first: false }, byId, true))); d.append(body); host.append(d); }
}
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
function showFields() { const k = $('wKind').value; $('wCode').hidden = k !== 'code'; $('wAns').hidden = k !== 'math'; $('wPat').hidden = k !== 'networking'; $('wEv').hidden = k !== 'other'; }
$('wKind').addEventListener('change', showFields); showFields();
function drawWriter() { const sel = $('wMat'), on = ch.materials.filter(m => m.challenge && m.challenge.enabled); if (changed(sel, JSON.stringify(on.map(m => m.id)))) { const cur = sel.value; sel.replaceChildren(...on.map(m => Q('option', { value: m.id, textContent: m.name }))); if (cur) sel.value = cur; } $('wAdd').disabled = !on.length; }
$('wAdd').addEventListener('click', async () => { const k = $('wKind').value, b = { kind: k, title: $('wTitle').value, prompt: $('wPrompt').value };
  try { if (k === 'code') Object.assign(b, { language: $('wLang').value, fn: $('wFn').value, starter: $('wStarter').value, cases: JSON.parse($('wCases').value || '[]') }); else if (k === 'math') b.answers = lines($('wAnswers').value); else if (k === 'networking') b.patterns = lines($('wPatterns').value); else b.instructions = $('wInstr').value; } catch { $('wErr').textContent = 'The test cases are not valid JSON.'; return; }
  const r = await api.action('challengeAdd', { materialId: $('wMat').value, input: b }); $('wErr').textContent = r.ok ? '' : r.error; if (r.ok) { ['wTitle', 'wPrompt', 'wFn', 'wStarter', 'wCases', 'wAnswers', 'wPatterns', 'wInstr'].forEach(i => { $(i).value = ''; }); chPull(true); } });
// Get challenges from any chatbot: the buttons are in each material's group (drawPool); one paste box moves to the group it is for.
$('chPasteCancel').addEventListener('click', () => { pasteFor = null; $('chPasteBox').hidden = true; $('chPasteText').value = ''; });
$('chPasteRead').addEventListener('click', async () => {
  const r = await api.action('challengePaste', { materialId: pasteFor, text: $('chPasteText').value }); $('chPasteErr').textContent = r.ok ? '' : r.error; if (!r.ok) return;
  const n = r.value.challenges.length, left = r.value.dropped.length; $('chPasteBox').hidden = true; $('chPasteText').value = ''; pasteFor = null;
  $('chMsg').textContent = `${n} challenge${n === 1 ? '' : 's'} ready to review below${left ? `; ${left} left out because they can't be checked or were repeats` : ''}.`; chPull(true); setTimeout(() => $('chDraftCard').scrollIntoView({ block: 'nearest' }), 300);
});
function drawDrafts() {
  const box = $('chDrafts'); $('chDraftCard').hidden = !ch.drafts.length; if (!changed(box, JSON.stringify(ch.drafts))) return; box.replaceChildren();
  ch.drafts.forEach(d => { const w = Q('div', { className: 'draft' }); w.append(Q('h3', { textContent: `${d.name} · ${d.items.length} challenge(s)` }), Q('p', { className: 'muted', textContent: d.variantOf ? `A variant of "${d.variantOf}", pasted from a chatbot. Check the answer before adding it.` : d.provider.kind === 'chatbot' ? 'Pasted from a chatbot. Check each challenge before adding it.' : `Made by ${d.provider.kind === 'local' ? 'a model on this computer' : d.provider.host} (${d.provider.model})` }));
    d.warnings.forEach(x => w.append(Q('p', { className: 'muted', textContent: x }))); if (d.dropped.length) w.append(Q('details', {}, Q('summary', { textContent: `${d.dropped.length} suggestion(s) were dropped` }), Q('ul', { className: 'list' }, ...d.dropped.slice(0, 15).map(x => Q('li', { className: 'muted', textContent: `${x.reason}${x.title ? `: ${x.title}` : ''}` })))));
    const ul = Q('ul', { className: 'dqs' }); d.items.forEach((x, i) => { const rm = Q('button', { className: 'btn', textContent: 'Remove' }); rm.setAttribute('aria-label', `Remove ${x.title}`); rm.onclick = async () => { await api.action('challengeDraftRemove', { id: d.id, index: i }); chPull(true); }; ul.append(Q('li', { className: 'dq' }, Q('strong', { textContent: x.title }), ' ', Q('span', { className: 'chip', textContent: `${kindLabel[x.kind]} · ${gradeLabel[x.grading]}` }), Q('div', { className: 'form' }, rm))); });
    const act = Q('button', { className: 'btn primary', textContent: `Activate ${d.items.length}`, disabled: !d.items.length }), dis = Q('button', { className: 'btn', textContent: 'Discard' }), err = Q('p', { className: 'err', role: 'alert' });
    act.onclick = async () => { const r = await api.action('challengeDraftActivate', d.id); if (r.ok) chPull(true); else err.textContent = r.error; }; dis.onclick = async () => { await api.action('challengeDraftDiscard', d.id); chPull(true); }; w.append(ul, Q('div', { className: 'form' }, act, dis), err); box.append(w); });
}

// Sites opened by challenges: a green strip each, with a live countdown (quiz unlocks stay on the Quiz tab)
const leftOf = ms => { const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function drawOpen() {
  const box = $('chalOpen'); if (!changed(box, JSON.stringify(ch.opened || []))) return; box.replaceChildren();
  (ch.opened || []).forEach(o => { const back = new Date(o.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), bar = Q('div', { className: 'bar' }, Q('i')), left = Q('span', { className: 'left' });
    const row = Q('div', { className: 'ulk-open' }, Q('span', { className: 'dot' }), Q('div', { className: 't' }, Q('b', { textContent: `${o.site} is open` }), Q('span', { className: 'muted', textContent: ` · blocked again at ${back}` }), bar), left);
    row.dataset.until = o.until; row.dataset.total = o.total; row.setAttribute('role', 'timer'); row.setAttribute('aria-label', `${o.site} is open until ${back}`); bar.setAttribute('aria-hidden', 'true'); row.querySelector('.dot').setAttribute('aria-hidden', 'true'); box.append(row); });
  tickOpen();
}
function tickOpen() { const now = Date.now(); let gone = false; document.querySelectorAll('#chalOpen .ulk-open').forEach(r => { const u = +r.dataset.until, ms = u - now; if (ms <= 0) { gone = true; return; } r.querySelector('.left').textContent = leftOf(ms); r.querySelector('.bar i').style.width = `${Math.max(0, Math.min(100, (ms / +r.dataset.total) * 100))}%`; }); if (gone) chPull(true); }
setInterval(tickOpen, 1000);

// Settings > Challenges: when done challenges come back, and the hourly reminder
function drawSettings() {
  const r = ch.reuse, map = { chRecent: 'recentDays', chWait: 'waitDays', chStruggle: 'struggleDays', chPerSet: 'perSet' }; if (!r) return;
  for (const [id, k] of Object.entries(map)) if (document.activeElement !== $(id)) $(id).value = r[k];
  const m = ch.reminder; $('chRemOn').checked = m.on; $('chRemPause').disabled = !m.on; $('chRemPause').textContent = m.pausedToday ? 'Resume today' : 'Pause for today';
  $('chRemState').textContent = !m.on ? 'The challenge reminder is off.' : m.pausedToday ? 'Paused for the rest of today.' : m.waiting.inSet ? `${m.waiting.inSet} challenge(s) left in your current set.` : m.waiting.ready ? `${m.waiting.ready} new challenge(s) ready.` : 'Nothing is waiting right now.';
}
$('chSetCard').addEventListener('toggle', () => { if ($('chSetCard').open) chPull(true); });
$('chReuseSave').addEventListener('click', async () => { const reuse = { recentDays: +$('chRecent').value, waitDays: +$('chWait').value, struggleDays: +$('chStruggle').value, perSet: +$('chPerSet').value };
  const r = await api.action('settings', { reuse }); $('chReuseErr').textContent = r.ok ? '' : r.error; $('chReuseMsg').textContent = r.ok ? 'Saved.' : ''; chPull(true); });
$('chRemOn').addEventListener('change', async () => { await api.action('challengeReminder', $('chRemOn').checked); chPull(true); });
$('chRemPause').addEventListener('click', async () => { await api.action('challengeReminderPause', !ch.reminder.pausedToday); chPull(true); });
// Redo: practise a challenge you have already completed and that was checked. Nothing is saved and nothing unlocks.
let redoId = null;
async function openRedo(id) { const r = await api.action('challengeRedoItem', id); if (!r.ok) { $('chMsg').textContent = r.error; return; } redoId = id; const card = $('chRedoCard'); $('chRedoTitle').textContent = `Redo: ${r.value.title}`;
  $('chRedoBody').replaceChildren(item(r.value, true)); card.hidden = false; card.scrollIntoView({ block: 'start', behavior: 'smooth' }); const f = card.querySelector('textarea, input'); f && f.focus({ preventScroll: true }); }
$('chRedoAgain').addEventListener('click', () => { if (redoId) openRedo(redoId); });
$('chRedoEnd').addEventListener('click', () => { redoId = null; $('chRedoCard').hidden = true; $('chRedoBody').replaceChildren(); });

})();
