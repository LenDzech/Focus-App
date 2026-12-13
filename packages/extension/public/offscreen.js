// Receives the timer phase from the background worker and lets sounds.js schedule beats and cues on the audio clock.
chrome.runtime.onMessage.addListener(m => { if (!m || m.target !== 'focus-sound') return; if (m.test) window.FocusSounds.test(m.test); else window.FocusSounds.update(m.state, { prevPhaseId: m.prevPhaseId }); });
