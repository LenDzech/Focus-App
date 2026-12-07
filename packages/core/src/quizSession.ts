import { DEFAULTS } from './constants';
import { type Question, gradeAnswer } from './questions';
export interface QuizSession {
  id: string; mode: 'normal' | 'hard'; hardAttempt: 1 | 2; site: string; required: number | null; focusActive: boolean;
  questionIds: string[]; answers: (string | number | null)[]; index: number; deadline: number; startedAt: number;
  /** Sets under 30 questions: after this many, a person with every answer right is asked whether to finish the set (see GateCore). */
  checkpoint?: number | null; awaiting?: boolean; stoppedAt?: number | null; wasUnused?: string[];
  /** The material batch the quiz came from. */
  batch?: string | null;
}
const LIMIT = DEFAULTS.questionSec * 1000;
/** How long the right/wrong result stays on screen before the next question; the next question's 30 seconds start after it. */
export const FEEDBACK_MS = 1500;
export const isFinished = (s: QuizSession) => s.index >= s.questionIds.length || (s.stoppedAt ?? null) !== null;
export function startSession(o: { id: string; mode: 'normal' | 'hard'; hardAttempt?: 1 | 2; site: string; required?: number | null; focusActive: boolean; ids: string[]; now: number; checkpoint?: number | null; wasUnused?: string[] }): QuizSession {
  return { id: o.id, mode: o.mode, hardAttempt: o.hardAttempt ?? 1, site: o.site, required: o.required ?? null, focusActive: o.focusActive, questionIds: o.ids, answers: o.ids.map(() => null), index: 0, deadline: o.now + LIMIT, startedAt: o.now,
    checkpoint: o.checkpoint ?? null, awaiting: false, stoppedAt: null, wasUnused: o.wasUnused ?? [] };
}
/** While the person decides at the checkpoint, no question is on screen and no time runs. */
export const pauseAtCheckpoint = (s: QuizSession): QuizSession => ({ ...s, awaiting: true });
export const continueAfterCheckpoint = (s: QuizSession, now: number): QuizSession => ({ ...s, awaiting: false, checkpoint: null, deadline: now + LIMIT });
export const stopAtCheckpoint = (s: QuizSession): QuizSession => ({ ...s, awaiting: false, stoppedAt: s.index });
/** Wall-clock only: a lapsed question counts as unanswered, and the next one starts at the lapsed deadline (closing the app or losing focus never pauses). */
export function settleSession(s: QuizSession, now: number): QuizSession {
  let { index, deadline } = s; if (s.awaiting || isFinished(s) || now < deadline) return s;
  while (index < s.questionIds.length && now >= deadline) { index++; deadline += LIMIT; }
  return { ...s, index, deadline };
}
/** `forIndex` is the question the person was looking at; if it already lapsed, the answer is discarded instead of landing on the next question. */
export function submitAnswer(s: QuizSession, response: string | number, now: number, forIndex: number): QuizSession {
  const t = settleSession(s, now); if (isFinished(t) || t.awaiting || t.index !== forIndex) return t;
  const answers = [...t.answers]; answers[t.index] = response;
  return { ...t, answers, index: t.index + 1, deadline: now + FEEDBACK_MS + LIMIT };
}
export const scoreSession = (s: QuizSession, bank: Map<string, Question>) => s.questionIds.filter((id, i) => { const q = bank.get(id); return !!q && gradeAnswer(q, s.answers[i]); }).length;
