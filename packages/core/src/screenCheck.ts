import { MIN } from './constants';
import { normalizeText } from './questions';
/**
 * Optional, per-session screen checks. A capture is read on this computer, compared with words from the session's study material,
 * and thrown away at once. Only a label is kept. It is a task-relevance signal, never proof of productivity, and it changes nothing
 * else in the app (no unlocks, streaks or milestones depend on it).
 */
export type ScreenLabel = 'related' | 'possibly-unrelated' | 'unreadable';
export interface ScreenFlag { id: string; at: number; sessionId: string; label: ScreenLabel; hits: number; checked: number; correction: null | 'right' | 'wrong' }
export interface ScreenSession { sessionId: string; kind: 'focus' | 'practice'; startedAt: number; intervalMs: number; nextAt: number; keywords: string[]; source: string }
export const SCREEN_INTERVALS_MIN = [5, 10, 15, 30], MIN_READABLE_WORDS = 12, RELATED_HITS = 2, MAX_KEYWORDS = 40, MAX_FLAGS = 2000;
const STOP = new Set(('about above after again against also among another because been before being below between both cannot could does doing down during each from further have having here into itself just more most other ought ourselves over same should some such than that their theirs them themselves then there these they this those through under until very were what when where which while whom with would your yours will shall must might used uses using like page section part chapter lines line file note notes example examples figure table following based given make made many much only well first second third also within without each every topic').split(' '));
const tokens = (t: string) => normalizeText(t).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 4 && !/^\d+$/.test(w) && !STOP.has(w));
/** The most frequent meaningful words of the material, plus words the person typed. Plain words only: nothing is sent anywhere. */
export function extractKeywords(text: string, extra = ''): string[] {
  const own = [...new Set(tokens(extra))], counts = new Map<string, number>();
  for (const w of tokens(text)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const ranked = [...counts.entries()].filter(([w]) => !own.includes(w)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w]) => w);
  return [...own, ...ranked].slice(0, MAX_KEYWORDS);
}
/** Compares what was read on screen with the keywords. Too little readable text is "unreadable", never "unrelated". */
export function scoreScreenText(text: string, keywords: string[]): { label: ScreenLabel; hits: number; checked: number } {
  const words = tokens(text), seen = new Set(words);
  if (words.length < MIN_READABLE_WORDS || !keywords.length) return { label: 'unreadable', hits: 0, checked: keywords.length };
  const hits = keywords.filter(k => seen.has(k)).length; return { label: hits >= RELATED_HITS ? 'related' : 'possibly-unrelated', hits, checked: keywords.length };
}
export function startScreenSession(o: { sessionId: string; kind: 'focus' | 'practice'; now: number; intervalMin: number; keywords: string[]; source: string }): ScreenSession {
  if (!SCREEN_INTERVALS_MIN.includes(o.intervalMin)) throw new Error(`Choose an interval of ${SCREEN_INTERVALS_MIN.join(', ')} minutes.`);
  if (o.keywords.length < 3) throw new Error('Choose study material (or type a few task words) so there is something to compare with.');
  return { sessionId: o.sessionId, kind: o.kind, startedAt: o.now, intervalMs: o.intervalMin * MIN, nextAt: o.now + o.intervalMin * MIN, keywords: o.keywords, source: o.source };
}
export const isDue = (s: ScreenSession | null, now: number) => !!s && now >= s.nextAt;
/** After a check (or a missed one) the next one is one interval from now, never a burst of catch-up checks. */
export const scheduleNext = (s: ScreenSession, now: number): ScreenSession => ({ ...s, nextAt: now + s.intervalMs });
export const makeFlag = (s: ScreenSession, at: number, r: { label: ScreenLabel; hits: number; checked: number }): ScreenFlag => ({ id: `sf${at}`, at, sessionId: s.sessionId, label: r.label, hits: r.hits, checked: r.checked, correction: null });
/** What a flag means after the person's review: a correction always wins over the automatic label. */
export const effectiveLabel = (f: ScreenFlag): ScreenLabel | 'on-task' | 'off-task' => (f.correction === 'wrong' ? (f.label === 'related' ? 'off-task' : 'on-task') : f.correction === 'right' && f.label !== 'unreadable' ? (f.label === 'related' ? 'on-task' : 'off-task') : f.label);
