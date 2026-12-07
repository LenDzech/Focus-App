import { MIN } from './constants';
export const IDLE_MIN_SESSION_MS = 90 * MIN, IDLE_AFTER_MS = 5 * MIN, IDLE_PROMPT_MS = 5000;
/** Auto-Pomodoro safeguard: continuous inactivity (focus and automatic breaks alike) before the same "Still there?" prompt. */
export const AUTO_IDLE_DEFAULT_MS = 90 * MIN, AUTO_IDLE_MIN_MS = 5 * MIN, AUTO_IDLE_MAX_MS = 240 * MIN;
export interface IdleState { armed: boolean; prompt: { deadline: number; idleAtStart: number; startedAt: number } | null }
export const newIdleState = (): IdleState => ({ armed: true, prompt: null });
export type IdleAction = 'none' | 'prompt' | 'cancel' | 'stop';
/**
 * Only OS keyboard/mouse idle time counts (never widget inactivity); the app may lower it for other recognized activity, such as an attempt
 * to open a gated site. Applies to running sessions planned for 90+ minutes (5 minutes idle), and, when `auto` is given, to a running
 * auto-Pomodoro phase, focus or break (after `auto.afterMs`, 90 minutes by default). The prompt is the same in both cases:
 * any input during it (idle time drops) keeps going; no answer within 5 seconds stops.
 */
export function stepIdle(st: IdleState, o: { running: boolean; originalMs: number; idleMs: number; now: number; auto?: { active: boolean; afterMs: number } }): { state: IdleState; action: IdleAction } {
  const long = o.running && o.originalMs >= IDLE_MIN_SESSION_MS, afterMs = long ? IDLE_AFTER_MS : o.auto?.active ? o.auto.afterMs : null;
  if (afterMs === null) return { state: { armed: true, prompt: null }, action: st.prompt ? 'cancel' : 'none' };
  let armed = st.armed || o.idleMs < afterMs / 2;
  if (!st.prompt) {
    if (armed && o.idleMs >= afterMs) return { state: { armed, prompt: { deadline: o.now + IDLE_PROMPT_MS, idleAtStart: o.idleMs, startedAt: o.now } }, action: 'prompt' };
    return { state: { armed, prompt: null }, action: 'none' };
  }
  const p = st.prompt;
  if (o.idleMs + 1500 < p.idleAtStart + (o.now - p.startedAt)) return { state: { armed: true, prompt: null }, action: 'cancel' }; // input detected
  if (o.now >= p.deadline) return { state: { armed: false, prompt: null }, action: 'stop' };
  return { state: { armed, prompt: p }, action: 'none' };
}
/** Clicking "I'm here" (or any interaction with the prompt). */
export const confirmPresence = (st: IdleState): IdleState => ({ armed: false, prompt: null });
