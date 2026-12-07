import { MIN } from './constants';
import { matchKey, type Question } from './questions';

/**
 * Material batches. A batch is one material: an uploaded file's activated questions, a typed topic, or one JSON import (questions typed
 * one by one on the Study tab join the newest open batch). Batches are worked through in the order they were added:
 *  - The oldest open batch is the current one; quizzes come only from its eligible questions. Newer batches wait (staged).
 *  - A passing quiz clears each question answered correctly: it then stays out for 60 hours. Wrong answers stay due. Unanswered and
 *    unreached questions stay eligible and start no cooldown.
 *  - A failed quiz (the existing grading: below 85%, or the harder quiz's required count) makes the whole batch due again, including
 *    the questions answered correctly in that attempt. Cooldowns already running from earlier passes still run out first.
 *  - When every question of the batch has been cleared, the batch is passed: it is retired (its questions leave the bank) and the next
 *    staged batch is released. With nothing staged, the person is invited to add fresh material.
 * Question state belongs to the question-and-answer pair (matchKey), so duplicate copies share it and can't bypass the 60-hour rule.
 * There is no 2.5-day expiry for an open batch; 2.5 days only starts the batch reminders.
 */
export const CORRECT_COOLDOWN_MS = 60 * 60 * MIN;
export const BATCH_REMINDER_AFTER_MS = 60 * 60 * MIN; // 2.5 days

/** `cleared`: answered correctly in a passing attempt since the batch was last made due. `missed`: answered wrong in a passing attempt. */
export interface GroupState { cleared: boolean; missed: boolean; coolUntil: number | null; at: number }
/** `seq` orders batches added at the same moment. */
export interface BatchMeta { addedAt: number; seq?: number; releasedAt: number | null; retiredAt: number | null; at: number }
interface BatchData { bank: Question[]; qstate: Record<string, GroupState>; batches: Record<string, BatchMeta> }

export const batchOf = (q: Question) => q.sourceHashes[0];
const groupState = (d: BatchData, k: string): GroupState => d.qstate[k] ?? { cleared: false, missed: false, coolUntil: null, at: 0 };
const setGroup = (d: BatchData, k: string, p: Partial<GroupState>, at: number) => { d.qstate = { ...d.qstate, [k]: { ...groupState(d, k), ...p, at } }; };

/** Batches that are not retired, oldest first. Questions without a batch record (from before batches existed) get one here. */
export function openBatches(d: BatchData): string[] {
  for (const q of d.bank) { const h = batchOf(q); if (h && !d.batches[h]) d.batches = { ...d.batches, [h]: { addedAt: q.updatedAt ?? 0, releasedAt: null, retiredAt: null, at: 0 } }; }
  const present = new Set(d.bank.map(batchOf));
  return Object.entries(d.batches).filter(([h, b]) => b.retiredAt === null && present.has(h)).sort((a, b) => a[1].addedAt - b[1].addedAt || (a[1].seq ?? 0) - (b[1].seq ?? 0) || a[0].localeCompare(b[0])).map(([h]) => h);
}
/** The batch quizzes come from now (released on first use), or null. */
export function currentBatch(d: BatchData, now: number): string | null {
  const h = openBatches(d)[0] ?? null; if (h && d.batches[h].releasedAt === null) d.batches = { ...d.batches, [h]: { ...d.batches[h], releasedAt: d.batches[h].addedAt, at: now } };
  return h;
}
export const batchQuestions = (d: BatchData, h: string) => d.bank.filter(q => batchOf(q) === h);
/** One question per question-and-answer pair of the batch. */
function batchGroups(d: BatchData, h: string): Map<string, Question> { const m = new Map<string, Question>(); for (const q of batchQuestions(d, h)) { const k = matchKey(q); if (!m.has(k)) m.set(k, q); } return m; }
/** Questions a quiz may use now: not yet cleared and not cooling down. Missed ones first. */
export function eligibleQuestions(d: BatchData, h: string | null, now: number): Question[] {
  if (!h) return []; const out: Question[] = [];
  for (const [k, q] of batchGroups(d, h)) { const s = groupState(d, k); if (!s.cleared && !(s.coolUntil !== null && s.coolUntil > now)) out.push(q); }
  return out.sort((a, b) => Number(groupState(d, matchKey(b)).missed) - Number(groupState(d, matchKey(a)).missed));
}
export function batchStatus(d: BatchData, now: number) {
  const h = currentBatch(d, now), open = openBatches(d);
  if (!h) return { current: null, staged: 0, eligible: 0, nextEligibleAt: null as number | null };
  const groups = [...batchGroups(d, h).keys()].map(k => groupState(d, k)), eligible = eligibleQuestions(d, h, now).length;
  const waiting = groups.filter(s => !s.cleared && s.coolUntil !== null && s.coolUntil > now).map(s => s.coolUntil!);
  const b = d.batches[h], label = batchQuestions(d, h)[0]?.source ?? 'Your material';
  return { current: { hash: h, label, total: groups.length, cleared: groups.filter(s => s.cleared).length, missed: groups.filter(s => !s.cleared && s.missed).length, releasedAt: b.releasedAt ?? b.addedAt, overdue: now - (b.releasedAt ?? b.addedAt) >= BATCH_REMINDER_AFTER_MS },
    staged: open.length - 1, eligible, nextEligibleAt: eligible === 0 && waiting.length ? Math.min(...waiting) : null };
}
/**
 * Applies a finished quiz to its batch. `answers[i]` is null when question i was never answered (time ran out, or not reached).
 * Returns what happened: whether the batch passed and was retired, and what comes next.
 */
export function applyQuizResult(d: BatchData & { deletedQ: Record<string, number> }, o: { batch: string | null; passed: boolean; failed: boolean; questions: { q: Question; answered: boolean; correct: boolean }[]; at: number }):
  { retired: string | null; released: string | null; inviteFresh: boolean } {
  const none = { retired: null, released: null, inviteFresh: false };
  if (!o.batch || !d.batches[o.batch] || d.batches[o.batch].retiredAt !== null) return none;
  if (o.failed) { for (const k of batchGroups(d, o.batch).keys()) setGroup(d, k, { cleared: false, missed: false }, o.at); return none; } // the whole batch is due again
  if (!o.passed) return none; // e.g. stopped at the checkpoint with a grace unlock: nothing changes
  for (const x of o.questions) { if (!x.answered) continue; const k = matchKey(x.q); if (x.correct) setGroup(d, k, { cleared: true, missed: false, coolUntil: o.at + CORRECT_COOLDOWN_MS }, o.at); else setGroup(d, k, { cleared: false, missed: true }, o.at); }
  if (![...batchGroups(d, o.batch).keys()].every(k => groupState(d, k).cleared)) return none;
  // passed: retire it, remove its questions, and release the next batch with a fresh start (cooldowns still apply)
  const gone = batchQuestions(d, o.batch).map(q => q.id); d.bank = d.bank.filter(q => batchOf(q) !== o.batch);
  d.deletedQ = { ...d.deletedQ, ...Object.fromEntries(gone.map(id => [id, o.at])) }; d.batches = { ...d.batches, [o.batch]: { ...d.batches[o.batch], retiredAt: o.at, at: o.at } };
  const next = openBatches(d)[0] ?? null;
  if (next) { d.batches = { ...d.batches, [next]: { ...d.batches[next], releasedAt: o.at, at: o.at } }; for (const k of batchGroups(d, next).keys()) setGroup(d, k, { cleared: false, missed: false }, o.at); }
  return { retired: o.batch, released: next, inviteFresh: !next };
}
/** Sync: each question pair's state and each batch record keep their newest version. */
export function mergeBatchState(a: BatchData, b: BatchData) {
  // On a tie, the further-along record wins (retired over released; cleared over not).
  const pick = <T extends { at: number }>(x: Record<string, T>, y: Record<string, T>, rank: (v: T) => number) => { const out = { ...x }; for (const [k, v] of Object.entries(y)) if (!out[k] || v.at > out[k].at || (v.at === out[k].at && rank(v) > rank(out[k]))) out[k] = v; return out; };
  return { qstate: pick(a.qstate ?? {}, b.qstate ?? {}, v => (v.cleared ? 2 : 0) + (v.coolUntil ?? 0) / 1e15), batches: pick(a.batches ?? {}, b.batches ?? {}, v => (v.retiredAt !== null ? 2 : v.releasedAt !== null ? 1 : 0)) };
}
