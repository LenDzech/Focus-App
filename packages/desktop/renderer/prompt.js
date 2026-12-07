const $ = id => document.getElementById(id), api = window.focusApi; let last = -1;
$('here').addEventListener('click', () => api.action('present')); $('here').focus();
const show = s => { const n = s.idlePrompt ? Math.ceil(s.idlePrompt.remainingMs / 1000) : 0; $('pc').textContent = n; if (n !== last) { last = n; $('sr').textContent = n ? `${n}` : ''; } };
api.onState(s => { followAppearance(s); show(s); }); api.getState().then(s => { followAppearance(s); show(s); });
