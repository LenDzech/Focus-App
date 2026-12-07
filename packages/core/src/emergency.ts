import { DEFAULTS, MAX_UNLOCK_MS } from './constants';
export interface EmergencyState { pending: { requestedAt: number; reason: string } | null; activeUntil: number | null; log: { at: number; reason: string; ms: number }[] }
export const emptyEmergency = (): EmergencyState => ({ pending: null, activeUntil: null, log: [] });
export function requestBypass(s: EmergencyState, now: number, reason: string): EmergencyState {
  if (!reason.trim()) throw new Error('A reason is required');
  return { ...s, pending: { requestedAt: now, reason: reason.trim() } };
}
export const waitRemainingMs = (s: EmergencyState, now: number) =>
  s.pending ? Math.max(0, s.pending.requestedAt + DEFAULTS.emergencyWaitMs - now) : 0;
/** `confirmed` is the explicit "yes, turn off all blocking" answer; without it nothing changes, even after the wait. */
export function activateBypass(s: EmergencyState, now: number, ms: number, confirmed = false): EmergencyState {
  if (!s.pending) throw new Error('No pending request');
  if (waitRemainingMs(s, now) > 0) throw new Error('Five-minute wait not finished');
  if (!confirmed) throw new Error('Confirm that you want to turn off blocking for every site');
  const len = Math.min(Math.max(ms, 60_000), MAX_UNLOCK_MS);
  return { pending: null, activeUntil: now + len, log: [...s.log, { at: now, reason: s.pending.reason, ms: len }] };
}
export const isBypassActive = (s: EmergencyState, now: number) => s.activeUntil !== null && now < s.activeUntil;
