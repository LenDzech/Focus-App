// Settings > Sounds, shared by the desktop app (Settings tab) and the browser extension (Settings tab). The settings are synced.
(function () {
  const $ = id => document.getElementById(id), CUES = [['chime', 'Soft chime'], ['bell', 'Warm bell'], ['marimba', 'Wooden marimba']];
  let snd = null, act = null;
  const save = async p => { const r = await act('soundSettings', p); $('sndErr').textContent = r && r.ok ? '' : (r && r.error) || ''; return r; };
  const cur = () => ({ ...snd, volume: +$('sndVol').value / 100, focusCue: $('sndFocus').value, breakCue: $('sndBreak').value, leadInSec: Math.round(+$('sndLead').value) || 0 });
  function init(action) {
    act = action;
    $('sndOn').addEventListener('change', () => save({ on: $('sndOn').checked }));
    $('sndVol').addEventListener('input', () => { $('sndVol').setAttribute('aria-valuetext', $('sndVol').value + '%'); });
    $('sndVol').addEventListener('change', () => save({ volume: +$('sndVol').value / 100 }));
    $('sndFocus').addEventListener('change', () => save({ focusCue: $('sndFocus').value })); $('sndBreak').addEventListener('change', () => save({ breakCue: $('sndBreak').value }));
    $('sndLead').addEventListener('change', () => save({ leadInSec: Math.round(+$('sndLead').value) }));
    $('sndPrevFocus').addEventListener('click', () => snd && FocusSounds.preview('focus', cur())); $('sndPrevBreak').addEventListener('click', () => snd && FocusSounds.preview('break', cur()));
    $('sndPrevCount').addEventListener('click', () => snd && FocusSounds.preview('countdown', cur()));
    // Test: through the same player the timer uses (hidden sound window, or the extension's sound page); where there is none (the phone app), here.
    $('sndTest').addEventListener('click', async () => { if (!snd) return; const r = await act('soundTest'); if (!r || !r.ok) FocusSounds.test(cur()); });
    $('sndFile').addEventListener('change', async () => { const f = $('sndFile').files[0]; $('sndFile').value = ''; if (!f) return; try { await save({ custom: await FocusSounds.readFile(f) }); } catch (e) { $('sndErr').textContent = e.message; } });
    $('sndRemove').addEventListener('click', () => snd && save({ custom: null, focusCue: snd.focusCue === 'custom' ? 'chime' : snd.focusCue, breakCue: snd.breakCue === 'custom' ? 'bell' : snd.breakCue }));
  }
  function render(s) {
    snd = s.sound; if (!snd) return; const opts = CUES.concat(snd.custom ? [['custom', 'Your sound: ' + snd.custom.name]] : []), sig = JSON.stringify(opts);
    for (const id of ['sndFocus', 'sndBreak']) { const el = $(id); if (el.__sig !== sig) { el.__sig = sig; el.replaceChildren(...opts.map(([v, l]) => Object.assign(document.createElement('option'), { value: v, textContent: l }))); } }
    const a = document.activeElement && document.activeElement.id;
    if (a !== 'sndOn') $('sndOn').checked = snd.on; if (a !== 'sndVol') { $('sndVol').value = Math.round(snd.volume * 100); $('sndVol').setAttribute('aria-valuetext', Math.round(snd.volume * 100) + '%'); }
    if (a !== 'sndFocus') $('sndFocus').value = snd.focusCue; if (a !== 'sndBreak') $('sndBreak').value = snd.breakCue; if (a !== 'sndLead') $('sndLead').value = snd.leadInSec;
    $('sndCustomName').textContent = snd.custom ? snd.custom.name : 'none'; $('sndRemove').hidden = !snd.custom;
  }
  window.SoundSettingsUI = { init, render };
})();
