// Hidden sound window: follows the timer state and lets sounds.js schedule beats and cues.
window.focusApi.getState().then(s => window.FocusSounds.update(s, { prevPhaseId: s.phase && s.phase.id })); // no cue for a phase already on at launch
window.focusApi.onState(s => window.FocusSounds.update(s));
