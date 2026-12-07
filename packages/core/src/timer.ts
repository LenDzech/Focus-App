import { MAX_FOCUS_MS, MIN_FOCUS_MS } from './constants';
export type Outcome = 'completed' | 'stopped' | 'idle-stopped';
export interface FocusTimer {
  status: 'idle' | 'running' | 'paused'; originalMs: number;
  endsAt: number | null; remainingMs: number | null; startedAt: number | null;
}
export const idleTimer = (): FocusTimer => ({ status: 'idle', originalMs: 0, endsAt: null, remainingMs: null, startedAt: null });
export function validateFocusDuration(ms: number): number {
  if (ms < MIN_FOCUS_MS || ms > MAX_FOCUS_MS) throw new RangeError('Focus duration must be 25-180 minutes');
  return ms;
}
export function startTimer(now: number, ms: number): FocusTimer {
  validateFocusDuration(ms);
  return { status: 'running', originalMs: ms, endsAt: now + ms, remainingMs: null, startedAt: now };
}
export function remainingMs(t: FocusTimer, now: number): number {
  if (t.status === 'running') return Math.max(0, t.endsAt! - now);
  if (t.status === 'paused') return t.remainingMs!;
  return 0;
}
export const isFocusActive = (t: FocusTimer) => t.status !== 'idle';
export function pause(t: FocusTimer, now: number): FocusTimer {
  return t.status !== 'running' ? t : { ...t, status: 'paused', remainingMs: remainingMs(t, now), endsAt: null };
}
export function resume(t: FocusTimer, now: number): FocusTimer {
  return t.status !== 'paused' ? t : { ...t, status: 'running', endsAt: now + t.remainingMs!, remainingMs: null };
}
/** Adds time, never exceeding the original session duration. */
export function rewind(t: FocusTimer, now: number, addMs: number): FocusTimer {
  if (t.status === 'idle') return t;
  const next = Math.min(remainingMs(t, now) + addMs, t.originalMs);
  return t.status === 'running' ? { ...t, endsAt: now + next } : { ...t, remainingMs: next };
}
/** Pure; any view or a restarted worker calls this with the stored state. */
export function settle(t: FocusTimer, now: number): { timer: FocusTimer; ended: Outcome | null } {
  return t.status === 'running' && now >= t.endsAt! ? { timer: idleTimer(), ended: 'completed' } : { timer: t, ended: null };
}
export const stopTimer = (outcome: 'stopped' | 'idle-stopped' = 'stopped') => ({ timer: idleTimer(), ended: outcome as Outcome });

/** Focus rules apply while a session is paused, or running and not yet past its saved deadline. */
export const focusActiveAt = (t: FocusTimer, now: number) => t.status === 'paused' || (t.status === 'running' && now < t.endsAt!);
