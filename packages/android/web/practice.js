// Insights > Practice on the phone: skills, tasks and checked results from the computer, read-only.
(() => {
  const $ = id => document.getElementById(id), P = window.focusPractice; if (!$('phonePractice') || !P) return;
  const E = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); kids.forEach(k => k != null && n.append(k)); return n; };
  let sig = '';
  function render() {
    const v = P.view(), s = JSON.stringify(v); if (s === sig) return; sig = s; $('phonePractice').hidden = !v.skills.length || (v.skills.length === 1 && !v.skills[0].tasks.length && !v.done.length);
    const box = $('phPrSkills'); box.replaceChildren();
    v.skills.forEach(k => { const d = E('details', { className: 'about' }), sum = E('summary', {}, `${k.name} `, E('span', { className: k.goal && k.done >= k.goal ? 'chip ok' : 'chip', textContent: k.goal ? `${k.done} of ${k.goal} this week` : `${k.done} checked this week` }), k.streak > 1 ? E('span', { className: 'chip info', textContent: ` ${k.streak} weeks in a row` }) : null);
      const ul = E('ul', { className: 'list' }); if (!k.tasks.length) ul.append(E('li', { className: 'muted', textContent: 'No tasks.' }));
      k.tasks.forEach(t => ul.append(E('li', {}, E('span', { textContent: t.title }), ((c) => { if (t.doneAt) c.insertAdjacentHTML('afterbegin', '<svg class="okmark" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'); return c; })(E('span', { className: t.doneAt ? 'chip ok' : 'chip', textContent: t.doneAt ? 'Checked' : !t.checkable ? 'Not checked: add checks to count it' : t.lastRun ? `${t.lastRun.passed} of ${t.lastRun.total} passed` : 'Not checked yet' })))));
      d.append(sum, k.nextGoal ? E('p', { className: 'muted', textContent: `Next: ${k.nextGoal}` }) : null, ul); box.append(d); });
    const dl = $('phPrDone'); dl.replaceChildren(); if (!v.done.length) dl.append(E('li', { className: 'muted', textContent: 'Nothing checked yet.' }));
    v.done.forEach(x => dl.append(E('li', {}, E('span', { textContent: `${x.task} · ${x.skill}` }), E('span', { className: 'chip ok', textContent: new Date(x.at).toLocaleDateString() }))));
  }
  render(); document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); }); setInterval(() => { if (!document.hidden) render(); }, 5000);
})();
