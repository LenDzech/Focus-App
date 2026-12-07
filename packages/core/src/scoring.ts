export type QuizVerdict = 'pass' | 'retry' | 'cooldown';
export const MIN_QUIZ = 20, MAX_QUIZ = 100;
export function validateQuizLength(n: number): number {
  if (!Number.isInteger(n) || n < MIN_QUIZ || n > MAX_QUIZ) throw new RangeError('Quiz length must be 20-100');
  return n;
}
/** Integer math only: >=85% pass; >75% and <85% retry; <=75% cooldown. */
export function scoreQuiz(correct: number, total: number): QuizVerdict {
  if (total <= 0 || correct < 0 || correct > total) throw new RangeError('Invalid score');
  const c = correct * 100;
  if (c >= 85 * total) return 'pass';
  if (c > 75 * total) return 'retry';
  return 'cooldown';
}
export const isPerfect = (correct: number, total: number) => total > 0 && correct === total;
