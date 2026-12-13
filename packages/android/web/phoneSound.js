// Phone: while the Focus app is open on screen, it plays the same countdown beats and phase sounds as the computer.
// When the app is in the background or closed, the "Session and break alerts" notification sounds at each change instead.
(() => {
  if (!window.FocusSounds || !window.chrome || !chrome.runtime) return; let first = true;
  async function tick() {
    if (document.hidden) return; const s = await chrome.runtime.sendMessage({ type: 'api', name: 'state' }).catch(() => null); if (!s || !s.sound) return;
    window.FocusSounds.update({ phase: s.phase, nextAuto: s.nextAuto, sound: s.sound }, first ? { prevPhaseId: s.phase && s.phase.id } : undefined); first = false;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) window.FocusSounds.cancel(); else { first = true; tick(); } });
  setInterval(tick, 1000); tick();
})();
