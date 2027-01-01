(() => {
// Today: the little forest (this month's trees in the real valley, in that month's season) and the extension notice bar.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const seasonOf = m => (m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn');
let data = null, pick = null, shown = '', paused = false, lastKey = '', busy = false;
const frame = $('fcFrame'), still = $('fcStill');
async function load() {
  if (busy) return; busy = true;
  try { const r = await api.action('forestData'); if (r.ok) { const atEnd = !data || pick === data.months.length - 1; data = r.value; if (pick == null || atEnd || pick > data.months.length - 1) pick = data.months.length - 1; draw(); } }
  finally { busy = false; }
}
function draw() {
  if (!data) return; const m = data.months[pick], last = pick === data.months.length - 1;
  $('fcMonth').textContent = `${MONTHS[m.month]} ${m.year}`; $('fcPrev').disabled = pick === 0; $('fcNext').disabled = last;
  $('fcCount').textContent = String(m.count); $('fcCountText').textContent = `${m.count === 1 ? 'tree' : 'trees'} grew ${last ? 'this month' : 'that month'}`;
  const src = `forestCardFrame.html?n=${Math.min(300, m.count)}&season=${seasonOf(m.month)}&label=${encodeURIComponent(`Your forest in ${MONTHS[m.month]} ${m.year}: ${m.count} ${m.count === 1 ? 'tree' : 'trees'}`)}`;
  frame.title = `Your forest in ${MONTHS[m.month]} ${m.year}`;
  if (!paused && src !== shown) { shown = src; frame.src = src; }
}
$('fcPrev').addEventListener('click', () => { if (pick > 0) { pick--; draw(); } });
$('fcNext').addEventListener('click', () => { if (data && pick < data.months.length - 1) { pick++; draw(); } });
$('fcOpen').addEventListener('click', () => api.action('openForest'));
$('fcHow').addEventListener('click', () => { const b = $('fcHow'), open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(open)); $('fcAbout').hidden = !open; });
// Only one forest runs at a time: while the big window is open, the card shows a still of its picture.
function pause(on) {
  if (on === paused) return; paused = on;
  if (on) { const done = url => { if (url) { still.src = url; still.hidden = false; } frame.hidden = true; frame.src = 'about:blank'; shown = ''; };
    let got = false; const onMsg = e => { if (e.source !== frame.contentWindow || !e.data || e.data.type !== 'forest-still') return; got = true; removeEventListener('message', onMsg); done(e.data.url); };
    addEventListener('message', onMsg); try { frame.contentWindow.postMessage({ type: 'forest-snap' }, '*'); } catch {} setTimeout(() => { if (!got) { removeEventListener('message', onMsg); done(''); } }, 600); }
  else { still.hidden = true; frame.hidden = false; draw(); }
}
// The notice bar replaces the "Extension not connected" and "features are limited" chips while the extension isn't connected.
function notice(s) {
  const off = !(s.extensions || []).length, lim = [...$('chips').children].find(c => /limited on this computer/.test(c.textContent));
  $('extNotice').hidden = !off; $('extChip').hidden = off; if (lim) lim.hidden = off;
  $('extNoticeText').textContent = lim ? lim.textContent : 'Connect it to gate sites in your browser.';
}
$('extConnect').addEventListener('click', () => { select('settings'); const sec = $('bcChips').closest('details'); if (sec) sec.open = true; $('bcChips').closest('.card').scrollIntoView({ block: 'start' }); });
function onState(s) {
  notice(s); pause(!!s.forestOpen);
  // the forest changes when a session finishes or work is checked
  const key = `${s.forestTrees ?? ''}|${new Date().toDateString()}`; // a new tree, or a new day (a new month starts a new picture)
  if (key !== lastKey) { lastKey = key; load(); }
}
api.onState(onState); api.getState().then(onState);
new MutationObserver(() => api.getState().then(notice)).observe($('chips'), { childList: true });
})();
