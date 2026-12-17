(() => {
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
$('schAdd').addEventListener('click', async () => {
  const days = [...document.querySelectorAll('#schDays input:checked')].map(i => +i.value);
  const r = await api.action('scheduleSave', { days, start: $('schTime').value, durationMs: $('schMin').value * 60000 }); $('schErr').textContent = r.ok ? '' : r.error;
});
window.renderSchedule = function (s) {
  const ch = $('schChips'), on = s.schedules.filter(x => x.enabled).length; if (ch && changed(ch, String(s.schedules.length) + '/' + on)) { const c = document.createElement('span'); c.className = 'chip' + (on ? ' ok' : ''); c.textContent = !s.schedules.length ? 'No schedules yet' : `${on} of ${s.schedules.length} on`; ch.replaceChildren(c); }
  const ul = $('schList'); if (!changed(ul, JSON.stringify(s.schedules))) return; ul.replaceChildren();
  if (!s.schedules.length) { const li = document.createElement('li'); li.className = 'muted'; li.textContent = 'No schedules yet.'; ul.append(li); }
  s.schedules.forEach(x => {
    const li = document.createElement('li'), t = document.createElement('span'), box = document.createElement('span'), cb = document.createElement('input'), lab = document.createElement('label');
    t.textContent = `${x.days.map(d => DAYS[d]).join(' ')} at ${x.start} for ${Math.round(x.durationMs / 60000)} min`;
    cb.type = 'checkbox'; cb.checked = x.enabled; cb.setAttribute('aria-label', `Enable schedule ${t.textContent}`); cb.onchange = () => api.action('scheduleSave', { ...x, enabled: cb.checked }); lab.append(cb, ' on ');
    const rm = document.createElement('button'); rm.className = 'btn'; rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove schedule ${t.textContent}`); rm.onclick = () => api.action('scheduleRemove', x.id);
    box.append(lab, rm); li.append(t, box); ul.append(li);
  });
};

})();
