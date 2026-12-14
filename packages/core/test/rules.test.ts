import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 10, 25, 12, 0, 0);

describe('score thresholds (20 questions)', () => {
  it.each([[20,'pass'],[17,'pass'],[18,'pass'],[19,'pass'],[16,'retry'],[15,'cooldown'],[0,'cooldown']])('%i/20 -> %s', (c, v) => expect(C.scoreQuiz(c as number, 20)).toBe(v));
  it('works for other lengths (100: 85 pass, 84 retry, 76 retry, 75 cooldown)', () => {
    expect([C.scoreQuiz(85,100),C.scoreQuiz(84,100),C.scoreQuiz(76,100),C.scoreQuiz(75,100)]).toEqual(['pass','retry','retry','cooldown']);
  });
  it('enforces 20-100 length', () => { expect(() => C.validateQuizLength(19)).toThrow(); expect(() => C.validateQuizLength(101)).toThrow(); expect(C.validateQuizLength(50)).toBe(50); });
});

describe('quiz resolution and unlock routes', () => {
  it('normal pass unlocks site only; perfect unlocks all', () => {
    expect(C.resolveQuiz({correct:18,total:20,mode:'normal',focusActive:false}).unlock).toBe('site');
    expect(C.resolveQuiz({correct:20,total:20,mode:'normal',focusActive:false}).unlock).toBe('all');
  });
  it('Focus Mode: only perfect unlocks', () => {
    expect(C.resolveQuiz({correct:19,total:20,mode:'normal',focusActive:true}).unlock).toBe('none');
    expect(C.resolveQuiz({correct:20,total:20,mode:'normal',focusActive:true}).unlock).toBe('all');
  });
  it('low score starts cooldown; retry does not', () => {
    expect(C.resolveQuiz({correct:15,total:20,mode:'normal',focusActive:false}).startCooldown).toBe(true);
    expect(C.resolveQuiz({correct:16,total:20,mode:'normal',focusActive:false}).startCooldown).toBe(false);
  });
  it('hard quiz: 28/30 passes, first fail retries immediately, second fail restarts cooldown, 30/30 perfect', () => {
    expect(C.resolveQuiz({correct:28,total:30,mode:'hard',required:28,focusActive:false}).unlock).toBe('site');
    expect(C.resolveQuiz({correct:27,total:30,mode:'hard',required:28,focusActive:false})).toMatchObject({verdict:'hard-retry',startCooldown:false});
    expect(C.resolveQuiz({correct:27,total:30,mode:'hard',required:28,focusActive:false,hardAttempt:2})).toMatchObject({verdict:'cooldown',startCooldown:true});
    expect(C.resolveQuiz({correct:30,total:30,mode:'hard',required:28,focusActive:false}).unlock).toBe('all');
  });
  it('available actions respect focus and cooldown', () => {
    const a = (focusActive: boolean, cooldown: C.CooldownStatus, freshness: C.FreshnessStatus = 'fresh') => C.availableActions({focusActive,cooldown,challengesEnabled:true,freshness});
    expect(a(true,'none')).toMatchObject({challenge:false,perfectOnly:true,normalQuiz:true});
    expect(a(false,'cooling')).toMatchObject({challenge:false,normalQuiz:false,hardQuiz:false,emergencyBypass:true});
    expect(a(false,'hard-quiz-due')).toMatchObject({hardQuiz:true,normalQuiz:false});
    expect(a(false,'none','stale')).toMatchObject({normalQuiz:false,challenge:false,needFreshMaterial:true,emergencyBypass:true});
  });
});

const Q = (id: string, usedBefore = false, src: string[] = ['m1']): C.PoolQuestion => ({ id, usedBefore, sourceHashes: src });
const txt = (tag: string, n = 60) => Array.from({ length: n }, (_, i) => `w${tag}x${i}`).join(' ');
const matWith = (hash = 'm1', at = t0) => C.registerMaterial(C.emptyMaterials(), { hash, kind: 'upload', addedAt: at, text: txt(hash) }).state;

describe('quiz building and randomized retry', () => {
  const pool = Array.from({ length: 50 }, (_, i) => Q(`q${i}`));
  it('retry avoids the previous quiz questions', () => {
    const prev = pool.slice(0, 20).map(q => q.id), r = C.buildQuiz({ pool, count: 20, materials: matWith(), now: t0, exclude: prev });
    expect(r.ok && r.ids.length === 20 && r.ids.every(id => !prev.includes(id))).toBe(true);
  });
  it('reports pool-too-small instead of reusing', () => {
    const r = C.buildQuiz({ pool: pool.slice(0, 30), count: 20, materials: matWith(), now: t0, exclude: pool.slice(0, 20).map(q => q.id) });
    expect(r).toEqual({ ok: false, reason: 'pool-too-small', neverUsed: 10, reusable: 0, needed: 20 });
  });
  it('allows at most 6 previously used questions, only from new material', () => {
    const mixed = [...Array.from({ length: 10 }, (_, i) => Q(`n${i}`)), ...Array.from({ length: 10 }, (_, i) => Q(`o${i}`, true))];
    const m = matWith();
    expect(C.buildQuiz({ pool: mixed, count: 20, materials: m, now: t0 }).ok).toBe(false);
    const ok = C.buildQuiz({ pool: mixed, count: 16, materials: m, now: t0 });
    expect(ok).toMatchObject({ ok: true, reused: 6 });
    expect(C.buildQuiz({ pool: mixed, count: 10, materials: m, now: t0 })).toMatchObject({ ok: true, reused: 0 });
  });
  it('used questions from stale or unknown material are never allowed', () => {
    const old = Array.from({ length: 10 }, (_, i) => Q(`o${i}`, true));
    expect(C.usableCount(old, matWith('m1', t0), t0 + 61 * C.HOUR)).toBe(0);
    expect(C.usableCount(old.map(q => ({ ...q, sourceHashes: ['zzz'] })), matWith(), t0)).toBe(0);
    expect(C.usableCount(old, matWith(), t0 + C.HOUR)).toBe(6);
  });
});

describe('unlock expiry', () => {
  it('site unlock only covers its site and re-blocks at expiry', () => {
    const u = C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 10*C.MIN);
    expect(C.isUnlocked(u,'a.com',t0+10*C.MIN-1)).toBe(true);
    expect(C.isUnlocked(u,'a.com',t0+10*C.MIN)).toBe(false);
    expect(C.isUnlocked(u,'b.com',t0)).toBe(false);
  });
  it('caps duration at three hours', () => {
    const u = C.grantAllUnlock(C.emptyUnlocks(), t0, 99*C.HOUR);
    expect(u.allUnlockUntil).toBe(t0+3*C.HOUR);
  });
  it('prunes expired entries', () => {
    const u = C.pruneExpired(C.grantSiteUnlock(C.emptyUnlocks(),'a.com',t0,C.MIN*10), t0+C.HOUR);
    expect(u.siteUnlocks).toEqual({});
  });
});

describe('cooldown persistence', () => {
  it('survives a JSON round trip ("restart") and counts elapsed wall-clock time', () => {
    const saved = JSON.stringify(C.startCooldown(C.emptyCooldown(), t0));
    const loaded: C.CooldownState = JSON.parse(saved);
    expect(C.cooldownStatus(loaded, t0+C.HOUR)).toBe('cooling');
    expect(C.cooldownRemainingMs(loaded, t0+C.HOUR)).toBe(C.HOUR);
    expect(C.cooldownStatus(loaded, t0+2*C.HOUR)).toBe('hard-quiz-due');
    expect(C.cooldownStatus(C.clearHardQuiz(loaded), t0+3*C.HOUR)).toBe('none');
  });
  it('is not shortened by moving the clock backwards', () => {
    const s = C.observe(C.startCooldown(C.emptyCooldown(), t0), t0+90*C.MIN);
    expect(C.cooldownRemainingMs(s, t0)).toBe(30*C.MIN);
  });
  it('plans the harder quiz: 30 needing 28, or with fewer, all of them needing 28/30 rounded up', () => {
    expect(C.planHardQuiz(40)).toEqual({count:30,required:28}); expect(C.planHardQuiz(30)).toEqual({count:30,required:28});
    expect(C.planHardQuiz(29)).toEqual({count:29,required:28}); expect(C.planHardQuiz(27)).toEqual({count:27,required:26});
    expect(C.planHardQuiz(25)).toEqual({count:25,required:24}); expect(C.planHardQuiz(24)).toEqual({count:24,required:23});
    expect(C.planHardQuiz(15)).toEqual({count:15,required:14}); expect(C.planHardQuiz(10)).toEqual({count:10,required:10}); expect(C.planHardQuiz(1)).toEqual({count:1,required:1});
    expect(C.planHardQuiz(0)).toEqual({needMoreMaterial:true,available:0});
    for (let n = 1; n < 30; n++) { const r = C.hardRequired(n); expect(r * 30).toBeGreaterThanOrEqual(28 * n); expect((r - 1) * 30).toBeLessThan(28 * n); } // smallest whole number reaching 28/30
  });
  it('does not unblock anything and is unaffected by breaks', () => {
    const g: C.GateState = { rules:[{domain:'a.com',includeSubdomains:false}], unlocks:C.emptyUnlocks(), brk:C.startBreak(t0,5*C.MIN), emergency:C.emptyEmergency() };
    const cd = C.startCooldown(C.emptyCooldown(), t0);
    expect(C.isBlocked('a.com', g, t0+1)).toBe(false);
    expect(C.isBlocked('a.com', g, t0+6*C.MIN)).toBe(true);
    expect(C.cooldownStatus(cd, t0+1)).toBe('cooling');
  });
});

describe('timer synchronization and restarts', () => {
  it('remaining time derives only from the saved deadline', () => {
    const t = C.startTimer(t0, 25*C.MIN), restored = JSON.parse(JSON.stringify(t));
    expect(C.remainingMs(restored, t0+10*C.MIN)).toBe(15*C.MIN);
    expect(C.settle(restored, t0+26*C.MIN)).toMatchObject({ ended:'completed' });
  });
  it('pause freezes the countdown; resume sets a new deadline', () => {
    const p = C.pause(C.startTimer(t0, 25*C.MIN), t0+5*C.MIN);
    expect(C.remainingMs(p, t0+999*C.MIN)).toBe(20*C.MIN);
    expect(C.remainingMs(C.resume(p, t0+60*C.MIN), t0+70*C.MIN)).toBe(10*C.MIN);
    expect(C.isFocusActive(p)).toBe(true);
  });
  it('rewind adds time capped at the original duration', () => {
    const t = C.startTimer(t0, 25*C.MIN);
    expect(C.remainingMs(C.rewind(t, t0+10*C.MIN, 5*C.MIN), t0+10*C.MIN)).toBe(20*C.MIN);
    expect(C.remainingMs(C.rewind(t, t0+2*C.MIN, 5*C.MIN), t0+2*C.MIN)).toBe(25*C.MIN);
  });
  it('stop ends focus; settings enforce a 25-180 minute range', () => {
    expect(C.isFocusActive(C.stopTimer().timer)).toBe(false);
    expect(() => C.startTimer(t0, 24*C.MIN)).toThrow(); expect(() => C.startTimer(t0, 181*C.MIN)).toThrow(); expect(C.startTimer(t0, 25*C.MIN).status).toBe('running'); expect(C.validateFocusDuration(180*C.MIN)).toBe(180*C.MIN);
  });
});

describe('break behavior', () => {
  it('short break after 1st, long after 2nd, then restarts', () => {
    let r = C.onSessionEnd({consecutive:0}, 'completed'); expect(r.offer).toMatchObject({kind:'short',ms:5*C.MIN});
    r = C.onSessionEnd(r.tracker, 'completed'); expect(r.offer).toMatchObject({kind:'long',defaultMs:10*C.MIN,options:[600000,900000]});
    r = C.onSessionEnd(r.tracker, 'completed'); expect(r.offer).toMatchObject({kind:'short'});
  });
  it('stopped and idle-stopped sessions offer no break and reset the sequence', () => {
    for (const o of ['stopped','idle-stopped'] as const) {
      const r = C.onSessionEnd({consecutive:1}, o); expect(r.offer).toBeNull(); expect(r.tracker.consecutive).toBe(0);
      expect(C.onSessionEnd(r.tracker,'completed').offer).toMatchObject({kind:'short'});
    }
  });
});

describe('emergency bypass', () => {
  it('requires reason, five-minute wait, caps at three hours, logs reason', () => {
    expect(() => C.requestBypass(C.emptyEmergency(), t0, '  ')).toThrow();
    const s = C.requestBypass(C.emptyEmergency(), t0, 'urgent doc');
    expect(() => C.activateBypass(s, t0+4*C.MIN, C.HOUR)).toThrow();
    expect(() => C.activateBypass(s, t0+5*C.MIN, C.HOUR)).toThrow(/Confirm/); expect(() => C.activateBypass(s, t0+5*C.MIN, C.HOUR, false)).toThrow(/Confirm/);
    const a = C.activateBypass(s, t0+5*C.MIN, 10*C.HOUR, true);
    expect(a.activeUntil).toBe(t0+5*C.MIN+3*C.HOUR); expect(a.log[0].reason).toBe('urgent doc');
    expect(C.isBypassActive(a, a.activeUntil!)).toBe(false);
  });
});

describe('site matching', () => {
  it('exact vs subdomain', () => {
    expect(C.matchesRule('www.x.com',{domain:'x.com',includeSubdomains:false})).toBe(false);
    expect(C.matchesRule('www.x.com',{domain:'x.com',includeSubdomains:true})).toBe(true);
    expect(C.matchesRule('evilx.com',{domain:'x.com',includeSubdomains:true})).toBe(false);
  });
});

describe('notification rate limit', () => {
  it('one per tab per site per 5 minutes', () => {
    let r = C.tryNotify({}, 1, 'a.com', t0); expect(r.allowed).toBe(true);
    expect(C.tryNotify(r.log, 1, 'a.com', t0+4*C.MIN).allowed).toBe(false);
    expect(C.tryNotify(r.log, 2, 'a.com', t0+1).allowed).toBe(true);
    expect(C.tryNotify(r.log, 1, 'b.com', t0+1).allowed).toBe(true);
    expect(C.tryNotify(r.log, 1, 'a.com', t0+5*C.MIN).allowed).toBe(true);
  });
});

describe('history calculations', () => {
  const rec = (day: string, outcome: C.Outcome = 'completed', mins = 25): C.SessionRecord => {
    const at = Date.parse(`${day}T12:00:00Z`); return { id: day+outcome, startedAt: at, endedAt: at, plannedMs: mins*C.MIN, actualMs: mins*C.MIN, outcome };
  };
  const tz = 'UTC';
  it('only completed sessions make an active day', () => {
    const d = C.activeDays([rec('2026-11-01','stopped'), rec('2026-11-02','idle-stopped'), rec('2026-11-03')], tz);
    expect([...d]).toEqual(['2026-11-03']);
  });
  it('current and longest streak; current survives an unfinished today', () => {
    const d = C.activeDays(['2026-11-20','2026-11-21','2026-11-22','2026-11-24','2026-11-25'].map(x=>rec(x)), tz);
    expect(C.streaks(d,'2026-11-25')).toEqual({current:2,longest:3});
    expect(C.streaks(d,'2026-11-26')).toEqual({current:2,longest:3});
    expect(C.streaks(d,'2026-11-28').current).toBe(0);
  });
  it('sessions planned under 25 minutes never make an active day or extend a streak', () => {
    const d = C.activeDays([rec('2026-11-01','completed',24), rec('2026-11-02','completed',25)], tz);
    expect([...d]).toEqual(['2026-11-02']);
    expect(C.streaks(C.activeDays([rec('2026-11-01','completed',24)],tz),'2026-11-01').current).toBe(0);
  });
  it('streak is lost after a full day without a qualifying session', () => {
    const d = C.activeDays(['2026-11-20','2026-11-21','2026-11-22'].map(x=>rec(x)), tz);
    expect(C.streaks(d,'2026-11-23').current).toBe(3);
    expect(C.streaks(d,'2026-11-24').current).toBe(0);
  });
  it('uses the supplied time zone for day boundaries', () => {
    const r: C.SessionRecord = { ...rec('2026-11-10'), endedAt: Date.parse('2026-11-10T03:00:00Z') };
    expect(C.dayKey(r.endedAt,'America/Santo_Domingo')).toBe('2026-11-09');
    expect(C.dayKey(r.endedAt,'UTC')).toBe('2026-11-10');
  });
  it('month stats and "no data" for empty months', () => {
    const s = [rec('2026-11-02'), rec('2026-11-02'), rec('2026-11-05'), rec('2026-10-31')];
    expect(C.monthStats(s,2026,11,tz)).toMatchObject({completed:3,totalMs:75*C.MIN,activeDays:['2026-11-02','2026-11-05'],daysInMonth:30,hasData:true});
    expect(C.monthStats(s,2026,9,tz).hasData).toBe(false);
  });
  it('rolling seven-day view uses null for days without records', () => {
    const w = C.rollingSeven([rec('2026-11-25'), rec('2026-11-23','stopped')], '2026-11-25', tz);
    expect(w).toHaveLength(7); expect(w[6].completed).toBe(1); expect(w[4].completed).toBe(0); expect(w[0].completed).toBeNull();
  });
  it('milestones: 3/7/15 streaks and a full calendar month', () => {
    const days = (n: number, from = '2026-02-01') => C.activeDays(Array.from({length:n},(_,i)=>rec(C.addDays(from,i))), tz);
    expect(C.earnedMilestones(days(2),'2026-02-02',tz)).toEqual([]);
    expect(C.earnedMilestones(days(7),'2026-02-07',tz)).toEqual(['streak-3','streak-7']);
    expect(C.earnedMilestones(days(15),'2026-02-15',tz)).toEqual(['streak-3','streak-7','streak-15']);
    expect(C.earnedMilestones(days(28),'2026-02-28',tz)).toContain('full-month-2026-02');
    expect(C.earnedMilestones(days(27),'2026-02-27',tz)).not.toContain('full-month-2026-02');
  });
});

describe('fresh material requirement (every 2.5 days)', () => {
  const add = (s: C.MaterialState, hash: string, at: number, kind: C.MaterialKind = 'upload', text = txt(hash)) => C.registerMaterial(s, { hash, kind, addedAt: at, text });
  it('no material -> none; new material -> fresh; stale at exactly 60 hours', () => {
    expect(C.freshness(C.emptyMaterials(), t0).status).toBe('none');
    const s = add(C.emptyMaterials(), 'h1', t0).state;
    expect(C.freshness(s, t0 + C.HOUR).status).toBe('fresh');
    expect(C.freshness(s, t0 + 50 * C.HOUR + C.MIN).status).toBe('expiring');
    expect(C.freshness(s, t0 + 60 * C.HOUR - 1).status).toBe('expiring');
    expect(C.freshness(s, t0 + 60 * C.HOUR).status).toBe('stale');
  });
  it('identical content does not refresh the deadline', () => {
    const s = add(C.emptyMaterials(), 'h1', t0).state, r = add(s, 'h1', t0 + 59 * C.HOUR);
    expect(r).toMatchObject({ accepted: false, reason: 'duplicate' });
    expect(C.freshness(r.state, t0 + 60 * C.HOUR).status).toBe('stale');
  });
  it('material on a similar subject counts as new (no fuzzy check); only the exact same material does not', () => {
    const base = Array.from({ length: 120 }, (_, i) => `w${i}`);
    const s = add(C.emptyMaterials(), 'a', t0, 'upload', base.join(' ')).state;
    const similar = [...base.slice(0, 100), ...Array.from({ length: 20 }, (_, i) => `n${i}`)].join(' ');
    const r = add(s, 'b', t0 + 59 * C.HOUR, 'upload', similar);
    expect(r.accepted).toBe(true); expect(C.freshness(r.state, t0 + 60 * C.HOUR).status).toBe('fresh');
    const again = add(s, 'a', t0 + 59 * C.HOUR, 'upload', base.join(' ')); expect(again).toMatchObject({ accepted: false, reason: 'duplicate' }); expect(C.freshness(again.state, t0 + 60 * C.HOUR).status).toBe('stale');
    const different = [...base.slice(0, 35), ...Array.from({ length: 85 }, (_, i) => `z${i}`)].join(' ');
    expect(add(s, 'c', t0 + 59 * C.HOUR, 'upload', different).accepted).toBe(true);
  });
  it('typed topics count as material; empty text is rejected', () => {
    expect(add(C.emptyMaterials(), 't1', t0, 'topic', 'TCP three-way handshake and teardown').accepted).toBe(true);
    expect(add(C.emptyMaterials(), 't2', t0, 'topic', '  ').accepted).toBe(false);
  });
  it('genuinely new material restarts the 2.5-day window', () => {
    let s = add(C.emptyMaterials(), 'h1', t0).state; s = add(s, 'h2', t0 + 59 * C.HOUR).state;
    expect(C.freshness(s, t0 + 100 * C.HOUR).status).toBe('fresh');
  });
  it('survives JSON round trip; a clock set backwards cannot extend the window', () => {
    const s: C.MaterialState = JSON.parse(JSON.stringify(add(C.emptyMaterials(), 'h1', t0).state));
    expect(C.freshness(s, t0 - 10 * C.HOUR).remainingMs).toBe(60 * C.HOUR);
    expect(add(s, 'h1', t0)).toMatchObject({ accepted: false, reason: 'duplicate' });
  });
  it('hard retry uses only eligible unseen questions; with fewer than 30 it uses them all, needing 28/30 rounded up', () => {
    const pool = Array.from({ length: 80 }, (_, i) => Q(`q${i}`)), prev = pool.slice(0, 30).map(q => q.id), m = matWith();
    const r = C.pickHardRetry({ pool, previous: prev, materials: m, now: t0 });
    expect(r).toMatchObject({ count: 30, required: 28 });
    expect('ids' in r && r.ids.some(id => prev.includes(id))).toBe(false);
    const small = C.pickHardRetry({ pool: pool.slice(0, 50), previous: prev, materials: m, now: t0 }); expect(small).toMatchObject({ count: 20, required: 19 }); expect('ids' in small && small.ids.length).toBe(20);
    expect(C.pickHardRetry({ pool: pool.slice(0, 30), previous: prev, materials: m, now: t0 })).toEqual({ needMoreMaterial: true, available: 0 });
  });
});

describe('challenge sets (labs / exercises / problems)', () => {
  const D = 24 * C.HOUR, R = C.DEFAULT_REUSE;
  const ch = (id: string, used = false, o: { mat?: number | null; last?: number | null; struggled?: boolean } = {}): C.PoolChallenge => ({ id, usedBefore: used, materialAddedAt: o.mat === undefined ? t0 : o.mat, lastAt: o.last === undefined ? t0 : o.last, struggled: !!o.struggled });
  it('uses new challenges; at least three are required', () => {
    expect(C.buildChallengeSet({ pool: [ch('a'), ch('b'), ch('c'), ch('d')], now: t0 })).toMatchObject({ ok: true, reused: 0 });
    expect(() => C.buildChallengeSet({ pool: [ch('a')], count: 2, now: t0 })).toThrow();
  });
  it('a done challenge returns only to fill a gap, after its wait (shorter if struggled), from a recent material, up to the per-set limit', () => {
    const now = t0 + 8 * D, two = [ch('a'), ch('b')];
    expect(C.buildChallengeSet({ pool: [...two, ch('c'), ch('old', true)], now })).toMatchObject({ ok: true, reused: 0 }); // new ones first: no gap, nothing returns
    expect(C.buildChallengeSet({ pool: [...two, ch('old', true)], now })).toMatchObject({ ok: true, reused: 1 });
    expect(C.buildChallengeSet({ pool: [...two, ch('old', true, { last: now - 6 * D })], now }).ok).toBe(false); // 6 of 7 days
    expect(C.buildChallengeSet({ pool: [...two, ch('old', true, { last: now - 3 * D, struggled: true })], now }).ok).toBe(true); // 3 days after struggling
    expect(C.buildChallengeSet({ pool: [...two, ch('old', true, { mat: now - 15 * D })], now }).ok).toBe(false); // material older than 14 days
    expect(C.buildChallengeSet({ pool: [...two, ch('old', true, { mat: null })], now }).ok).toBe(false);
    expect(C.buildChallengeSet({ pool: [ch('a'), ch('o1', true), ch('o2', true)], now }).ok).toBe(false); // at most 1 per set by default
    expect(C.buildChallengeSet({ pool: [ch('a'), ch('o1', true), ch('o2', true)], now, reuse: { ...R, perSet: 2 } })).toMatchObject({ ok: true, reused: 2 });
    expect(C.buildChallengeSet({ pool: [ch('a'), ch('o1', true), ch('o2', true)], count: 3, now, reuse: { ...R, perSet: 5 } }).ok).toBe(true);
  });
  it('the ones you struggled with come first', () => {
    const now = t0 + 8 * D; for (let i = 0; i < 20; i++) { const r = C.buildChallengeSet({ pool: [ch('a'), ch('b'), ch('easy', true), ch('hard', true, { struggled: true })], now }); expect(r.ok && r.ids.includes('hard') && !r.ids.includes('easy')).toBe(true); }
  });
  it('"struggled" per kind: any wrong answer or failed check; for code, 3 or more failed runs', () => {
    expect(C.struggledWith('answer', 1)).toBe(false); expect(C.struggledWith('answer', 2)).toBe(true); expect(C.struggledWith('match', 2)).toBe(true);
    expect(C.struggledWith('code', 3)).toBe(false); expect(C.struggledWith('code', 4)).toBe(true); expect(C.struggledWith('evidence', 5)).toBe(false);
  });
  it('the settings and their limits', () => {
    const c = new C.GateCore(C.emptyGateData(), { now: () => t0, commit() {}, focus: () => false }); expect(c.d.quizSettings.reuse).toEqual({ recentDays: 14, waitDays: 7, struggleDays: 3, perSet: 1 });
    c.updateQuizSettings({ reuse: { recentDays: 21, waitDays: 5, struggleDays: 2, perSet: 3 } }); expect(c.d.quizSettings.reuse.perSet).toBe(3);
    expect(() => c.updateQuizSettings({ reuse: { recentDays: 21, waitDays: 2, struggleDays: 3, perSet: 1 } })).toThrow(/after struggling/);
    expect(() => c.updateQuizSettings({ reuse: { recentDays: 21, waitDays: 5, struggleDays: 2, perSet: 4 } })).toThrow(/set size \(3\)/);
    expect(() => c.updateQuizSettings({ reuse: { recentDays: 0, waitDays: 5, struggleDays: 2, perSet: 1 } })).toThrow(/Recent materials/);
    c.updateQuizSettings({ challengeCount: 10 }); c.updateQuizSettings({ reuse: { recentDays: 14, waitDays: 7, struggleDays: 3, perSet: 10 } }); c.updateQuizSettings({ challengeCount: 4 }); expect(c.d.quizSettings.reuse.perSet).toBe(4); // a smaller set lowers it
  });
});

describe('domains and extension blocking rules', () => {
  it('normalizes pasted URLs and rejects junk', () => {
    expect(C.normalizeDomain(' https://User@WWW.Example.com:8080/a?b#c ')).toBe('www.example.com');
    expect(C.normalizeDomain('example.com.')).toBe('example.com');
    for (const bad of ['', 'localhost', '192.168.0.1', 'exa mple.com', '-a.com', 'a..com']) expect(C.normalizeDomain(bad)).toBeNull();
  });
  const re = (d: string, sub: boolean) => new RegExp(C.siteRegex(d, sub), 'i');
  it('exact mode matches only the domain; subdomain mode also its subdomains, never look-alikes', () => {
    const exact = re('example.com', false), sub = re('example.com', true);
    for (const u of ['https://example.com', 'http://example.com/a?b#c', 'https://example.com:8080/x']) { expect(exact.test(u)).toBe(true); expect(sub.test(u)).toBe(true); }
    expect(exact.test('https://www.example.com/')).toBe(false); expect(sub.test('https://a.b.example.com/x')).toBe(true);
    for (const u of ['https://evilexample.com', 'https://example.com.evil.com', 'https://example.com@evil.com', 'https://notexample.com/']) { expect(exact.test(u)).toBe(false); expect(sub.test(u)).toBe(false); }
  });
  it('captures the full original URL for the block page', () => {
    expect(re('example.com', true).exec('https://www.example.com/a?b=1')![1]).toBe('https://www.example.com/a?b=1');
  });
  const gate = (over: Partial<C.GateState> = {}): C.GateState => ({ rules: [{ domain: 'a.com', includeSubdomains: true }, { domain: 'b.com', includeSubdomains: false }], unlocks: C.emptyUnlocks(), brk: { until: null }, emergency: C.emptyEmergency(), ...over });
  it('builds a valid rule only for blocked sites and re-blocks at expiry', () => {
    const g = gate({ unlocks: C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 10 * C.MIN) });
    const during = C.buildDnrRules(g, t0 + C.MIN, 'chrome-extension://x'), after = C.buildDnrRules(g, t0 + 10 * C.MIN, 'chrome-extension://x');
    expect(during.map(r => r.condition.regexFilter.includes('b\\.com'))).toEqual([true]);
    expect(after).toHaveLength(2); expect(new Set(after.map(r => r.id)).size).toBe(2);
    expect((after[0].action as any).redirect.regexSubstitution).toBe('chrome-extension://x/blocked.html?site=a.com&url=\\1');
  });
  it('plans the next resync at the earliest deadline; nothing when no deadline', () => {
    const g = gate({ unlocks: C.grantSiteUnlock(C.grantAllUnlock(C.emptyUnlocks(), t0, 30 * C.MIN), 'a.com', t0, 10 * C.MIN), brk: C.startBreak(t0, 5 * C.MIN) }); // a site unlock after a perfect one stands
    expect(C.nextExpiry(g, t0)).toBe(t0 + 5 * C.MIN); expect(C.nextExpiry(g, t0 + 6 * C.MIN)).toBe(t0 + 10 * C.MIN);
    expect(C.nextExpiry(gate(), t0)).toBeNull();
  });
  it('unlockInfo reports the reason and latest deadline', () => {
    const g = gate({ unlocks: C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 10 * C.MIN), brk: C.startBreak(t0, 5 * C.MIN) });
    expect(C.unlockInfo(g, 'a.com', t0)).toEqual({ until: t0 + 10 * C.MIN, reason: 'site' });
    expect(C.unlockInfo(g, 'b.com', t0)).toEqual({ until: t0 + 5 * C.MIN, reason: 'break' }); expect(C.unlockInfo(g, 'b.com', t0 + 6 * C.MIN)).toBeNull();
  });
});

describe('questions and grading', () => {
  const mc: C.Question = { id: 'a', kind: 'mc', prompt: 'p', options: ['x', 'y'], answer: 1, explanation: '', sourceHashes: [], usedBefore: false };
  const sh: C.Question = { ...mc, kind: 'short', options: undefined, answer: ['TCP three-way handshake', '42'] };
  it('grades multiple choice by index and short answers by normalized text or number', () => {
    expect(C.gradeAnswer(mc, 1)).toBe(true); expect(C.gradeAnswer(mc, 0)).toBe(false); expect(C.gradeAnswer(mc, null)).toBe(false);
    expect(C.gradeAnswer(sh, '  tcp   Three-Way handshake! ')).toBe(true); expect(C.gradeAnswer(sh, '42.0')).toBe(true); expect(C.gradeAnswer(sh, '43')).toBe(false); expect(C.gradeAnswer(sh, '')).toBe(false);
  });
  it('validates input', () => {
    expect(C.validateQuestionInput({ type: 'mc', prompt: 'What is TCP?', options: ['a', 'b'], answer: 1 }).ok).toBe(true);
    for (const bad of [{ type: 'mc', prompt: 'What is TCP?', options: ['a'], answer: 0 }, { type: 'mc', prompt: 'What is TCP?', options: ['a', 'A'], answer: 0 }, { type: 'mc', prompt: 'What is TCP?', options: ['a', 'b'], answer: 2 }, { type: 'short', prompt: 'What is TCP?', answers: [' '] }, { type: 'essay', prompt: 'Explain it at length' }, { type: 'short', prompt: 'x', answers: ['a'] }])
      expect(C.validateQuestionInput(bad).ok).toBe(false);
  });
});

describe('quiz session timing (30 s per question, wall clock)', () => {
  const ids = ['a', 'b', 'c'], base = () => C.startSession({ id: 's', mode: 'normal', site: 'x.com', focusActive: false, ids, now: t0 });
  it('answering moves on; the next 30 s start after the 1.5 s right/wrong result', () => {
    expect(C.FEEDBACK_MS).toBe(1500);
    expect(C.submitAnswer(base(), 1, t0 + 5000, 0)).toMatchObject({ index: 1, deadline: t0 + 5000 + 1500 + 30000, answers: [1, null, null] });
  });
  it('a late answer is discarded and never credited to the next question', () => {
    const s = C.submitAnswer(base(), 1, t0 + 31000, 0);
    expect(s.answers).toEqual([null, null, null]); expect(s.index).toBe(1); expect(s.deadline).toBe(t0 + 60000);
  });
  it('lapsed questions chain from the old deadline, not from when the person returns', () => {
    const s = C.settleSession(base(), t0 + 70000); expect(s.index).toBe(2); expect(s.deadline).toBe(t0 + 90000);
  });
  it('leaving the app for minutes (no pause) finishes the quiz with everything unanswered', () => {
    const s = C.settleSession(base(), t0 + 10 * C.MIN); expect(C.isFinished(s)).toBe(true); expect(s.answers).toEqual([null, null, null]);
  });
  it('exactly at the deadline counts as lapsed', () => { expect(C.settleSession(base(), t0 + 30000).index).toBe(1); expect(C.settleSession(base(), t0 + 29999).index).toBe(0); });
});
