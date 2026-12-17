(() => {
const E = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
let holdUntil = 0, busy = false, lastState = null, activeKey = '', bankRev = -1, editingId = null, lastResultAt = 0, announced = '', quizHere = false; // quizHere: the quiz was taken on this screen, so its completion message shows here only
const fmtLong = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}h ${m}m` : `${m}m`; };
function chip(parent, text, warn) { parent.append(E('span', { className: 'chip' + (warn ? ' warn' : ''), textContent: text })); }
window.setQuizSite = site => { const sel = $('quizSite'); if ([...sel.options].some(o => o.value === site)) sel.value = site; };

// ---- question form ----
const toggleType = () => { $('mcFields').hidden = $('qType').value !== 'mc'; $('shortFields').hidden = $('qType').value !== 'short'; };
$('qType').addEventListener('change', toggleType);
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
function readForm() { const base = { prompt: $('qPrompt').value, explanation: $('qExpl').value, source: $('qSource').value };
  return $('qType').value === 'mc' ? { type: 'mc', ...base, options: lines($('qOptions').value), answer: +$('qCorrect').value - 1 } : { type: 'short', ...base, answers: lines($('qAnswers').value) }; }
function clearForm() { ['qPrompt', 'qOptions', 'qAnswers', 'qExpl', 'qSource'].forEach(i => $(i).value = ''); $('qCorrect').value = 1; editingId = null; $('formTitle').textContent = 'Add a question'; $('qSaveTxt').textContent = 'Add question'; $('qCancel').hidden = true; }
$('qSave').addEventListener('click', async () => { const input = readForm();
  const r = editingId ? await api.action('updateQuestion', { id: editingId, input }) : await api.action('addQuestions', { inputs: [input], label: input.source || 'Manual entry', join: true });
  $('qErr').textContent = r.ok ? '' : r.error; if (r.ok) clearForm(); });
$('qCancel').addEventListener('click', () => { clearForm(); $('qErr').textContent = ''; });
$('importBtn').addEventListener('click', async () => { const r = await api.action('importQuestions', { json: $('importText').value, label: 'Imported file' });
  $('importErr').textContent = r.ok ? r.value.summary : r.error; if (r.ok) $('importText').value = ''; });
async function loadList() { const r = await api.action('listQuestions'); const ul = $('qList'); ul.replaceChildren(); const n = r.value.length; $('qCount').textContent = `${n} question${n === 1 ? '' : 's'}`;
  if (!n) ul.append(E('li', { className: 'qempty', textContent: 'No questions yet. Add one, or import a quiz.' }));
  r.value.forEach(q => { const li = E('li'), left = E('span', { className: 'qp', textContent: q.prompt }); left.append(E('span', { className: 'qk', textContent: (q.kind === 'mc' ? 'Multiple choice' : 'Short answer') + (q.source ? ` · ${q.source}` : '') })); li.append(left);
    if (q.usedBefore) { const c = E('span', { className: 'chip' }); c.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'; c.append('locked'); li.append(c); }
    else { const ed = E('button', { className: 'btn', textContent: 'Edit', onclick: () => edit(q.id) }), rm = E('button', { className: 'btn', textContent: 'Remove', onclick: () => api.action('removeQuestion', q.id) }); ed.setAttribute('aria-label', `Edit: ${q.prompt}`); rm.setAttribute('aria-label', `Remove: ${q.prompt}`); li.append(ed, rm); }
    ul.append(li); }); }
// "About questions and fresh material": the i button opens and closes the text (closed each time the app opens)
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('button.qinfo'); if (!b) return; const t = document.getElementById(b.getAttribute('aria-controls')); if (!t) return; const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); t.hidden = !open; }); // every (i) box: opens and closes the text it controls
async function edit(id) { const r = await api.action('getQuestion', id); if (!r.ok) { $('qErr').textContent = r.error; return; } const q = r.value; clearForm(); editingId = id;
  $('qType').value = q.type; toggleType(); $('qPrompt').value = q.prompt; $('qExpl').value = q.explanation || ''; $('qSource').value = q.source || '';
  if (q.type === 'mc') { $('qOptions').value = q.options.join('\n'); $('qCorrect').value = q.answer + 1; } else $('qAnswers').value = q.answers.join('\n');
  $('formTitle').textContent = 'Edit question'; $('qSaveTxt').textContent = 'Save changes'; $('qCancel').hidden = false; $('qPrompt').focus(); }

// ---- quiz ----
$('quizStart').addEventListener('click', async () => { const r = await api.action('quizStart', { site: $('quizSite').value }); setQuizErr(r.ok ? '' : r.error); });
// The red box under Start quiz: hidden when empty; Start quiz points to it while it explains why the quiz can't start.
function setQuizErr(msg) { const p = $('quizErr'), key = typeof msg === 'string' ? msg : msg.key;
  if (p.dataset.k !== key) { p.dataset.k = key; p.replaceChildren(...(typeof msg === 'string' ? [msg] : msg.parts.map(x => typeof x === 'string' ? x : E('i', { textContent: x.i })))); }
  $('quizErrBox').hidden = !key; if (key && $('quizStart').disabled) $('quizStart').setAttribute('aria-describedby', 'quizErr'); else $('quizStart').removeAttribute('aria-describedby'); }
const NO_MATERIAL = { key: 'no-material', parts: ['Add ', { i: 'study material' }, ' first (Materials tab in the desktop app), or ', { i: 'your own' }, ' questions on the Study tab.'] };
const pctOf = r => r.total ? Math.round(r.correct / r.total * 100) : 0;
const when = at => { const d = new Date(at), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), today = new Date().toDateString() === d.toDateString(); return `${today ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}`; };
// Last quiz: the verdict as a chip and badge, right / score / unlock, and the result in a note coloured by how it went.
function renderResult(r, s) { const pass = r.verdict === 'pass' || r.verdict === 'perfect' || r.verdict === 'grace', tone = pass ? 'ok' : r.verdict === 'retry' ? 'warn' : 'bad';
  const label = r.verdict === 'perfect' ? 'Perfect score' : r.verdict === 'grace' ? 'Stopped early' : pass ? 'Passed' : r.verdict === 'cooldown' ? 'Not passed · cooldown' : 'Not passed';
  $('resultBadge').className = 'badge ' + (tone === 'ok' ? 'teal' : tone === 'warn' ? 'yellow' : 'coral'); const chipEl = $('resultChip'); if (chipEl) chipEl.className = 'chip ' + (tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'bad'); if (chipEl) chipEl.textContent = `${label} · ${when(r.at)}`;
  $('resRight').textContent = `${r.correct} / ${r.total}`; $('resScore').textContent = `${pctOf(r)}%`;
  const min = ms => `${Math.round(ms / 60000)} min`; $('resUnlock').textContent = r.unlock === 'all' ? `All · ${min(s.settings.allUnlockMs)}` : r.unlock === 'site' ? min(s.settings.siteUnlockMs) : r.unlock === 'grace' ? 'Short' : 'None';
  $('resultNote').className = 'qnote ' + tone; $('resultMsg').textContent = r.message;
  const missed = Math.max(0, (r.answered ?? r.total) - r.correct), canPractise = !pass && missed > 0;
  $('practiseMissed').hidden = !canPractise; $('practiseNote').hidden = !canPractise; if (canPractise) $('practiseMissedTxt').textContent = `Practise the ${missed} I missed`; }
$('cpGo').addEventListener('click', async () => { const r = await api.action('quizContinue'); if (!r.ok) $('cpErr').textContent = r.error; });
$('cpStop').addEventListener('click', async () => { const r = await api.action('quizStop'); if (!r.ok) $('cpErr').textContent = r.error; });
$('qSubmit').addEventListener('click', () => { const v = $('shortIn')?.value ?? ''; if (!v.trim()) { $('qWarn').textContent = 'Type an answer, or wait for the timer to run out.'; return; } answer(v, null); });
/** One click (or Enter on a typed answer) counts. Shows right or wrong only; the correct answers and explanations wait for the end. */
async function answer(response, btn) { const q = window.__q; if (!q || busy) return; busy = true; $('qWarn').textContent = '';
  holdUntil = Infinity; // the new state can arrive before this reply does; keep this question on screen until the result has been shown
  $('qBody').querySelectorAll('button, input').forEach(el => { el.disabled = true; }); if (btn) btn.classList.add('picked');
  const r = await api.action('quizAnswer', { response, index: q.index }), fb = $('qFb');
  if (!r.ok) { $('qWarn').textContent = r.error; busy = false; holdUntil = 0; $('qBody').querySelectorAll('button, input').forEach(el => { el.disabled = false; }); if (lastState) window.renderQuiz(lastState); return; }
  const v = r.value || {};
  if (v.counted && v.correct !== null) { fb.className = 'qfb ' + (v.correct ? 'right' : 'wrong'); fb.textContent = v.correct ? 'Correct' : '✗ Wrong'; if (v.correct) fb.insertAdjacentHTML('afterbegin', '<svg class="okmark" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'); /* the app's one check mark: a bold tick that draws itself in, only here and on checked phone tasks */ if (btn) btn.classList.add(v.correct ? 'right' : 'wrong'); }
  else { fb.className = 'qfb wrong'; fb.textContent = 'Time ran out on that question, so it counts as unanswered.'; }
  holdUntil = Date.now() + 1500; setTimeout(() => { holdUntil = 0; busy = false; if (lastState) window.renderQuiz(lastState); }, 1500); }
document.addEventListener('keydown', e => { const q = window.__q; if (!q || q.kind !== 'mc' || $('activeCard').hidden || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  const b = $('qBody').querySelectorAll('button.opt')[+e.key - 1]; if (/^[1-9]$/.test(e.key) && b) { e.preventDefault(); b.click(); } });
$('showReview').addEventListener('click', async () => { const r = await api.action('quizReview'), ol = $('review'); ol.replaceChildren(); ol.hidden = false;
  r.value.forEach(x => { const li = E('li'); li.append(E('div', { textContent: x.prompt }), E('div', { className: x.correct ? 'good' : 'bad', textContent: x.correct ? 'Correct' : x.yourAnswer === null ? 'No answer (time ran out)' : `Your answer: ${x.yourAnswer}` }));
    if (!x.correct) li.append(E('div', { textContent: `Correct answer: ${x.correctAnswer}` })); if (x.explanation) li.append(E('div', { className: 'muted', textContent: x.explanation })); if (x.source) li.append(E('div', { className: 'muted', textContent: `Source: ${x.source}` })); ol.append(li); }); });


// Quiz completion: the result card comes forward as a dialog over a blurred page, then settles back into place when closed.
let resultOpener = null;
function openResult() { const c = $('resultCard'); if (c.classList.contains('result-modal')) return; resultOpener = document.activeElement;
  c.classList.add('result-modal'); c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true'); $('resultTitle').textContent = 'Quiz complete'; $('resultClose').hidden = false; $('resultBackdrop').hidden = false; document.documentElement.classList.add('result-open');
  setTimeout(() => $('resultClose').focus({ preventScroll: true }), 0); }
function closeResult(restore = true) { const c = $('resultCard'); if (!c.classList.contains('result-modal')) return;
  c.classList.remove('result-modal'); c.removeAttribute('role'); c.removeAttribute('aria-modal'); $('resultTitle').textContent = 'Last quiz'; $('resultClose').hidden = true; $('resultBackdrop').hidden = true; document.documentElement.classList.remove('result-open');
  if (restore && resultOpener && document.contains(resultOpener) && resultOpener.offsetParent) resultOpener.focus({ preventScroll: true }); else if (restore) $('quizStart').focus({ preventScroll: true }); resultOpener = null; }
window.closeQuizResult = closeResult;
$('resultClose').addEventListener('click', () => closeResult());
$('resultBackdrop').addEventListener('click', () => closeResult());
$('resultCard').addEventListener('keydown', e => { if (!$('resultCard').classList.contains('result-modal')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeResult(); return; }
  if (e.key === 'Tab') { const f = [...$('resultCard').querySelectorAll('button:not([hidden]), [href], [tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null); if (!f.length) return; const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } } });

window.renderQuiz = function (s) {
  const q = s.quiz; lastState = s; const holding = Date.now() < holdUntil; // keep the right/wrong result on screen for a moment before the next question or the result
  // bank / study
  $('bankTotal').textContent = q.bank.total; $('bankUnused').textContent = q.bank.unused; $('bankUsable').textContent = q.bank.usable;
  const bc = $('bankChips'); bc.replaceChildren(); const b = q.batch, mat = b && b.current;
  if (!mat) chip(bc, 'No material yet', true);
  else { chip(bc, `Current material: ${mat.label}`); chip(bc, `${mat.cleared} of ${mat.total} cleared`); if (mat.missed) chip(bc, `${mat.missed} to answer again`, true);
    if (b.staged) chip(bc, `${b.staged} new material${b.staged === 1 ? '' : 's'} waiting`); if (mat.overdue) chip(bc, 'Not passed for over 2.5 days', true);
    if (!b.eligible && b.nextEligibleAt) chip(bc, `Next questions back in ${fmtLong(b.nextEligibleAt - s.now)}`, true); }
  if (s.bankRev !== bankRev) { bankRev = s.bankRev; loadList(); }
  // start card
  /* sites, then any extra gate entries the page offers (the phone's blocked apps, shown by name) */ const opts = [...s.sites.map(r => [r.domain, r.domain]), ...(s.extraSites || []).map(x => [x.domain, x.label || x.domain])];
  const sel = $('quizSite'), cur = sel.value; if (sel.options.length !== opts.length || [...sel.options].some((o, i) => o.value !== opts[i][0] || o.textContent !== opts[i][1])) { sel.replaceChildren(...opts.map(([v, t]) => E('option', { value: v, textContent: t }))); if (cur) sel.value = cur; }
  const chips = $('quizChips'); chips.replaceChildren();
  if (q.cooldownStatus === 'cooling') chip(chips, `Cooldown: ${fmtLong(q.cooldownRemainingMs)} left`, true);
  else if (q.cooldownStatus === 'hard-quiz-due') chip(chips, `Harder quiz due (${q.hardAttempt === 2 ? 'final attempt' : 'first attempt'})`, true);
  if (s.focusActive) chip(chips, 'Focus Mode: only a perfect score unlocks', true);
  { const c = E('span', { className: 'chip qcount' }); c.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>'; c.append(`${q.bank.usable} usable question${q.bank.usable === 1 ? '' : 's'}`); chips.append(c); }
  { const n = $('quizNote'), hard = q.cooldownStatus === 'hard-quiz-due', site = Math.round(s.settings.siteUnlockMs / 60000), all = Math.round(s.settings.allUnlockMs / 60000), key = hard ? `h${q.bank.usable}` : `n${site}-${all}`;
    if (n.dataset.k !== key) { n.dataset.k = key; if (hard) n.textContent = `Harder quiz: 30 questions needing 28 correct. With fewer eligible questions (${q.bank.usable} now), it uses all of them and needs 28/30 of them, rounded up.`;
      else n.replaceChildren('Pass at 85%. A normal pass unlocks the chosen site for ', E('b', { textContent: `${site} minutes` }), '; a perfect score unlocks all your sites for ', E('b', { textContent: `${all} minutes` }), '.'); } }
  const can = q.availability.normalQuiz || q.availability.hardQuiz; $('quizStart').disabled = !!q.active || !s.sites.length || !can;
  if (!holding) setQuizErr(q.active || can ? '' : q.cooldownStatus === 'cooling' ? 'Quizzes are paused during the cooldown.' : !mat ? NO_MATERIAL : b.nextEligibleAt ? `Every question you can take now was answered correctly; the next ones are back in ${fmtLong(b.nextEligibleAt - s.now)}. You can also add new material.` : 'No questions are ready right now. Add new material (Materials tab in the desktop app, or new questions on the Study tab).'); if (!holding) $('startCard').hidden = !!q.active;
  if (!holding) {
  // active question
  const a0 = q.active, cp = a0 && a0.checkpoint, a = cp ? null : a0; $('activeCard').hidden = !a; $('cpCard').hidden = !cp; if (a0) quizHere = true;
  // Sets under 30: every presented answer right, so offer to finish the set (full unlock) or stop (grace unlock only). No time runs here.
  if (cp && activeKey !== 'cp') { activeKey = 'cp'; window.__q = null; const site = a0.site;
    $('cpHead').textContent = `${cp.answered} of ${cp.answered} correct!`;
    $('cpText').textContent = `Great work. ${cp.remaining} more question${cp.remaining === 1 ? '' : 's'} complete this set of ${cp.total}. Get at least ${cp.passMark} of ${cp.total} right for the full ${cp.fullMinutes}-minute unlock of ${site}; all ${cp.total} unlocks every site.`;
    $('cpGo').textContent = `Answer the last ${cp.remaining}`; $('cpStop').textContent = `Stop here: ${cp.graceMinutes}-minute grace unlock`; $('cpErr').textContent = ''; $('cpGo').focus({ preventScroll: true }); }
  if (a) { const key = `${a.mode}-${a.site}-${a.index}`;
    if (key !== activeKey) { activeKey = key; busy = false; $('qWarn').textContent = ''; $('qFb').textContent = ''; $('qFb').className = 'qfb'; window.__q = { index: a.index, kind: a.question.kind }; $('qSubmitRow').hidden = a.question.kind === 'mc';
      $('qHead').textContent = `${a.mode === 'hard' ? 'Harder quiz' : 'Quiz'} · question ${a.index + 1} of ${a.count} · unlocking ${a.site}`; $('qLegend').textContent = a.question.prompt; const body = $('qBody'); body.replaceChildren();
      if (a.question.kind === 'mc') a.question.options.forEach((o, i) => { const b = E('button', { type: 'button', className: 'opt' }, E('span', { className: 'key', textContent: String(i + 1) }), E('span', { textContent: o })); b.setAttribute('aria-keyshortcuts', String(i + 1)); b.addEventListener('click', () => answer(i, b)); body.append(b); });
      else { const inp = E('input', { id: 'shortIn', type: 'text', autocomplete: 'off', size: 40 }); inp.setAttribute('aria-label', 'Your answer'); inp.addEventListener('keydown', e => { if (e.key === 'Enter') $('qSubmit').click(); }); body.append(inp); }
      const first = body.querySelector('button, input'); first && first.focus({ preventScroll: true }); }
    $('qTime').textContent = fmt(a.remainingMs); $('qBar').style.width = `${Math.min(100, Math.max(0, a.remainingMs / 300))}%`;
    const sec = Math.ceil(a.remainingMs / 1000), mark = `${a.index}-${sec <= 5 ? 5 : sec <= 10 ? 10 : 0}`; if ((sec <= 10) && mark !== announced) { announced = mark; document.getElementById('sr').textContent = `${sec <= 5 ? 5 : 10} seconds left`; } }
  else { activeKey = ''; window.__q = null; }
  // result
  const r = q.lastResult; $('resultCard').hidden = !r || !!prac; if (prac && r && r.at !== prac.at) endPractice(false); if (!r) closeResult(false); if (r) { renderResult(r, s); $('resultInvite').hidden = !r.inviteFresh; if (r.at !== lastResultAt) { lastResultAt = r.at; $('review').hidden = true; $('review').replaceChildren(); if (quizHere) { quizHere = false; openResult(); if (window.cheer) cheer(quizCheer(r)); } } }
  }
  // unlocks
  const ul = $('unlockList'), mine = q.unlocks.filter(u => u.by !== 'challenge'); ul.replaceChildren(); if (!mine.length) ul.append(E('li', { className: 'muted', textContent: 'No unlocks active.' })); // challenge unlocks show on the Challenges tab
  mine.forEach(u => ul.append(E('li', {}, E('span', { textContent: u.site === '*' ? 'All blocked sites' : u.site }), E('span', { className: 'chip ok', textContent: fmt(u.until - s.now) + ' left' }))));
};


// Practise the ones I missed: a round of the questions answered wrong in the last quiz, right here, with the answer and explanation
// straight away. A wrong one comes back later in the round. It never unlocks anything and never changes the cooldown: nothing is sent.
let prac = null;
const normPrac = t => String(t).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s.\-]/gu, '').replace(/\s+/g, ' ').trim();
function endPractice(back = true) { prac = null; $('pracCard').hidden = true; const r = $('resultCard'); r.hidden = false; if (back) $('practiseMissed').focus(); }
function pracShow() {
  const x = prac.queue[0], done = prac.total - prac.queue.length; $('pracCount').textContent = `Question ${Math.min(prac.total, done + 1)} of ${prac.total}`; $('pracBar').style.width = `${Math.round(done / prac.total * 100)}%`;
  $('pracFb').hidden = true; $('pracNext').hidden = true; prac.answered = false; $('pracLegend').textContent = x.prompt; const body = $('pracBody'); body.replaceChildren();
  if (x.kind === 'mc' && x.options) x.options.forEach((o, i) => { const b = E('button', { className: 'opt', type: 'button' }); b.append(E('span', { className: 'key', textContent: String(i + 1) }), o); if (o === x.correctAnswer) b.dataset.right = '1'; b.addEventListener('click', () => pracAnswer(o, b)); body.append(b); });
  else { const w = E('div', { className: 'pracshort' }), inp = E('input', { id: 'pracIn', autocomplete: 'off' }), go = E('button', { className: 'btn primary', type: 'button', textContent: 'Check' }); inp.setAttribute('aria-label', 'Your answer'); inp.dataset.right = x.correctAnswer.split(' / ')[0];
    const check = () => { if (inp.value.trim()) pracAnswer(inp.value, null); }; go.addEventListener('click', check); inp.addEventListener('keydown', e => { if (e.key === 'Enter') check(); }); w.append(inp, go); body.append(w); }
  const f = body.querySelector('button, input'); f && f.focus();
}
function pracAnswer(ans, btn) {
  if (prac.answered) return; prac.answered = true; const x = prac.queue.shift(), right = x.kind === 'mc' ? ans === x.correctAnswer : x.correctAnswer.split(' / ').some(a => normPrac(a) === normPrac(ans));
  if (x.kind === 'mc') $('pracBody').querySelectorAll('button.opt').forEach(b => { b.disabled = true; const t = b.lastChild.textContent; if (b === btn) b.classList.add('picked', right ? 'right' : 'wrong'); else if (t === x.correctAnswer) b.classList.add('right'); });
  else { const i = $('pracIn'); i.disabled = true; }
  if (!right) prac.queue.push(x); // it comes back later in this round
  const fb = $('pracFb'); fb.className = 'qnote ' + (right ? 'ok' : 'bad'); fb.hidden = false; const t = $('pracFbText'); t.replaceChildren(E('b', { textContent: right ? 'Right. ' : `Not quite: it's ${x.correctAnswer}. ` }), x.explanation || '', right ? '' : (x.explanation ? ' ' : '') + 'This one comes back later in this practice.');
  const n = $('pracNext'); n.hidden = false; n.textContent = prac.queue.length ? 'Next question' : 'Finish'; n.focus();
}
$('pracNext').addEventListener('click', () => { if (!prac) return; if (prac.queue.length) return pracShow();
  $('pracCount').textContent = `All ${prac.total} answered correctly`; $('pracBar').style.width = '100%'; $('pracLegend').textContent = ''; $('pracBody').replaceChildren(); const fb = $('pracFb'); fb.className = 'qnote ok'; fb.hidden = false;
  $('pracFbText').replaceChildren(E('b', { textContent: 'Practice done. ' }), 'It didn\'t unlock anything or change your cooldown.'); $('pracNext').hidden = true; $('pracEnd').textContent = 'Done'; $('pracEnd').focus(); });
$('pracEnd').addEventListener('click', () => endPractice());
$('practiseMissed').addEventListener('click', async () => { const r = await api.action('quizReview'); const items = (r.ok ? r.value : []).filter(x => !x.correct); if (!items.length) return;
  closeResult(false); prac = { queue: items.slice(), total: items.length, at: lastResultAt }; $('resultCard').hidden = true; $('pracCard').hidden = false; $('pracEnd').textContent = 'End practice'; pracShow(); });
})();
