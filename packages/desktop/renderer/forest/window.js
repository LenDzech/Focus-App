// The forest window: your whole forest, a time machine through your months, and what grew each tree on hover.
import * as Valley from './forest-valley.js';
import * as Ink from './forest-ink.js';
const api = window.focusApi, $ = id => document.getElementById(id);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const seasonOf = m => (m === 11 || m <= 1 ? 'winter' : m <= 4 ? 'spring' : m <= 7 ? 'summer' : 'autumn');
const KIND = { session: 'Focus session', practice: 'Checked practice', challenge: 'Completed challenge' };
let data = null, p = 0, forest = null, mounted = '', sky = 'clock', lastTrees = null;

// ---- which forest, how many trees, which season, for position p (0 = bare, N = today) ----
const size = () => data.size, N = () => data.items.length;
function at(pos) {
  const index = pos <= 0 ? 0 : Math.floor((pos - 1) / size()), trees = pos <= 0 ? 0 : pos - index * size(), style = data.styles[index % data.styles.length];
  const d = pos === N() ? new Date(data.now) : pos > 0 ? new Date(data.items[pos - 1].at) : data.items.length ? new Date(data.items[0].at) : new Date(data.now);
  return { index, trees, style, season: seasonOf(d.getMonth()), date: d };
}
function mount(v) {
  const key = `${v.index}|${v.season}`; if (key === mounted && forest) { forest.setSessions(v.trees); return; }
  forest?.destroy(); mounted = key; const lib = v.style.look === 'ink' ? Ink : Valley;
  const o = { sessions: v.trees, season: v.season, time: sky, label: `Your forest${v.index ? ` ${v.index + 1}` : ''}: ${v.trees} ${v.trees === 1 ? 'tree' : 'trees'}`, onHover: h => tip(h, v.index) };
  if (v.style.view) o.view = v.style.view; forest = lib.mountForest($('fwForest'), o);
}
// ---- hover: what grew the tree under the pointer ----
function tip(h, index) {
  const el = $('fwTip'); if (!h) { el.hidden = true; return; }
  const item = data.items[index * size() + h.n - 1]; if (!item) { el.hidden = true; return; }
  const when = new Date(item.at).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const title = h.kind === 'landmark' ? h.name : `Tree ${h.n}${index ? ` · Forest ${index + 1}` : ''}`;
  el.replaceChildren(Object.assign(document.createElement('b'), { textContent: title }), h.kind === 'landmark' ? `Tree ${h.n} grew it: ${KIND[item.kind].toLowerCase()}, ${item.what}` : `${KIND[item.kind]}: ${item.what}`, Object.assign(document.createElement('span'), { className: 'muted', textContent: when }));
  el.hidden = false; const w = el.offsetWidth, x = Math.min(innerWidth - w - 12, Math.max(12, h.x - w / 2)), y = h.y - el.offsetHeight - 10;
  el.style.left = x + 'px'; el.style.top = (y < 70 ? h.y + 24 : y) + 'px';
}
// ---- the month strip ----
const strip = $('fwStrip'), head = Object.assign(document.createElement('i'), { className: 'head' });
function buildStrip() {
  strip.replaceChildren(); const many = data.months.length > 18;
  data.months.forEach(m => { const s = document.createElement('span'); s.className = seasonOf(m.month); s.textContent = many ? (m.month === 0 ? String(m.year) : '') : MONTHS[m.month].slice(0, 3); s.title = `${MONTHS[m.month]} ${m.year}: ${m.count} ${m.count === 1 ? 'tree' : 'trees'}`; strip.append(s); });
  strip.append(head); strip.setAttribute('aria-valuemax', String(N()));
}
// months are equal width; trees spread evenly inside their month
function xOf(pos) { const ms = data.months; if (pos <= 0 || !N()) return pos >= N() ? 1 : 0; let i = ms.findIndex(m => m.end >= pos); if (i < 0) i = ms.length - 1; const start = i ? ms[i - 1].end : 0; return (i + (ms[i].count ? (pos - start) / ms[i].count : 1)) / ms.length; }
function posOf(f) { const ms = data.months, i = Math.min(ms.length - 1, Math.max(0, Math.floor(f * ms.length))), start = i ? ms[i - 1].end : 0; return Math.max(0, Math.min(N(), Math.round(start + (f * ms.length - i) * ms[i].count))); }
function show(np) {
  if (!data) return; p = Math.max(0, Math.min(N(), np)); const v = at(p); mount(v);
  head.style.left = (xOf(p) * 100) + '%'; strip.setAttribute('aria-valuenow', String(p));
  [...strip.querySelectorAll('span')].forEach((s, i) => s.classList.toggle('future', p < N() && (i ? data.months[i - 1].end : 0) >= p));
  const when = $('fwWhen'), b = document.createElement('b'); when.replaceChildren(b);
  if (p === 0) { b.textContent = 'The beginning'; when.append(' · open land and the river'); }
  else { b.textContent = p === N() ? 'Today' : v.date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }); when.append(` · ${v.trees} ${v.trees === 1 ? 'tree' : 'trees'}${v.index ? ` in forest ${v.index + 1}` : ''}`); }
  strip.setAttribute('aria-valuetext', when.textContent); $('fwTip').hidden = true;
}
strip.addEventListener('pointerdown', e => { const r = strip.getBoundingClientRect(), go = ev => show(posOf((ev.clientX - r.left) / r.width)); go(e); strip.setPointerCapture(e.pointerId); strip.onpointermove = go; strip.onpointerup = () => { strip.onpointermove = null; }; });
addEventListener('wheel', e => { const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; if (d) show(p + Math.sign(d) * Math.max(1, Math.round(Math.abs(d) / 40))); }, { passive: true });
strip.addEventListener('keydown', e => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (k) { show(p + k); e.preventDefault(); } else if (e.key === 'Home') show(0); else if (e.key === 'End') show(N());
  else if (e.key === 'PageUp' || e.key === 'PageDown') { const ms = data.months, i = ms.findIndex(m => m.end >= p); show(e.key === 'PageUp' ? (i > 0 ? ms[i - 1].end : 0) : ms[Math.min(ms.length - 1, Math.max(0, i) + 1)].end); e.preventDefault(); } });
$('fwStart').onclick = () => show(0); $('fwToday').onclick = () => show(N());
document.querySelectorAll('input[name=fwSky]').forEach(r => { r.onchange = () => { sky = r.value; forest?.setTime(sky); }; });
// ---- data, and live growth while the window is open ----
async function load() {
  const r = await api.action('forestData'); if (!r.ok) return; const wasEnd = !data || p === N(); data = r.value;
  const first = data.months[0]; $('fwSince').textContent = data.items.length ? `Since ${MONTHS[first.month]} ${first.year}` : 'Your first finished session plants the first tree';
  buildStrip(); show(wasEnd ? N() : p);
}
api.onState(s => { if (s.settings && window.applyAppearance) window.applyAppearance({ style: s.settings.style, palette: s.settings.palette, theme: s.settings.theme, breakRing: s.settings.breakRing, finish: s.settings.finish });
  if (s.forestTrees !== lastTrees) { const first = lastTrees === null; lastTrees = s.forestTrees; if (!first) load(); } });
api.getState().then(s => { lastTrees = s.forestTrees; if (s.settings && window.applyAppearance) window.applyAppearance({ style: s.settings.style, palette: s.settings.palette, theme: s.settings.theme, breakRing: s.settings.breakRing, finish: s.settings.finish }); });
load();
