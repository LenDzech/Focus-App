// Settings > Notifications on the phone: permission, the four switches, and pausing reminders for today.
(() => {
  const $ = id => document.getElementById(id), N = window.focusNotify; if (!$('notifyCard') || !N) return;
  const SW = { ntTimer: 'timer', ntAlerts: 'alerts', ntRem: 'focusReminders', ntMat: 'materialReminders' };
  async function render() {
    const p = N.prefs(); for (const [id, k] of Object.entries(SW)) $(id).checked = !!p[k];
    const paused = p.remindersPausedDay === N.today(); $('ntPause').textContent = paused ? 'Resume reminders today' : 'Pause reminders for today'; $('ntPauseNote').textContent = paused ? 'Focus reminders are paused until tomorrow.' : '';
    const st = await N.status();
    $('ntPerm').hidden = !!st.granted || !!st.unavailable;
    $('ntExact').hidden = !st.granted || st.exact !== false;
  }
  for (const [id, k] of Object.entries(SW)) $(id).addEventListener('change', async () => { await N.set({ [k]: $(id).checked }); render(); });
  $('ntAllow').addEventListener('click', async () => { const r = await N.request(); $('ntMsg').textContent = r.granted ? 'Notifications are on.' : 'Android did not allow notifications. You can turn them on in Android settings > Apps > Focus > Notifications.'; render(); });
  $('ntPause').addEventListener('click', async () => { const p = N.prefs(), today = N.today(); await N.set({ remindersPausedDay: p.remindersPausedDay === today ? null : today }); render(); });
  render(); document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
})();
