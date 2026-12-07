import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 11, 3, 12);
function replica(o: { focus?: boolean } = {}) { const d = C.emptyGateData(), clock = { t: t0 }, focus = { on: !!o.focus }; const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => focus.on }); c.addSite('a.com', true); c.addSite('b.com', true); return { d, c, clock, focus }; }
const mc = (i: number, extra: Partial<{ prompt: string; options: string[]; answer: number; explanation: string }> = {}) => ({ type: 'mc', prompt: `Explain term number ${i} in context`, options: [`right ${i}`, `wrong ${i}`], answer: 0, explanation: 'e', ...extra });
const set = (n: number, from = 0) => Array.from({ length: n }, (_, i) => mc(from + i));
/** Answers the current question right (0) or wrong (1). */
const answer = (r: ReturnType<typeof replica>, right: boolean) => r.c.answerQuiz(right ? 0 : 1, r.d.activeQuiz!.index);

describe('duplicates: question + answer, normalized', () => {
  const key = (x: any) => C.matchKey(C.validateQuestionInput(x).ok ? (C.validateQuestionInput(x) as any).value : x);
  it('ignores case, spacing, accents and trailing punctuation in the question and the answer', () => {
    expect(key(mc(1, { prompt: '  EXPLAIN term   number 1 in context?? ' }))).toBe(key(mc(1)));
    expect(key(mc(1, { prompt: 'Explain term number 1 in context.', options: ['Right 1.', 'other'] }))).toBe(key(mc(1)));
    expect(key({ type: 'short', prompt: 'Port of SSH', answers: ['22', 'twenty-two'] })).toBe(key({ type: 'short', prompt: 'port of ssh?', answers: ['Twenty-Two.', '22'] }));
    expect(key({ type: 'short', prompt: 'Café rule', answers: ['x'] })).toBe(key({ type: 'short', prompt: 'cafe rule', answers: ['X'] }));
  });
  it('explanations, sources, wrong options and option order do not matter', () => {
    expect(key(mc(1, { explanation: 'a totally different explanation' }))).toBe(key(mc(1)));
    expect(key(mc(1, { options: ['another wrong one', 'right 1', 'third'], answer: 1 }))).toBe(key(mc(1)));
  });
  it('a different correct answer, or different wording, is a different item: no fuzzy or same-topic matching', () => {
    expect(key(mc(1, { answer: 1 }))).not.toBe(key(mc(1)));
    expect(key(mc(1, { prompt: 'Explain the term number 1 in context' }))).not.toBe(key(mc(1)));
    expect(key({ type: 'short', prompt: 'What is DNS?', answers: ['name resolution'] })).not.toBe(key({ type: 'short', prompt: 'What does DNS do?', answers: ['name resolution'] }));
  });
});

describe('duplicates: at most 10 per question-and-answer, across the bank and the import', () => {
  it('keeps up to 10 copies of one pair and refuses only the extra incoming ones, saying which and why', () => {
    const r = replica(); const res = r.c.addQuestions(Array.from({ length: 12 }, () => mc(1)));
    expect(res).toMatchObject({ added: 10, skippedDuplicates: 2, rejected: [{ number: 11, copies: 10 }, { number: 12, copies: 10 }] });
    expect(res.summary).toMatch(/Added 10 questions\. Not added \(2\): Question 11 \("Explain term number 1 in context"\): this question with this answer is already in your questions 10 times \(the limit is 10\)\./);
    expect(new Set(r.d.bank.map(q => q.id)).size).toBe(10); // copies get their own ids
  });
  it('counts what is already in the bank, which is never changed or removed', () => {
    const r = replica(); r.c.addQuestions(Array.from({ length: 8 }, () => mc(1, { explanation: 'old' }))); const before = JSON.stringify(r.d.bank);
    const res = r.c.addQuestions(Array.from({ length: 5 }, (_, i) => mc(1, { explanation: `new ${i}`, ...(i % 2 ? { prompt: 'explain TERM number 1 in context.' } : {}) })));
    expect(res).toMatchObject({ added: 2, rejected: [{ number: 3, copies: 10 }, { number: 4, copies: 10 }, { number: 5, copies: 10 }] });
    expect(JSON.stringify(r.d.bank.slice(0, 8))).toBe(before); expect(r.d.bank).toHaveLength(10);
  });
  it('a mixed import: fresh questions are added even though some items are refused as duplicates', () => {
    const r = replica(); r.c.addQuestions(Array.from({ length: 10 }, () => mc(1)));
    const res = r.c.addQuestions([mc(1), ...set(4, 100), mc(1, { prompt: 'EXPLAIN term number 1 in context!' }), mc(1, { answer: 1 })]);
    expect(res.added).toBe(5); expect(res.rejected.map(x => x.number)).toEqual([1, 6]); // the item with a different answer is new
    expect(r.d.bank.filter(q => /number 10\d/.test(q.prompt))).toHaveLength(4);
  });
  it('an import made only of capped duplicates adds nothing and explains why', () => {
    const r = replica(); r.c.addQuestions(Array.from({ length: 10 }, () => mc(1))); const before = JSON.stringify(r.d.bank);
    expect(() => r.c.addQuestions([mc(1), mc(1)])).toThrow(/Nothing was added\. Question 1 .* already in your questions 10 times/); expect(JSON.stringify(r.d.bank)).toBe(before);
  });
  it('the JSON import uses the same rule, and editing cannot push a pair over the cap', () => {
    const r = replica(); expect(r.c.importQuestions(JSON.stringify(Array.from({ length: 11 }, () => ({ question: 'What is port 22 for?', answerOptions: [{ text: 'SSH', isCorrect: true }, { text: 'FTP', isCorrect: false }] }))))).toMatchObject({ added: 10, rejected: [{ number: 11 }] });
    r.c.addQuestions([mc(2)]); const other = r.d.bank.find(q => q.prompt.includes('number 2'))!;
    expect(() => r.c.updateQuestion(other.id, { type: 'mc', prompt: 'What is port 22 for?', options: ['FTP', 'ssh'], answer: 1 })).toThrow(/10 times/);
  });
  it('a quiz shows each question-and-answer at most once, and copies count once toward the set size', () => {
    const r = replica(); r.c.addQuestions([...set(25), ...Array.from({ length: 6 }, () => mc(0))]); r.c.startQuiz('a.com');
    const q = r.d.activeQuiz!, prompts = q.questionIds.map(id => r.d.bank.find(x => x.id === id)!.prompt); expect(new Set(prompts).size).toBe(prompts.length); expect(prompts).toHaveLength(25);
  });
});

describe('fewer than 30 valid questions: graded against the actual number', () => {
  it('12 questions: a 12-question quiz; 85% rounded up = 11 correct passes, other rules unchanged', () => {
    const go = (right: number) => { const r = replica(); r.c.addQuestions(set(12)); r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(12); expect(r.d.activeQuiz!.checkpoint).toBeNull(); for (let i = 0; i < 12; i++) answer(r, i < right); return r; };
    expect(go(11).d.lastResult).toMatchObject({ total: 12, verdict: 'pass', unlock: 'site' }); expect(go(12).d.lastResult).toMatchObject({ verdict: 'perfect', unlock: 'all' });
    expect(go(10).d.lastResult).toMatchObject({ verdict: 'retry', unlock: 'none' }); expect(go(9).d.lastResult).toMatchObject({ verdict: 'cooldown', cooldownStarted: true });
  });
  it('30 or more keeps the usual quiz length and rules', () => {
    const r = replica(); r.c.addQuestions(set(30)); r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(20); expect(r.d.activeQuiz!.checkpoint).toBeNull();
    for (let i = 0; i < 20; i++) answer(r, i < 17); expect(r.d.lastResult).toMatchObject({ total: 20, verdict: 'pass' });
  });
  it('the harder quiz scales the 28-of-30 rule to the set (it retakes the failed material: 20 questions need 19)', () => {
    const r = replica(); r.c.addQuestions(set(20)); r.c.startQuiz('a.com'); for (let i = 0; i < 20; i++) answer(r, i < 10); expect(r.d.cooldown.hardQuizDue).toBe(true);
    r.c.addQuestions(set(20, 200)); r.clock.t += 2 * C.HOUR + 1; r.c.startQuiz('a.com'); // the new material waits; the failed one is retaken
    expect(r.d.activeQuiz).toMatchObject({ mode: 'hard', required: 19 }); expect(r.d.activeQuiz!.questionIds).toHaveLength(20);
    for (let i = 0; i < 20; i++) answer(r, i < 19); expect(r.d.lastResult).toMatchObject({ mode: 'hard', verdict: 'pass', unlock: 'site' });
  });
  it('the normal site unlock is at least an hour; older shorter settings are raised', () => {
    const r = replica(); expect(() => r.c.updateQuizSettings({ siteUnlockMs: 10 * C.MIN })).toThrow(/1 to 3 hours/); r.d.quizSettings.siteUnlockMs = 10 * C.MIN; // saved by an older version
    r.c.addQuestions(set(12)); r.c.startQuiz('a.com'); for (let i = 0; i < 12; i++) answer(r, i < 11); expect(r.d.unlocks.siteUnlocks['a.com']).toBe(t0 + 60 * C.MIN);
  });
});

describe('completing the full set (25 questions, quiz length 20)', () => {
  const start = (o: { focus?: boolean } = {}) => { const r = replica(o); r.c.addQuestions(set(25)); r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(25); expect(r.d.activeQuiz!.checkpoint).toBe(20); return r; };
  it('after 20 right answers it pauses and encourages finishing the other 5; no time runs meanwhile', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, true);
    expect(r.d.activeQuiz).toMatchObject({ awaiting: true, index: 20 }); r.clock.t += 10 * C.MIN;
    const a = r.c.quizView().active!; expect(a.checkpoint).toEqual({ answered: 20, remaining: 5, total: 25, passMark: 22, graceMinutes: 30, fullMinutes: 60 }); expect(a.question.prompt).toBe(''); // the next question is not shown yet
    expect(r.c.answerQuiz(0, 20)).toMatchObject({ counted: false }); expect(r.d.activeQuiz!.answers[20]).toBeNull();
  });
  it('stopping there gives only the 30-minute grace unlock for that site; unseen questions stay new and are not revealed', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, true); const unseen = r.d.activeQuiz!.questionIds.slice(20); r.c.stopQuiz();
    expect(r.d.lastResult).toMatchObject({ verdict: 'grace', unlock: 'grace', correct: 20, total: 25, answered: 20, cooldownStarted: false });
    expect(r.d.lastResult!.message).toMatch(/30-minute grace unlock\. Answer all 25 to earn the full 60-minute unlock/);
    expect(r.d.unlocks).toMatchObject({ siteUnlocks: { 'a.com': t0 + 30 * C.MIN }, allUnlockUntil: null }); expect(r.d.cooldown.hardQuizDue).toBe(false);
    expect(r.c.getReview()).toHaveLength(20); expect(r.d.bank.filter(q => unseen.includes(q.id)).every(q => !q.usedBefore)).toBe(true);
  });
  it('finishing all 25 and meeting the usual criteria gives the normal unlock (22 of 25 needed)', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, true); r.c.continueQuiz(); expect(r.c.quizView().active!.checkpoint).toBeNull();
    for (let i = 0; i < 5; i++) answer(r, i < 2); expect(r.d.lastResult).toMatchObject({ correct: 22, total: 25, verdict: 'pass', unlock: 'site' }); expect(r.d.unlocks.siteUnlocks['a.com']).toBe(t0 + 60 * C.MIN);
    const p = start(); for (let i = 0; i < 20; i++) answer(p, true); p.c.continueQuiz(); for (let i = 0; i < 5; i++) answer(p, true); expect(p.d.lastResult).toMatchObject({ verdict: 'perfect', unlock: 'all' });
  });
  it('finishing all 25 below the mark follows the usual retry and cooldown rules', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, true); r.c.continueQuiz(); for (let i = 0; i < 5; i++) answer(r, i < 1); expect(r.d.lastResult).toMatchObject({ correct: 21, verdict: 'retry', unlock: 'none' });
  });
  it('without every presented answer right there is no pause and no stopping early: the set simply continues', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, i !== 3); expect(r.d.activeQuiz).toMatchObject({ awaiting: false, index: 20 }); expect(() => r.c.stopQuiz()).toThrow(/checkpoint/);
    for (let i = 0; i < 5; i++) answer(r, true); expect(r.d.lastResult).toMatchObject({ correct: 24, total: 25, verdict: 'pass' });
  });
  it('during Focus Mode there is no grace unlock: the set continues, and only a perfect full set unlocks', () => {
    const r = start({ focus: true }); for (let i = 0; i < 20; i++) answer(r, true); expect(r.d.activeQuiz!.awaiting).toBe(false);
    for (let i = 0; i < 5; i++) answer(r, true); expect(r.d.lastResult).toMatchObject({ verdict: 'perfect', unlock: 'all' });
  });
  it('the checkpoint is part of the synced quiz state and continue/stop are actions', () => {
    const r = start(); for (let i = 0; i < 20; i++) answer(r, true);
    expect(C.routeGateAction(r.c, 'quizContinue', null)).toEqual({ ok: true, value: undefined }); expect(C.routeGateAction(r.c, 'quizStop', null)).toMatchObject({ ok: false });
  });
});
