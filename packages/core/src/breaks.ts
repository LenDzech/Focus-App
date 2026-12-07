import { DEFAULTS, MIN } from './constants';
import type { Outcome } from './timer';
export interface BreakTracker { consecutive: number }
export type BreakOffer = { kind: 'short'; ms: number } | { kind: 'long'; options: number[]; defaultMs: number } | null;
/** Normally completed sessions advance the sequence; a stopped or idle-stopped session resets it. */
export function onSessionEnd(t: BreakTracker, outcome: Outcome): { tracker: BreakTracker; offer: BreakOffer } {
  if (outcome !== 'completed') return { tracker: { consecutive: 0 }, offer: null };
  if (t.consecutive === 0) return { tracker: { consecutive: 1 }, offer: { kind: 'short', ms: DEFAULTS.shortBreakMs } };
  return { tracker: { consecutive: 0 }, offer: { kind: 'long', options: [10 * MIN, 15 * MIN], defaultMs: DEFAULTS.longBreakMs } };
}
/** `until` is null when no break runs, and also while an auto-Pomodoro break is paused (`pausedMs` then holds its remaining time): a paused
 *  break does not lift the website gate. `auto` marks a break started by auto-Pomodoro; `startedAt` identifies the break. */
export interface BreakState { until: number | null; auto?: boolean; kind?: 'short' | 'long'; startedAt?: number; lengthMs?: number; pausedMs?: number | null }
export const startBreak = (now: number, ms: number, o: { auto?: boolean; kind?: 'short' | 'long' } = {}): BreakState => ({ until: now + ms, startedAt: now, lengthMs: ms, ...(o.auto ? { auto: true } : {}), ...(o.kind ? { kind: o.kind } : {}) });
export const isBreakActive = (b: BreakState, now: number) => b.until !== null && now < b.until;
