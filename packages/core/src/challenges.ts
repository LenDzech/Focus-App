import { FRESH_MATERIAL_MS } from './constants';
import { type MaterialState, isFreshSource } from './materials';
/** Labs, exercises and problems. `additionsAt` = when new tasks/variants/parameters were added to this item. */
export interface PoolChallenge { id: string; sourceHashes: string[]; usedBefore: boolean; additionsAt: number[] }
export const MIN_CHALLENGES = 3;
/** Default cap on previously used challenges per set (adjustable; spec did not give a number). */
export const MAX_REUSED_CHALLENGES = 1;
export type ChallengeSet = { ok: true; ids: string[]; reused: number } | { ok: false; reason: 'not-enough-new-challenges'; neverUsed: number; reusable: number; needed: number };
/** A used lab/problem is allowed only if grounded in new material AND extended with additions made in the last 2.5 days. */
export function buildChallengeSet(o: { pool: PoolChallenge[]; count?: number; materials: MaterialState; now: number; maxReused?: number; rng?: () => number }): ChallengeSet {
  const count = o.count ?? MIN_CHALLENGES, rng = o.rng ?? Math.random, cap = o.maxReused ?? MAX_REUSED_CHALLENGES;
  if (count < MIN_CHALLENGES) throw new RangeError('At least three challenges are required');
  const seen = new Set<string>(), fresh: PoolChallenge[] = [], reusable: PoolChallenge[] = [];
  for (const c of o.pool) {
    if (seen.has(c.id)) continue; seen.add(c.id);
    if (!c.usedBefore) fresh.push(c);
    else if (c.sourceHashes.some(h => isFreshSource(o.materials, h, o.now)) && c.additionsAt.some(t => o.now < t + FRESH_MATERIAL_MS)) reusable.push(c);
  }
  const reuse = Math.max(0, count - fresh.length);
  if (reuse > Math.min(cap, reusable.length)) return { ok: false, reason: 'not-enough-new-challenges', neverUsed: fresh.length, reusable: reusable.length, needed: count };
  const shuf = <T,>(a: T[]) => { const r = [...a]; for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
  return { ok: true, ids: [...shuf(fresh).slice(0, count), ...shuf(reusable).slice(0, reuse)].map(c => c.id), reused: reuse };
}
