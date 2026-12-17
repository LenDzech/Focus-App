// The chips, notes and counts on the restyled desktop cards (Today, Focus, Sites, Materials, Practice). They only describe what
// the app already shows; nothing here changes data. Called after every render (renderAll in main.js).
(() => {
  const $ = id => document.getElementById(id);
  const chipSig = new Map();
  /** list: [text, tone?][] */
  const chips = (id, list) => { const host = $(id); if (!host) return; const key = JSON.stringify(list); if (chipSig.get(id) === key) return; chipSig.set(id, key); host.replaceChildren(...list.filter(Boolean).map(([t, tone]) => { const c = document.createElement('span'); c.className = 'chip' + (tone ? ' ' + tone : ''); c.textContent = t; return c; })); host.hidden = !list.filter(Boolean).length; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
  const items = id => { const ul = $(id); return ul ? [...ul.children].filter(li => !li.classList.contains('muted') && !li.classList.contains('empty')).length : 0; };
  const dur = ms => { const h = Math.floor(ms / 3600000), m = Math.round((ms % 3600000) / 60000); return h >= 24 ? `${Math.floor(h / 24)} day${h >= 48 ? 's' : ''}${h % 24 ? ` ${h % 24} h` : ''}` : h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`; };
  const t12 = hhmm => { const [h, m] = hhmm.split(':').map(Number), d = new Date(); d.setHours(h, m, 0, 0); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  window.bindGetStartedSwitch && window.bindGetStartedSwitch($('gsShow'));
  window.renderRich = s => {
    // Today: streak and the daily goal, the next scheduled session
    const mins = Math.round(s.sessionsToday.reduce((a, r) => a + r.actualMs, 0) / 60000), goal = Math.round((s.goalMs || 3600000) / 60000);
    chips('tChips', [[mins >= goal ? `Goal reached: ${goal} min` : `${mins} of ${goal} min today`, mins >= goal ? 'ok' : ''], s.streakDays > 0 ? [`Streak ${plural(s.streakDays, 'day')}`, 'ok'] : null]);
    const nx = s.nextSchedule; $('tNext').hidden = !nx;
    if (nx) $('tNextText').textContent = `Next scheduled session: ${nx.dayOffset === 0 ? 'today' : nx.dayOffset === 1 ? 'tomorrow' : nx.dayOffset === 7 ? 'next ' + WD[new Date().getDay()] : WD[(new Date().getDay() + nx.dayOffset) % 7]}, ${t12(nx.start)}, ${Math.round(nx.durationMs / 60000)} minutes.`;
    // Focus tab
    chips('fsChips', [[`${Math.round(s.settings.focusMs / 60000)}-min sessions`], [`Quiz: ${s.settings.quizLength || $('quizLen').value} questions`]]);
    const scOn = $('scOnBox') && !$('scOnBox').hidden, iv = $('scInt'), ivText = iv && iv.selectedOptions[0] ? iv.selectedOptions[0].textContent : '';
    chips('scChips', [[scOn ? 'On for this session' : 'Off', scOn ? 'ok' : ''], ivText ? [`Checks every ${ivText}`] : null]);
    // Sites tab
    const open = (s.quiz ? s.quiz.unlocks : []).filter(u => u.site !== '*' && s.sites.some(r => r.domain === u.site)).length, all = s.quiz && s.quiz.unlocks.some(u => u.site === '*');
    chips('bsChips', [[plural(s.sites.length, 'blocked site')], all ? ['All sites open now', 'ok'] : open ? [`${open} open now`, 'ok'] : null]);
    const conn = (s.extensions || []).length; $('extNone').hidden = conn > 0; $('extList').hidden = conn === 0; if ($('intercepts')) $('intercepts').hidden = true;
    chips('bcChips', [[conn ? plural(conn, 'browser') + ' connected' : 'Not connected', conn ? 'ok' : 'warn'], [plural(s.interceptionsToday || 0, 'blocked visit') + ' today'], ['Works in Chrome, Brave and Edge']]);
    // Materials tab
    const fr = s.quiz && s.quiz.freshness;
    if (fr) chips('amChips', [fr.status === 'none' ? ['No material yet', 'warn'] : fr.status === 'stale' ? ['New material needed', 'bad'] : fr.status === 'expiring' ? [`New material due in ${dur(fr.remainingMs)}`, 'warn'] : [`Next material due in ${dur(fr.remainingMs)}`, 'ok']]);
    chips('ymChips', [[plural(items('matList'), 'material')]]);
    const drafts = $('draftList') ? $('draftList').querySelectorAll('li, .draft').length : 0; chips('dqChips', [[drafts ? `${drafts} to review` : 'Nothing to review', drafts ? 'warn' : '']]);
    const ai = $('aiKind') ? $('aiKind').value : 'none'; chips('aiChips', [[ai === 'none' ? 'Off' : ai === 'local' ? 'On this computer' : 'Online service', ai === 'none' ? '' : 'ok']]);
    chips('wsChips', [[plural(items('logList'), 'request')]]);
    // Practice tab
    const sk = $('prSkill'), skName = sk && sk.selectedOptions[0] ? sk.selectedOptions[0].textContent : '', len = document.querySelector('input[name=prLen]:checked');
    chips('psChips', [skName ? [skName] : null, len ? [len.value === 'custom' ? `${$('prLenCustom').value} min` : `${len.value} min`] : null]);
    if ($('prSupportBox')) $('prSupportBox').hidden = !$('prSupport').textContent.trim();
    chips('skChips', [[plural(items('prSkills'), 'skill')]]);
    chips('tkChips', [[plural(items('prTasks'), 'task')]]);
    // Get started (Today)
    const names = s.sites.slice(0, 2).map(r => r.domain);
    window.renderGetStarted && window.renderGetStarted($('gsCard'), { sites: s.sites.length, sitesLabel: names.length ? names.join(' and ') + (s.sites.length > 2 ? ` and ${s.sites.length - 2} more` : '') : '', usable: s.quiz ? s.quiz.bank.usable : 0, quizzed: !!(s.quiz && s.quiz.lastResult), lastVerdict: s.quiz && s.quiz.lastResult ? (['pass', 'perfect', 'grace'].includes(s.quiz.lastResult.verdict) ? 'passed' : 'not passed') : '', unlockMin: Math.round(s.settings.siteUnlockMs / 60000) },
      { surface: 'desktop', go: { sites: () => { window.selectTab('sites'); $('siteIn').focus(); }, material: () => { window.selectTab('materials'); $('matPick').focus(); }, quiz: () => { window.selectTab('quiz'); const q = $('quizStart'); q && q.focus(); } } });
  };
})();
