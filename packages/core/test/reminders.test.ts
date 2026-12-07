import { describe, it, expect } from 'vitest';
import * as C from '../src';
// Monday 30 Nov 2026 … Sunday 6 Dec 2026 (UTC unless a zone is given)
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 10, 30 + day, h, m);
type In = Partial<C.ReminderInput>;
/** Runs the app continuously (a look every minute) from `from` to `to`, collecting what it sends or skips. */
function run(st: C.ReminderState, from: number, to: number, input: (t: number) => In = () => ({})) {
  const sent: { t: number; kind: string; slotHour: number; id: string }[] = [], skipped: { slotHour: number; why: string }[] = [];
  for (let t = from; t <= to; t += C.MIN) {
    const r = C.reminderStep(st, { now: t, tz: 'UTC', enabled: true, pausedDay: null, focusActive: false, todayFocusMs: 0, ...input(t) }); st = r.state;
    if (r.send) sent.push({ t, kind: r.send.kind, slotHour: r.send.slotHour, id: r.send.message.id }); if (r.skipped) skipped.push(r.skipped);
  }
  return { st, sent, skipped };
}
const fresh = C.emptyReminderState;

describe('focus reminders: schedule', () => {
  it('Monday to Saturday at 8, 11, 14, 17 and 20 local time, each once, with different messages', () => {
    const r = run(fresh(), at(0, 6), at(0, 23, 59));
    expect(r.sent.map(s => [new Date(s.t).getUTCHours(), new Date(s.t).getUTCMinutes(), s.kind])).toEqual([[8, 0, 'scheduled'], [11, 0, 'scheduled'], [14, 0, 'scheduled'], [17, 0, 'scheduled'], [20, 0, 'scheduled']]);
    expect(new Set(r.sent.map(s => s.id)).size).toBe(5);
    expect(run(fresh(), at(5, 6), at(5, 23)).sent).toHaveLength(5); // Saturday
  });
  it('never on Sunday, and nothing new after 20:00 or from 22:00', () => {
    expect(run(fresh(), at(6, 0), at(6, 23, 59)).sent).toEqual([]);
    const r = run(fresh(), at(0, 20, 1), at(0, 23, 59)); expect(r.sent.filter(s => s.slotHour !== 20)).toEqual([]);
  });
  it('messages are kind and distinct, each with its own emoji and artwork, and the order changes from day to day', () => {
    const M = C.REMINDER_MESSAGES; expect(M.length).toBeGreaterThanOrEqual(6);
    for (const k of ['id', 'emoji', 'art', 'title', 'body'] as const) expect(new Set(M.map(m => m[k])).size).toBe(M.length);
    expect(M.map(m => m.title + ' ' + m.body).join(' ')).not.toMatch(/haven'?t|only|behind|fail|should|must|lazy|wasted|again\?/i);
    const day = (d: number) => run(fresh(), at(d, 7), at(d, 21)).sent.map(s => s.id); expect(day(0)).not.toEqual(day(1));
  });
  it('uses the device-local day and hour (Halifax: 8:00 local is 12:00 UTC)', () => {
    let st = fresh(); const step = (t: number) => { const r = C.reminderStep(st, { now: t, tz: 'America/Halifax', enabled: true, pausedDay: null, focusActive: false, todayFocusMs: 0 }); st = r.state; return r.send; };
    expect(step(at(0, 11, 58))).toBeNull(); expect(step(at(0, 11, 59))).toBeNull(); expect(step(at(0, 12, 0))).toMatchObject({ kind: 'scheduled', slotHour: 8 });
  });
});

describe('focus reminders: eligibility', () => {
  it('stop for the day once recorded focus reaches 60 minutes; 59 minutes still gets them', () => {
    const r = run(fresh(), at(0, 7), at(0, 21), t => ({ todayFocusMs: t >= at(0, 12) ? 60 * C.MIN : 59 * C.MIN }));
    expect(r.sent.map(s => s.slotHour)).toEqual([8, 11]); expect(r.skipped.map(s => s.why)).toEqual(['goal-reached', 'goal-reached', 'goal-reached']);
  });
  it('a slot during a Focus session is dropped, not sent when the session ends; the next slot is checked as usual', () => {
    const r = run(fresh(), at(0, 7), at(0, 15), t => ({ focusActive: t >= at(0, 10, 40) && t < at(0, 11, 10) }));
    expect(r.skipped).toEqual([{ slotHour: 11, why: 'session-active' }]); expect(r.sent.map(s => s.slotHour)).toEqual([8, 14]);
  });
  it('off, or paused for today, means nothing is sent; pausing yesterday does not affect today', () => {
    expect(run(fresh(), at(0, 7), at(0, 21), () => ({ enabled: false })).sent).toEqual([]);
    expect(run(fresh(), at(0, 7), at(0, 21), () => ({ pausedDay: '2026-11-30' })).sent).toEqual([]);
    expect(run(fresh(), at(1, 7), at(1, 9), () => ({ pausedDay: '2026-11-30' })).sent).toHaveLength(1);
  });
});

describe('focus reminders: when the app was not running', () => {
  it('one catch-up per day, sent as soon as the app is back, then regular slots continue', () => {
    let r = run(fresh(), at(0, 7, 50), at(0, 9)); expect(r.sent.map(s => s.kind)).toEqual(['scheduled']);
    r = run(r.st, at(0, 15, 30), at(0, 16, 50)); expect(r.sent).toEqual([expect.objectContaining({ kind: 'catch-up', slotHour: 14, t: at(0, 15, 30) })]); // 11:00 and 14:00 were missed
    r = run(r.st, at(0, 19, 30), at(0, 21)); expect(r.skipped).toEqual([{ slotHour: 17, why: 'catch-up-used' }]); expect(r.sent).toEqual([expect.objectContaining({ kind: 'scheduled', slotHour: 20 })]);
  });
  it('the computer waking from sleep counts as the app being back', () => {
    const r = run(run(fresh(), at(0, 7, 50), at(0, 10, 58)).st, at(0, 11, 25), at(0, 11, 30)); expect(r.sent).toEqual([expect.objectContaining({ kind: 'catch-up', slotHour: 11, t: at(0, 11, 25) })]);
  });
  it('only between 8:00 and 22:00, only if still eligible then; otherwise that slot is dropped', () => {
    expect(run(run(fresh(), at(0, 18), at(0, 19)).st, at(0, 22, 30), at(0, 23)).skipped).toEqual([{ slotHour: 20, why: 'too-late' }]);
    const busy = run(run(fresh(), at(0, 7), at(0, 9)).st, at(0, 12), at(0, 13), t => ({ focusActive: t < at(0, 12, 30) }));
    expect(busy.sent).toEqual([]); expect(busy.skipped).toEqual([{ slotHour: 11, why: 'session-active' }]);
    expect(run(run(fresh(), at(0, 7), at(0, 9)).st, at(0, 12), at(0, 13), () => ({ enabled: false })).sent).toEqual([]);
  });
  it('opening the app just after a slot counts as on time, so the day keeps its catch-up', () => {
    const r = run(fresh(), at(0, 8, 2), at(0, 8, 5)); expect(r.sent).toEqual([expect.objectContaining({ kind: 'scheduled', slotHour: 8 })]); expect(r.st.catchUpDay).toBeNull();
    const yesterday = run(fresh(), at(0, 21), at(0, 21, 5)).st, next = run(yesterday, at(1, 8, 1), at(1, 8, 3)); expect(next.sent[0]).toMatchObject({ kind: 'scheduled' });
  });
  it('never repeats a message on the same day, catch-up included', () => {
    let r = run(fresh(), at(0, 7, 59), at(0, 8, 1)); r = run(r.st, at(0, 12), at(0, 21)); expect(r.st.sent).toHaveLength(5); expect(new Set(r.st.sent).size).toBe(5); // 8:00, catch-up for 11:00, 14, 17, 20
  });
});

describe('material reminders', () => {
  const day = (h: number, m = 0) => Date.UTC(2026, 10, 30, h, m);
  const runB = (st: C.BatchReminderState, from: number, to: number, input: (t: number) => Partial<{ enabled: boolean; overdue: boolean; quizActive: boolean }> = () => ({})) => {
    const sent: number[] = [], skipped: string[] = [];
    for (let t = from; t <= to; t += C.MIN) { const r = C.batchReminderStep(st, { now: t, tz: 'UTC', enabled: true, overdue: true, quizActive: false, ...input(t) }); st = r.state; if (r.send) sent.push(r.send.slotHour); if (r.skipped) skipped.push(`${r.skipped.slotHour}:${r.skipped.why}`); }
    return { st, sent, skipped };
  };
  it('every two hours from 8 AM to 8 PM local time while the material is unpassed for 2.5 days; nothing at 10 PM or overnight', () => {
    const r = runB(C.emptyBatchReminderState(), day(0), day(23, 59)); expect(r.sent).toEqual([8, 10, 12, 14, 16, 18, 20]);
    expect(new Set(r.st.sent).size).toBe(7); // varied, no repeats in a day
    expect(runB(C.emptyBatchReminderState(), day(7), day(23), () => ({ overdue: false })).sent).toEqual([]);
  });
  it('no catch-up: slots missed while closed are skipped, and the next slot is sent as usual', () => {
    let r = runB(C.emptyBatchReminderState(), day(7, 50), day(8, 30)); expect(r.sent).toEqual([8]);
    r = runB(r.st, day(13, 30), day(14, 5)); expect(r.sent).toEqual([14]); expect(r.skipped).toEqual(['12:missed']); // 10 and 12 not sent late
  });
  it('a slot during a quiz is skipped and not sent afterwards; disabling stops them', () => {
    const r = runB(C.emptyBatchReminderState(), day(9, 50), day(12, 30), t => ({ quizActive: t >= day(9, 55) && t < day(10, 20) }));
    expect(r.sent).toEqual([12]); expect(r.skipped).toEqual(['8:missed', '10:quiz']);
    expect(runB(C.emptyBatchReminderState(), day(7), day(21), () => ({ enabled: false })).sent).toEqual([]);
  });
});
