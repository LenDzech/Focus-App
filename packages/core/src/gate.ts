import { type UnlockState, isUnlocked } from './unlocks';
import { type BreakState, isBreakActive } from './breaks';
import { type EmergencyState, isBypassActive } from './emergency';
export interface SiteRule { domain: string; includeSubdomains: boolean }
export function matchesRule(host: string, r: SiteRule): boolean {
  const h = host.toLowerCase().replace(/\.$/, ''), d = r.domain.toLowerCase();
  return h === d || (r.includeSubdomains && h.endsWith('.' + d));
}
export const findRule = (host: string, rules: SiteRule[]) => rules.find(r => matchesRule(host, r));
export interface GateState { rules: SiteRule[]; unlocks: UnlockState; brk: BreakState; emergency: EmergencyState }
/** Blocked whether or not Focus Mode is active. Cooldown does not appear here: it never unblocks anything. */
export function isBlocked(host: string, g: GateState, now: number): boolean {
  const rule = findRule(host, g.rules);
  if (!rule) return false;
  if (isBypassActive(g.emergency, now) || isBreakActive(g.brk, now)) return false;
  return !isUnlocked(g.unlocks, rule.domain, now);
}

/** Why a listed site is currently reachable, and until when (the latest applicable deadline). */
export function unlockInfo(g: GateState, domain: string, now: number): { until: number; reason: 'site' | 'all' | 'break' | 'emergency' } | null {
  const c = ([['site', g.unlocks.siteUnlocks[domain] ?? 0], ['all', g.unlocks.allUnlockUntil ?? 0], ['break', g.brk.until ?? 0], ['emergency', g.emergency.activeUntil ?? 0]] as const)
    .filter(([, t]) => t > now).sort((a, b) => b[1] - a[1]);
  return c.length ? { until: c[0][1], reason: c[0][0] } : null;
}
