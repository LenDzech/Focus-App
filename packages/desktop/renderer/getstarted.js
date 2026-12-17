// "Get started": three steps (block a site, add questions, try a quiz), worked out from the app's own state on every render.
// Shared by the desktop app (Today), the extension's app page (Sites) and the phone (Today). "Hide this" is remembered on this
// device; Settings has a switch to show it again. Nothing here changes data.
(() => {
  const KEY = 'focus.getStarted.hidden';
  const hidden = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
  const setHidden = v => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const ART = '<svg class="qart" viewBox="0 0 190 120" aria-hidden="true"><ellipse class="qa-bg" cx="118" cy="66" rx="74" ry="46"/><rect class="qa-sheet" x="64" y="16" width="76" height="84" rx="10"/><path class="qa-tick" d="M76 34l4 4 7-8"/><rect class="qa-line" x="94" y="31" width="34" height="6" rx="3"/><circle class="qa-line" cx="81" cy="54" r="5"/><rect class="qa-line" x="94" y="51" width="28" height="6" rx="3"/><circle class="qa-line" cx="81" cy="74" r="5"/><rect class="qa-line" x="94" y="71" width="32" height="6" rx="3"/><circle class="qa-lock" cx="158" cy="84" r="17"/><path class="qa-tick qa-white" d="M152 93V75M152 76h12l-3 4 3 4h-12"/><path class="qa-tick" d="M172 22l8-6M176 34h9"/></svg>';
  const STAR = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3 6.8 19l1-5.8L3.5 9.2l5.9-.9z"/></svg>';
  let sig = '';
  /** host: an empty element; st: { sites, sitesLabel, usable, total, quizzed, lastVerdict, unlockMin }; o: { surface, go: { sites, material, quiz } } */
  window.renderGetStarted = (host, st, o) => {
    if (!host) return; const off = hidden(); host.hidden = off; if (off) { sig = ''; return; }
    const phone = o.surface === 'phone', desktop = o.surface === 'desktop';
    const steps = [
      { done: st.sites > 0, title: phone ? 'Block an app or site' : 'Block a site', doneText: st.sitesLabel ? `${st.sitesLabel} ${st.sites === 1 ? 'is' : 'are'} blocked.` : 'Done.', text: phone ? 'Pick an app or site that distracts you. It stays blocked until you unlock it.' : 'Pick a site that distracts you. It stays blocked until you unlock it.', btn: phone ? 'Add one' : 'Add a site', go: o.go.sites },
      { done: st.usable > 0, title: desktop ? 'Add study material' : 'Add questions', doneText: `${st.usable} usable question${st.usable === 1 ? '' : 's'} ready.`, text: desktop ? 'A file or notes you\'re studying. Focus makes quiz questions from it, on this computer.' : 'Your own on the Study tab, or made from your material in the desktop app.', btn: desktop ? 'Add material' : 'Go to Study', go: o.go.material },
      { done: !!st.quizzed, title: 'Try a quiz', doneText: st.lastVerdict ? `Last quiz: ${st.lastVerdict}.` : 'Done.', text: `Pass at 85% to open a blocked site for ${st.unlockMin} minutes.`, btn: 'Start quiz', go: o.go.quiz, needs: st.usable > 0 },
    ];
    const n = steps.filter(x => x.done).length, key = JSON.stringify([steps.map(x => [x.done, x.doneText, x.needs]), st.unlockMin, o.surface]);
    if (key === sig && host.firstChild) return; sig = key;
    host.className = 'card rich gs'; host.setAttribute('aria-labelledby', 'gsTitle'); host.replaceChildren();
    host.insertAdjacentHTML('afterbegin', ART);
    const head = el('div', 'card-head'), badge = el('span', 'badge yellow'); badge.setAttribute('aria-hidden', 'true'); badge.innerHTML = STAR;
    const h = el('h2', '', 'Get started'); h.id = 'gsTitle'; head.append(badge, h, el('span', 'chip end' + (n === 3 ? ' ok' : ''), n === 3 ? 'All done' : `${n} of 3 done`)); host.append(head);
    host.append(el('p', 'muted', n === 3 ? 'You\'re set up. You can hide this now.' : 'Three steps to set Focus up. Each one takes about a minute.'));
    const list = el('ol', 'gsteps'); list.setAttribute('aria-label', 'Steps');
    steps.forEach((x, i) => { const li = el('li', 'gstep' + (x.done ? ' done' : '')), num = el('span', 'gnum', x.done ? '' : String(i + 1)); num.setAttribute('aria-hidden', 'true');
      if (x.done) { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '14'); s.setAttribute('height', '14'); s.innerHTML = '<path d="m5 12 5 5 9-10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'; num.append(s); }
      const t = el('span', 't'); t.append(el('b', '', x.title), el('span', '', x.done ? x.doneText : x.text));
      const sr = el('span', 'sr', x.done ? ' (done)' : ` (step ${i + 1}, not done yet)`); t.firstChild.append(sr); li.append(num, t);
      if (!x.done && x.go) { const b = el('button', 'btn' + (steps.findIndex(y => !y.done) === i ? ' primary' : ''), x.btn); b.type = 'button'; if (x.needs === false) { b.disabled = true; b.title = 'Add questions first'; } b.addEventListener('click', x.go); li.append(b); }
      list.append(li); });
    host.append(list);
    const f = el('div', 'form'), hide = el('button', 'btn', 'Hide this'); hide.type = 'button'; hide.addEventListener('click', () => { setHidden(true); host.hidden = true; const sw = document.getElementById('gsShow'); if (sw) sw.checked = false; });
    f.append(hide, el('span', 'muted', 'You can bring it back from Settings.')); host.append(f);
  };
  /** The Settings switch "Show Get started". */
  window.bindGetStartedSwitch = input => { if (!input) return; input.checked = !hidden(); input.addEventListener('change', () => { setHidden(!input.checked); sig = ''; const c = document.getElementById('gsCard'); if (c) c.hidden = !input.checked; if (window.__gsRefresh) window.__gsRefresh(); }); };
})();
