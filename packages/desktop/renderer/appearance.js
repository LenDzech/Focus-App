// Applies Settings > Appearance (Surface look, Style, Accent palette, Light/Dark/System, Break ring) to this page at once, with no reload.
// Loaded in <head>, so the last saved look shows on first paint; the app or extension then confirms it from its saved settings.
(() => {
  const KEY = 'focus-appearance', root = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  const norm = a => ({ style: a && a.style === 'bold' ? 'bold' : 'calm', palette: a && (a.palette === 'indigo' || a.palette === 'blush') ? a.palette : 'default', theme: a && (a.theme === 'light' || a.theme === 'dark') ? a.theme : 'system', breakRing: a && a.breakRing === 'blend' ? 'blend' : 'accent', finish: a && (a.finish === 'glass' || a.finish === 'glassBlend') ? a.finish : 'soft' });
  let cur = norm(null);
  const paint = () => { root.dataset.style = cur.style; root.dataset.palette = cur.palette; root.dataset.mode = cur.theme === 'system' ? (mq.matches ? 'dark' : 'light') : cur.theme; root.dataset.breakRing = cur.breakRing; root.dataset.finish = cur.finish; };
  /** Applies any of { style, palette, theme, breakRing, finish }; unknown values fall back to the defaults (Calm, Citrus & Indigo palette, System, Green accent, Soft Neumorphic). */
  window.applyAppearance = a => { const next = norm({ ...cur, ...(a || {}) }); if (JSON.stringify(next) === JSON.stringify(cur) && root.dataset.mode) return; cur = next; paint(); try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* storage unavailable: still applied */ } };
  window.currentAppearance = () => ({ ...cur });
  try { cur = norm(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { /* first run */ }
  paint(); mq.addEventListener('change', () => { if (cur.theme === 'system') paint(); });
})();
