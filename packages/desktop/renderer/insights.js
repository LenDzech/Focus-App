(() => {
// Insights screen: everything shown here comes from the recorded-events view model returned by the 'insights' action.
const E2 = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => n.append(k)); return n; };
let insSig = '', insView = null, insData = null, insDay = null, insFetchedAt = 0, insBusy = false;
const longDay = key => new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(key + 'T00:00:00Z'));
const shortTime = ts => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const mins = m => `${m} minute${m === 1 ? '' : 's'}`;
const VERDICTS = { perfect: ['Perfect score', 'var(--indigo)'], pass: ['Passed', 'var(--teal)'], retry: ['Close: retry offered', 'var(--yellow)'], 'hard-retry': ['Harder quiz: retry offered', 'var(--orange)'], cooldown: ['Cooldown started', 'var(--coral)'] };
const OUTCOME = { completed: 'Completed', stopped: 'Stopped early', 'idle-stopped': 'Stopped (no activity)' };

function stat(label, value, sub) { return E2('div', { className: 'stat' }, E2('div', { className: 'big', textContent: value }), E2('div', { className: 'lbl', textContent: label }), sub ? E2('div', { className: 'muted', textContent: sub }) : ''); }
async function loadInsights(force) {
  if (insBusy || (!force && Date.now() - insFetchedAt < 4000)) return; insBusy = true;
  try { const r = await api.action('insights', insView || {}); if (r.ok) { const sig = JSON.stringify(r.value) + insDay; insData = r.value; insFetchedAt = Date.now(); if (!force && sig === insSig) return; insSig = sig; if (!insDay || !insDay.startsWith(`${insData.selected.year}-${String(insData.selected.month).padStart(2, '0')}`)) insDay = insData.selected.isCurrent ? insData.today : (insData.month.cells.find(c => c.hasRecords) || insData.month.cells[0]).key; drawInsights(); } } finally { insBusy = false; }
}
function go(delta) { const d = insData.selected; let y = d.year, m = d.month + delta; if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } if (delta > 0 && !d.canNext) return; insView = { year: y, month: m }; insDay = null; loadInsights(true); }
$('mPrev').addEventListener('click', () => go(-1)); $('mNext').addEventListener('click', () => go(1));

// Practice by skill: last six weeks, oldest first; a week shows checked work (against the goal) and active minutes.
function drawSkillInsights(list) {
  const card = $('skillInsCard'), box = $('skillIns'); if (!card || !box) return; const shown = list.filter(s => s.weeks.some(w => w.done || w.activeMs) || s.goal); card.hidden = !shown.length; box.replaceChildren();
  const wk = k => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(k + 'T00:00:00Z'));
  shown.forEach(s => { const t = E2('table', { className: 'skilltab' }), head = E2('tr', {}, E2('th', { scope: 'col', textContent: 'Week of' }), E2('th', { scope: 'col', textContent: s.goal ? `Checked (goal ${s.goal})` : 'Checked' }), E2('th', { scope: 'col', textContent: 'Active time' }));
    t.append(E2('caption', { textContent: s.name + (s.streak > 0 ? ` · goal met ${s.streak} week${s.streak === 1 ? '' : 's'} in a row` : '') }), E2('thead', {}, head));
    const tb = E2('tbody'); s.weeks.slice().reverse().forEach(w => tb.append(E2('tr', {}, E2('td', { textContent: wk(w.week) }), E2('td', {}, E2('span', { className: s.goal && w.done >= s.goal ? 'chip ok' : 'chip', textContent: s.goal ? `${w.done} of ${s.goal}` : String(w.done) })), E2('td', { textContent: `${Math.round(w.activeMs / 60000)} min` }))));
    t.append(tb); box.append(t); });
}
function drawInsights() {
  const d = insData, sel = d.selected;
  const st = $('insStreak'); st.replaceChildren(stat('Current streak', d.streak.hasData ? `${d.streak.current} day${d.streak.current === 1 ? '' : 's'}` : 'No data'), stat('Longest streak', d.streak.hasData ? `${d.streak.longest} day${d.streak.longest === 1 ? '' : 's'}` : 'No data'));
  $('insMonthTitle').textContent = sel.label; const ms = $('insMonthStats'); ms.replaceChildren();
  if (!d.month.hasData) ms.append(E2('p', { className: 'muted', textContent: 'No data for this month.' }));
  else ms.append(stat('Completed sessions', String(d.month.completed)), stat('Time in completed sessions', mins(d.month.totalMin)), stat('Active days', `${d.month.activeDays} of ${d.month.daysInMonth}`));
  // calendar
  $('mTitle').textContent = sel.label; $('mNext').disabled = !sel.canNext; $('mNoData').hidden = d.month.hasData;
  const body = $('calBody'); body.replaceChildren(); let tr = E2('tr'); for (let i = 0; i < d.month.firstWeekday; i++) tr.append(E2('td'));
  d.month.cells.forEach(c => {
    const label = `${longDay(c.key)}: ${c.future ? 'in the future' : c.hasRecords ? `${c.completed} completed session${c.completed === 1 ? '' : 's'}, ${mins(c.minutes)}${c.other ? `, ${c.other} stopped early` : ''}` : 'no sessions recorded'}${c.active ? '. Active day.' : ''}`;
    const b = E2('button', { type: 'button', className: 'day' + (c.active ? ' active' : c.hasRecords ? ' recorded' : '') + (c.key === insDay ? ' sel' : ''), textContent: String(c.day), tabIndex: c.key === insDay ? 0 : -1 });
    b.setAttribute('aria-label', label); b.dataset.key = c.key; if (c.key === d.today) b.setAttribute('aria-current', 'date'); if (c.key === insDay) b.setAttribute('aria-pressed', 'true');
    b.onclick = () => { insDay = c.key; insSig = ''; drawInsights(); body.querySelector(`[data-key="${c.key}"]`).focus(); };
    tr.append(E2('td', { role: 'gridcell' }, b)); if ((d.month.firstWeekday + c.day) % 7 === 0) { body.append(tr); tr = E2('tr'); }
  }); if (tr.children.length) body.append(tr);
  // day detail
  $('dTitle').textContent = insDay ? longDay(insDay) : 'Day'; const dl = $('dList'); dl.replaceChildren(); const list = (d.dayDetails[insDay] || []);
  if (!list.length) dl.append(E2('li', { className: 'muted', textContent: insDay > d.today ? 'This day has not happened yet.' : 'No sessions recorded.' }));
  list.forEach(x => dl.append(E2('li', {}, E2('span', { textContent: `${shortTime(x.startedAt)} to ${shortTime(x.endedAt)} · ${x.actualMin} of ${x.plannedMin} min` }), E2('span', { className: 'chip' + (x.outcome === 'completed' ? ' ok' : ' warn'), textContent: OUTCOME[x.outcome] || x.outcome }))));
  drawWeek(d); drawQuiz(d); drawLabs(d); drawSites(d); drawMilestones(d);
}
function drawWeek(d) {
  const box = $('weekChart'); box.replaceChildren(); $('weekNoData').hidden = d.rollingHasData; const W = 420, H = 170, top = 18, base = 130, bw = 38, gap = 20, max = Math.max(25, ...d.rolling.map(r => r.minutes));
  const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}, txt) => { const n = document.createElementNS(NS, t); Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v)); if (txt !== undefined) n.textContent = txt; return n; };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': 'Completed minutes per day for the last 7 days. Each bar is focusable; the table below has the same numbers.' });
  d.rolling.forEach((r, i) => { const x = 14 + i * (bw + gap), h = r.minutes ? Math.max(4, Math.round((r.minutes / max) * (base - top))) : 0, label = `${longDay(r.key)}: ${r.hasRecords ? `${r.completed} completed session${r.completed === 1 ? '' : 's'}, ${mins(r.minutes)}` : 'no sessions recorded'}`;
    const g = el('g', { tabindex: '0', role: 'img', 'aria-label': label, class: 'bar' }); g.append(el('title', {}, label));
    if (h) g.append(el('rect', { x, y: base - h, width: bw, height: h, rx: 6, class: 'barfill' })); else g.append(el('line', { x1: x, x2: x + bw, y1: base, y2: base, class: 'barnone' }));
    g.append(el('text', { x: x + bw / 2, y: base - h - 5, 'text-anchor': 'middle', class: 'barval' }, r.hasRecords ? String(r.minutes) : '–')); svg.append(g, el('text', { x: x + bw / 2, y: base + 18, 'text-anchor': 'middle', class: 'barlbl' }, r.label)); });
  svg.append(el('line', { x1: 8, x2: W - 8, y1: base, y2: base, class: 'axis' })); box.append(svg);
  const tb = $('weekTable').tBodies[0]; tb.replaceChildren(); d.rolling.forEach(r => tb.append(E2('tr', {}, E2('th', { scope: 'row', textContent: `${r.label} ${r.key.slice(5)}` }), E2('td', { textContent: r.hasRecords ? String(r.completed) : 'No data' }), E2('td', { textContent: r.hasRecords ? String(r.minutes) : 'No data' }))));
}
const swatch = color => { const i = E2('i', { className: 'swatch' }); i.style.background = color; return i; };
function drawLabs(d) {
  const c = d.challenges, cs = $('chalStats'), ps = $('practiceStats'), p = d.practice;
  if (cs) cs.textContent = c && c.hasData ? `Challenges: ${c.total} set${c.total === 1 ? '' : 's'} completed this month (${c.auto} task${c.auto === 1 ? '' : 's'} auto-checked, ${c.unverified} self-reported and unverified).` : 'Challenges: no data this month.';
  if (ps) ps.textContent = p && p.hasData ? `${p.sessions} session${p.sessions === 1 ? '' : 's'} (${p.completed} reached the time box), ${p.totalMin} active minutes in practice tools, ${p.checked ?? 0} checked lab${p.checked === 1 ? '' : 's'} or exercise${p.checked === 1 ? '' : 's'}.` : 'No practice recorded this month.';
  drawSkillInsights(d.practiceSkills || []);
}
function drawQuiz(d) {
  const box = $('quizDonut'), lg = $('quizLegend'); box.replaceChildren(); lg.replaceChildren(); $('quizNoData').hidden = d.quiz.hasData; if (!d.quiz.hasData) return;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('class', 'donut'); svg.setAttribute('aria-hidden', 'true'); let off = 0; const C = 2 * Math.PI * 44;
  Object.entries(d.quiz.verdicts).forEach(([v, n]) => { const len = (n / d.quiz.total) * C, c = document.createElementNS(NS, 'circle'); [['cx', 60], ['cy', 60], ['r', 44], ['fill', 'none'], ['stroke-width', 16], ['stroke-dasharray', `${len} ${C - len}`], ['stroke-dashoffset', -off], ['transform', 'rotate(-90 60 60)']].forEach(([k, val]) => c.setAttribute(k, val)); c.style.stroke = (VERDICTS[v] || ['', 'var(--muted)'])[1]; svg.append(c); off += len; });
  const t = document.createElementNS(NS, 'text'); t.setAttribute('x', 60); t.setAttribute('y', 66); t.setAttribute('text-anchor', 'middle'); t.setAttribute('class', 'donutnum'); t.textContent = String(d.quiz.total); svg.append(t); box.append(svg);
  Object.entries(d.quiz.verdicts).forEach(([v, n]) => lg.append(E2('li', {}, E2('span', {}, swatch((VERDICTS[v] || ['', 'var(--muted)'])[1]), (VERDICTS[v] || [v])[0]), E2('span', { textContent: `${n} (${Math.round((n / d.quiz.total) * 100)}%)` }))));
}
function drawSites(d) {
  const tb = $('siteTable').tBodies[0]; tb.replaceChildren(); $('siteNoData').hidden = d.sites.hasData; $('siteTable').hidden = !d.sites.rows.length; const ex = $('siteExtra'); ex.replaceChildren();
  d.sites.rows.forEach(r => tb.append(E2('tr', {}, E2('th', { scope: 'row', textContent: r.site }), E2('td', { textContent: String(r.visits) }), E2('td', { textContent: String(r.unlocks) }))));
  if (d.sites.hasData) { ex.append(E2('li', {}, E2('span', { textContent: 'Perfect-score unlocks (all sites)' }), E2('span', { textContent: String(d.sites.allUnlocks) })), E2('li', {}, E2('span', { textContent: 'Emergency bypass uses' }), E2('span', { textContent: String(d.sites.emergencyUses) })));
    if (d.sites.unknownUnlocks) ex.append(E2('li', { className: 'muted' }, `${d.sites.unknownUnlocks} earlier quiz pass(es) have no unlock detail recorded, so they are not counted above.`)); }
}
function drawMilestones(d) {
  const ul = $('mileList'); ul.replaceChildren();
  d.milestones.forEach(m => { const li = E2('li', { className: 'mile' }), left = E2('div', {}, E2('strong', { textContent: m.label }), E2('div', { className: 'muted', textContent: m.rule }));
    const right = E2('span', { className: 'chip' + (m.earned ? ' ok' : ' warn'), textContent: m.earned ? `🔥 Earned${m.at ? ' ' + new Date(m.at).toLocaleDateString() : ''}` : m.progress ? `${m.progress.have} of ${m.progress.need} days` : 'Not yet' }); li.append(left, right); ul.append(li); });
}
$('calBody').addEventListener('keydown', e => {
  const d = insData; if (!d) return; const keys = d.month.cells.map(c => c.key), i = keys.indexOf(insDay), step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); go(e.key === 'PageUp' ? -1 : 1); return; }
  if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); insDay = keys[e.key === 'Home' ? 0 : keys.length - 1]; } else if (step) { e.preventDefault(); const n = i + step; if (n < 0 || n >= keys.length) return; insDay = keys[n]; } else return;
  drawInsights(); $('calBody').querySelector(`[data-key="${insDay}"]`).focus();
});
window.renderInsights = s => { const p = $('view-insights'); if (p && !p.hidden) loadInsights(false); };
document.addEventListener('click', e => { if (e.target && e.target.id === 'tab-insights') setTimeout(() => loadInsights(true), 0); });

// ---- milestone celebration: fire emoji + brief confetti (skipped when the system asks for reduced motion) ----
let celShown = null;
window.renderCelebrate = s => {
  const list = s.newAchievements || [], box = $('celebrate'); if (!list.length) { if (celShown) { celShown = null; box.hidden = true; } return; }
  const key = list.map(a => a.id).join(','); if (celShown === key) return; celShown = key; box.hidden = false;
  $('celT').textContent = list.length === 1 ? `Congratulations! ${list[0].label}` : `Congratulations! ${list.length} milestones`; const ul = $('celRules'); ul.replaceChildren(); if (list.length === 1) ul.append(E2('li', { textContent: list[0].rule })); else ul.append(E2('li', { textContent: list.map(a => a.label).join(' · ') })); // compact, so it never covers much
  // 3-, 15- and 30-day streaks: confetti and fireworks; 7 days and a full month: a smaller burst. Reduced motion: the static badge and text only.
  const big = list.some(a => a.size === 'big'); box.classList.toggle('big', big); box.classList.toggle('still', matchMedia('(prefers-reduced-motion: reduce)').matches);
  $('confetti').replaceChildren(); if (window.burst) burst(big ? 'big' : 'small', $('celT'));
  const done = () => { api.action('achievementsSeen', list.map(a => a.id)); box.hidden = true; }; $('celOk').onclick = done; setTimeout(() => { if (celShown === key && !box.hidden) done(); }, 9000);
};

})();
