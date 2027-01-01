import { describe, it, expect } from 'vitest';
import * as C from '../src';

const s = (endedAt: number, outcome: any = 'completed', min = 25) => ({ id: 's' + endedAt, startedAt: endedAt - min * 60000, endedAt, plannedMs: 25 * 60000, actualMs: min * 60000, outcome });
describe('Your forest', () => {
  it('grows one tree per finished session, checked practice task and checked challenge, in order; stopped sessions grow nothing', () => {
    const book = { ...C.emptyPracticeBook(), tasks: [{ id: 't1', title: 'VLAN trunking lab' } as any], done: [{ id: 'd1', skillId: 'g', taskId: 't1', at: 3000, how: 'checks' as const }] };
    const items = C.forestItems({ sessions: [s(1000), s(2000, 'stopped', 11), s(5000, 'completed', 50)], book, challenges: [{ at: 4000, challengeId: 'c1', title: 'Fix the broken DHCP' }] });
    expect(items.map(i => [i.kind, i.what])).toEqual([['session', '25 minutes'], ['practice', 'VLAN trunking lab'], ['challenge', 'Fix the broken DHCP'], ['session', '50 minutes']]);
  });
  it('fills 300 trees per forest: two sunny valleys, then the ink valley from three views, then around again', () => {
    expect(C.forestOf(0)).toMatchObject({ index: 0, trees: 0, style: { look: 'valley' } });
    expect(C.forestOf(300)).toMatchObject({ index: 0, trees: 300 }); expect(C.forestOf(301)).toMatchObject({ index: 1, trees: 1, style: { look: 'valley' } });
    expect(C.forestOf(601).style).toEqual({ look: 'ink', view: 'valley' }); expect(C.forestOf(901).style).toEqual({ look: 'ink', view: 'riverside' });
    expect(C.forestOf(1201).style).toEqual({ look: 'ink', view: 'above' }); expect(C.forestOf(1501)).toMatchObject({ index: 5, style: { look: 'valley' } });
  });
  it('counts trees per calendar month (empty months included) and follows the calendar for seasons', () => {
    const at = (y: number, m: number, d: number) => Date.UTC(y, m, d, 12);
    const items = C.forestItems({ sessions: [s(at(2026, 10, 3)), s(at(2026, 10, 20)), s(at(2027, 0, 5))] });
    const months = C.forestMonths(items, at(2027, 0, 9), 'UTC');
    expect(months.map(m => [m.key, m.count, m.end])).toEqual([['2026-11', 2, 2], ['2026-12', 0, 2], ['2027-01', 1, 3]]);
    expect([0, 3, 6, 9, 11].map(C.seasonOfMonth)).toEqual(['winter', 'spring', 'summer', 'autumn', 'winter']);
    expect(C.forestMonths([], at(2027, 0, 9), 'UTC')).toEqual([{ key: '2027-01', year: 2027, month: 0, count: 0, end: 0 }]);
  });
});
