import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 10, 25, 12);
const run = (r: { d: C.GateData; c: C.GateCore }, correct: number) => { let n = 0; while (r.d.activeQuiz) r.c.answerQuiz(n++ < correct ? 0 : 1, r.d.activeQuiz.index); };
function replica(clock = { t: t0 }) { const d = C.emptyGateData(); const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => false }); return { d, c, clock }; }
const batch = (tag: string, n: number) => Array.from({ length: n }, (_, i) => ({ type: 'mc', prompt: `Explain term${tag}x${i} in context alpha${tag}x${i}`, options: [`right${tag}x${i}`, `wrong${tag}x${i}`], answer: 0, explanation: 'e' }));

describe('sha256', () => {
  it('matches the standard test vectors', () => {
    expect(C.sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(C.sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(C.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });
});

describe('replica sync', () => {
  it('two replicas that each add different material converge to the same state, in either merge order', () => {
    const a = replica(), b = replica(); a.c.addSite('a.com', true); a.c.addQuestions(batch('A', 30)); b.c.addQuestions(batch('B', 30));
    const sa = a.c.toSync(), sb = b.c.toSync(); a.c.applySync(sb); b.c.applySync(sa);
    expect(C.canon(a.c.toSync())).toBe(C.canon(b.c.toSync())); expect(a.d.bank).toHaveLength(60); expect(b.d.sites).toEqual([{ domain: 'a.com', includeSubdomains: true }]);
    expect(a.c.applySync(b.c.toSync())).toBe(false); // idempotent: no echo
  });
  it('a cooldown started on one replica is never lost or shortened by merging', () => {
    const a = replica(), b = replica(); a.c.addSite('a.com', true); a.c.addQuestions(batch('A', 60)); b.c.applySync(a.c.toSync());
    a.c.startQuiz('a.com'); run(a, 5);
    expect(a.d.cooldown.until).not.toBeNull(); b.c.applySync(a.c.toSync());
    expect(b.d.cooldown.until).toBe(a.d.cooldown.until); expect(() => b.c.startQuiz('a.com')).toThrow(/Cooldown active/);
  });
  it('an old copy cannot resurrect an expired cooldown after the harder quiz was passed', () => {
    const a = replica(), stale = replica(); a.c.addSite('a.com', true); a.c.addQuestions(batch('A', 200)); stale.c.applySync(a.c.toSync());
    a.c.startQuiz('a.com'); run(a, 5);
    stale.c.applySync(a.c.toSync()); a.clock.t += 2 * C.HOUR; stale.clock.t = a.clock.t; a.c.tick();
    a.c.startQuiz('a.com'); run(a, 99); // hard quiz, all right
    expect(C.cooldownStatus(a.d.cooldown, a.clock.t)).toBe('none'); stale.c.applySync(a.c.toSync()); expect(C.cooldownStatus(stale.d.cooldown, stale.clock.t)).toBe('none');
    a.c.applySync(stale.c.toSync()); expect(C.cooldownStatus(a.d.cooldown, a.clock.t)).toBe('none');
  });
  it('unlocks from either side are kept (the longer one wins) and expired ones are dropped', () => {
    const a = replica(), b = replica(); a.c.addSite('a.com', true); b.c.applySync(a.c.toSync());
    a.d.unlocks = C.grantSiteUnlock(a.d.unlocks, 'a.com', t0, 10 * C.MIN); b.d.unlocks = C.grantSiteUnlock(b.d.unlocks, 'a.com', t0, 30 * C.MIN); b.d.unlocks = C.grantSiteUnlock(b.d.unlocks, 'old.com', t0 - C.HOUR, 10 * C.MIN);
    a.c.applySync(b.c.toSync()); expect(a.d.unlocks.siteUnlocks).toEqual({ 'a.com': t0 + 30 * C.MIN });
  });
  it('used questions stay used, deletions win over older copies but not over re-added questions, edits follow timestamps', () => {
    const a = replica(), b = replica(); a.c.addQuestions(batch('A', 30)); b.c.applySync(a.c.toSync());
    const id = a.d.bank[0].id; a.d.bank[1].usedBefore = true; a.clock.t += 1000; a.c.removeQuestion(id);
    b.clock.t += 2000; b.c.updateQuestion(b.d.bank[2].id, { type: 'mc', prompt: 'Edited prompt on replica B here', options: ['x', 'y'], answer: 1 });
    a.c.applySync(b.c.toSync()); b.c.applySync(a.c.toSync());
    expect(b.d.bank.some(q => q.id === id)).toBe(false); expect(b.d.bank.find(q => q.id === a.d.bank[0].id)!.usedBefore).toBe(true);
    expect(a.d.bank.some(q => q.prompt === 'Edited prompt on replica B here')).toBe(true); expect(C.canon(a.c.toSync())).toBe(C.canon(b.c.toSync()));
  });
  it('settings and site list are last-writer-wins; interceptions and the emergency log are unions', () => {
    const a = replica(), b = replica(); a.c.addSite('a.com', true); b.c.applySync(a.c.toSync()); b.clock.t += 5000; b.c.updateQuizSettings({ quizLength: 40 }); b.d.unlocks = C.grantSiteUnlock(b.d.unlocks, 'a.com', b.clock.t, 15 * C.MIN); b.c.removeSite('a.com'); a.c.addSite('z.com', false);
    a.c.recordInterception('z.com', t0 + 1); a.c.requestEmergency('x'); a.clock.t += 5 * C.MIN; a.c.activateEmergency(C.HOUR, true);
    a.c.applySync(b.c.toSync()); b.c.applySync(a.c.toSync()); expect(a.d.quizSettings.quizLength).toBe(40); expect(C.canon(a.c.toSync())).toBe(C.canon(b.c.toSync())); expect(b.d.emergency.log).toHaveLength(1);
  });
  it('never removes a question that belongs to a quiz in progress', () => {
    const a = replica(), b = replica(); a.c.addSite('a.com', true); a.c.addQuestions(batch('A', 40)); b.c.applySync(a.c.toSync()); a.c.startQuiz('a.com');
    const inQuiz = a.d.activeQuiz!.questionIds[0]; b.clock.t += 1000; b.c.removeQuestion(inQuiz); a.c.applySync(b.c.toSync()); expect(a.d.bank.some(q => q.id === inQuiz)).toBe(true);
  });
  it('trims oversized state to fit the native-messaging limit', () => {
    const s = replica().c.toSync(); s.interceptions = Array.from({ length: 5000 }, (_, i) => ({ at: i, site: 'x'.repeat(200) })); expect(JSON.stringify(C.trimSync(s, 100_000)).length).toBeLessThan(900_000);
    expect(C.trimSync(s, 100_000).interceptions.length).toBeLessThanOrEqual(500);
  });
});
describe('sha256 unicode', () => { it('handles multi-byte text deterministically', () => { expect(C.sha256Hex('héllo ✓')).toBe('5657cdef8a85a584e0e961e6f8247cf5d3f8ed21496ed6fdbcfd43a761e94245'); expect(C.sha256Hex('x'.repeat(200))).toBe('aa20c23e3201834050679e1d88941b9a6fed0557c9a705cb2c315e2e63fd486d'); expect(C.sha256Hex('a')).not.toBe(C.sha256Hex('b')); }); });

describe('sync only carries shared fields', () => {
  it('ignores extra fields on the data object (desktop timer, sessions, settings)', () => {
    const d: any = { ...C.emptyGateData(), timer: { status: 'running' }, sessions: [1], settings: { theme: 'dark' } }, c = new C.GateCore(d, { now: () => t0, commit() {}, focus: () => false });
    expect(Object.keys(c.toSync()).sort()).toEqual([...C.SYNC_KEYS].sort()); expect(c.applySync(c.toSync())).toBe(false); expect(d.timer.status).toBe('running');
  });
});

describe('answering a quiz question', () => {
  it('tells right or wrong only, and a lapsed answer is reported as not counted', () => {
    const r = replica(); r.c.addSite('a.com', true); r.c.addQuestions(batch('A', 30)); r.c.startQuiz('a.com');
    const right = r.c.answerQuiz(0, 0); expect(right).toEqual({ counted: true, correct: true });
    r.clock.t += 2000; expect(r.c.answerQuiz(1, 1)).toEqual({ counted: true, correct: false });
    r.clock.t += 40_000; expect(r.c.answerQuiz(0, 2)).toEqual({ counted: false, correct: null });
    expect(Object.keys(right)).toEqual(['counted', 'correct']); // nothing about the correct option leaks before the end
  });
});

describe('turning a blocked site off needs the website gate', () => {
  const setup = () => { const r = replica(); r.c.addSite('a.com', true); r.c.addSite('b.com', true); return r; };
  it('refuses to remove a site or narrow it to the main domain while it is blocked', () => {
    const r = setup();
    expect(() => r.c.removeSite('a.com')).toThrow(/unlock a\.com first with a quiz or challenges/);
    expect(() => r.c.addSite('a.com', false)).toThrow(/subdomains of a\.com/);
    expect(r.d.sites).toEqual([{ domain: 'a.com', includeSubdomains: true }, { domain: 'b.com', includeSubdomains: true }]);
  });
  it('allows it while that site, or every site, is unlocked by the gate, and only then', () => {
    const r = setup(); r.d.unlocks = C.grantSiteUnlock(r.d.unlocks, 'a.com', t0, 15 * C.MIN);
    r.c.addSite('a.com', false); expect(r.d.sites[0]).toEqual({ domain: 'a.com', includeSubdomains: false });
    expect(() => r.c.removeSite('b.com')).toThrow(/b\.com/); r.c.removeSite('a.com'); expect(r.d.sites.map(x => x.domain)).toEqual(['b.com']);
    r.d.unlocks = C.grantAllUnlock(r.d.unlocks, t0, 15 * C.MIN); r.c.removeSite('b.com'); expect(r.d.sites).toEqual([]);
  });
  it('the unlock must still be running; a break or the emergency bypass does not count', () => {
    const r = setup(); r.d.unlocks = C.grantSiteUnlock(r.d.unlocks, 'a.com', t0, 15 * C.MIN); r.clock.t += 16 * C.MIN;
    expect(() => r.c.removeSite('a.com')).toThrow(); r.d.activeBreak = { until: r.clock.t + C.HOUR }; r.d.emergency = { ...r.d.emergency, activeUntil: r.clock.t + C.HOUR };
    expect(() => r.c.removeSite('a.com')).toThrow(); expect(r.c.siteLooseningAllowed('a.com')).toBe(false);
  });
  it('adding sites and covering subdomains again stay free', () => {
    const r = setup(); r.c.addSite('c.com', false); r.c.addSite('c.com', true); r.c.addSite('a.com', true); expect(r.d.sites).toHaveLength(3);
  });
  it('a quiz pass for the site is what opens it, the same flow as visiting it', () => {
    const r = setup(); r.c.addQuestions(batch('G', 30)); r.c.startQuiz('a.com'); run(r, 20); expect(r.d.lastResult?.unlock).toBe('all');
    r.c.removeSite('a.com'); expect(r.d.sites.map(x => x.domain)).toEqual(['b.com']);
  });
});
