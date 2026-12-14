import { HOUR } from './constants';
/**
 * Building a set of challenges. Never-done challenges always come first. A done one may return only to fill a gap, and only if its material is
 * recent and it has waited long enough since it was last given (less long if you struggled with it). The ones you struggled with come first.
 */
export interface PoolChallenge { id: string; usedBefore: boolean; materialAddedAt: number | null; lastAt: number | null; struggled: boolean }
export const MIN_CHALLENGES = 3;
export interface ReuseRules { recentDays: number; waitDays: number; struggleDays: number; perSet: number }
export const DEFAULT_REUSE: ReuseRules = { recentDays: 14, waitDays: 7, struggleDays: 3, perSet: 1 };
const DAY = 24 * HOUR;
export type ChallengeSet = { ok: true; ids: string[]; reused: number } | { ok: false; reason: 'not-enough-new-challenges'; neverUsed: number; reusable: number; needed: number };
/** Whether a done challenge may come back now, under the rules. */
export const canReturn = (c: PoolChallenge, r: ReuseRules, now: number) => c.usedBefore && c.materialAddedAt !== null && now - c.materialAddedAt < r.recentDays * DAY
  && c.lastAt !== null && now - c.lastAt >= (c.struggled ? r.struggleDays : r.waitDays) * DAY;
export function buildChallengeSet(o: { pool: PoolChallenge[]; count?: number; now: number; reuse?: ReuseRules; rng?: () => number }): ChallengeSet {
  const count = o.count ?? MIN_CHALLENGES, rng = o.rng ?? Math.random, r = o.reuse ?? DEFAULT_REUSE, cap = Math.min(r.perSet, count);
  if (count < MIN_CHALLENGES) throw new RangeError('At least three challenges are required');
  const seen = new Set<string>(), fresh: PoolChallenge[] = [], reusable: PoolChallenge[] = [];
  for (const c of o.pool) { if (seen.has(c.id)) continue; seen.add(c.id); if (!c.usedBefore) fresh.push(c); else if (canReturn(c, r, o.now)) reusable.push(c); }
  const reuse = Math.max(0, count - fresh.length);
  if (reuse > Math.min(cap, reusable.length)) return { ok: false, reason: 'not-enough-new-challenges', neverUsed: fresh.length, reusable: Math.min(cap, reusable.length), needed: count };
  const shuf = <T,>(a: T[]) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  const back = [...shuf(reusable.filter(c => c.struggled)), ...shuf(reusable.filter(c => !c.struggled))]; // struggled first
  return { ok: true, ids: [...shuf(fresh).slice(0, count), ...back.slice(0, reuse)].map(c => c.id), reused: reuse };
}
/** "Struggled": a wrong answer before the right one, a failed check before passing, or 3+ failed test runs before passing (code). */
export function struggledWith(grading: 'code' | 'answer' | 'match' | 'evidence', tries: number): boolean {
  const failed = Math.max(0, tries - 1); return grading === 'code' ? failed >= 3 : grading === 'evidence' ? false : failed >= 1;
}
export function validateReuse(r: ReuseRules, setSize: number): ReuseRules {
  const int = (v: number, lo: number, hi: number, what: string) => { if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${what} must be ${lo} to ${hi}`); return v; };
  int(r.recentDays, 1, 90, 'Recent materials (days)'); int(r.waitDays, 1, 60, 'Wait (days)'); int(r.struggleDays, 1, 60, 'Wait after struggling (days)'); int(r.perSet, 1, 10, 'Returning challenges per set');
  if (r.struggleDays > r.waitDays) throw new RangeError('The wait after struggling can\'t be longer than the normal wait');
  if (r.perSet > setSize) throw new RangeError(`Returning challenges per set can't be more than the set size (${setSize})`);
  return r;
}
