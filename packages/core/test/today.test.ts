import { describe, it, expect } from 'vitest';
import { nextSchedule } from '../src/schedule';
const at = (iso: string) => new Date(iso).getTime(), tz = 'UTC';
describe('next scheduled session (Today)', () => {
  const s = (days: number[], start: string, enabled = true) => ({ id: start, days, start, durationMs: 50 * 60_000, enabled });
  it('is later today, else the next matching day; disabled ones and past times are skipped', () => {
    const wed10 = at('2026-12-16T10:00:00Z'); // a Wednesday
    expect(nextSchedule([s([3], '11:00')], wed10, tz)).toEqual({ dayOffset: 0, start: '11:00', durationMs: 50 * 60_000 });
    expect(nextSchedule([s([3], '09:00')], wed10, tz)).toEqual({ dayOffset: 7, start: '09:00', durationMs: 50 * 60_000 });
    expect(nextSchedule([s([4, 5], '09:00'), s([3], '08:00', false)], wed10, tz)).toEqual({ dayOffset: 1, start: '09:00', durationMs: 50 * 60_000 });
    expect(nextSchedule([], wed10, tz)).toBeNull();
  });
});
