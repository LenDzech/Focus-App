import { type GateState, isBlocked, findRule } from './gate';
import { ytAllowRegexes, YT_HOST } from './ytPlaylists';
export interface DnrRule {
  id: number; priority: number;
  action: { type: 'redirect'; redirect: { regexSubstitution: string } } | { type: 'allow' };
  condition: { regexFilter: string; resourceTypes: ['main_frame'] };
}
/** Lets the block page say honestly whether a quiz can start; availability is recomputed from these deadlines at view time. */
export interface QuizGate { cooldownUntil: number | null; hardQuizDue: boolean; freshUntil: number | null }
export interface GateSnapshot extends GateState { ytActive?: string[]; ytNextAt?: number | null; focusActive: boolean; at: number; quiz?: QuizGate; focusUntil?: number | null }
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** RE2-compatible filter; capture group 1 is the full original URL. Exact mode never matches subdomains or look-alike hosts. */
export function siteRegex(domain: string, includeSubdomains: boolean): string {
  const d = escapeRe(domain), host = includeSubdomains ? `(?:[^/?#@]*\\.)?${d}` : d;
  return `^(https?://${host}(?::[0-9]+)?(?:[/?#].*)?)$`;
}
/** Only currently blocked sites get a rule; allowed ones (unlock, break, bypass) have none. */
export function buildDnrRules(g: GateState & { ytActive?: string[] }, now: number, origin: string): DnrRule[] {
  const rules: DnrRule[] = g.rules.filter(r => isBlocked(r.domain, g, now)).map((r, i) => ({
    id: i + 1, priority: 1,
    action: { type: 'redirect' as const, redirect: { regexSubstitution: `${origin}/blocked.html?site=${r.domain}&url=\\1` } },
    condition: { regexFilter: siteRegex(r.domain, r.includeSubdomains), resourceTypes: ['main_frame'] as ['main_frame'] },
  }));
  // Allowed playlists: while youtube.com is blocked, their pages and videos may load (the page then confirms the video is in the playlist).
  const yt = findRule(YT_HOST, g.rules); if (yt && g.ytActive?.length && isBlocked(yt.domain, g, now))
    ytAllowRegexes(g.ytActive).forEach(re => rules.push({ id: rules.length + 1, priority: 2, action: { type: 'allow' }, condition: { regexFilter: re, resourceTypes: ['main_frame'] } }));
  return rules;
}
/** Earliest future moment at which blocking state changes (unlock/break/bypass expiry). */
export function nextExpiry(g: GateState & { ytNextAt?: number | null }, now: number): number | null {
  const c = [g.ytNextAt ?? null, ...Object.values(g.unlocks.siteUnlocks), g.unlocks.allUnlockUntil, g.brk.until, g.emergency.activeUntil].filter((t): t is number => t !== null && t > now);
  return c.length ? Math.min(...c) : null;
}
export const planSync = (g: GateState & { ytActive?: string[]; ytNextAt?: number | null }, now: number, origin: string) => ({ rules: buildDnrRules(g, now, origin), nextAt: nextExpiry(g, now) });
