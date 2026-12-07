import { MIN } from './constants';
import type { GateData } from './gateCore';

/**
 * Auto-Pomodoro (off by default, synced with the other focus settings). When on, a completed focus session starts its break by itself
 * (the existing sequence: short after the first, long after the second, with the existing lengths), and when that break ends the next
 * focus session starts by itself. Stopping a session or a break ends the chain; turning the setting off lets the current phase finish
 * and then stops the automatic transitions.
 *
 * The app does not chain phases it did not witness: if a phase ended more than AUTO_LATE_MS before the app saw it (it was closed or the
 * computer was asleep), the next phase is not started automatically and the existing behaviour applies (a break is offered, or nothing).
 */
export const AUTO_LATE_MS = 2 * MIN;

/** Sounds: built-in cues are synthesized (no audio files); "custom" plays the one imported clip. */
export type CueId = 'chime' | 'bell' | 'marimba' | 'custom';
export const BUILTIN_CUES: { id: Exclude<CueId, 'custom'>; label: string }[] = [{ id: 'chime', label: 'Soft chime' }, { id: 'bell', label: 'Warm bell' }, { id: 'marimba', label: 'Wooden marimba' }];
export interface SoundSettings { on: boolean; volume: number; focusCue: CueId; breakCue: CueId; leadInSec: number; custom: { name: string; dataUrl: string } | null }
export const defaultSound = (): SoundSettings => ({ on: true, volume: 0.35, focusCue: 'chime', breakCue: 'bell', leadInSec: 6, custom: null });
/** An imported clip is synced between the app and the extension, so it is kept small. */
export const MAX_CUSTOM_AUDIO_BYTES = 200 * 1024;
export const soundOf = (s: { sound?: Partial<SoundSettings> } | undefined): SoundSettings => ({ ...defaultSound(), ...(s?.sound ?? {}) });

export function validateSound(cur: SoundSettings, p: Partial<SoundSettings>): SoundSettings {
  const n = { ...cur, ...p };
  if (typeof n.on !== 'boolean') throw new RangeError('Sound on/off must be true or false');
  if (!(typeof n.volume === 'number' && n.volume >= 0 && n.volume <= 1)) throw new RangeError('Volume must be 0-100%');
  if (!(Number.isInteger(n.leadInSec) && n.leadInSec >= 0 && n.leadInSec <= 10)) throw new RangeError('The countdown lead-in must be 0-10 seconds');
  const ids = ['chime', 'bell', 'marimba', 'custom'];
  for (const c of [n.focusCue, n.breakCue]) if (!ids.includes(c)) throw new RangeError('Unknown sound');
  if (n.custom !== null) {
    if (typeof n.custom?.name !== 'string' || typeof n.custom?.dataUrl !== 'string' || !/^data:audio\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/.test(n.custom.dataUrl)) throw new RangeError('The imported sound must be an audio file');
    if (Math.floor(n.custom.dataUrl.split(',')[1].length * 3 / 4) > MAX_CUSTOM_AUDIO_BYTES) throw new RangeError(`The imported sound must be ${MAX_CUSTOM_AUDIO_BYTES / 1024} KB or smaller`);
    n.custom = { name: n.custom.name.slice(0, 80), dataUrl: n.custom.dataUrl };
  }
  if ((n.focusCue === 'custom' || n.breakCue === 'custom') && !n.custom) throw new RangeError('Import a sound before choosing "Your sound"');
  return n;
}

export type PhaseKind = 'focus' | 'break' | 'idle';
/** The phase now on, with a stable id (it changes exactly when a new phase starts), for cues and displays. */
export function currentPhase(d: GateData, now: number): { kind: PhaseKind; id: string; auto: boolean; paused: boolean } {
  const t = d.timer, b = d.activeBreak;
  if (t.status === 'running' || t.status === 'paused') return { kind: 'focus', id: `f${t.startedAt}`, auto: !!d.focusSettings.autoPomodoro, paused: t.status === 'paused' };
  if ((b.until !== null && now < b.until) || (b.pausedMs ?? null) !== null) return { kind: 'break', id: `b${b.startedAt ?? b.until}`, auto: !!b.auto, paused: b.until === null };
  return { kind: 'idle', id: 'idle', auto: false, paused: false };
}
/** The next automatic transition, if one is scheduled: when it happens and what starts then. Nothing while paused. */
export function nextAutoTransition(d: GateData, now: number): { at: number; to: 'break' | 'focus' } | null {
  if (!d.focusSettings.autoPomodoro) return null;
  const t = d.timer, b = d.activeBreak;
  if (t.status === 'running' && t.endsAt !== null && t.endsAt > now) return { at: t.endsAt, to: 'break' };
  if (t.status === 'idle' && b.auto && b.until !== null && b.until > now) return { at: b.until, to: 'focus' };
  return null;
}
/** Times of the lead-in beats before an automatic transition at `at`: one per second over the last `leadInSec` seconds. */
export const leadInBeats = (at: number, leadInSec: number) => Array.from({ length: Math.max(0, leadInSec) }, (_, i) => at - (leadInSec - i) * 1000);
