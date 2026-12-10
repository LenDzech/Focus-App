// Small help windows: shown when hovering (after a short delay) or tabbing to a control with data-help="<tip id>"; hidden when the mouse leaves, focus moves on, or Esc.
// The tip stays linked to the control (aria-describedby), so screen readers get the text whether or not it is showing.
(() => {
  const DELAY = 350, GAP = 8; let timer = 0, shown = null, owner = null, keyboard = false;
  function place(tip, el) {
    const r = el.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    tip.style.left = '0px'; tip.style.top = '0px'; const t = tip.getBoundingClientRect();
    let top = r.bottom + GAP; if (top + t.height > vh - GAP && r.top - GAP - t.height >= GAP) top = r.top - GAP - t.height; // above when there is no room below; never over the control
    const left = Math.max(GAP, Math.min(r.left + r.width / 2 - t.width / 2, vw - t.width - GAP));
    tip.style.left = `${Math.round(left)}px`; tip.style.top = `${Math.round(Math.max(GAP, top))}px`;
  }
  function show(el) {
    const tip = document.getElementById(el.dataset.help); if (!tip || !tip.textContent.trim()) return; if (shown && shown !== tip) hide();
    tip.hidden = false; tip.classList.add('on'); place(tip, el); shown = tip; owner = el;
  }
  function hide() { clearTimeout(timer); if (shown) { shown.classList.remove('on'); shown.hidden = true; } shown = owner = null; }
  const trig = e => e.target instanceof Element ? e.target.closest('[data-help]') : null;
  document.addEventListener('mouseover', e => { const el = trig(e); if (!el || el === owner) return; if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return; clearTimeout(timer); timer = setTimeout(() => show(el), DELAY); });
  document.addEventListener('mouseout', e => { const el = trig(e); if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return; clearTimeout(timer); if (owner === el || (owner && el.contains(owner))) hide(); });
  document.addEventListener('focusin', e => { const el = trig(e); if (el && (keyboard || el.matches(':focus-visible'))) { clearTimeout(timer); show(el); } else if (owner && !owner.contains(e.target)) hide(); });
  document.addEventListener('focusout', e => { if (owner && !(e.relatedTarget instanceof Node && owner.contains(e.relatedTarget))) hide(); });
  document.addEventListener('keydown', e => { keyboard = true; if (e.key === 'Escape' && shown) { hide(); e.stopPropagation(); } }, true);
  document.addEventListener('mousedown', () => { keyboard = false; hide(); }, true); window.addEventListener('scroll', hide, true); window.addEventListener('resize', hide); window.addEventListener('blur', hide);
  window.hoverTipHide = hide;
})();
