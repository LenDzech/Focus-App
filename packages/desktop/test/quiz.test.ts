import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store'; import { handleAction } from '../src/actions';

const t0 = Date.UTC(2026, 10, 25, 12);
const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
const batch = (tag: string, n: number) => Array.from({ length: n }, (_, i) => ({ type: 'mc', prompt: `Explain term${tag}x${i} in context alpha${tag}x${i}`, options: [`right${tag}x${i}`, `wrong${tag}x${i}`, `other${tag}x${i}`], answer: 0, explanation: `EXPL-SECRET-${tag}${i}`, source: 'notes.md p.1' }));
function setup(n = 200, sites = ['a.com']) {
  const store = mem(), clock = { t: t0 }, e = new Engine(store, () => clock.t); sites.forEach(s => e.addSite(s, true));
  if (n) e.addQuestions(batch('A', n), 'Test'); return { store, clock, e, restart: () => new Engine(store, () => clock.t) };
}
/** Answers every question; the first `correct` are right (the bank's right answer is always option 0). */
function take(e: Engine, correct: number) {
  let given = 0;
  while (e.snapshot().quiz.active) { const a = e.snapshot().quiz.active!; if (a.checkpoint) { e.core.continueQuiz(); continue; } e.answerQuiz(given++ < correct ? 0 : 1, a.index); } // a set under 30 that pauses at its checkpoint: finish it
  return e.s.lastResult!;
}

describe('question bank (manual mode)', () => {
  it('validates, caps repeated question-and-answer pairs at 10, and never exposes answers or explanations during a quiz', () => {
    const { e } = setup(0);
    expect(() => e.addQuestions([{ type: 'mc', prompt: 'ok prompt here', options: ['a'], answer: 0 }])).toThrow(/Question 1/);
    expect(e.addQuestions(batch('A', 30))).toMatchObject({ added: 30, skippedDuplicates: 0, rejected: [] });
    for (let i = 2; i <= 10; i++) expect(e.addQuestions(batch('A', 30))).toMatchObject({ added: 30 }); expect(e.s.bank).toHaveLength(300);
    expect(() => e.addQuestions(batch('A', 30))).toThrow(/Nothing was added\. Question 1 .*10 times/); expect(e.s.bank).toHaveLength(300);
    e.startQuiz('a.com'); const json = JSON.stringify(e.snapshot()); expect(json).not.toContain('EXPL-SECRET'); expect(json).not.toContain('"explanation"'); expect(JSON.stringify(e.snapshot().quiz.active)).not.toMatch(/"answer"/);
    expect(e.snapshot().quiz.active).toMatchObject({ count: 20, index: 0, mode: 'normal' });
  });
  it('accepts similar material (no fuzzy check) and unused questions can be edited or removed, used ones are locked', () => {
    const { e } = setup(30); const similar = batch('A', 30).map(q => ({ ...q, prompt: q.prompt + ' again' }));
    expect(e.addQuestions(similar)).toMatchObject({ added: 30 }); e.s.bank.splice(30); // keep the original 30 for the rest of this test
    const id = e.s.bank[0].id; const q = e.getQuestion(id) as any; e.updateQuestion(id, { ...q, prompt: 'Rewritten prompt for editing test' }); expect(e.s.bank[0].prompt).toContain('Rewritten');
    e.removeQuestion(e.s.bank[1].id); expect(e.s.bank).toHaveLength(29);
    e.startQuiz('a.com'); e.answerQuiz(0, 0); const used = e.s.bank.find(x => x.usedBefore)!; expect(() => e.getQuestion(used.id)).toThrow(/locked/);
  });
  it('imports JSON', () => {
    const { e } = setup(0); expect(e.importQuestions(JSON.stringify({ questions: batch('B', 5) }))).toMatchObject({ added: 5 }); expect(() => e.importQuestions('{oops')).toThrow(/valid JSON/);
    const other = setup(0).e, file = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../core/test/fixtures/answerOptions-quiz.json'), 'utf8');
    expect(other.importQuestions(file)).toMatchObject({ added: 10 });
  });
});

describe('quiz outcomes and unlocks', () => {
  it('needs material: none blocks the quiz; an unpassed material never expires', () => {
    const { e, clock } = setup(0); expect(() => e.startQuiz('a.com')).toThrow(/Add study material/);
    e.addQuestions(batch('A', 30)); clock.t += 61 * C.HOUR; e.tick();
    expect(e.snapshot().quiz.availability).toMatchObject({ normalQuiz: true }); e.startQuiz('a.com'); expect(e.snapshot().quiz.active).not.toBeNull();
  });
  it('18/20 unlocks only the requested site for the normal hour, then re-blocks', () => {
    const { e, clock } = setup(200, ['a.com', 'b.com']); e.startQuiz('a.com'); const r = take(e, 18);
    expect(r).toMatchObject({ verdict: 'pass', unlock: 'site', correct: 18, total: 20 });
    const g = () => e.gateSnapshot(); expect(C.isBlocked('a.com', g(), clock.t)).toBe(false); expect(C.isBlocked('b.com', g(), clock.t)).toBe(true);
    clock.t += 59 * C.MIN; e.tick(); expect(C.isBlocked('a.com', g(), clock.t)).toBe(false); clock.t += C.MIN; e.tick(); expect(C.isBlocked('a.com', g(), clock.t)).toBe(true); expect(e.s.unlocks.siteUnlocks).toEqual({});
  });
  it('20/20 unlocks every site for 30 minutes', () => {
    const { e, clock } = setup(200, ['a.com', 'b.com']); e.startQuiz('a.com'); expect(take(e, 20)).toMatchObject({ verdict: 'perfect', unlock: 'all' });
    expect(['a.com', 'b.com'].map(d => C.isBlocked(d, e.gateSnapshot(), clock.t))).toEqual([false, false]);
    clock.t += 30 * C.MIN; expect(C.isBlocked('b.com', e.gateSnapshot(), clock.t)).toBe(true);
  });
  it('Focus Mode: 19/20 unlocks nothing, 20/20 unlocks all', () => {
    const { e, clock } = setup(200); e.startFocus(); e.startQuiz('a.com'); expect(take(e, 19)).toMatchObject({ verdict: 'pass', unlock: 'none' });
    expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(true); e.startQuiz('a.com'); expect(take(e, 20).unlock).toBe('all');
  });
  it('16/20 is a retry: the whole material is due again and is retaken, with no cooldown', () => {
    const { e } = setup(20); e.startQuiz('a.com'); const first = [...e.s.activeQuiz!.questionIds].sort(); expect(take(e, 16)).toMatchObject({ verdict: 'retry', cooldownStarted: false });
    expect(e.snapshot().quiz.bank.usable).toBe(20); e.startQuiz('a.com'); expect([...e.s.activeQuiz!.questionIds].sort()).toEqual(first);
  });
  it('after a pass, correct answers cool for 60 hours and the rest of the material is quizzed at 85% rounded up', () => {
    const { e, clock } = setup(40, ['a.com', 'b.com']); e.startQuiz('a.com'); expect(e.snapshot().quiz.active).toMatchObject({ count: 20 }); expect(take(e, 18)).toMatchObject({ verdict: 'pass', batchFinished: false });
    expect(e.snapshot().quiz.bank.usable).toBe(22); e.startQuiz('b.com'); const a = e.snapshot().quiz.active!; expect(a).toMatchObject({ count: 22 }); // under 30 left: the whole remainder, with the usual checkpoint
    take(e, 20); expect(e.snapshot().quiz.bank.usable).toBe(2);
    clock.t += 2 * C.HOUR; e.tick(); // the site unlock has lapsed
    e.startQuiz('a.com'); expect(e.snapshot().quiz.active).toMatchObject({ count: 2 }); // missed ones come first
    expect(take(e, 2)).toMatchObject({ verdict: 'perfect', batchFinished: true, inviteFresh: true });
    expect(() => e.startQuiz('b.com')).toThrow(/Add study material/); clock.t += 61 * C.HOUR; e.tick(); expect(e.s.bank).toHaveLength(0);
  });
});

describe('timing', () => {
  it('a late answer is discarded, lapsed questions are unanswered, and nothing pauses', () => {
    const { e, clock } = setup(); e.startQuiz('a.com'); clock.t += 31_000; e.tick(); expect(e.snapshot().quiz.active!.index).toBe(1);
    e.answerQuiz(0, 0); expect(e.s.activeQuiz!.answers[0]).toBeNull(); expect(e.s.activeQuiz!.answers[1]).toBeNull();
    expect(e.snapshot().quiz.active!.remainingMs).toBe(29_000);
  });
  it('closing the app mid-quiz cannot pause it: on restart everything lapsed counts wrong and the cooldown starts', () => {
    const { e, clock, restart } = setup(); e.startQuiz('a.com'); e.answerQuiz(0, 0); clock.t += 20 * C.MIN;
    const e2 = restart(); expect(e2.s.activeQuiz).toBeNull(); expect(e2.s.lastResult).toMatchObject({ verdict: 'cooldown', correct: 1, cooldownStarted: true });
    expect(e2.snapshot().quiz.cooldownStatus).toBe('cooling');
  });
});

describe('cooldown and harder quiz', () => {
  it('<=75% starts a persistent two-hour cooldown that blocks quizzes but not the emergency bypass', () => {
    const { e, clock, restart } = setup(); e.startQuiz('a.com'); expect(take(e, 15)).toMatchObject({ verdict: 'cooldown', cooldownStarted: true });
    clock.t += C.HOUR; const e2 = restart(); expect(e2.snapshot().quiz.cooldownRemainingMs).toBe(C.HOUR); expect(() => e2.startQuiz('a.com')).toThrow(/Cooldown active/);
    expect(e2.snapshot().quiz.availability).toMatchObject({ normalQuiz: false, hardQuiz: false, emergencyBypass: true });
    e2.startFocus(); e2.stop(); expect(e2.snapshot().quiz.cooldownStatus).toBe('cooling'); // breaks/focus never reset it
    expect(e2.gateSnapshot().quiz).toMatchObject({ cooldownUntil: t0 + 2 * C.HOUR, hardQuizDue: true });
  });
  it('after the cooldown a 30-question quiz needing 28 is required; passing unlocks the site and clears it', () => {
    const { e, clock } = setup(); e.startQuiz('a.com'); take(e, 10); clock.t += 2 * C.HOUR; e.tick();
    expect(e.snapshot().quiz.availability).toMatchObject({ hardQuiz: true, normalQuiz: false });
    e.startQuiz('a.com'); expect(e.snapshot().quiz.active).toMatchObject({ mode: 'hard', count: 30, required: 28 });
    expect(take(e, 28)).toMatchObject({ verdict: 'pass', unlock: 'site' }); expect(e.snapshot().quiz.cooldownStatus).toBe('none');
  });
  it('failing the harder quiz gives one immediate retry with new questions; failing again restarts the cooldown', () => {
    const { e, clock } = setup(); e.startQuiz('a.com'); take(e, 10); clock.t += 2 * C.HOUR; e.tick();
    e.startQuiz('a.com'); const first = [...e.s.activeQuiz!.questionIds]; expect(take(e, 27)).toMatchObject({ verdict: 'hard-retry', hardRetryNext: true });
    e.startQuiz('a.com'); expect(e.s.activeQuiz!.questionIds.some(id => first.includes(id))).toBe(false); expect(take(e, 20)).toMatchObject({ verdict: 'cooldown' });
    expect(e.snapshot().quiz.cooldownStatus).toBe('cooling'); clock.t += 2 * C.HOUR; e.tick(); expect(e.snapshot().quiz.cooldownStatus).toBe('hard-quiz-due'); expect(e.snapshot().quiz.hardAttempt).toBe(1);
  });
  it('perfect on the harder quiz unlocks everything; with fewer than 30 in the material it uses them all, needing 28/30 rounded up', () => {
    const a = setup(); a.e.startQuiz('a.com'); take(a.e, 10); a.clock.t += 2 * C.HOUR; a.e.tick(); a.e.startQuiz('a.com'); expect(take(a.e, 30).unlock).toBe('all');
    const b = setup(40); b.e.startQuiz('a.com'); take(b.e, 10); b.clock.t += 2 * C.HOUR; b.e.tick(); b.e.startQuiz('a.com'); expect(b.e.snapshot().quiz.active).toMatchObject({ count: 30, required: 28 });
    const c = setup(25); c.e.startQuiz('a.com'); take(c.e, 10); c.clock.t += 2 * C.HOUR; c.e.tick(); c.e.startQuiz('a.com'); expect(c.e.snapshot().quiz.active).toMatchObject({ count: 25, required: 24 }); // the failed material is retaken whole
  });
});

describe('emergency bypass', () => {
  it('needs a reason and a five-minute wait, is capped at three hours, records the reason, then blocking returns', () => {
    const { e, clock } = setup(0); expect(() => e.requestEmergency(' ')).toThrow();
    e.requestEmergency('Need the bank site for work'); expect(e.snapshot().quiz.emergency.waitRemainingMs).toBe(5 * C.MIN); expect(() => e.activateEmergency(C.HOUR)).toThrow(/wait/);
    clock.t += 5 * C.MIN; expect(() => e.activateEmergency(10 * C.HOUR)).toThrow(/Confirm/); expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(true);
    expect(handleAction(e, 'emergencyActivate', { ms: C.HOUR })).toMatchObject({ ok: false }); e.activateEmergency(10 * C.HOUR, true); expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(false);
    expect(e.s.emergency.log[0]).toMatchObject({ reason: 'Need the bank site for work', ms: 3 * C.HOUR }); expect(e.snapshot().quiz.emergency.activeUntil).toBe(clock.t + 3 * C.HOUR);
    clock.t += 3 * C.HOUR; expect(C.isBlocked('a.com', e.gateSnapshot(), clock.t)).toBe(true);
  });
  it('is available during a cooldown', () => {
    const { e } = setup(); e.startQuiz('a.com'); take(e, 5); e.requestEmergency('urgent'); expect(e.snapshot().quiz.emergency.hasPending).toBe(true);
  });
});

describe('actions and settings', () => {
  it('routes through handleAction and returns errors instead of throwing; validates quiz settings', () => {
    const { e } = setup(30);
    expect(handleAction(e, 'quizStart', { site: 'a.com' })).toEqual({ ok: true, value: undefined });
    expect(handleAction(e, 'quizStart', { site: 'a.com' })).toMatchObject({ ok: false }); expect(handleAction(e, 'nope', {})).toMatchObject({ ok: false });
    expect(handleAction(e, 'settings', { quizLength: 19 })).toMatchObject({ ok: false }); expect(handleAction(e, 'settings', { siteUnlockMs: 4 * C.HOUR })).toMatchObject({ ok: false });
    expect(handleAction(e, 'settings', { quizLength: 40, siteUnlockMs: 3 * C.HOUR })).toMatchObject({ ok: true });
  });
});
