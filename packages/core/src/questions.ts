/** Stored question. `answer` is the option index for 'mc', or the accepted answers for 'short'. */
export interface Question { id: string; kind: 'mc' | 'short'; prompt: string; options?: string[]; answer: number | string[]; explanation: string; source?: string; sourceHashes: string[]; usedBefore: boolean; updatedAt?: number }
export type QuestionInput =
  | { type: 'mc'; prompt: string; options: string[]; answer: number; explanation?: string; source?: string }
  | { type: 'short'; prompt: string; answers: string[]; explanation?: string; source?: string };
export const normalizeText = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s.\-]/gu, '').replace(/\s+/g, ' ').trim();
/** At most this many items may share one question-and-answer pair (existing bank and new imports together). */
export const DUPLICATE_CAP = 10;
/** Text with harmless differences removed: case, accents, spacing, punctuation and any trailing dots or dashes. */
const matchText = (s: string) => normalizeText(String(s ?? '')).replace(/[\s.\-]+$/u, '');
/**
 * Duplicate key: the question plus its correct answer, after removing harmless differences. Explanations, sources and the wrong options
 * do not matter; a different correct answer makes a different item. Exact matching only, no fuzzy or "similar topic" matching.
 */
export function matchKey(q: Question | QuestionInput): string {
  const prompt = matchText(q.prompt);
  const answer = 'kind' in q
    ? (q.kind === 'mc' ? matchText((q.options ?? [])[q.answer as number] ?? '') : [...new Set((q.answer as string[]).map(matchText))].sort().join('|'))
    : (q.type === 'mc' ? matchText(q.options[q.answer] ?? '') : [...new Set(q.answers.map(matchText))].sort().join('|'));
  return `${prompt}\u0001${answer}`;
}
export function validateQuestionInput(x: any): { ok: true; value: QuestionInput } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!x || typeof x !== 'object') return bad('Not a question');
  if (typeof x._error === 'string') return bad(x._error);
  if (typeof x.prompt !== 'string' || !x.prompt.trim()) return bad('No question text found (expected a "prompt" or "question" field)');
  const prompt = typeof x.prompt === 'string' ? x.prompt.trim() : ''; if (prompt.length < 5) return bad('Prompt is too short');
  const common = { prompt, explanation: typeof x.explanation === 'string' ? x.explanation.trim() : '', source: typeof x.source === 'string' && x.source.trim() ? x.source.trim() : undefined };
  if (x.type === 'mc') {
    const options = Array.isArray(x.options) ? x.options.map((o: unknown) => String(o).trim()) : [];
    if (options.length < 2 || options.length > 6 || options.some((o: string) => !o)) return bad('Multiple choice needs 2-6 non-empty options');
    if (new Set(options.map(normalizeText)).size !== options.length) return bad('Options must be different');
    if (!Number.isInteger(x.answer) || x.answer < 0 || x.answer >= options.length) return bad('No correct option is marked, or it is out of range');
    return { ok: true, value: { type: 'mc', ...common, options, answer: x.answer } };
  }
  if (x.type === 'short') {
    const answers = Array.isArray(x.answers) ? x.answers.map((a: unknown) => String(a).trim()).filter(Boolean) : [];
    if (!answers.length) return bad('Short answer needs at least one accepted answer');
    return { ok: true, value: { type: 'short', ...common, answers } };
  }
  return bad('Type must be "mc" or "short"');
}
/** Light cleanup of maths written for LaTeX renderers: "$2^{128}$" becomes "2^128". */
const plainMath = (s: string) => s.replace(/\$([^$\n]{1,200})\$/g, (_, m: string) => m.replace(/\^\{([^{}]*)\}/g, '^$1').replace(/_\{([^{}]*)\}/g, '_$1').replace(/\\(times|cdot)/g, '×').replace(/\\,/g, ' '));
const str = (v: unknown) => (typeof v === 'string' ? plainMath(v.trim()) : typeof v === 'number' ? String(v) : '');
const firstStr = (x: any, keys: string[]) => { for (const k of keys) { const s = str(x?.[k]); if (s) return s; } return ''; };
const truthy = (v: unknown) => v === true || v === 1 || (typeof v === 'string' && /^(true|yes|1|correct)$/i.test(v.trim()));
/**
 * Maps the quiz layouts other tools export onto Focus's own. Examples it accepts:
 *  - Focus: {type, prompt, options, answer, explanation}
 *  - {question, answerOptions:[{text, isCorrect, rationale}], hint} (Gemini / NotebookLM style)
 *  - {question|q|text|title, choices|options|answers: ["..."] or [{text|label|option, correct|isCorrect}], answer|correct|correctAnswer|correct_answer|correctIndex: index, letter ("B") or the option text}
 *  - short answer: {question, answer: "text"} or {question, answers: ["a","b"]} with no options
 * Anything it can't map is passed through unchanged, so the normal checks report what's missing.
 */
export function normalizeQuestionInput(x: any): any {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
  if ((x.type === 'mc' || x.type === 'short') && typeof x.prompt === 'string') return x;
  const prompt = firstStr(x, ['prompt', 'question', 'questionText', 'question_text', 'q', 'text', 'title', 'stem']);
  const rawOpts = [x.options, x.answerOptions, x.answer_options, x.choices, x.alternatives, Array.isArray(x.answers) && x.answers.some((a: any) => a && typeof a === 'object') ? x.answers : null].find(Array.isArray) as any[] | undefined;
  let explanation = firstStr(x, ['explanation', 'rationale', 'feedback', 'reason', 'why']);
  const source = firstStr(x, ['source', 'reference']);
  const hint = firstStr(x, ['hint']);
  const withHint = (e: string) => (hint && !e.includes(hint) ? (e ? `${e} Hint: ${hint}` : `Hint: ${hint}`) : e);
  if (rawOpts && rawOpts.length) {
    const options = rawOpts.map(o => (o && typeof o === 'object' ? firstStr(o, ['text', 'option', 'label', 'answer', 'value', 'content']) : str(o)));
    let answer = -1;
    const flagged = rawOpts.map((o, i) => (o && typeof o === 'object' && (truthy(o.isCorrect) || truthy(o.correct) || truthy(o.is_correct) || truthy(o.isAnswer)) ? i : -1)).filter(i => i >= 0);
    if (flagged.length > 1) return { type: 'mc', prompt, options, answer: -1, _error: 'More than one option is marked correct' };
    if (flagged.length === 1) answer = flagged[0];
    else {
      const a = [x.answer, x.correct, x.correctAnswer, x.correct_answer, x.correctOption, x.correctIndex, x.correct_index, x.answerIndex].find(v => v !== undefined && v !== null && v !== '');
      if (typeof a === 'number' && Number.isInteger(a)) answer = a >= 0 && a < options.length ? a : -1;
      else if (typeof a === 'string') {
        const t = a.trim(), byText = options.findIndex(o => normalizeText(o) === normalizeText(plainMath(t)));
        if (byText >= 0) answer = byText;
        else if (/^[A-Za-z]$/.test(t)) answer = t.toUpperCase().charCodeAt(0) - 65;
        else if (/^\d+$/.test(t)) answer = Number(t);
      }
    }
    if (!explanation && answer >= 0 && rawOpts[answer] && typeof rawOpts[answer] === 'object') explanation = firstStr(rawOpts[answer], ['rationale', 'explanation', 'feedback', 'reason']);
    return { type: 'mc', prompt, options, answer, explanation: withHint(explanation), source: source || undefined };
  }
  const answers = (Array.isArray(x.answers) ? x.answers : Array.isArray(x.acceptedAnswers) ? x.acceptedAnswers : [x.answer ?? x.correctAnswer ?? x.correct_answer]).map(str).filter(Boolean);
  if (prompt && answers.length) return { type: 'short', prompt, answers, explanation: withHint(explanation), source: source || undefined };
  return { ...x, prompt: x.prompt ?? prompt };
}
/** Finds the list of questions in an imported file: a plain list, or one under a common key such as "questions" or "quiz". */
export function questionListFrom(data: any): unknown {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const k of ['questions', 'quiz', 'items', 'data', 'results', 'cards', 'flashcards']) { const v = data[k]; if (Array.isArray(v)) return v; if (v && typeof v === 'object' && Array.isArray(v.questions)) return v.questions; }
    if (normalizeQuestionInput(data)?.type) return [data];
  }
  return data?.questions;
}
/** Objective grading only: option index, or normalized text / number match against accepted answers. */
export function gradeAnswer(q: Question, response: string | number | null): boolean {
  if (response === null || response === undefined) return false;
  if (q.kind === 'mc') return response === q.answer;
  const r = normalizeText(String(response)); if (!r) return false;
  const num = (s: string) => (/^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null);
  return (q.answer as string[]).some(a => { const n = normalizeText(a); return n === r || (num(n) !== null && num(n) === num(r)); });
}
export const questionText = (q: QuestionInput) => [q.prompt, ...(q.type === 'mc' ? q.options : q.answers), q.explanation ?? ''].join(' ');
export const correctAnswerText = (q: Question) => (q.kind === 'mc' ? (q.options as string[])[q.answer as number] : (q.answer as string[]).join(' / '));
