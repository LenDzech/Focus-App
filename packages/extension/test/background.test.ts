import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { startBackground } from '../src/background'; import { blockView } from '../src/viewmodel'; import { fake } from './fakeChrome';

const t0 = Date.UTC(2026, 10, 25, 12), ORIGIN = 'chrome-extension://abc';
const batch = (tag: string, n: number) => Array.from({ length: n }, (_, i) => ({ type: 'mc', prompt: `Explain term${tag}x${i} in context alpha${tag}x${i}`, options: [`right${tag}x${i}`, `wrong${tag}x${i}`], answer: 0, explanation: 'because' }));
type F = ReturnType<typeof fake>;
async function boot(f = fake(), clock = { t: t0 }) { const bg = await startBackground({ chrome: f.chrome, now: () => clock.t, browser: 'Brave 131', tz: 'UTC' }); return { f, clock, bg }; }
const api = async (bg: any, name: string, arg?: any) => bg.handle({ type: 'api', name, arg }, {});
const state = async (bg: any) => api(bg, 'state');
async function take(bg: any, correct: number) { let n = 0; for (;;) { const a = (await state(bg)).quiz.active; if (!a) return; await api(bg, 'quizAnswer', { response: n++ < correct ? 0 : 1, index: a.index }); } }
/** An "app replica" that pushes its state into the extension like the desktop app does. */
const appCore = (clock: { t: number }) => { const d = C.emptyGateData(), box: { f?: C.FocusCore } = {}, g = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => !!box.f?.active });
  box.f = new C.FocusCore(d, { now: () => clock.t, commit() {}, tz: 'UTC' }); return Object.assign(g, { focus: box.f }); };
const push = async (f: F, app: C.GateCore, gate: object = {}, extra: object = {}) => { await f.getPort().h({ type: 'state', gate: { brk: { until: null }, focusUntil: null, ...gate }, sync: app.toSync(), ...extra }); };
const f_btn = (f: ReturnType<typeof fake>, id: string, i: number) => f.L.btn.forEach((fn: any) => fn(id, i));
const settle = () => new Promise(r => setTimeout(r, 10));

describe('standalone extension (no desktop app)', () => {
  it('runs a full quiz by itself: unlocks only the site for the normal hour, then the alarm re-blocks it', async () => {
    const { f, clock, bg } = await boot(); f.failConnect;
    await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addSite', { domain: 'b.com', includeSubdomains: false });
    expect(await api(bg, 'addQuestions', { inputs: batch('A', 60), label: 'notes' })).toMatchObject({ ok: true, value: { added: 60 } }); await settle(); expect(f.rules).toHaveLength(2);
    expect(await api(bg, 'quizStart', { site: 'a.com' })).toMatchObject({ ok: true }); await take(bg, 18); await settle();
    expect((await state(bg)).quiz.lastResult).toMatchObject({ verdict: 'pass', unlock: 'site' }); expect(f.rules).toHaveLength(1); expect(f.rules[0].condition.regexFilter).toContain('b\\.com');
    expect(f.alarms.resync).toEqual({ when: t0 + 60 * C.MIN });
    clock.t = t0 + 60 * C.MIN; await f.L.alarm[0]({ name: 'resync' }); await settle(); expect(f.rules).toHaveLength(2);
  });
  it('a perfect score unlocks every site; the harder-quiz and cooldown rules apply here too', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addSite', { domain: 'b.com', includeSubdomains: true });
    await api(bg, 'addQuestions', { inputs: batch('A', 200) }); await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 20); await settle(); expect(f.rules).toHaveLength(0);
    await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 10); expect((await state(bg)).quiz.cooldownStatus).toBe('cooling');
    expect(await api(bg, 'quizStart', { site: 'a.com' })).toMatchObject({ ok: false, error: expect.stringContaining('Cooldown') });
    clock.t += 2 * C.HOUR; await api(bg, 'quizStart', { site: 'a.com' }); expect((await state(bg)).quiz.active).toMatchObject({ mode: 'hard', count: 30, required: 28 });
  });
  it('cooldown, material and an unfinished quiz survive a service-worker restart; the block page sees the cooldown', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addQuestions', { inputs: batch('A', 100) });
    await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 5);
    const r2 = await boot(fake(f.local), clock); const g = ((await r2.bg.handle({ type: 'get' }, {})) as any).gate; expect(g.quiz.cooldownUntil).toBe(t0 + 2 * C.HOUR); expect(g.quiz.hardQuizDue).toBe(true);
    const blocked = blockView(g, 'a.com', clock.t); expect(blocked.kind === 'blocked' && blocked.routes[0].enabled).toBe(false);
    const r3 = await boot(fake(f.local), { t: t0 + C.HOUR }); await api(r3.bg, 'quizStart', { site: 'a.com' }).then(r => expect(r).toMatchObject({ ok: false }));
  });
  it('closing the browser mid-quiz cannot pause it: the lapsed quiz is scored when the worker wakes', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addQuestions', { inputs: batch('A', 60) }); await api(bg, 'quizStart', { site: 'a.com' });
    const r = await boot(fake(f.local), { t: t0 + 30 * C.MIN }); const s = await state(r.bg); expect(s.quiz.active).toBeNull(); expect(s.quiz.lastResult).toMatchObject({ verdict: 'cooldown', correct: 0 });
    expect(r.f.local.gateData.cooldown.until).toBe(t0 + 20 * 30000 + 2 * C.HOUR); // cooldown counts from when the quiz really ended
  });
  it('works without the app link: status shows standalone, rules still enforced from storage', async () => {
    const f = fake(); f.failConnect(); const { bg } = await boot(f); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await settle();
    expect(f.rules).toHaveLength(1); const s = await state(bg); expect(s.connection.connected).toBe(false); expect(s.connection.reason).toContain('Working on this browser only');
    const f2 = fake(f.local); f2.failConnect(); await boot(f2); expect(f2.rules).toHaveLength(1);
  });
  it('validates settings; the emergency bypass is not offered here, but one started in the desktop app is honoured', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true });
    expect(await api(bg, 'quizSettings', { quizLength: 10 })).toMatchObject({ ok: false }); expect(await api(bg, 'quizSettings', { quizLength: 30, siteUnlockMs: 3 * C.HOUR })).toMatchObject({ ok: true });
    for (const name of ['emergencyRequest', 'emergencyCancel', 'emergencyActivate']) expect(await api(bg, name, { reason: 'urgent', ms: C.HOUR, confirmed: true })).toMatchObject({ ok: false, error: expect.stringMatching(/desktop app.*Settings/) });
    expect(bg.data.emergency.pending).toBeNull(); await settle(); expect(f.rules).toHaveLength(1);
    // the desktop app's bypass arrives by sync, with its own reason, wait and confirmation already done there
    const app = appCore(clock); app.applySync(bg.core.toSync()); app.requestEmergency('urgent'); clock.t += 5 * C.MIN; app.activateEmergency(10 * C.HOUR, true);
    await push(f, app); await settle(); expect(f.rules).toHaveLength(0); expect(f.alarms.resync).toEqual({ when: clock.t + 3 * C.HOUR });
    const v = blockView(bg.effectiveGate(), 'a.com', clock.t); expect(v.kind).toBe('unlocked');
    bg.data.emergency = C.emptyEmergency(); const blocked = blockView(bg.effectiveGate(), 'a.com', clock.t); expect(blocked.kind === 'blocked' && blocked.routes.map(r => r.id)).not.toContain('emergency');
  });
});

describe('merging with the desktop app', () => {
  it('adopts the app\'s sites, questions and cooldown, and refuses a quiz during the app\'s cooldown', async () => {
    const { f, clock, bg } = await boot(); const app = appCore(clock); app.addSite('a.com', true); app.addQuestions(batch('A', 100));
    app.startQuiz('a.com'); let n = 0; while (app.d.activeQuiz) app.answerQuiz(n++ < 5 ? 0 : 1, app.d.activeQuiz.index);
    f.sent.length = 0; await push(f, app); await settle();
    const s = await state(bg); expect(s.sites).toHaveLength(1); expect(s.quiz.bank.total).toBe(100); expect(s.connection.connected).toBe(true);
    expect(await api(bg, 'quizStart', { site: 'a.com' })).toMatchObject({ ok: false, error: expect.stringContaining('Cooldown') }); expect(f.rules).toHaveLength(1);
    expect(f.sent.filter(m => m.type === 'sync')).toHaveLength(0); // nothing new to tell the app: no echo
  });
  it('sends its own additions to the app, and an unlock earned here reaches the app', async () => {
    const { f, clock, bg } = await boot(); const app = appCore(clock); app.addSite('a.com', true); await push(f, app); f.sent.length = 0;
    await api(bg, 'addQuestions', { inputs: batch('B', 60) }); const out = f.sent.filter(m => m.type === 'sync').at(-1); expect(out.state.bank).toHaveLength(60);
    await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 18); const last = f.sent.filter(m => m.type === 'sync').at(-1); expect(last.state.unlocks.siteUnlocks['a.com']).toBe(t0 + 60 * C.MIN);
    expect(app.applySync(last.state)).toBe(true); expect(app.d.unlocks.siteUnlocks['a.com']).toBe(t0 + 60 * C.MIN);
  });
  it('pushes local-only data back when the app is missing it, but stays quiet when both already agree', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); f.sent.length = 0;
    await push(f, appCore(clock)); expect(f.sent.filter(m => m.type === 'sync').length).toBeGreaterThan(0);
    const app2 = appCore(clock); app2.applySync(bg.core.toSync()); f.sent.length = 0; await push(f, app2); expect(f.sent.filter(m => m.type === 'sync')).toHaveLength(0);
  });
  it('Focus Mode comes from the replicated timer: only a perfect score unlocks while it runs, and it lapses on its own', async () => {
    const { f, clock, bg } = await boot(); const app = appCore(clock); app.addSite('a.com', true); app.addQuestions(batch('A', 200)); app.focus.startFocus(); await push(f, app);
    await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 19); expect((await state(bg)).quiz.lastResult).toMatchObject({ verdict: 'pass', unlock: 'none' }); expect(f.rules).toHaveLength(1);
    clock.t += 26 * C.MIN; await api(bg, 'quizStart', { site: 'a.com' }); await take(bg, 19); await settle(); expect((await state(bg)).quiz.lastResult).toMatchObject({ unlock: 'site' });
  });
  it('a break taken in the app suspends blocking here and re-blocks at its end', async () => {
    const { f, clock } = await boot(); const app = appCore(clock); app.addSite('a.com', true); app.focus.startFocus(); clock.t += 25 * C.MIN; app.focus.tick(); app.focus.acceptBreak(); await push(f, app); await settle();
    expect(f.rules).toHaveLength(0); expect(f.alarms.resync).toEqual({ when: clock.t + 5 * C.MIN }); clock.t += 5 * C.MIN; await f.L.alarm[0]({ name: 'resync' }); await settle(); expect(f.rules).toHaveLength(1);
  });
  it('the timer is shared both ways: the app\'s running session shows here, and a pause in the browser reaches the app', async () => {
    const { f, clock, bg } = await boot(); const app = appCore(clock); app.focus.startFocus(); await push(f, app); clock.t += 5 * C.MIN;
    expect(await state(bg)).toMatchObject({ focusActive: true, remainingMs: 20 * C.MIN }); f.sent.length = 0; await api(bg, 'pause');
    const sync = f.sent.filter(m => m.type === 'sync').at(-1); expect(sync.state.timer.status).toBe('paused'); app.applySync(sync.state); expect(app.d.timer.status).toBe('paused');
  });
});

describe('Focus timer in the extension (popup / pop-out)', () => {
  it('start, pause, resume, rewind (capped) and stop work without the app, from one saved timer', async () => {
    const { clock, bg } = await boot(); await api(bg, 'start'); clock.t += 10 * C.MIN; expect(await state(bg)).toMatchObject({ focusActive: true, remainingMs: 15 * C.MIN, timer: { status: 'running' } });
    await api(bg, 'pause'); clock.t += 99 * C.MIN; expect((await state(bg)).remainingMs).toBe(15 * C.MIN); await api(bg, 'resume'); await api(bg, 'rewind'); expect((await state(bg)).remainingMs).toBe(20 * C.MIN);
    await api(bg, 'rewind'); await api(bg, 'rewind'); expect((await state(bg)).remainingMs).toBe(25 * C.MIN); await api(bg, 'stop'); const s = await state(bg); expect(s.focusActive).toBe(false); expect(s.sessionsToday[0].outcome).toBe('stopped');
  });
  it('a session keeps running against its deadline while the browser is closed, and is recorded at the real end time', async () => {
    const a = await boot(); await api(a.bg, 'start'); const copy = () => JSON.parse(JSON.stringify(a.f.local)), clock2 = { t: t0 + C.HOUR }, b = await boot(fake(copy()), clock2);
    const s = await state(b.bg); expect(s.focusActive).toBe(false); expect(s.sessionsToday[0]).toMatchObject({ outcome: 'completed', endedAt: t0 + 25 * C.MIN }); expect(s.breakOffer).toMatchObject({ kind: 'short' });
    const mid = await boot(fake(copy()), { t: t0 + 10 * C.MIN }); expect(await state(mid.bg)).toMatchObject({ focusActive: true, remainingMs: 15 * C.MIN }); // restarted mid-session: continues from the saved deadline
  });
  it('a one-minute alarm keeps things settled; accepting a break suspends blocking, ending it early restores it', async () => {
    const { f, clock, bg } = await boot(); expect(f.alarms.tick).toEqual({ periodInMinutes: 1 }); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'start'); clock.t += 25 * C.MIN;
    await f.L.alarm[0]({ name: 'tick' }); await settle(); expect((await state(bg)).breakOffer).toMatchObject({ kind: 'short' }); expect(f.rules).toHaveLength(1);
    await api(bg, 'acceptBreak'); await settle(); expect(f.rules).toHaveLength(0); expect(f.alarms.resync).toEqual({ when: clock.t + 5 * C.MIN });
    await api(bg, 'endBreak'); await settle(); expect(f.rules).toHaveLength(1);
  });
  it('a due schedule asks first (popup + notification with Start/Skip); nothing starts until confirmed', async () => {
    const f = fake(), clock = { t: t0 - 30000 }, bg = await startBackground({ chrome: f.chrome, now: () => clock.t, tz: 'UTC' });
    expect(await api(bg, 'scheduleSave', { days: [3], start: '12:00', durationMs: 50 * C.MIN })).toMatchObject({ ok: true }); await f.L.alarm[0]({ name: 'tick' }); expect((await state(bg)).schedulePrompt).toBeNull();
    clock.t = t0 + 20000; await f.L.alarm[0]({ name: 'tick' }); await f.L.alarm[0]({ name: 'tick' }); const s = await state(bg);
    expect(s).toMatchObject({ focusActive: false, schedulePrompt: { durationMs: 50 * C.MIN } }); const asked = f.notes.filter(n => n.id === 'sched'); expect(asked).toHaveLength(1); expect(asked[0].buttons.map((b: any) => b.title)).toEqual(['Start now', 'Skip today']);
    expect(await api(bg, 'confirmSchedule')).toMatchObject({ ok: true }); expect(await state(bg)).toMatchObject({ focusActive: true, schedulePrompt: null, timer: { originalMs: 50 * C.MIN } }); expect(f.cleared).toContain('sched');
    await api(bg, 'stop'); clock.t += C.MIN; await f.L.alarm[0]({ name: 'tick' }); expect((await state(bg)).schedulePrompt).toBeNull();
    expect(await api(bg, 'scheduleSave', { days: [], start: '12:00', durationMs: 50 * C.MIN })).toMatchObject({ ok: false });
  });
  it('the notification buttons start or skip the session; an unanswered prompt lapses', async () => {
    const mk = async () => { const f = fake(), clock = { t: t0 }, bg = await startBackground({ chrome: f.chrome, now: () => clock.t, tz: 'UTC' }); await api(bg, 'scheduleSave', { days: [3], start: '12:00', durationMs: 50 * C.MIN }); await f.L.alarm[0]({ name: 'tick' }); return { f, clock, bg }; };
    const a = await mk(); f_btn(a.f, 'sched', 0); expect((await state(a.bg)).focusActive).toBe(true);
    const b = await mk(); f_btn(b.f, 'sched', 1); expect(await state(b.bg)).toMatchObject({ focusActive: false, schedulePrompt: null });
    const c = await mk(); c.clock.t += 11 * C.MIN; await c.f.L.alarm[0]({ name: 'tick' }); expect(await state(c.bg)).toMatchObject({ focusActive: false, schedulePrompt: null }); expect(c.f.cleared).toContain('sched');
  });
  it('a prompt answered in the desktop app disappears here too', async () => {
    const { f, clock, bg } = await boot(); const app = appCore(clock); app.focus.saveSchedule({ days: [3], start: '12:00', durationMs: 50 * C.MIN }); app.focus.tick(); await push(f, app); expect((await state(bg)).schedulePrompt).not.toBeNull();
    clock.t += 1000; app.focus.confirmSchedule(); await push(f, app); expect(await state(bg)).toMatchObject({ schedulePrompt: null, focusActive: true }); expect(f.cleared).toContain('sched');
  });
  it('focus settings are validated (25-180 minutes) and apply to the next session', async () => {
    const { bg } = await boot(); expect(await api(bg, 'focusSettings', { focusMs: 24 * C.MIN })).toMatchObject({ ok: false }); expect(await api(bg, 'focusSettings', { focusMs: 45 * C.MIN })).toMatchObject({ ok: true });
    await api(bg, 'start'); expect((await state(bg)).timer.originalMs).toBe(45 * C.MIN);
  });
});

describe('navigation backstop, notifications, open-in-app', () => {
  it('an expired unlock re-blocks at navigation time even if the alarm was missed; subframes and unlisted sites are ignored', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); bg.data.unlocks = C.grantSiteUnlock(bg.data.unlocks, 'a.com', t0, 10 * C.MIN);
    clock.t = t0 + 11 * C.MIN; await f.L.nav[0]({ frameId: 0, tabId: 7, url: 'https://www.a.com/x' }); expect(f.tabUpdates[0]).toEqual({ id: 7, p: { url: `${ORIGIN}/blocked.html?site=a.com&url=https://www.a.com/x` } });
    await f.L.nav[0]({ frameId: 1, tabId: 7, url: 'https://a.com' }); await f.L.nav[0]({ frameId: 0, tabId: 8, url: 'https://unlisted.com' }); expect(f.tabUpdates).toHaveLength(1);
  });
  it('rate-limits notifications per tab and site (5 min) but records every blocked visit', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addSite', { domain: 'b.com', includeSubdomains: true });
    const view = (tab: number, site = 'a.com') => bg.handle({ type: 'blocked-view', site }, { tab: { id: tab }, url: ORIGIN + '/blocked.html?site=' + site });
    await view(1); clock.t += 4 * C.MIN; await view(1); const blocked = () => f.notes.filter(n => n.title === 'Site blocked').length; expect(blocked()).toBe(1); clock.t += 1; await view(2); await view(1, 'b.com'); expect(blocked()).toBe(3); clock.t += C.MIN; await view(1); expect(blocked()).toBe(4);
    expect(bg.data.interceptions).toHaveLength(5); expect(f.local.gateData.interceptions).toHaveLength(5);
  });
  it('forwards open-in-app requests only for known views, and reports failure when the app link is down', async () => {
    const { f, bg } = await boot(); expect(await bg.handle({ type: 'open', view: 'quiz', site: 'a.com' }, {})).toEqual({ ok: true }); expect(f.sent.at(-1)).toEqual({ type: 'open', view: 'quiz', site: 'a.com' });
    expect(await bg.handle({ type: 'open', view: 'hack', site: 'a.com' }, {})).toBeUndefined();
    const g = fake(); g.failConnect(); const b2 = await boot(g); expect(await b2.bg.handle({ type: 'open', view: 'quiz', site: 'a.com' }, {})).toEqual({ ok: false });
  });
});

describe('block page view model', () => {
  const gate = (over: Partial<C.GateSnapshot> = {}): C.GateSnapshot => ({ rules: [{ domain: 'a.com', includeSubdomains: true }], unlocks: C.emptyUnlocks(), brk: { until: null }, emergency: C.emptyEmergency(), focusActive: false, at: t0, ...over });
  const quiz = (over: Partial<C.QuizGate> = {}): C.QuizGate => ({ cooldownUntil: null, hardQuizDue: false, freshUntil: t0 + 40 * C.HOUR, ...over });
  const routes = (g: C.GateSnapshot, now = t0) => { const v = blockView(g, 'www.a.com', now); if (v.kind !== 'blocked') throw new Error('not blocked'); return v; };
  it('the quiz is enabled when available; challenges need the app; the emergency bypass is never offered here', () => { expect(routes(gate({ quiz: quiz() })).routes.map(r => [r.id, r.enabled])).toEqual([['quiz', true], ['challenge', false]]); });
  it('Focus Mode: perfect-score wording and no challenge route', () => { const v = routes(gate({ quiz: quiz(), focusActive: true })); expect(v.routes.map(r => r.id)).toEqual(['quiz']); expect(v.routes[0].label).toContain('perfect score only'); });
  it('cooldown disables the quiz (no bypass shortcut on this page), and ends on its own at the deadline', () => {
    const g = gate({ quiz: quiz({ cooldownUntil: t0 + C.HOUR, hardQuizDue: true }) }), v = routes(g);
    expect(v.routes[0]).toMatchObject({ enabled: false }); expect(v.routes[0].note).toContain('Cooldown until'); expect(v.routes.map(r => r.id)).toEqual(['quiz', 'challenge']); expect(v.cooldownUntil).toBe(t0 + C.HOUR);
    expect(routes(g, t0 + C.HOUR).routes[0]).toMatchObject({ enabled: true, label: 'Take the harder quiz' });
  });
  it('stale or missing material offers a way to add material', () => {
    const v = routes(gate({ quiz: quiz({ freshUntil: t0 - 1 }) })); expect(v.routes[0].enabled).toBe(false); expect(v.routes.find(r => r.id === 'study')).toMatchObject({ enabled: true });
    expect(routes(gate({ quiz: quiz({ freshUntil: null }) })).routes.some(r => r.id === 'study')).toBe(true);
  });
  it('unlocked shows the countdown source; unlisted and no-data states are distinct', () => {
    const g = gate({ unlocks: C.grantSiteUnlock(C.emptyUnlocks(), 'a.com', t0, 10 * C.MIN) });
    expect(blockView(g, 'a.com', t0)).toEqual({ kind: 'unlocked', until: t0 + 10 * C.MIN, reason: 'site' }); expect(blockView(g, 'zzz.com', t0).kind).toBe('not-listed'); expect(blockView(null, 'a.com', t0).kind).toBe('unknown');
  });
});

describe('insights and milestones in the extension', () => {
  it('serves insights, earns a milestone from three recorded days, and shares "seen" with the desktop app', async () => {
    const { f, clock, bg } = await boot(); expect(((await api(bg, 'insights', {})) as any).value.month.hasData).toBe(false);
    for (let i = 0; i < 3; i++) { await api(bg, 'start'); clock.t += 25 * C.MIN; await f.L.alarm[0]({ name: 'tick' }); clock.t += 24 * C.HOUR - 25 * C.MIN; await f.L.alarm[0]({ name: 'tick' }); }
    expect((await state(bg)).newAchievements.map((a: any) => a.id)).toEqual(['streak-3']); expect(((await api(bg, 'insights', {})) as any).value.streak.longest).toBe(3);
    const app = appCore(clock); await push(f, app); f.sent.length = 0; await api(bg, 'achievementsSeen', ['streak-3']); const out = f.sent.filter(m => m.type === 'sync').at(-1);
    app.applySync(out.state); expect(app.d.achievements['streak-3'].seen).toBe(true); expect((await state(bg)).newAchievements).toHaveLength(0);
  });
});

describe('delete all my data (extension)', () => {
  it('wipes questions, sites, history and notification state, and a stale app copy cannot bring it back', async () => {
    const { f, clock, bg } = await boot(); await api(bg, 'addSite', { domain: 'a.com', includeSubdomains: true }); await api(bg, 'addQuestions', { inputs: batch('A', 30) }); await api(bg, 'start'); await api(bg, 'stop');
    await bg.handle({ type: 'blocked-view', site: 'a.com' }, { tab: { id: 1 }, url: ORIGIN + '/blocked.html' }); const app = appCore(clock); app.applySync(bg.core.toSync()); await push(f, app); expect((await state(bg)).quiz.bank.total).toBe(30);
    clock.t += 1000; expect(await api(bg, 'deleteAllData')).toMatchObject({ ok: true }); await settle(); const s = await state(bg);
    expect(s.sites).toHaveLength(0); expect(s.quiz.bank.total).toBe(0); expect(s.sessionsToday).toHaveLength(0); expect(f.rules).toHaveLength(0); expect(f.local.notifyLog).toBeUndefined();
    await push(f, app); expect((await state(bg)).quiz.bank.total).toBe(0); app.applySync(bg.core.toSync()); expect(app.d.bank).toHaveLength(0); expect(app.d.sites).toHaveLength(0);
  });
});

describe('challenges route and website practice reporting', () => {
  const gate = (over: Partial<C.GateSnapshot> = {}): C.GateSnapshot => ({ rules: [{ domain: 'a.com', includeSubdomains: true }], unlocks: C.emptyUnlocks(), brk: { until: null }, emergency: C.emptyEmergency(), focusActive: false, at: t0, quiz: { cooldownUntil: null, hardQuizDue: false, freshUntil: t0 + 40 * C.HOUR }, ...over });
  it('the challenge route needs the desktop app; it is hidden in Focus Mode and unavailable during a cooldown', () => {
    const r = (g: C.GateSnapshot, connected: boolean) => { const v = blockView(g, 'a.com', t0, connected); if (v.kind !== 'blocked') throw new Error('x'); return v.routes.find(x => x.id === 'challenge'); };
    expect(r(gate(), false)).toMatchObject({ enabled: false, note: 'Needs the desktop app' }); expect(r(gate(), true)).toMatchObject({ enabled: true, note: 'Open in desktop app' }); expect(r(gate({ focusActive: true }), true)).toBeUndefined();
    expect(r(gate({ quiz: { cooldownUntil: t0 + C.HOUR, hardQuizDue: true, freshUntil: t0 + 24 * C.HOUR } }), true)).toMatchObject({ enabled: false, note: 'Unavailable during cooldown' });
  });
  it('the challenge route opens the desktop app', async () => { const { f, bg } = await boot(); expect(await bg.handle({ type: 'open', view: 'challenge', site: 'a.com' }, {})).toEqual({ ok: true }); expect(f.sent.at(-1)).toEqual({ type: 'open', view: 'challenge', site: 'a.com' }); });
  it('reports only a matching host name, only while the app asked for hosts, and nothing about other tabs', async () => {
    const { f, clock } = await boot(); const app = appCore(clock); f.tabState.url = 'https://www.netacad.com/course/1?token=secret'; f.sent.length = 0;
    await push(f, app, {}, { practice: { hosts: [] } }); expect(f.sent.filter(m => m.type === 'tabMatch')).toEqual([]); // no session: nothing is reported, not even a null
    await push(f, app, {}, { practice: { hosts: ['netacad.com'] } }); expect(f.sent.filter(m => m.type === 'tabMatch')).toEqual([{ type: 'tabMatch', match: 'www.netacad.com' }]); expect(JSON.stringify(f.sent)).not.toContain('secret');
    f.tabState.url = 'https://mail.example.org/inbox'; f.sent.length = 0; await f.L.act[0](); expect(f.sent.filter(m => m.type === 'tabMatch')).toEqual([{ type: 'tabMatch', match: null }]); expect(JSON.stringify(f.sent)).not.toContain('mail.example.org');
    f.tabState.url = 'https://netacad.com/'; f.tabState.focused = false; f.sent.length = 0; await f.L.foc[0](); expect(f.sent.filter(m => m.type === 'tabMatch')).toEqual([]); // still no match: no message
    f.tabState.focused = true; await f.L.upd[0](1, { url: 'x' }); expect(f.sent.at(-1)).toEqual({ type: 'tabMatch', match: 'netacad.com' }); f.sent.length = 0; await push(f, app, {}, { practice: { hosts: [] } }); expect(f.sent.filter(m => m.type === 'tabMatch')).toEqual([{ type: 'tabMatch', match: null }]);
  });
});

describe('encouragement on the block page and in the popup', () => {
  it('a positive line that changes every ten minutes, not on every visit', async () => {
    const { encouragement, ENCOURAGE } = await import('../src/blocked'); const t = Date.UTC(2026, 11, 1, 10, 0);
    expect(ENCOURAGE).toContain(encouragement(t)); expect(encouragement(t)).toBe(encouragement(t + 9 * 60_000)); expect(encouragement(t + 10 * 60_000)).not.toBe(encouragement(t));
  });
  it('the popup state carries recorded moments (a just-completed session) for the screen to show once', async () => {
    let t = Date.UTC(2026, 11, 1, 10, 0); const f = fake(); f.failConnect(); await startBackground({ chrome: f.chrome, now: () => t });
    const api = (name: string, arg?: unknown) => f.chrome.runtime.sendMessage({ type: 'api', name, arg });
    await api('start'); expect((await api('state')).cheers[0]).toMatchObject({ kind: 'focus-start' });
    t += 25 * C.MIN + 1000; const s = await api('state'); expect(s.cheers[0]).toMatchObject({ kind: 'focus-done', minutes: 25 });
  });
});
