import { DEFAULTS } from './constants';
import { isPerfect, scoreQuiz } from './scoring';
import { type CooldownStatus, planHardQuiz } from './cooldown';
import { type FreshnessStatus, type MaterialState, isFreshSource } from './materials';
export type QuizMode = 'normal' | 'hard';
export interface Settings { siteUnlockMs: number; allUnlockMs: number }
export type Resolution =
  | { verdict: 'grace'; unlock: 'grace' | 'none'; startCooldown: false }
  | { verdict: 'pass'; unlock: 'site' | 'none'; startCooldown: false }
  | { verdict: 'perfect'; unlock: 'all'; startCooldown: false }
  | { verdict: 'retry'; unlock: 'none'; startCooldown: false }
  | { verdict: 'cooldown'; unlock: 'none'; startCooldown: true }
  | { verdict: 'hard-retry'; unlock: 'none'; startCooldown: false };
/** Focus Mode: only a perfect score unlocks. Hard quiz uses fixed required counts. */
/**
 * `stoppedAfter`: a set of fewer than 30 questions where the person answered every presented question correctly and chose to stop
 * before the rest. That earns only the short grace unlock for the site (nothing during Focus Mode); the full set is needed for more.
 */
export function resolveQuiz(o: { correct: number; total: number; mode: QuizMode; required?: number; focusActive: boolean; hardAttempt?: 1 | 2; stoppedAfter?: number }): Resolution {
  const { correct, total, mode, focusActive } = o;
  if (o.stoppedAfter !== undefined) return { verdict: 'grace', unlock: focusActive || correct < o.stoppedAfter ? 'none' : 'grace', startCooldown: false };
  if (isPerfect(correct, total)) return { verdict: 'perfect', unlock: 'all', startCooldown: false };
  if (mode === 'hard') {
    if (correct >= (o.required ?? Infinity)) return { verdict: 'pass', unlock: focusActive ? 'none' : 'site', startCooldown: false };
    // First failure: immediate retry with new questions. Second failure: another two-hour cooldown.
    return (o.hardAttempt ?? 1) === 1
      ? { verdict: 'hard-retry', unlock: 'none', startCooldown: false }
      : { verdict: 'cooldown', unlock: 'none', startCooldown: true };
  }
  const v = scoreQuiz(correct, total);
  if (v === 'pass') return { verdict: 'pass', unlock: focusActive ? 'none' : 'site', startCooldown: false };
  if (v === 'retry') return { verdict: 'retry', unlock: 'none', startCooldown: false };
  return { verdict: 'cooldown', unlock: 'none', startCooldown: true };
}
export interface Availability { normalQuiz: boolean; challenge: boolean; hardQuiz: boolean; perfectOnly: boolean; emergencyBypass: true; needFreshMaterial: boolean }
/** Stale or missing fresh material disables every quiz/challenge route; the emergency bypass stays available. */
/** Quizzes need eligible questions in the current material batch (`quizReady`); challenges keep the fresh-material rule. */
export function availableActions(o: { focusActive: boolean; cooldown: CooldownStatus; challengesEnabled: boolean; freshness: FreshnessStatus; quizReady?: boolean }): Availability {
  const ok = o.freshness !== 'stale' && o.freshness !== 'none', quiz = o.quizReady ?? ok;
  return {
    normalQuiz: quiz && o.cooldown === 'none', hardQuiz: quiz && o.cooldown === 'hard-quiz-due',
    challenge: ok && o.challengesEnabled && !o.focusActive && o.cooldown === 'none',
    perfectOnly: o.focusActive, emergencyBypass: true, needFreshMaterial: !quiz,
  };
}
/** `group` = the question-and-answer key (matchKey); copies of one pair share it and appear at most once per quiz. */
export interface PoolQuestion { id: string; sourceHashes: string[]; usedBefore: boolean; group?: string }
/** Below this many distinct eligible questions, a quiz uses all of them and is graded against that number. */
export const FULL_SET_THRESHOLD = 30;
export const MAX_REUSED_PER_QUIZ = 6;
function split(pool: PoolQuestion[], mat: MaterialState, now: number, exclude: string[]) {
  const g = (q: PoolQuestion) => q.group ?? q.id, ex = new Set(exclude), exGroups = new Set(pool.filter(q => ex.has(q.id)).map(g)), groups = new Map<string, PoolQuestion[]>();
  for (const q of pool) { if (ex.has(q.id) || exGroups.has(g(q))) continue; const l = groups.get(g(q)); if (l) { if (!l.some(x => x.id === q.id)) l.push(q); } else groups.set(g(q), [q]); }
  const fresh: PoolQuestion[] = [], reusable: PoolQuestion[] = [];
  for (const copies of groups.values()) { // one item per question-and-answer; it is "used" if any copy has appeared in a quiz
    if (!copies.some(q => q.usedBefore)) fresh.push(copies[0]);
    else { const r = copies.find(q => q.sourceHashes.some(h => isFreshSource(mat, h, now))); if (r) reusable.push(r); }
  }
  return { fresh, reusable };
}
/** Distinct eligible questions: never-used ones + at most 6 previously used ones, and only if grounded in new (last 2.5 days) material. */
export function usableCount(pool: PoolQuestion[], mat: MaterialState, now: number, exclude: string[] = []) {
  const s = split(pool, mat, now, exclude); return s.fresh.length + Math.min(s.reusable.length, MAX_REUSED_PER_QUIZ);
}
const shuffle = <T,>(a: T[], rng: () => number) => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
export type BuildResult = { ok: true; ids: string[]; reused: number } | { ok: false; reason: 'pool-too-small'; neverUsed: number; reusable: number; needed: number };
/** Used for first quizzes and randomized retries (pass the previous quiz's ids as `exclude`). */
export function buildQuiz(o: { pool: PoolQuestion[]; count: number; materials: MaterialState; now: number; exclude?: string[]; rng?: () => number }): BuildResult {
  const rng = o.rng ?? Math.random, { fresh, reusable } = split(o.pool, o.materials, o.now, o.exclude ?? []);
  const reuse = Math.max(0, o.count - fresh.length);
  if (reuse > Math.min(MAX_REUSED_PER_QUIZ, reusable.length))
    return { ok: false, reason: 'pool-too-small', neverUsed: fresh.length, reusable: reusable.length, needed: o.count };
  const ids = [...shuffle(fresh, rng).slice(0, o.count), ...shuffle(reusable, rng).slice(0, reuse)].map(q => q.id);
  return { ok: true, ids: shuffle(ids, rng), reused: reuse };
}
/** Hard quiz: 30 needing 28, or with fewer available, all of them needing 28/30 (rounded up). The same reuse cap applies. */
export function pickHardRetry(o: { pool: PoolQuestion[]; previous: string[]; materials: MaterialState; now: number; rng?: () => number }) {
  const plan = planHardQuiz(usableCount(o.pool, o.materials, o.now, o.previous));
  if ('needMoreMaterial' in plan) return plan;
  const r = buildQuiz({ pool: o.pool, count: plan.count, materials: o.materials, now: o.now, exclude: o.previous, rng: o.rng });
  return r.ok ? { ...plan, ids: r.ids } : { needMoreMaterial: true as const, available: usableCount(o.pool, o.materials, o.now, o.previous) };
}
/**
 * Normal quiz plan for `available` distinct eligible questions. With 30 or more: the usual `quizLength` questions. With fewer: the whole set
 * (graded against its size); if it is longer than `quizLength`, the person pauses after `quizLength` (the checkpoint) and may finish the rest.
 */
export function planNormalQuiz(available: number, quizLength: number): { count: number; checkpoint: number | null } {
  if (available >= FULL_SET_THRESHOLD) return { count: quizLength, checkpoint: null };
  return { count: available, checkpoint: quizLength < available ? quizLength : null };
}
export const defaultSettings: Settings = { siteUnlockMs: DEFAULTS.siteUnlockMs, allUnlockMs: DEFAULTS.allUnlockMs };
