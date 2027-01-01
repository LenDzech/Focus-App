// Your forest: every finished focus session, checked practice task and checked challenge grows one tree, in the order
// they happened. A forest holds 300; the next one starts fresh in the next style.
import type { SessionRecord } from './history';
import type { PracticeBook } from './practiceBook';

export const FOREST_SIZE = 300;
export type ForestKind = 'session' | 'practice' | 'challenge';
/** One tree: what grew it and when. `what` is a short description ("25 minutes", a task or challenge title). */
export interface ForestItem { at: number; kind: ForestKind; what: string }
/** A checked challenge, as the challenge log keeps it. */
export interface ChallengeCheck { at: number; challengeId: string; title: string }

/** Everything that grew a tree, oldest first. Sessions count only when finished normally; practice and challenges only when checked. */
export function forestItems(o: { sessions: SessionRecord[]; book?: PracticeBook | null; challenges?: ChallengeCheck[] }): ForestItem[] {
  const out: ForestItem[] = [];
  for (const s of o.sessions) if (s.outcome === 'completed') out.push({ at: s.endedAt, kind: 'session', what: `${Math.max(1, Math.round(s.actualMs / 60000))} minutes` });
  const tasks = new Map((o.book?.tasks ?? []).map(t => [t.id, t.title]));
  for (const d of o.book?.done ?? []) out.push({ at: d.at, kind: 'practice', what: tasks.get(d.taskId) ?? 'A practice task' });
  for (const c of o.challenges ?? []) out.push({ at: c.at, kind: 'challenge', what: c.title || 'A challenge' });
  return out.sort((a, b) => a.at - b.at || order(a.kind) - order(b.kind));
}
const order = (k: ForestKind) => (k === 'session' ? 0 : k === 'practice' ? 1 : 2);

/** The look of each forest in turn: two sunny valleys, then the comic ink valley from three views, then around again. */
export const FOREST_STYLES = [{ look: 'valley' }, { look: 'valley' }, { look: 'ink', view: 'valley' }, { look: 'ink', view: 'riverside' }, { look: 'ink', view: 'above' }] as const;
export type ForestStyle = (typeof FOREST_STYLES)[number];
/** Which forest tree number `n` (1-based) belongs to, its place in that forest (1..300), and that forest's style. n = 0 is the bare first forest. */
export function forestOf(n: number): { index: number; trees: number; style: ForestStyle } {
  const index = n <= 0 ? 0 : Math.floor((n - 1) / FOREST_SIZE);
  return { index, trees: n <= 0 ? 0 : n - index * FOREST_SIZE, style: FOREST_STYLES[index % FOREST_STYLES.length] };
}

/** The season of a calendar month (northern hemisphere): December to February is winter. */
export function seasonOfMonth(month: number): 'winter' | 'spring' | 'summer' | 'autumn' {
  return month === 11 || month <= 1 ? 'winter' : month <= 4 ? 'spring' : month <= 7 ? 'summer' : 'autumn';
}

/** Items grouped by calendar month in a time zone, from the first item's month to `now`'s month. */
export function forestMonths(items: ForestItem[], now: number, tz: string): { key: string; year: number; month: number; count: number; end: number }[] {
  const ym = (t: number) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(new Date(t)); return { y: +p.find(x => x.type === 'year')!.value, m: +p.find(x => x.type === 'month')!.value - 1 }; };
  const last = ym(now), first = items.length ? ym(items[0].at) : last, out: { key: string; year: number; month: number; count: number; end: number }[] = [];
  let total = 0, i = 0;
  for (let y = first.y, m = first.m; y < last.y || (y === last.y && m <= last.m); m === 11 ? (y++, m = 0) : m++) {
    let count = 0; while (i < items.length) { const w = ym(items[i].at); if (w.y === y && w.m === m) { count++; i++; } else break; }
    total += count; out.push({ key: `${y}-${String(m + 1).padStart(2, '0')}`, year: y, month: m, count, end: total });
  }
  return out;
}
