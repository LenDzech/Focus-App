import { MAX_UNLOCK_MS, MIN } from './constants';
/**
 * `replaced`: site unlocks that a perfect score replaced, by their end time, so a copy of them coming back from another replica
 * (the desktop app or the extension) during sync is dropped instead of restored. Pruned once those end times pass.
 */
export interface UnlockState { siteUnlocks: Record<string, number>; allUnlockUntil: number | null; replaced?: Record<string, number[]> }
export const emptyUnlocks = (): UnlockState => ({ siteUnlocks: {}, allUnlockUntil: null });
export const clampUnlockMs = (ms: number) => Math.min(Math.max(ms, MIN), MAX_UNLOCK_MS);
export function grantSiteUnlock(s: UnlockState, site: string, now: number, ms: number): UnlockState {
  const until = now + clampUnlockMs(ms);
  return { ...s, siteUnlocks: { ...s.siteUnlocks, [site]: Math.max(until, s.siteUnlocks[site] ?? 0) } };
}
/**
 * A perfect score unlocks every site. Any site unlock still running (a normal pass, a grace unlock or a challenge set) is replaced by it,
 * not stacked: afterwards there is one unlock, ending when the perfect-score unlock ends.
 */
export function grantAllUnlock(s: UnlockState, now: number, ms: number): UnlockState {
  const replaced: Record<string, number[]> = { ...(s.replaced ?? {}) };
  for (const [site, until] of Object.entries(s.siteUnlocks)) if (until > now) replaced[site] = [...(replaced[site] ?? []), until];
  return { siteUnlocks: {}, allUnlockUntil: Math.max(now + clampUnlockMs(ms), s.allUnlockUntil ?? 0), ...(Object.keys(replaced).length ? { replaced } : {}) };
}
/** Keeps only replaced end times that have not passed yet. */
export function pruneReplaced(r: Record<string, number[]> | undefined, now: number): Record<string, number[]> | undefined {
  if (!r) return undefined; const out: Record<string, number[]> = {};
  for (const [site, list] of Object.entries(r)) { const keep = [...new Set(list)].filter(u => u > now); if (keep.length) out[site] = keep; }
  return Object.keys(out).length ? out : undefined;
}
export function isUnlocked(s: UnlockState, site: string, now: number): boolean {
  return (s.allUnlockUntil !== null && now < s.allUnlockUntil) || now < (s.siteUnlocks[site] ?? 0);
}
export function pruneExpired(s: UnlockState, now: number): UnlockState {
  const siteUnlocks = Object.fromEntries(Object.entries(s.siteUnlocks).filter(([, u]) => u > now));
  const replaced = pruneReplaced(s.replaced, now);
  return { siteUnlocks, allUnlockUntil: s.allUnlockUntil !== null && s.allUnlockUntil > now ? s.allUnlockUntil : null, ...(replaced ? { replaced } : {}) };
}
