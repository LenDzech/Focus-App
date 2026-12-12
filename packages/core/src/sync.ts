import { mergeYt } from './ytPlaylists';
import type { GateData } from './gateCore';
import { mergeBatchState } from './batches'; import { mergePracticeBook } from './practiceBook';
import { pruneReplaced } from './unlocks';
export type SyncState = Omit<GateData, 'activeQuiz'>;
/** Explicit list: the desktop app keeps extra fields (timer, sessions, settings) on the same object and they must never be synced. */
export const SYNC_KEYS = ['sites', 'sitesAt', 'unlocks', 'emergency', 'interceptions', 'bank', 'deletedQ', 'materials', 'cooldown', 'cooldownAt', 'lastQuiz', 'hardAttempt', 'quizHistory', 'lastResult', 'quizSettings', 'settingsAt', 'epoch', 'timer', 'timerAt', 'schedulePrompt', 'breaks', 'breakOffer', 'activeBreak', 'sessions', 'challengeHistory', 'practiceSessions', 'ytPlaylists', 'achievements', 'focusSettings', 'focusSettingsAt', 'schedules', 'schedulesAt', 'fired', 'qstate', 'batches', 'practiceBook'] as const;
export const toSync = (d: GateData): SyncState => JSON.parse(JSON.stringify(Object.fromEntries(SYNC_KEYS.map(k => [k, d[k]]))));
const sortObj = (o: any): any => Array.isArray(o) ? o.map(sortObj) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortObj(o[k])])) : o;
/** Order-independent fingerprint used to detect "nothing changed" and stop sync echoes. */
export function canon(s: SyncState): string {
  return JSON.stringify(sortObj({ ...s, sites: [...s.sites].sort((a, b) => a.domain.localeCompare(b.domain)), bank: [...s.bank].sort((a, b) => a.id.localeCompare(b.id)),
    interceptions: [...s.interceptions].sort((a, b) => a.at - b.at || a.site.localeCompare(b.site)), quizHistory: [...s.quizHistory].sort((a, b) => a.at - b.at || a.site.localeCompare(b.site)),
    sessions: [...s.sessions].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id)), emergency: { ...s.emergency, log: [...s.emergency.log].sort((a, b) => a.at - b.at) } }));
}
const mergeAch = (a: SyncState['achievements'], b: SyncState['achievements']) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = o[k] ? { at: Math.min(o[k].at, v.at), seen: o[k].seen || v.seen } : v; return o; };
function uniq<T>(items: T[], key: (x: T) => string): T[] { const m = new Map<string, T>(); for (const x of items) if (!m.has(key(x))) m.set(key(x), x); return [...m.values()]; }
/**
 * Convergent merge of two replicas. Rules: unlocks and cooldowns can be extended but never shortened; questions are a union
 * (edits by timestamp, "used" sticks, deletions by timestamped tombstone); sites and settings are last-writer-wins.
 */
export function mergeSync(a: SyncState, b: SyncState, now: number): SyncState {
  const ea = a.epoch ?? 0, eb = b.epoch ?? 0; if (ea !== eb) return JSON.parse(JSON.stringify(ea > eb ? a : b)); // a "delete all data" on either side wins over older copies
  const max = (x: number | null, y: number | null) => (x === null ? y : y === null ? x : Math.max(x, y));
  // unlocks
  // a site unlock that a perfect score replaced on either side stays replaced
  const replaced = pruneReplaced(Object.fromEntries([...new Set([...Object.keys(a.unlocks.replaced ?? {}), ...Object.keys(b.unlocks.replaced ?? {})])].map(k => [k, [...(a.unlocks.replaced?.[k] ?? []), ...(b.unlocks.replaced?.[k] ?? [])]])), now);
  const siteUnlocks: Record<string, number> = {};
  for (const src of [a.unlocks.siteUnlocks, b.unlocks.siteUnlocks]) for (const [k, v] of Object.entries(src)) if (v > now && !replaced?.[k]?.includes(v)) siteUnlocks[k] = Math.max(siteUnlocks[k] ?? 0, v);
  const all = max(a.unlocks.allUnlockUntil, b.unlocks.allUnlockUntil);
  // emergency
  const log = uniq([...a.emergency.log, ...b.emergency.log], x => `${x.at}|${x.ms}|${x.reason}`).sort((x, y) => x.at - y.at), lastAt = log.length ? log[log.length - 1].at : -1;
  const pend = [a.emergency.pending, b.emergency.pending].filter((p): p is NonNullable<typeof p> => !!p).sort((x, y) => y.requestedAt - x.requestedAt)[0];
  // bank
  const tomb: Record<string, number> = { ...a.deletedQ }; for (const [k, v] of Object.entries(b.deletedQ)) tomb[k] = Math.max(tomb[k] ?? 0, v);
  const byId = new Map<string, (typeof a.bank)[number]>();
  for (const q of [...a.bank, ...b.bank]) { const o = byId.get(q.id); if (!o) byId.set(q.id, { ...q }); else { const pick = (q.updatedAt ?? 0) > (o.updatedAt ?? 0) ? q : o; byId.set(q.id, { ...pick, usedBefore: o.usedBefore || q.usedBefore }); } }
  const bank = [...byId.values()].filter(q => (q.updatedAt ?? 0) > (tomb[q.id] ?? -1));
  // materials
  const seen = { ...a.materials.seen }; for (const [h, r] of Object.entries(b.materials.seen)) if (!seen[h] || r.addedAt < seen[h].addedAt) seen[h] = r;
  // cooldown: newest change wins, but a still-running cooldown on either side is never dropped
  const cdPick = b.cooldownAt > a.cooldownAt ? b : a, other = cdPick === a ? b : a;
  const cooldown = { ...cdPick.cooldown, lastSeen: Math.max(a.cooldown.lastSeen, b.cooldown.lastSeen) };
  if (other.cooldown.until !== null && other.cooldown.until > now && (cooldown.until === null || other.cooldown.until > cooldown.until)) { cooldown.until = other.cooldown.until; cooldown.hardQuizDue = true; }
  const tp = b.timerAt > a.timerAt ? b : a, fp = b.focusSettingsAt > a.focusSettingsAt ? b : a, scp = b.schedulesAt > a.schedulesAt ? b : a, fired: Record<string, string> = { ...a.fired };
  for (const [k, v] of Object.entries(b.fired)) if (!fired[k] || v > fired[k]) fired[k] = v;
  const quizPick = (b.lastResult?.at ?? 0) > (a.lastResult?.at ?? 0) ? b : a, setPick = b.settingsAt > a.settingsAt ? b : a, sitePick = b.sitesAt > a.sitesAt ? b : a;
  return {
    sites: sitePick.sites, sitesAt: Math.max(a.sitesAt, b.sitesAt), unlocks: { siteUnlocks, allUnlockUntil: all !== null && all > now ? all : null, ...(replaced ? { replaced } : {}) },
    emergency: { log, activeUntil: max(a.emergency.activeUntil, b.emergency.activeUntil), pending: pend && pend.requestedAt > lastAt ? pend : null },
    interceptions: uniq([...a.interceptions, ...b.interceptions], x => `${x.at}|${x.site}`).sort((x, y) => x.at - y.at).slice(-5000),
    bank, deletedQ: tomb, materials: { seen, lastFreshAt: max(a.materials.lastFreshAt, b.materials.lastFreshAt) }, cooldown, cooldownAt: Math.max(a.cooldownAt, b.cooldownAt),
    lastQuiz: quizPick.lastQuiz, hardAttempt: quizPick.hardAttempt, lastResult: quizPick.lastResult,
    quizHistory: uniq([...a.quizHistory, ...b.quizHistory], x => `${x.at}|${x.site}|${x.verdict}|${x.correct}`).sort((x, y) => x.at - y.at).slice(-2000),
    quizSettings: setPick.quizSettings, settingsAt: Math.max(a.settingsAt, b.settingsAt), epoch: ea,
    timer: tp.timer, timerAt: Math.max(a.timerAt, b.timerAt), schedulePrompt: tp.schedulePrompt ?? null, breaks: tp.breaks, breakOffer: tp.breakOffer, activeBreak: tp.activeBreak,
    sessions: uniq([...a.sessions, ...b.sessions], x => x.id).sort((x, y) => x.startedAt - y.startedAt).slice(-5000),
    challengeHistory: uniq([...(a.challengeHistory ?? []), ...(b.challengeHistory ?? [])], x => `${x.at}|${x.site}`).sort((x, y) => x.at - y.at).slice(-2000), practiceSessions: uniq([...(a.practiceSessions ?? []), ...(b.practiceSessions ?? [])], x => x.id).sort((x, y) => x.startedAt - y.startedAt).slice(-2000),
    achievements: mergeAch(a.achievements ?? {}, b.achievements ?? {}), focusSettings: fp.focusSettings, focusSettingsAt: Math.max(a.focusSettingsAt, b.focusSettingsAt), schedules: scp.schedules, schedulesAt: Math.max(a.schedulesAt, b.schedulesAt), fired,
    ...mergeBatchState(a, b), practiceBook: mergePracticeBook(a.practiceBook, b.practiceBook), ytPlaylists: mergeYt(a.ytPlaylists, b.ytPlaylists),
  };
}
/** Native messaging allows ~1 MB from the app to the browser; drop the least important data first. */
export function trimSync(s: SyncState, maxBytes = 900_000): SyncState {
  const size = (x: unknown) => JSON.stringify(x).length; let t = s;
  if (size(t) > maxBytes) t = { ...t, interceptions: t.interceptions.slice(-500) };
  if (size(t) > maxBytes) t = { ...t, quizHistory: t.quizHistory.slice(-200), lastResult: t.lastResult ? { ...t.lastResult, review: [] } : null };
  return t;
}
