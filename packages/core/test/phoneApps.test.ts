import { describe, it, expect } from 'vitest';
import * as C from '../src';
// The phone gates apps as extra gate entries ("app:<package>"): quizzed, unlocked and counted like sites, without joining the synced site list.
const t0 = Date.UTC(2026, 11, 7, 15);
const mat = (n: number) => Array.from({ length: n }, (_, i) => ({ type: 'mc', prompt: `Phone material: explain item ${i} in context`, options: [`right ${i}`, `wrong ${i}`], answer: 0 }));
function phone(extra: string[]) { const d = C.emptyGateData(), clock = { t: t0 }; const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false, extraSites: () => extra }); c.addSite('a.com', true); c.addQuestions(mat(20), 'Phone'); return { d, c, clock }; }
function pass(r: ReturnType<typeof phone>, site: string, wrong = 1) {
  r.c.startQuiz(site); for (let i = 0; r.d.activeQuiz; i++) { const a = r.d.activeQuiz; if (a.awaiting) { r.c.continueQuiz(); continue; } r.c.answerQuiz(i < wrong ? 1 : 0, a.index); }
  return r.d.lastResult!;
}
describe('apps as gate entries on the phone', () => {
  it('a quiz from an app\'s gate unlocks that app (not the sites), and the app never joins the synced site list', () => {
    const r = phone(['app:com.instagram.android']), res = pass(r, 'app:com.instagram.android');
    expect(res.unlock).toBe('site'); expect(r.d.unlocks.siteUnlocks['app:com.instagram.android']).toBeGreaterThan(t0);
    expect(r.d.unlocks.siteUnlocks['a.com']).toBeUndefined(); expect(r.d.sites.map(s => s.domain)).toEqual(['a.com']);
    expect(C.isUnlocked(r.d.unlocks, 'app:com.instagram.android', t0 + C.MIN)).toBe(true);
  });
  it('a perfect score still opens everything, as from a site', () => { const r = phone(['app:com.instagram.android']); expect(pass(r, 'app:com.instagram.android', 0).unlock).toBe('all'); });
  it('only listed apps: anything else is refused, and attempts are counted only for listed ones', () => {
    const r = phone(['app:com.instagram.android']); expect(() => r.c.startQuiz('app:com.other')).toThrow(/blocked sites/);
    r.c.recordInterception('app:com.instagram.android', t0); r.c.recordInterception('app:com.other', t0 + 1); expect(r.d.interceptions.map(i => i.site)).toEqual(['app:com.instagram.android']);
    const plain = new C.GateCore(C.emptyGateData(), { now: () => t0, commit() {}, focus: () => false }); expect(() => plain.startQuiz('app:com.instagram.android')).toThrow(/blocked sites/); // the desktop has no extras
  });
});
