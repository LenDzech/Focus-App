// Focus sounds (desktop app and browser extension). Built-in cues are synthesized with Web Audio, so they are small, soft and identical
// everywhere; an imported clip plays as recorded. Output goes through the system mixer, so system volume and mute apply.
// - Six (or the chosen lead-in) soft, evenly spaced beats in the last seconds before an automatic auto-Pomodoro transition,
//   then the new phase's cue exactly when it starts.
// - A manual start gets only its cue, at once (never a countdown).
(function () {
  'use strict';
  let ctx = null, master = null, scheduled = [], planKey = '', lastPhase = null, cueAt = 0, customBuf = null, customKey = '', wake = 0, planned = '', busyUntil = 0;
  const track = (nodes, at) => { for (const n of nodes) scheduled.push({ n, t: tAt(at) }); };
  const audio = () => {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ctx = new AC(); master = ctx.createGain(); master.connect(ctx.destination); }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  };
  const tAt = ms => Math.max(ctx.currentTime, ctx.currentTime + (ms - Date.now()) / 1000);
  // An audio context kept for hours (sleep, a new headset, a changed output device) can go silent while it still says it is running.
  // So each plan and each cue starts from a fresh one, unless a sound is still playing; a short silent note then wakes the output.
  function fresh() {
    if (ctx && busyUntil > Date.now()) return audio();
    if (ctx) { try { ctx.close(); } catch { /* already closed */ } } ctx = null; master = null; return audio();
  }
  function warm() { const c = audio(); if (!c) return; const o = c.createOscillator(), g = c.createGain(); g.gain.value = 0.00001; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.4); }
  const busy = ms => { busyUntil = Math.max(busyUntil, ms); };
  // One soft note: gentle attack, smooth exponential release; partials give each cue its own colour.
  function note(t, freq, o) {
    const out = ctx.createGain(); out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(o.peak, t + o.attack); out.gain.exponentialRampToValueAtTime(0.0001, t + o.attack + o.decay); out.connect(o.dest);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.cutoff || 3200; lp.connect(out);
    const nodes = [];
    for (const [mult, gain] of o.partials) { const osc = ctx.createOscillator(), g = ctx.createGain(); osc.type = 'sine'; osc.frequency.value = freq * mult; g.gain.value = gain; osc.connect(g); g.connect(lp); osc.start(t); osc.stop(t + o.attack + o.decay + 0.05); nodes.push(osc); }
    return nodes;
  }
  const TIMBRE = {
    chime: { partials: [[1, 1], [2, 0.28], [3.01, 0.08]], attack: 0.012, decay: 1.1, cutoff: 4200 },
    bell: { partials: [[1, 1], [2.76, 0.22], [5.4, 0.05]], attack: 0.008, decay: 1.6, cutoff: 3600 },
    marimba: { partials: [[1, 1], [4, 0.18], [10, 0.03]], attack: 0.004, decay: 0.55, cutoff: 3000 },
  };
  // Focus cues rise (a gentle "let's go"); break cues fall (a gentle "ease off"). Different notes keep the two kinds distinct.
  const MELODY = { focus: [[523.25, 0], [783.99, 0.16]], break: [[659.25, 0], [523.25, 0.18], [392.0, 0.36]] };
  function cueNodes(kind, cue, at, sound) {
    const c = audio(); if (!c) return []; const t = tAt(at), dest = c.createGain(); dest.gain.value = 1; dest.connect(master); master.gain.value = sound.volume;
    if (cue === 'custom') { if (!customBuf) return []; const s = c.createBufferSource(); s.buffer = customBuf; s.connect(dest); s.start(t); return [s]; }
    const tb = TIMBRE[cue] || TIMBRE.chime; return MELODY[kind].flatMap(([f, dt]) => note(t + dt, f, { ...tb, peak: 0.32, dest }));
  }
  function beatNodes(at, sound) { // a soft, short, low "tock": present but never startling
    const c = audio(); if (!c) return []; master.gain.value = sound.volume; const t = tAt(at);
    return note(t, 440, { partials: [[1, 1], [2, 0.12]], attack: 0.006, decay: 0.16, peak: 0.22, cutoff: 1800, dest: master });
  }
  async function loadCustom(sound) {
    const key = sound.custom ? sound.custom.dataUrl.length + ':' + sound.custom.name : ''; if (key === customKey) return; customKey = key; customBuf = null;
    if (!sound.custom || !audio()) return;
    try { const b64 = sound.custom.dataUrl.split(',')[1], bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); customBuf = await ctx.decodeAudioData(u8.buffer); } catch { customBuf = null; }
  }
  // Plans change (pause, stop, a new setting): drop what has not started yet; never cut off a sound already playing.
  const cancel = () => { clearTimeout(wake); planned = ''; const now = ctx ? ctx.currentTime : 0; for (const x of scheduled) if (x.t > now + 0.01) try { x.n.stop(); } catch { /* already stopped */ } scheduled = []; };
  const cueFor = (kind, sound) => (kind === 'focus' ? sound.focusCue : sound.breakCue);

  /** Keep sounds in step with the timer. `state` has phase {kind,id}, nextAuto {at,to}|null and sound settings. */
  // The beats and cue are planned only a few seconds ahead (not minutes), on a fresh audio context, and re-checked every few seconds until then.
  const horizon = sound => (sound.leadInSec + 3) * 1000;
  function schedule(n, sound, key) {
    const c = fresh(); if (!c) return; planned = key; warm();
    const go = () => { if (planned !== key) return;
      for (let i = sound.leadInSec; i >= 1; i--) { const at = n.at - i * 1000; if (at > Date.now() - 50) track(beatNodes(at, sound), at); }
      if (n.at > Date.now() - 1500) { track(cueNodes(n.to, cueFor(n.to, sound), n.at, sound), n.at); cueAt = n.at; busy(n.at + 3000); } };
    if (c.state === 'running') go(); else c.resume().then(go, go);
  }
  function arm(n, sound, key) {
    clearTimeout(wake); if (planKey !== key || planned === key) return; const left = n.at - Date.now();
    if (left <= horizon(sound)) schedule(n, sound, key); else wake = setTimeout(() => arm(n, sound, key), Math.min(left - horizon(sound), 15000));
  }
  function update(state, opts) {
    const sound = state.sound; if (!sound) return; if (!lastPhase && opts && opts.prevPhaseId) lastPhase = opts.prevPhaseId;
    loadCustom(sound);
    const n = state.nextAuto, key = sound.on && n ? [n.at, n.to, sound.leadInSec, sound.volume, cueFor(n.to, sound), customKey].join('|') : '';
    if (key !== planKey) { cancel(); planKey = key; planned = ''; }
    if (key && n.at > Date.now() - 1500) arm(n, sound, key);
    const ph = state.phase; if (!ph) return;
    const startedAt = Number(String(ph.id).slice(1)), hadCue = cueAt && Math.abs(startedAt - cueAt) < 1500; // an automatic transition, cued on time
    if (lastPhase !== null && ph.id !== lastPhase && (ph.kind === 'focus' || ph.kind === 'break') && sound.on && !hadCue) { fresh(); warm(); const at = Date.now() + 150; cueNodes(ph.kind, cueFor(ph.kind, sound), at, sound); busy(at + 3000); } // a manual start: its cue, at once
    lastPhase = ph.id;
  }
  /** "Test the timer sounds": the countdown and a break cue through this same player, in a few seconds. */
  function test(sound) { const k = Math.max(1, sound.leadInSec), n = { at: Date.now() + k * 1000 + 600, to: 'break' }, key = 'test' + n.at; cancel(); planKey = key; planned = ''; schedule(n, sound, key); planKey = ''; }
  /** Settings previews. */
  async function preview(what, sound) { if (!audio()) return; await loadCustom(sound); const now = Date.now() + 60;
    if (what === 'countdown') { const k = Math.max(1, sound.leadInSec); for (let i = 0; i < k; i++) beatNodes(now + i * 1000, sound); cueNodes('focus', sound.focusCue, now + k * 1000, sound); }
    else if (what === 'beat') beatNodes(now, sound); else cueNodes(what, cueFor(what, sound), now, sound); }
  /** Reads an audio file for import, as a data URL (size and type are checked again by the app). */
  const readFile = file => new Promise((res, rej) => { if (!/^audio\//.test(file.type)) return rej(new Error('Choose an audio file (MP3, WAV, OGG or M4A).')); if (file.size > 200 * 1024) return rej(new Error('Choose a sound of 200 KB or less (a short clip).'));
    const r = new FileReader(); r.onload = () => res({ name: file.name, dataUrl: String(r.result) }); r.onerror = () => rej(new Error('That file could not be read.')); r.readAsDataURL(file); });
  window.FocusSounds = { update, preview, readFile, cancel, test };
})();
