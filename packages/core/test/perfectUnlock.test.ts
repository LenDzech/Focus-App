import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 11, 6, 12);
const batch = (tag: string, n: number) => Array.from({ length: n }, (_, i) => ({ type: 'mc', prompt: `Explain term${tag}x${i} in context alpha${tag}x${i}`, options: [`right${tag}x${i}`, `wrong${tag}x${i}`], answer: 0, explanation: 'e' }));
function replica(clock = { t: t0 }) { const d = C.emptyGateData(); const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false }); return { d, c, clock }; }
/** Answers the running quiz: the first `correct` answers right, the rest wrong; continues at a "finish the set" checkpoint. */
const take = (r: ReturnType<typeof replica>, correct: number) => { let n = 0; while (r.d.activeQuiz) { if (r.d.activeQuiz.awaiting) { r.c.continueQuiz(); continue; } r.c.answerQuiz(n++ < correct ? 0 : 1, r.d.activeQuiz.index); } return r.d.lastResult!; };
function setup() { const r = replica(); r.c.addSite('a.com', true); r.c.addSite('b.com', true); r.c.addQuestions(batch('A', 60)); return r; }

describe('a perfect score while a normal unlock is running', () => {
  it('replaces the normal unlock with the perfect-score unlock: no stacking, one unlock left', () => {
    const r = setup(), allMs = r.d.quizSettings.allUnlockMs;
    r.c.startQuiz('a.com'); expect(take(r, 18)).toMatchObject({ verdict: 'pass', unlock: 'site' });
    const normalUntil = r.d.unlocks.siteUnlocks['a.com']; expect(normalUntil).toBe(t0 + C.siteUnlockMsOf(r.d.quizSettings));
    r.clock.t += 5 * C.MIN; r.c.startQuiz('b.com'); expect(take(r, 99)).toMatchObject({ verdict: 'perfect', unlock: 'all' });
    expect(r.d.unlocks.siteUnlocks).toEqual({}); expect(r.d.unlocks.allUnlockUntil).toBe(r.clock.t + allMs);
    expect(r.c.quizView().unlocks).toEqual([{ site: '*', until: r.clock.t + allMs, by: 'quiz' }]); // one unlock, the perfect-score one
    r.clock.t += allMs + C.MIN; r.c.tick(); // the perfect unlock ended; the replaced normal one would still have had time left
    expect(normalUntil).toBeGreaterThan(r.clock.t); expect(C.isUnlocked(r.d.unlocks, 'a.com', r.clock.t)).toBe(false); expect(r.c.quizView().unlocks).toEqual([]);
  });
  it('replaces grace and challenge site unlocks the same way, and leaves other state alone', () => {
    const u = C.grantSiteUnlock(C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 60 * C.MIN), 'b.com', t0, 30 * C.MIN);
    const p = C.grantAllUnlock(u, t0 + C.MIN, 30 * C.MIN);
    expect(p).toEqual({ siteUnlocks: {}, allUnlockUntil: t0 + 31 * C.MIN, replaced: { 'a.com': [t0 + 60 * C.MIN], 'b.com': [t0 + 30 * C.MIN] } });
    expect(C.grantAllUnlock(C.emptyUnlocks(), t0, 30 * C.MIN)).toEqual({ siteUnlocks: {}, allUnlockUntil: t0 + 30 * C.MIN }); // nothing to replace
    expect(C.pruneExpired(p, t0 + 45 * C.MIN)).toEqual({ siteUnlocks: {}, allUnlockUntil: null, replaced: { 'a.com': [t0 + 60 * C.MIN] } });
    expect(C.pruneExpired(p, t0 + 61 * C.MIN)).toEqual({ siteUnlocks: {}, allUnlockUntil: null });
  });
  it('a replaced normal unlock does not come back through sync with the other app, in either merge order', () => {
    const a = setup(); a.c.startQuiz('a.com'); take(a, 18); const b = replica(a.clock); b.c.applySync(a.c.toSync()); // b still has the normal unlock
    expect(b.d.unlocks.siteUnlocks['a.com']).toBeGreaterThan(a.clock.t);
    a.clock.t += 5 * C.MIN; a.c.startQuiz('b.com'); take(a, 99); const sa = a.c.toSync(), sb = b.c.toSync();
    a.c.applySync(sb); b.c.applySync(sa);
    for (const r of [a, b]) { expect(r.d.unlocks.siteUnlocks).toEqual({}); expect(r.d.unlocks.allUnlockUntil).toBe(a.clock.t + a.d.quizSettings.allUnlockMs); }
    expect(C.canon(a.c.toSync())).toBe(C.canon(b.c.toSync()));
  });
  it('a normal unlock earned after the perfect one is kept', () => {
    const u = C.grantAllUnlock(C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 60 * C.MIN), t0 + C.MIN, 30 * C.MIN);
    const later = C.grantSiteUnlock(u, 'a.com', t0 + 40 * C.MIN, 60 * C.MIN); expect(later.siteUnlocks['a.com']).toBe(t0 + 100 * C.MIN);
    const a = replica(), b = replica(); a.d.unlocks = later; b.d.unlocks = u; a.c.applySync(b.c.toSync()); expect(a.d.unlocks.siteUnlocks['a.com']).toBe(t0 + 100 * C.MIN);
  });
});

describe('what opened each site', () => {
  it('quiz unlocks are marked quiz, challenge unlocks challenge; unknown (another device) counts as quiz', () => {
    const d = C.emptyGateData(), c = new C.GateCore(d, { now: () => 1_800_000_000_000, commit() {}, focus: () => false }); c.addSite('a.com', true); c.addSite('b.com', true);
    d.unlocks.siteUnlocks['a.com'] = 1_800_000_000_000 + 3_600_000; d.unlockBy = { 'a.com': 'challenge' }; d.unlocks.siteUnlocks['b.com'] = 1_800_000_000_000 + 3_600_000;
    expect(c.quizView().unlocks.map(u => [u.site, u.by])).toEqual([['a.com', 'challenge'], ['b.com', 'quiz']]);
  });
});

describe('removing a blocked site', () => {
  it('clears its unlock and countdown too; an unlock synced back for a site no longer listed is not shown', () => {
    const t = 1_800_000_000_000, d = C.emptyGateData(), c = new C.GateCore(d, { now: () => t, commit() {}, focus: () => false }); c.addSite('a.com', true);
    d.unlocks.siteUnlocks['a.com'] = t + 3_600_000; d.unlockBy = { 'a.com': 'challenge' }; c.removeSite('a.com');
    expect(d.unlocks.siteUnlocks).toEqual({}); expect(d.unlockBy).toEqual({}); expect(c.quizView().unlocks).toEqual([]);
    d.unlocks.siteUnlocks['a.com'] = t + 3_600_000; expect(c.quizView().unlocks).toEqual([]);
  });
});
