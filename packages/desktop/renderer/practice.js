(() => {
// Practice tab (desktop): skills, tasks, checked work and time-boxed sessions. Only checked work counts as done; sessions never unlock anything.
let pr = null, prBusy = false, sel = null, openTask = null, editing = null, goalFor = null, pendingAi = null, delArm = null;
const outs = {}, codes = {}, results = {};
// Redo: practise a task that is already checked. Separate inputs and results; nothing is saved and it can't unlock anything.
const redoing = new Set(), rOuts = {}, rCodes = {}, rResults = {}; let redoTick = 0;
const redoEnd = id => { redoing.delete(id); delete rOuts[id]; delete rCodes[id]; delete rResults[id]; redoTick++; prPull(); };
const redoStart = id => { redoing.add(id); delete rOuts[id]; delete rCodes[id]; delete rResults[id]; redoTick++; prPull(); };
const P = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => k != null && n.append(k)); return n; };
const B = (text, cls, fn, label) => { const b = P('button', { className: cls ? `btn ${cls}` : 'btn', textContent: text }); if (label) b.setAttribute('aria-label', label); b.onclick = fn; return b; };
const mins = ms => Math.round(ms / 60000), pm = ms => `${Math.floor(ms / 60000)} min ${String(Math.floor(ms / 1000) % 60).padStart(2, '0')} s`, when = t => new Date(t).toLocaleString();
const act = async (name, arg, errEl) => { const r = await api.action(name, arg); if (errEl) $(errEl).textContent = r.ok ? '' : r.error; if (r.ok) prPull(true); return r; };
async function prPull(force) { if (prBusy && !force) return; prBusy = true; try { const r = await api.action('practiceState'); if (r.ok) { pr = r.value; prDraw(); } } finally { prBusy = false; } }
window.renderPractice = () => { const p = $('view-practice'); if (p && !p.hidden) prPull(); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-practice') setTimeout(prPull, 0); });
const skills = () => pr.skills.filter(s => !s.archived), skill = id => pr.skills.find(s => s.id === id), task = id => { for (const s of pr.skills) { const t = s.tasks.find(x => x.id === id); if (t) return t; } return null; };

// ---- one task: notes, steps, checks with "Check now", or code with "Run tests" ----
function status(t) {
  if (t.doneAt) return P('span', { className: 'chip ok', textContent: `Checked ${new Date(t.doneAt).toLocaleDateString()}` });
  if (!t.checkable) return P('span', { className: 'chip', textContent: 'Not checked: add checks to count it' });
  if (t.lastRun) return P('span', { className: 'chip warn', textContent: `Last ${t.lastRun.how === 'tests' ? 'test run' : 'check'}: ${t.lastRun.passed} of ${t.lastRun.total} passed` });
  return P('span', { className: 'chip info', textContent: t.code ? 'Has tests' : 'Has checks' });
}
function checkResults(t, practice = false) {
  const r = (practice ? rResults : results)[t.id]; if (!r) return null; const box = P('div', { role: 'status' });
  if (r.error) { box.append(P('p', { className: 'err', textContent: r.error })); return box; }
  if (r.kind === 'tests') { const v = r.value; box.append(P('p', {}, P('span', { className: v.passed === v.total ? 'chip ok' : 'chip warn', textContent: `${v.passed} of ${v.total} tests passed` }), v.newlyDone ? ' Counted as done.' : practice ? ' (practice: not counted)' : ''));
    if (v.error) box.append(P('p', { className: 'err', textContent: v.error })); const ul = P('ul', { className: 'ckres' });
    v.failures.forEach(f => ul.append(P('li', {}, P('span', { className: 'chip warn', textContent: `Test ${f.index + 1}` }), ' ', f.hidden ? 'a hidden test failed' : f.error ? f.error : `${JSON.stringify(f.args)}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.got)}`))); box.append(ul); return box; }
  const v = r.value; box.append(P('p', {}, P('span', { className: v.pass ? 'chip ok' : 'chip warn', textContent: v.pass ? 'All checks passed' : 'Not all checks passed' }), v.newlyDone ? ' Counted as done.' : practice ? ' (practice: not counted)' : v.pass ? ' (already counted)' : ''));
  v.results.forEach(c => { const ul = P('ul', { className: 'ckres' }); c.results.forEach(x => ul.append(P('li', {}, P('span', { className: x.pass ? 'chip ok' : 'chip warn', textContent: x.pass ? 'Pass' : 'Fail' }), ` ${x.message}`, x.line ? P('code', { className: 'decide', textContent: x.line }) : null)));
    box.append(P('div', { className: 'ck' }, P('code', { textContent: c.command }), ul)); });
  return box;
}
function redoPanel(t) {
  const box = P('div', { className: 'ptask' }); box.dataset.task = t.id; box.append(P('h3', {}, `${t.title} `, P('span', { className: 'chip', textContent: 'Practice' }), ' ', P('span', { className: 'chip', textContent: "Doesn't count" })));
  const note = P('div', { className: 'qcall' }); note.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg><span class="qdiv"></span>';
  note.append(P('p', { textContent: "Practice doesn't change this task's result, your practice time or Insights, and can't unlock a site. Try as many times as you like." })); box.append(note);
  if (t.notes) box.append(P('p', { className: 'notes', textContent: t.notes }));
  const btns = [];
  if (t.checks.length) { t.checkText.forEach(c => { const ta = P('textarea', { className: 'out', rows: 4, value: (rOuts[t.id] || {})[c.id] || '', placeholder: 'Paste the full output here' }); ta.setAttribute('aria-label', `Output of ${c.command}`); ta.oninput = () => { (rOuts[t.id] = rOuts[t.id] || {})[c.id] = ta.value; };
      box.append(P('div', { className: 'ck' }, P('code', { textContent: c.command }), P('ul', { className: 'ckres' }, ...c.expect.map(e => P('li', { className: 'muted', textContent: `must show: ${e}` }))), ta)); });
    btns.push(B('Check now', 'primary', async () => { const r = await api.action('practiceRedoCheck', { id: t.id, outputs: rOuts[t.id] || {} }); rResults[t.id] = r.ok ? { kind: 'checks', value: r.value } : { error: r.error }; redoTick++; prPull(); })); }
  if (t.code) { const ta = P('textarea', { className: 'code', rows: 8, value: rCodes[t.id] ?? t.code.starter ?? '' }); ta.setAttribute('aria-label', `Your ${t.code.language} code for ${t.title}`); ta.spellcheck = false; ta.oninput = () => { rCodes[t.id] = ta.value; };
    box.append(P('p', { className: 'muted', textContent: `Write ${t.code.fn}() in ${t.code.language === 'python' ? 'Python' : 'JavaScript'}. Tests run on this computer, in a separate process with a time limit.` }), ta);
    btns.push(B('Run tests', 'primary', async e => { e.target.disabled = true; const r = await api.action('practiceRedoTests', { id: t.id, code: ta.value }); rResults[t.id] = r.ok ? { kind: 'tests', value: r.value } : { error: r.error }; redoTick++; prPull(); })); }
  btns.push(B('Try again', '', () => redoStart(t.id)), B('End practice', '', () => redoEnd(t.id))); box.append(P('div', { className: 'form' }, ...btns));
  const res = checkResults(t, true); if (res) box.append(res); return box;
}
function taskPanel(t) {
  if (redoing.has(t.id) && t.doneAt) return redoPanel(t);
  const box = P('div', { className: 'ptask' }); box.dataset.task = t.id; const rd = t.doneAt && (t.checks.length || t.code) ? B('Redo', 'sm', () => redoStart(t.id)) : null; if (rd) { rd.setAttribute('aria-label', `Redo for practice: ${t.title}`); rd.insertAdjacentHTML('afterbegin', '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/></svg>'); }
  box.append(P('h3', {}, `${t.title} `, status(t), ...(rd ? [' ', rd] : []))); if (t.notes) box.append(P('p', { className: 'notes', textContent: t.notes }));
  if (t.steps.length) { const ul = P('ul', { className: 'steps' }); t.steps.forEach((s, i) => { const cb = P('input', { type: 'checkbox', checked: s.ticked }); cb.onchange = () => act('practiceTaskStep', { id: t.id, index: i, ticked: cb.checked }); ul.append(P('li', {}, P('label', {}, cb, ` ${s.text}`))); }); box.append(ul); }
  if (t.checks.length) {
    box.append(P('p', { className: 'muted', textContent: 'Run each command in your lab and paste its full output below. Nothing is sent anywhere: the checks run in this app.' }));
    t.checkText.forEach(c => { const ta = P('textarea', { className: 'out', rows: 4, value: (outs[t.id] || {})[c.id] || '' }); ta.setAttribute('aria-label', `Output of ${c.command}`); ta.oninput = () => { (outs[t.id] = outs[t.id] || {})[c.id] = ta.value; };
      box.append(P('div', { className: 'ck' }, P('code', { textContent: c.command }), P('ul', { className: 'ckres' }, ...c.expect.map(e => P('li', { className: 'muted', textContent: `must show: ${e}` }))), ta)); });
    box.append(P('div', { className: 'form' }, B('Check now', 'primary', async () => { const r = await api.action('practiceCheck', { id: t.id, outputs: outs[t.id] || {} }); results[t.id] = r.ok ? { kind: 'checks', value: r.value } : { error: r.error }; prPull(true); }, `Check now: ${t.title}`)));
  }
  if (t.code) {
    const ta = P('textarea', { className: 'code', rows: 8, value: codes[t.id] ?? t.code.starter ?? '' }); ta.setAttribute('aria-label', `Your ${t.code.language} code for ${t.title}`); ta.spellcheck = false; ta.oninput = () => { codes[t.id] = ta.value; };
    box.append(P('p', { className: 'muted', textContent: `Write ${t.code.fn}() in ${t.code.language === 'python' ? 'Python' : 'JavaScript'}. Tests run on this computer, in a separate process with a time limit.` }), ta,
      P('div', { className: 'form' }, B('Run tests', 'primary', async e => { e.target.disabled = true; const r = await api.action('practiceRunTests', { id: t.id, code: ta.value }); results[t.id] = r.ok ? { kind: 'tests', value: r.value } : { error: r.error }; prPull(true); }, `Run tests: ${t.title}`)));
  }
  if (!t.checkable) box.append(P('p', { className: 'muted', textContent: 'Not checked: add checks to count it. You can keep it as notes.' }));
  const res = checkResults(t); if (res) box.append(res); return box;
}
const panelSig = t => t ? JSON.stringify([t.id, t.at, t.doneAt, t.lastRun, results[t.id] ? 1 : 0, results[t.id], redoing.has(t.id), rResults[t.id], redoTick]) : '';

// ---- session ----
const LENS = [25, 45, 90];
function setLength(ms) { const m = mins(ms), v = LENS.includes(m) ? String(m) : 'custom'; document.querySelectorAll('input[name="prLen"]').forEach(r => { r.checked = r.value === v; }); $('prLenCustomRow').hidden = v !== 'custom'; if (v === 'custom') $('prLenCustom').value = m; }
document.querySelectorAll('input[name="prLen"]').forEach(r => r.addEventListener('change', () => { $('prLenCustomRow').hidden = r.value !== 'custom' || !r.checked; }));
$('prSkill').addEventListener('change', () => { sel = $('prSkill').value; goalFor = null; prDraw(); });
$('prStart').addEventListener('click', async () => {
  const v = (document.querySelector('input[name="prLen"]:checked') || {}).value || '45', lengthMs = (v === 'custom' ? Number($('prLenCustom').value) : Number(v)) * 60000;
  const r = await api.action('practiceStart', { skillId: $('prSkill').value, lengthMs, goal: $('prGoal').value, taskId: $('prTask').value || null }); $('prErr').textContent = r.ok ? '' : r.error; prPull(true);
});
$('prStop').addEventListener('click', () => act('practiceStop', null, 'prErr'));
$('prWrapSave').addEventListener('click', async () => { const r = await act('practiceWrapSave', { did: $('prWrapDid').value, next: $('prWrapNext').value }, 'prWrapErr'); if (r.ok) { $('prWrapDid').value = $('prWrapNext').value = ''; goalFor = null; } });
$('prWrapSkip').addEventListener('click', () => act('practiceWrapSkip', null, 'prWrapErr'));

// ---- skills ----
$('prSkAdd').addEventListener('click', async () => { const r = await act('practiceSkillAdd', { name: $('prSkName').value, weeklyGoal: $('prSkGoal').value || null }, 'prSkErr'); if (r.ok) { sel = r.value.id; $('prSkName').value = $('prSkGoal').value = ''; } });
$('prShowArch').addEventListener('change', () => { $('prSkills').__sig = ''; prDraw(); });
function skillEdit(s) {
  const box = P('div'), name = P('input', { value: s.name, maxLength: 60 }), goal = P('input', { type: 'number', min: 1, max: 50, value: s.weeklyGoal ?? '', placeholder: 'none' }), err = P('p', { className: 'err', role: 'alert' });
  const save = B('Save', '', async () => { const r = await api.action('practiceSkillUpdate', { id: s.id, name: name.value, weeklyGoal: goal.value || null }); err.textContent = r.ok ? '' : r.error; prPull(true); });
  box.append(P('div', { className: 'form' }, P('label', { className: 'col' }, 'Name', name), P('label', { className: 'col' }, 'Weekly goal (checked labs or exercises)', goal), save));
  const tools = P('div', { className: 'ptools', role: 'group' }); tools.setAttribute('aria-label', `Tools that count for ${s.name}`);
  pr.tools.forEach(t => { const cb = P('input', { type: 'checkbox', checked: s.toolIds.includes(t.id) }); cb.onchange = async () => { const r = await api.action('practiceSkillTool', { skillId: s.id, toolId: t.id, on: cb.checked }); err.textContent = r.ok ? '' : r.error; prPull(true); }; tools.append(P('label', {}, cb, ` ${t.name}`)); });
  const quiz = P('select'); quiz.append(P('option', { value: '', textContent: 'No quiz link' })); pr.quizSources.forEach(q => quiz.append(P('option', { value: q, textContent: q, selected: s.quizSource === q })));
  quiz.onchange = () => act('practiceSkillUpdate', { id: s.id, quizSource: quiz.value || null });
  box.append(P('p', { className: 'muted', textContent: 'Tools that count for this skill:' }), tools, P('label', { className: 'col' }, 'Link to quiz material (optional: suggests questions you missed)', quiz));
  const row = P('div', { className: 'form' });
  if (s.id !== 'general') { row.append(B(s.archived ? 'Restore' : 'Archive', '', () => act('practiceSkillUpdate', { id: s.id, archived: !s.archived }, 'prTaskErr')));
    row.append(B(delArm === s.id ? 'Click again to delete' : 'Delete skill', delArm === s.id ? 'danger' : '', async () => { if (delArm !== s.id) { delArm = s.id; $('prSkillEdit').__sig = ''; prDraw(); return; } delArm = null; const r = await act('practiceSkillDelete', s.id, 'prTaskErr'); if (r.ok) sel = 'general'; })); }
  box.append(row, err); return box;
}

// ---- tasks ----
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
function codeJson(c) { return c ? JSON.stringify({ language: c.language, fn: c.fn, starter: c.starter, tests: c.cases.map(x => ({ args: x.args, expected: x.expected, ...(x.hidden ? { hidden: true } : {}) })) }, null, 1) : ''; }
function editor(t) {
  const box = $('prEditor'); box.replaceChildren(); box.hidden = false; const title = P('input', { value: t?.title || '', maxLength: 120 }), notes = P('textarea', { rows: 3, value: t?.notes || '' }), steps = P('textarea', { rows: 3, value: t ? t.steps.map(s => s.text).join('\n') : '' });
  const checks = P('textarea', { rows: 6, value: t?.checksText || '' }), code = P('textarea', { rows: 4, value: codeJson(t?.code) }), err = P('p', { className: 'err', role: 'alert' }); checks.spellcheck = code.spellcheck = false; checks.className = code.className = 'code';
  box.append(P('div', { className: 'ptask' }, P('h3', { textContent: t ? 'Edit task' : 'New task' }), P('label', { className: 'col' }, 'Title', title), P('label', { className: 'col' }, 'Notes (setup, topology, addresses, hints)', notes), P('label', { className: 'col' }, 'Steps (one per line)', steps),
    P('label', { className: 'col' }, 'Checks: a command on its own line, then indented lines for what its output must show', checks),
    P('p', { className: 'muted', textContent: 'Kinds: contains: text · not contains: text · matches: regular expression · ping: 80 (percent) · up: Gi0/1 · vlan: 10 Sales Fa0/1 Fa0/2 · route: 192.168.2.0/24 O' }),
    P('label', { className: 'col' }, 'Code exercise (optional, JSON: language, fn, starter, tests)', code), err,
    P('div', { className: 'form' }, B('Save task', 'primary', async () => {
      let c = null; if (code.value.trim()) { try { c = JSON.parse(code.value); } catch { err.textContent = 'The code exercise is not valid JSON.'; return; } }
      const input = { title: title.value, notes: notes.value, steps: lines(steps.value), checksText: checks.value, code: c };
      const r = t ? await api.action('practiceTaskUpdate', { id: t.id, task: input }) : await api.action('practiceTaskAdd', { skillId: sel, task: input }); err.textContent = r.ok ? '' : r.error; if (r.ok) { editing = null; box.hidden = true; prPull(true); } }),
      B('Cancel', '', () => { editing = null; box.hidden = true; }))));
  title.focus();
}
$('prNewTask').addEventListener('click', () => { editing = 'new'; editor(null); });
$('prPasteBtn').addEventListener('click', () => { $('prPaste').hidden = false; $('prPasteOut').replaceChildren(); $('prPasteText').focus(); });
$('prPasteCancel').addEventListener('click', () => { $('prPaste').hidden = true; $('prPasteText').value = ''; });
$('prPastePreview').addEventListener('click', async () => {
  const r = await api.action('practiceParse', $('prPasteText').value), out = $('prPasteOut'); out.replaceChildren(); if (!r.ok) { out.append(P('p', { className: 'err', textContent: r.error })); return; }
  const list = r.value, name = skill(sel)?.name || 'skill', done = n => { $('prPaste').hidden = true; $('prPasteText').value = ''; $('prMsg').textContent = n === 1 ? 'Added 1 task.' : `Added ${n} tasks.`; };
  list.forEach(p => { const d = p.detected, found = `Found: ${d.steps} step${d.steps === 1 ? '' : 's'}, ${d.checks} check${d.checks === 1 ? '' : 's'}${d.code ? ', code tests' : ''}.`;
    out.append(P('div', { className: 'ptask' }, P('h3', { textContent: p.task.title }), P('p', { textContent: found }), d.checks || d.code ? null : P('p', { className: 'muted', textContent: 'Not checked: add checks to count it. It will be kept as notes until you add checks (Edit).' }),
      list.length === 1 ? P('div', { className: 'form' }, B(`Add to ${name}`, 'primary', async () => { const a = await act('practiceTaskAdd', { skillId: sel, task: p.task }, 'prTaskErr'); if (a.ok) { done(1); $('prMsg').textContent = `Added "${a.value.title}".`; } })) : null)); });
  if (list.length > 1) out.append(P('div', { className: 'form' }, B(`Add all ${list.length} to ${name}`, 'primary', async () => { let n = 0; for (const p of list) { const a = await act('practiceTaskAdd', { skillId: sel, task: p.task }, 'prTaskErr'); if (a.ok) n++; else break; } done(n); })));
});
$('prPromptBtn').addEventListener('click', async () => { const r = await api.action('practicePrompt', sel); if (!r.ok) { $('prTaskErr').textContent = r.error; return; } await api.action('copyText', r.value); $('prMsg').textContent = 'Copied.'; });
$('prExport').addEventListener('click', async () => { const r = await api.action('practiceExportFile', sel); $('prTaskErr').textContent = r.ok ? '' : r.error; if (r.ok && r.value) $('prMsg').textContent = `Saved ${r.value}.`; });
$('prImport').addEventListener('click', async () => { const r = await api.action('practiceImportFile', sel); $('prTaskErr').textContent = r.ok ? '' : r.error; if (r.ok && r.value) { $('prMsg').textContent = `Added ${r.value.added} task${r.value.added === 1 ? '' : 's'}${r.value.skipped ? ` (${r.value.skipped} skipped)` : ''}.`; prPull(true); } });
// optional AI helper, with the same consent step as materials
async function suggest(consent) { $('prMsg').textContent = 'Asking the model for tasks…'; const r = await api.action('practiceSuggest', { skillId: sel, count: 3, consent }); $('prMsg').textContent = ''; $('prTaskErr').textContent = r.ok ? '' : r.error; prPull(true); }
$('prSuggestBtn').addEventListener('click', () => { if (!pr.ai.requiresConsent) { suggest(false); return; } pendingAi = sel;
  $('prConsentText').textContent = `You are about to send the skill name "${skill(sel).name}", its next goal and its task titles to ${pr.ai.host} using the model ${pr.ai.model}. It will be handled under that service's own terms. Nothing else from your computer is sent.`;
  $('prConsentLabel').textContent = `I agree to send this to ${pr.ai.host}`; $('prConsentBox').checked = false; $('prConsentGo').disabled = true; $('prConsent').hidden = false; $('prConsentBox').focus(); });
$('prConsentBox').addEventListener('change', () => { $('prConsentGo').disabled = !$('prConsentBox').checked; });
$('prConsentCancel').addEventListener('click', () => { pendingAi = null; $('prConsent').hidden = true; });
$('prConsentGo').addEventListener('click', () => { $('prConsent').hidden = true; if (pendingAi) suggest(true); pendingAi = null; });
$('prUnlockOn').addEventListener('change', () => act('practiceBookSettings', { unlockOnChecked: $('prUnlockOn').checked }, 'prDoneErr'));
$('aaAdd').addEventListener('click', async () => { const r = await api.action('practiceToolAdd', { kind: 'app', name: $('aaName').value, process: $('aaProc').value, skillId: sel }); $('prToolErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('aaName').value = $('aaProc').value = ''; prPull(true); } });
$('awAdd').addEventListener('click', async () => { const r = await api.action('practiceToolAdd', { kind: 'website', name: $('awName').value, host: $('awHost').value, skillId: sel }); $('prToolErr').textContent = r.ok ? '' : r.error; if (r.ok) { $('awName').value = $('awHost').value = ''; prPull(true); } });

// ---- Settings > Practice reminder ----
async function remPull() { const r = await api.action('practiceState'); if (r.ok) { pr = r.value; remDraw(); } }
function remDraw() { if (!pr) return; $('prRemOn').checked = pr.reminder.on; $('prRemPerDay').value = String(pr.settings.perDay); $('prRemPause').textContent = pr.reminder.pausedToday ? 'Resume today' : 'Pause for today'; $('prRemPause').disabled = !pr.reminder.on;
  $('prRemState').textContent = !pr.reminder.on ? 'Practice reminders are off.' : pr.reminder.pausedToday ? 'Paused for the rest of today.' : 'On.'; }
$('prRemCard').addEventListener('toggle', () => { if ($('prRemCard').open) remPull(); });
$('prRemOn').addEventListener('change', async () => { const r = await api.action('practiceReminder', $('prRemOn').checked); $('prRemErr').textContent = r.ok ? '' : r.error; remPull(); });
$('prRemPerDay').addEventListener('change', async () => { const r = await api.action('practiceBookSettings', { perDay: Number($('prRemPerDay').value) }); $('prRemErr').textContent = r.ok ? '' : r.error; remPull(); });
$('prRemPause').addEventListener('click', async () => { const r = await api.action('practiceReminderPause', !pr.reminder.pausedToday); $('prRemErr').textContent = r.ok ? '' : r.error; remPull(); });

function prDraw() {
  remDraw();
  if (!sel || !skill(sel)) sel = (skills()[0] || pr.skills[0]).id; const s = pr.session, sk = skill(sel), running = !!s;
  // wrap-up
  const w = pr.wrap; $('prWrapCard').hidden = !w;
  if (w && changed($('prWrapSum'), JSON.stringify([w.sessionId]))) { $('prWrapSum').textContent = `${skill(w.skillId)?.name || 'Practice'}: ${mins(w.activeMs)} active minutes${w.completed ? ' (time box reached)' : ' (stopped early)'}.${w.goal ? ` Goal: ${w.goal}.` : ''} Active time is not proof of progress: check your work below if you have a lab or exercise.`; }
  const wt = w && w.taskId ? task(w.taskId) : null; if (changed($('prWrapTask'), panelSig(wt))) $('prWrapTask').replaceChildren(...(wt ? [taskPanel(wt)] : []));
  // session
  $('prSetup').hidden = running; $('prStart').hidden = running; $('prStart').disabled = !pr.supported; $('prStop').hidden = !running;
  $('prSupport').textContent = pr.supported ? pr.supportNote : `Not available here: ${pr.supportNote}`;
  if (changed($('prSkill'), JSON.stringify([skills().map(k => [k.id, k.name]), sel]))) { $('prSkill').replaceChildren(...skills().map(k => P('option', { value: k.id, textContent: k.name, selected: k.id === sel }))); }
  if (goalFor !== sel && sk) { goalFor = sel; setLength(sk.lastLengthMs); $('prGoal').value = sk.nextGoal || ''; }
  if (changed($('prTask'), JSON.stringify(sk ? sk.tasks.map(t => [t.id, t.title, !!t.doneAt]) : []))) { const cur = $('prTask').value; $('prTask').replaceChildren(P('option', { value: '', textContent: 'No task' }), ...(sk ? sk.tasks.map(t => P('option', { value: t.id, textContent: `${t.title}${t.doneAt ? ' (checked)' : ''}`, selected: t.id === cur })) : [])); }
  $('prBar').style.width = `${s ? Math.min(100, (s.activeMs / s.target) * 100) : 0}%`;
  $('prText').textContent = s ? `${Math.floor(s.activeMs / 60000)} of ${mins(s.target)} active minutes · ${skill(s.skillId)?.name || ''}` : 'No session running.';
  $('prState').textContent = !s ? '' : (s.paused === 'idle' ? 'Paused: no keyboard or mouse activity for 5 minutes.' : s.paused === 'outside' ? "Paused: the front window is not one of this skill's tools." : s.paused === 'unsupported' ? 'Paused: this system cannot show which window is in front.' : `Counting${s.current ? ` in ${s.current}` : ''}.`) + (s.goal ? ` Goal: ${s.goal}` : '');
  const per = $('prPer'); if (changed(per, JSON.stringify(s ? s.perTool.map(t => t.name + Math.floor(t.ms / 1000)) : []))) { per.replaceChildren(); if (s) s.perTool.forEach(t => per.append(P('li', {}, P('span', { textContent: t.name }), P('span', { className: 'chip', textContent: pm(t.ms) })))); }
  const st = s && s.taskId ? task(s.taskId) : null; if (changed($('prTaskPanel'), panelSig(st))) $('prTaskPanel').replaceChildren(...(st ? [taskPanel(st)] : []));
  // skills list
  const list = $('prSkills'), shown = pr.skills.filter(k => $('prShowArch').checked || !k.archived);
  if (changed(list, JSON.stringify([shown.map(k => [k.id, k.name, k.weeklyGoal, k.doneThisWeek, k.streak, k.archived]), sel]))) { list.replaceChildren();
    shown.forEach(k => { const b = P('button', { className: 'btn' + (k.id === sel ? ' primary' : ''), textContent: k.name }); b.setAttribute('aria-pressed', String(k.id === sel)); b.onclick = () => { sel = k.id; openTask = null; editing = null; $('prEditor').hidden = true; goalFor = null; prDraw(); };
      list.append(P('li', { className: 'skrow' + (k.id === sel ? ' sel' : '') }, b, P('span', {}, P('span', { className: k.weeklyGoal && k.doneThisWeek >= k.weeklyGoal ? 'chip ok' : 'chip', textContent: k.weeklyGoal ? `${k.doneThisWeek} of ${k.weeklyGoal} this week` : `${k.doneThisWeek} checked this week` }),
        k.streak > 1 ? P('span', { className: 'chip info', textContent: `${k.streak} weeks in a row` }) : null, k.archived ? P('span', { className: 'chip', textContent: 'archived' }) : null))); }); }
  // selected skill: settings and tasks
  $('prSkillTitle').textContent = sk ? `Tasks · ${sk.name}` : 'Tasks';
  if (sk && changed($('prSkillEdit'), JSON.stringify([sk, pr.tools.map(t => t.id + t.name), pr.quizSources, delArm]))) $('prSkillEdit').replaceChildren(skillEdit(sk));
  $('prMissed').textContent = sk && sk.missed.length ? `From ${sk.quizSource}, questions you missed (worth practising): ${sk.missed.join(' · ')}` : '';
  $('prSuggestBtn').hidden = pr.ai.kind === 'none';
  const tl = $('prTasks'); if (sk && changed(tl, JSON.stringify([sk.id, sk.tasks.map(t => [t.id, t.title, t.at, t.doneAt, t.lastRun]), openTask, running, Object.keys(results).length, openTask && results[openTask], redoTick]))) { tl.replaceChildren();
    if (!sk.tasks.length) tl.append(P('li', { className: 'muted', textContent: 'No tasks yet. Add one, paste one, or start from a starter pack below.' }));
    sk.tasks.forEach((t, i) => { const li = P('li', { className: 'matrow' }, P('div', { className: 'skrow' }, P('strong', { textContent: t.title }), status(t)));
      li.append(P('div', { className: 'rowbtns form' }, B('↑', '', () => act('practiceTaskMove', { id: t.id, dir: -1 }, 'prTaskErr'), `Move ${t.title} up`), B('↓', '', () => act('practiceTaskMove', { id: t.id, dir: 1 }, 'prTaskErr'), `Move ${t.title} down`),
        B(openTask === t.id ? 'Close' : 'Open', '', () => { openTask = openTask === t.id ? null : t.id; tl.__sig = ''; prDraw(); }, `${openTask === t.id ? 'Close' : 'Open'} ${t.title}`),
        running ? null : B('Start session', '', async () => { const r = await api.action('practiceStart', { skillId: sk.id, taskId: t.id, goal: $('prGoal').value || t.title }); $('prErr').textContent = r.ok ? '' : r.error; prPull(true); }, `Start session: ${t.title}`),
        B('Edit', '', () => { editing = t.id; editor(t); }, `Edit ${t.title}`), B('Delete', '', () => act('practiceTaskDelete', t.id, 'prTaskErr'), `Delete ${t.title}`)));
      if (openTask === t.id) li.append(taskPanel(t)); tl.append(li); }); }
  // AI drafts
  const sg = $('prSuggest'); if (changed(sg, JSON.stringify(pr.suggest))) { sg.replaceChildren(); const d = pr.suggest; if (d) {
    const boxes = d.tasks.map(t => P('input', { type: 'checkbox', checked: true })), ul = P('ul', { className: 'list' }); d.tasks.forEach((t, i) => ul.append(P('li', {}, P('label', {}, boxes[i], ` ${t.title} `), P('span', { className: 'chip info', textContent: t.code ? 'tests' : `${t.checks.length} check${t.checks.length === 1 ? '' : 's'}` }))));
    sg.append(P('div', { className: 'ptask' }, P('h3', { textContent: `Suggested tasks for ${skill(d.skillId)?.name || ''}` }), d.dropped ? P('p', { className: 'muted', textContent: `${d.dropped} suggestion(s) without checks or tests were left out.` }) : null, ul,
      P('div', { className: 'form' }, B('Add selected', 'primary', () => act('practiceSuggestAccept', boxes.map((b, i) => b.checked ? i : -1).filter(i => i >= 0), 'prTaskErr')), B('Discard', '', () => act('practiceSuggestDiscard', null, 'prTaskErr'))))); } }
  const packs = $('prPacks'); if (changed(packs, JSON.stringify(pr.packs))) { packs.replaceChildren(...pr.packs.map(p => P('li', {}, P('span', { textContent: `${p.name} (${p.count} tasks, skill "${p.skill}")` }), B('Add', '', async () => { const r = await act('practicePack', p.id, 'prTaskErr'); if (r.ok) { sel = r.value.skillId; $('prMsg').textContent = r.value.added ? `Added ${r.value.added} tasks.` : 'Those tasks are already in the list.'; } }, `Add ${p.name}`)))); }
  // checked work and the optional unlock
  $('prUnlockOn').checked = pr.settings.unlockOnChecked;
  const dl = $('prDone'); if (changed(dl, JSON.stringify([pr.done, pr.settings.unlockOnChecked, pr.sites]))) { dl.replaceChildren(); if (!pr.done.length) dl.append(P('li', { className: 'muted', textContent: 'Nothing checked yet.' }));
    pr.done.forEach(d => { const li = P('li', {}, P('span', { textContent: `${d.task} · ${d.skill} · ${when(d.at)} ` }), P('span', { className: 'chip ok', textContent: d.how === 'tests' ? 'tests passed' : 'checks passed' }));
      if (pr.settings.unlockOnChecked && !d.unlockUsed && pr.sites.length) { const site = P('select'); site.setAttribute('aria-label', 'Site to unlock'); pr.sites.forEach(x => site.append(P('option', { value: x, textContent: x }))); li.append(site, B('Unlock', '', () => act('practiceUnlock', { doneId: d.id, site: site.value }, 'prDoneErr'), `Unlock a site with ${d.task}`)); }
      else if (d.unlockUsed) li.append(P('span', { className: 'chip', textContent: 'unlock used' })); dl.append(li); }); }
  // tools
  const tools = $('prTools'); if (changed(tools, JSON.stringify(pr.tools.map(t => t.id)))) { tools.replaceChildren();
    pr.tools.forEach(t => { const li = P('li', {}, P('span', { textContent: `${t.name} ` }), P('span', { className: 'chip', textContent: t.kind === 'website' ? `website: ${t.hosts.join(', ')}` : t.preset ? 'built in' : `app: ${t.processes.join(', ')}` }));
      if (!t.preset) li.append(B('Remove', '', () => act('practiceToolRemove', t.id, 'prToolErr'), `Remove ${t.name}`)); tools.append(li); }); }
  // history
  const rec = $('prRecent'); if (changed(rec, JSON.stringify(pr.recent))) { rec.replaceChildren(); if (!pr.recent.length) rec.append(P('li', { className: 'muted', textContent: 'Nothing recorded yet.' }));
    pr.recent.forEach(x => rec.append(P('li', {}, P('span', { textContent: `${when(x.endedAt)} · ${x.skill}${x.goal ? ` · ${x.goal}` : ''}` }), P('span', { className: 'chip' + (x.completed ? ' ok' : ' warn'), textContent: `${mins(x.activeMs)} active min${x.completed ? '' : ' (stopped early)'}` })))); }
  const wr = $('prWraps'); if (changed(wr, JSON.stringify(pr.wraps))) { wr.replaceChildren(); if (!pr.wraps.length) wr.append(P('li', { className: 'muted', textContent: 'No wrap-ups yet.' }));
    pr.wraps.forEach(x => wr.append(P('li', { className: 'matrow' }, P('div', { className: 'muted', textContent: `${when(x.at)} · ${x.skill}` }), x.did ? P('div', { textContent: `Did: ${x.did}` }) : null, x.next ? P('div', { textContent: `Next: ${x.next}` }) : null))); }
}

// Labs from your material: a chatbot prompt with the chosen material's text; the answer comes back through "Paste a task".
const labsSel = () => ({ materialId: $('labsMat').value, format: $('labsFormat').value, kind: (document.querySelector('input[name="labsKind"]:checked') || {}).value || 'series' });
let labsMats = '', labsPromptText = '';
async function labsRefresh() { const st = await api.action('studyState'); if (!st.ok) return; const mats = st.value.materials || [], sel = $('labsMat'), key = JSON.stringify(mats.map(m => [m.id, m.name]));
  if (key !== labsMats) { labsMats = key; const cur = sel.value; sel.replaceChildren(...mats.map(m => P('option', { value: m.id, textContent: m.name }))); if (mats.some(m => m.id === cur)) sel.value = cur; }
  const none = !mats.length; $('labsNone').hidden = !none; $('labsCopy').disabled = none; $('labsCopySm').disabled = none; if (none) { $('labsText').textContent = ''; labsPromptText = ''; return; }
  const r = await api.action('practiceLabsPrompt', labsSel()); if (r.ok) { labsPromptText = r.value.text; $('labsText').textContent = r.value.text; $('labsMsg').textContent = r.value.truncated ? 'The material is long, so the prompt includes its first part.' : ''; } else $('labsMsg').textContent = r.error; }
const labsCopy = async () => { if (!labsPromptText) await labsRefresh(); if (!labsPromptText) return; await api.action('copyText', labsPromptText); $('labsMsg').textContent = 'Prompt copied. Paste it into a chatbot, then paste its answer with "Paste a task".'; };
['labsMat', 'labsFormat'].forEach(id => $(id).addEventListener('change', labsRefresh)); document.querySelectorAll('input[name="labsKind"]').forEach(i => i.addEventListener('change', labsRefresh));
$('labsCopy').addEventListener('click', labsCopy); $('labsCopySm').addEventListener('click', labsCopy);
$('labsPaste').addEventListener('click', () => { $('prPaste').hidden = false; $('prPasteOut').replaceChildren(); $('prPaste').scrollIntoView({ block: 'center', behavior: 'smooth' }); $('prPasteText').focus({ preventScroll: true }); });
document.getElementById('tab-practice') && document.getElementById('tab-practice').addEventListener('click', labsRefresh); labsRefresh();
})();
