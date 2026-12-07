import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 11, 4, 12), H = C.HOUR;
function replica() { const d = C.emptyGateData(), clock = { t: t0 }; const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false }); c.addSite('a.com', true); return { d, c, clock }; }
const mc = (tag: string, i: number) => ({ type: 'mc', prompt: `Material ${tag}: explain item ${i} in context`, options: [`right ${tag}${i}`, `wrong ${tag}${i}`], answer: 0 });
const mat = (tag: string, n: number) => Array.from({ length: n }, (_, i) => mc(tag, i));
type R = ReturnType<typeof replica>;
const cur = (r: R) => r.d.bank.find(q => q.id === r.d.activeQuiz!.questionIds[r.d.activeQuiz!.index])!;
/** Answers the whole quiz: `plan(i, prompt)` returns 'right', 'wrong' or 'skip' (lets the 30 s run out). */
function take(r: R, plan: (i: number, prompt: string) => 'right' | 'wrong' | 'skip') {
  for (let i = 0; r.d.activeQuiz; i++) { const a = r.d.activeQuiz; if (a.awaiting) { r.c.continueQuiz(); continue; } const p = plan(i, cur(r).prompt);
    if (p === 'skip') { r.clock.t += 35_000; r.c.tick(); } /* past the 30 s limit plus the 1.5 s feedback */ else r.c.answerQuiz(p === 'right' ? 0 : 1, a.index); }
  return r.d.lastResult!;
}
const prompts = (r: R) => r.d.activeQuiz!.questionIds.map(id => r.d.bank.find(q => q.id === id)!.prompt);

describe('question states inside a material batch', () => {
  it('a passing quiz keeps correct answers out for 60 hours; missed ones stay due and come first; unanswered ones stay eligible', () => {
    const r = replica(); r.c.addQuestions(mat('A', 40), 'A'); r.c.startQuiz('a.com'); const first = prompts(r); expect(first).toHaveLength(20); // the existing maximum quiz length
    const res = take(r, i => (i === 0 ? 'wrong' : i === 1 ? 'skip' : 'right')); expect(res).toMatchObject({ verdict: 'pass', correct: 18, total: 20 });
    expect(r.c.quizView().batch.current).toMatchObject({ total: 40, cleared: 18, missed: 1 }); expect(r.c.quizView().bank.usable).toBe(22);
    r.c.startQuiz('a.com'); const second = prompts(r); expect(second).toHaveLength(22); expect(r.d.activeQuiz!.checkpoint).toBe(20); expect(second).toContain(first[0]); // 22 eligible: the existing finish-the-set flow expect(second.filter(p => first.slice(2).includes(p))).toEqual([]); // no correct repeats
    expect(res.message).toMatch(/missed come back until you answer them correctly/);
  });
  it('a failed quiz makes the whole batch due again, including what was answered correctly in it, and the retake uses the batch', () => {
    const r = replica(); r.c.addQuestions(mat('A', 25), 'A'); r.c.startQuiz('a.com'); const res = take(r, i => (i < 20 ? 'right' : 'wrong')); // 20/25 = 80%: a retry
    expect(res.verdict).toBe('retry'); expect(res.message).toMatch(/retake it now.*due again/); expect(r.c.quizView().batch.current).toMatchObject({ cleared: 0 });
    r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(25); // the same material, all of it
  });
  it('the batch is passed only when every question has been answered correctly; it is then retired and fresh material is invited', () => {
    const r = replica(); r.c.addQuestions(mat('A', 10), 'A'); r.c.startQuiz('a.com'); take(r, i => (i === 0 ? 'wrong' : 'right'));
    expect(r.d.bank).toHaveLength(10); expect(r.d.lastResult).toMatchObject({ verdict: 'pass', batchFinished: false, inviteFresh: false });
    r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(1); take(r, () => 'right'); // the missed one, answered correctly
    expect(r.d.lastResult).toMatchObject({ verdict: 'perfect', batchFinished: true, inviteFresh: true }); expect(r.d.lastResult!.message).toMatch(/Add fresh material/);
    expect(r.d.bank).toHaveLength(0); expect(() => r.c.startQuiz('a.com')).toThrow(/Add study material/);
  });
  it('a perfect score on part of a larger batch does not invite fresh material', () => {
    const r = replica(); r.c.addQuestions(mat('A', 45), 'A'); r.c.startQuiz('a.com'); expect(take(r, () => 'right')).toMatchObject({ verdict: 'perfect', batchFinished: false, inviteFresh: false });
  });
  it('a quiz never pads itself with correctly answered questions; it uses the eligible set and grades against its size', () => {
    const r = replica(); r.c.addQuestions(mat('A', 25), 'A'); r.c.startQuiz('a.com'); take(r, i => (i < 3 ? 'wrong' : 'right')); // 22/25 pass
    r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(3); take(r, i => (i < 2 ? 'right' : 'wrong'));
    expect(r.d.lastResult).toMatchObject({ total: 3, correct: 2, verdict: 'cooldown' }); // 2/3 = 67%: graded against 3 with the 85% rule
  });
  it('cooldowns from a pass still run out after a later failure resets the batch', () => {
    const r = replica(); r.c.addQuestions(mat('A', 30), 'A'); r.c.startQuiz('a.com'); take(r, () => 'right'); // 20 cleared (cooling 60 h)
    r.c.startQuiz('a.com'); take(r, () => 'wrong'); expect(r.c.quizView().batch.current).toMatchObject({ cleared: 0 }); // failed: all due again
    r.clock.t += 2 * H + 1; expect(r.c.quizView().bank.usable).toBe(10); // the 20 answered correctly in the passing quiz wait out their 60 hours
    r.clock.t = t0 + 60 * H + 1; expect(r.c.quizView().bank.usable).toBe(30);
  });
  it('stopping at the checkpoint with a grace unlock changes no question state', () => {
    const r = replica(); r.c.addQuestions(mat('A', 25), 'A'); r.c.startQuiz('a.com'); for (let i = 0; i < 20; i++) r.c.answerQuiz(0, r.d.activeQuiz!.index); r.c.stopQuiz();
    expect(r.d.lastResult!.verdict).toBe('grace'); expect(r.c.quizView().batch.current).toMatchObject({ cleared: 0 }); expect(r.c.quizView().bank.usable).toBe(25);
  });
});

describe('material retention and staging', () => {
  it('an unpassed batch never expires: it is still quizzed after 2.5 days and more', () => {
    const r = replica(); r.c.addQuestions(mat('A', 25), 'A'); r.clock.t += 10 * 24 * H; r.c.startQuiz('a.com'); expect(prompts(r).every(p => p.startsWith('Material A'))).toBe(true);
    expect(r.c.quizView().batch.current!.overdue).toBe(true);
  });
  it('new material added meanwhile waits; the old batch and its due questions stay until passed, then the new one is released', () => {
    const r = replica(); r.c.addQuestions(mat('A', 10), 'A'); r.c.startQuiz('a.com'); take(r, i => (i === 0 ? 'wrong' : 'right'));
    r.c.addQuestions(mat('B', 10), 'B'); expect(r.c.quizView().batch).toMatchObject({ staged: 1, current: { label: 'A' } });
    r.c.startQuiz('a.com'); expect(prompts(r).every(p => p.startsWith('Material A'))).toBe(true); take(r, () => 'right');
    expect(r.d.lastResult).toMatchObject({ batchFinished: true, inviteFresh: false }); expect(r.d.lastResult!.message).toMatch(/next material is ready/);
    expect(r.c.quizView().batch).toMatchObject({ staged: 0, current: { label: 'B', total: 10, cleared: 0 } }); expect(r.d.bank.every(q => q.prompt.startsWith('Material B'))).toBe(true);
  });
  it('questions typed one by one join the newest open batch', () => {
    const r = replica(); r.c.addQuestions(mat('A', 5), 'A'); r.c.addQuestions(mat('B', 5), 'B');
    r.c.addQuestions([mc('typed', 1)], 'Manual entry', undefined, { join: true }); expect(r.c.quizView().batch.staged).toBe(1);
    const typed = r.d.bank.find(q => q.prompt.includes('typed'))!, b = r.d.bank.find(q => q.prompt.startsWith('Material B'))!; expect(C.batchOf(typed)).toBe(C.batchOf(b));
    expect(C.routeAction(r.c, new C.FocusCore(r.d, { now: () => r.clock.t, commit() {} }), 'addQuestions', { inputs: [mc('typed', 2)], label: 'Manual entry', join: true })).toMatchObject({ ok: true });
    expect(C.batchOf(r.d.bank.find(q => q.prompt.includes('typed') && q.prompt.includes('2'))!)).toBe(C.batchOf(b));
  });
});

describe('duplicates share one quiz identity', () => {
  it('a copy in newer material cannot bypass the 60-hour rule', () => {
    const r = replica(); r.c.addQuestions(mat('A', 10), 'A'); r.c.addQuestions([mc('A', 0), mc('A', 1), ...mat('B', 3)], 'B (with two copies from A)');
    r.c.startQuiz('a.com'); take(r, () => 'right'); expect(r.d.lastResult!.batchFinished).toBe(true);
    expect(r.c.quizView().batch.current).toMatchObject({ total: 5 }); expect(r.c.quizView().bank.usable).toBe(3); // the two copies are cooling down
    r.c.startQuiz('a.com'); expect(prompts(r).some(p => /item [01] /.test(p) && p.startsWith('Material A'))).toBe(false); take(r, () => 'right');
    expect(r.d.lastResult!.batchFinished).toBe(false); r.clock.t = t0 + 60 * H + 1; expect(r.c.quizView().bank.usable).toBe(2);
  });
  it('copies within one batch are asked once and answered once', () => {
    const r = replica(); r.c.addQuestions([...mat('A', 4), mc('A', 0), mc('A', 0)], 'A'); r.c.startQuiz('a.com'); expect(r.d.activeQuiz!.questionIds).toHaveLength(4);
    take(r, () => 'right'); expect(r.d.lastResult!.batchFinished).toBe(true); expect(r.d.bank).toHaveLength(0);
  });
  it('the 10-copy cap still applies to imports', () => {
    const r = replica(); expect(r.c.addQuestions(Array.from({ length: 12 }, () => mc('A', 0)), 'A')).toMatchObject({ added: 10, rejected: [{ number: 11 }, { number: 12 }] });
  });
});

describe('sync of batch state', () => {
  it('keeps the newest state of each question pair and each batch', () => {
    const a = replica(), b = replica(); a.c.addQuestions(mat('A', 10), 'A'); b.c.applySync(a.c.toSync()); a.c.startQuiz('a.com'); take(a, () => 'right');
    b.c.applySync(a.c.toSync()); expect(b.d.bank).toHaveLength(0); expect(Object.values(b.d.batches).every(x => x.retiredAt !== null)).toBe(true); expect(Object.keys(b.d.qstate)).toHaveLength(10);
  });
});
