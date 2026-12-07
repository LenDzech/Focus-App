import { type GateSnapshot, findRule, isBlocked, unlockInfo } from '@focus/core';
export interface Route { id: 'quiz' | 'study' | 'challenge'; label: string; enabled: boolean; note: string }
export type BlockView =
  | { kind: 'unknown' } | { kind: 'not-listed' }
  | { kind: 'unlocked'; until: number; reason: 'site' | 'all' | 'break' | 'emergency' }
  | { kind: 'blocked'; focusActive: boolean; routes: Route[]; cooldownUntil: number | null };
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** Availability is recomputed from saved deadlines at view time, so it stays correct even if the app is closed. */
export function blockView(gate: GateSnapshot | null, host: string, now: number, connected = false): BlockView {
  if (!gate) return { kind: 'unknown' };
  const rule = findRule(host, gate.rules); if (!rule) return { kind: 'not-listed' };
  if (!isBlocked(rule.domain, gate, now)) { const u = unlockInfo(gate, rule.domain, now); return u ? { kind: 'unlocked', ...u } : { kind: 'not-listed' }; }
  const q = gate.quiz, cooling = !!q && q.cooldownUntil !== null && now < q.cooldownUntil, stale = !q || q.freshUntil === null || now >= q.freshUntil;
  const quizNote = !q ? 'Add your first material in Focus' : cooling ? `Cooldown until ${clock(q.cooldownUntil!)}` : stale ? 'Add new study material' : 'Start here';
  const label = (q?.hardQuizDue && !cooling ? 'Take the harder quiz' : 'Take a quiz') + (gate.focusActive ? ' (perfect score only)' : '');
  const routes: Route[] = [{ id: 'quiz', label, enabled: !!q && !cooling && !stale, note: quizNote }];
  if (!cooling && stale) routes.push({ id: 'study', label: 'Add study material', enabled: true, note: 'Open' });
  // Challenges live in the desktop app (files, AI and running your code happen there), so this route opens it.
  if (!gate.focusActive) routes.push({ id: 'challenge', label: 'Complete challenges', enabled: connected && !cooling, note: cooling ? 'Unavailable during cooldown' : connected ? 'Open in desktop app' : 'Needs the desktop app' });
  return { kind: 'blocked', focusActive: gate.focusActive, routes, cooldownUntil: cooling ? q!.cooldownUntil : null };
}
