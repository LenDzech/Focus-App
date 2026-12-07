import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { Engine, type AppState } from '../src/engine'; import type { Store } from '../src/store'; import { handleAction } from '../src/actions';
const MIN = C.MIN, H = C.HOUR, t0 = Date.UTC(2026, 10, 30, 7, 0); // Monday 07:00 UTC
const mem = (): Store<AppState> => { let d: string | null = null; return { load: () => (d ? JSON.parse(d) : null), save: s => { d = JSON.stringify(s); } }; };
const mc = (tag: string, i: number) => ({ type: 'mc', prompt: `Material ${tag}: explain item ${i} in context`, options: [`right ${tag}${i}`, `wrong ${tag}${i}`], answer: 0 });
function setup() { const clock = { t: t0 }, e = new Engine(mem(), () => clock.t, 'UTC'); e.addSite('a.com', true); e.addQuestions(Array.from({ length: 10 }, (_, i) => mc('A', i)), 'A');
  const run = (to: number) => { const out: number[] = []; for (; clock.t <= to; clock.t += MIN) { e.tick(); const s = e.batchReminderTick(); if (s) out.push(new Date(clock.t).getUTCHours()); } return out; };
  return { clock, e, run }; }

describe('material reminders in the desktop app', () => {
  it('start once the material is unpassed for 2.5 days: every two hours, 8 AM to 8 PM', () => {
    const r = setup(); expect(r.run(t0 + 2 * 24 * H)).toEqual([]); // 2 days: not yet
    expect(r.run(t0 + 3 * 24 * H + 14 * H)).toEqual([20, 8, 10, 12, 14, 16, 18, 20]); // due from Wednesday 19:00: 20 h, then all of Thursday
  });
  it('a reminder slot during a quiz is skipped', () => {
    const r = setup(); r.run(t0 + 3 * 24 * H + 1 * H - MIN); r.e.startQuiz('a.com'); expect(r.run(t0 + 3 * 24 * H + 1 * H + 10 * MIN)).toEqual([]); // 08:00 Thursday, during the quiz
  });
  it('adding new material, finishing the material, or the Settings switch stops them', () => {
    const a = setup(); a.run(t0 + 3 * 24 * H); a.e.addQuestions([mc('B', 1)], 'B'); expect(a.run(t0 + 4 * 24 * H)).toEqual([]);
    const b = setup(); expect(handleAction(b.e, 'settings', { materialRemindersOn: false })).toEqual({ ok: true }); expect(b.run(t0 + 4 * 24 * H)).toEqual([]);
    const c = setup(); c.run(t0 + 3 * 24 * H); c.e.startQuiz('a.com'); while (c.e.s.activeQuiz) c.e.answerQuiz(0, c.e.s.activeQuiz.index); expect(c.e.s.lastResult).toMatchObject({ batchFinished: true });
    expect(c.run(t0 + 4 * 24 * H)).toEqual([]);
  });
});
