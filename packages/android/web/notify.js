// Settings > Notifications on the phone: permission, the switches, and pausing reminders for today (focus and practice separately).
(() => {
  const $ = id => document.getElementById(id), N = window.focusNotify; if (!$('notifyCard') || !N) return;
  const SW = { ntTimer: 'timer', ntAlerts: 'alerts', ntRem: 'focusReminders', ntMat: 'materialReminders', ntPrac: 'practiceReminders' };
  async function render() {
    const p = N.prefs(); for (const [id, k] of Object.entries(SW)) $(id).checked = !!p[k];
    const paused = p.remindersPausedDay === N.today(); $('ntPause').textContent = paused ? 'Resume reminders today' : 'Pause reminders for today'; $('ntPauseNote').textContent = paused ? 'Focus reminders are paused until tomorrow.' : '';
    const pp = p.practicePausedDay === N.today(); $('ntPracPause').textContent = pp ? 'Resume practice reminder today' : 'Pause practice reminder for today'; $('ntPracPause').disabled = !p.practiceReminders; $('ntPracNote').textContent = pp ? 'The practice reminder is paused until tomorrow.' : '';
    const st = await N.status();
    $('ntPerm').hidden = !!st.granted || !!st.unavailable;
    $('ntExact').hidden = !st.granted || st.exact !== false;
  }
  for (const [id, k] of Object.entries(SW)) $(id).addEventListener('change', async () => { await N.set({ [k]: $(id).checked }); render(); });
  $('ntAllow').addEventListener('click', async () => { const r = await N.request(); $('ntMsg').textContent = r.granted ? 'Notifications are on.' : 'Android did not allow notifications. You can turn them on in Android settings > Apps > Focus > Notifications.'; render(); });
  $('ntPause').addEventListener('click', async () => { const p = N.prefs(), today = N.today(); await N.set({ remindersPausedDay: p.remindersPausedDay === today ? null : today }); render(); });
  $('ntPracPause').addEventListener('click', async () => { const p = N.prefs(), today = N.today(); await N.set({ practicePausedDay: p.practicePausedDay === today ? null : today }); render(); });
  render(); document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
})();
