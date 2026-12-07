const $ = id => document.getElementById(id), api = window.focusApi;
$('go').addEventListener('click', () => api.action('confirmSchedule')); $('skip').addEventListener('click', () => api.action('dismissSchedule')); $('go').focus();
api.onState(s => { followAppearance(s); const p = s.schedulePrompt; if (!p) return; $('cl').textContent = `${Math.round(p.durationMs / 60000)} minutes`; $('left').textContent = `This offer ends in ${fmt(p.remainingMs)}.`; });
api.getState().then(s => { followAppearance(s); const p = s.schedulePrompt; if (p) { $('cl').textContent = `${Math.round(p.durationMs / 60000)} minutes`; $('left').textContent = `This offer ends in ${fmt(p.remainingMs)}.`; } });
