import { describe, it, expect } from 'vitest';
import * as C from '../src';
const t0 = Date.UTC(2026, 11, 1, 12);
const MATERIAL = 'OSPF areas reduce routing overhead. The backbone area connects every other OSPF area. Routers exchange link-state advertisements inside an area. An area border router connects areas. Link-state advertisements describe routers and networks.';
describe('screen-check keywords and scoring (on-device only)', () => {
  it('keywords are the most frequent meaningful words, with typed task words first, and no filler or numbers', () => {
    const k = C.extractKeywords(MATERIAL, 'subnetting OSPF'); expect(k.slice(0, 2)).toEqual(['subnetting', 'ospf']); expect(k).toContain('area'); expect(k).toContain('advertisements');
    for (const w of ['the', 'every', 'other', '2024']) expect(k).not.toContain(w); expect(C.extractKeywords('x'.repeat(5) + ' ' + Array.from({ length: 100 }, (_, i) => `word${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(' ')).length).toBe(C.MAX_KEYWORDS);
  });
  it('labels screen text as related, possibly unrelated, or unreadable (too little text is never called unrelated)', () => {
    const k = C.extractKeywords(MATERIAL);
    expect(C.scoreScreenText('Lab notes: configure the OSPF backbone area and check link-state advertisements between each area border router in the topology today please', k)).toMatchObject({ label: 'related' });
    expect(C.scoreScreenText('Trending videos: funny cats compilation, best football goals this week, celebrity gossip roundup, cooking recipes for dinner tonight and more', k)).toMatchObject({ label: 'possibly-unrelated', hits: 0 });
    expect(C.scoreScreenText('loading', k)).toEqual({ label: 'unreadable', hits: 0, checked: k.length }); expect(C.scoreScreenText('a long readable text without any keywords here at all for this check', [])).toMatchObject({ label: 'unreadable' });
  });
});
describe('screen-check sessions', () => {
  it('need an allowed interval and something to compare with; checks are spaced one interval apart with no catch-up burst', () => {
    expect(() => C.startScreenSession({ sessionId: 's', kind: 'focus', now: t0, intervalMin: 7, keywords: ['a', 'b', 'c'], source: 'x' })).toThrow(/interval/);
    expect(() => C.startScreenSession({ sessionId: 's', kind: 'focus', now: t0, intervalMin: 10, keywords: ['a'], source: 'x' })).toThrow(/study material/);
    const s = C.startScreenSession({ sessionId: 's', kind: 'focus', now: t0, intervalMin: 10, keywords: ['ospf', 'area', 'router'], source: 'notes.md' });
    expect(C.isDue(s, t0 + 9 * C.MIN)).toBe(false); expect(C.isDue(s, t0 + 10 * C.MIN)).toBe(true); expect(C.scheduleNext(s, t0 + 3 * C.HOUR).nextAt).toBe(t0 + 3 * C.HOUR + 10 * C.MIN); expect(C.isDue(null, t0)).toBe(false);
  });
  it('a flag keeps only the label and counts (no text, no image), and the person\'s correction wins', () => {
    const s = C.startScreenSession({ sessionId: 's', kind: 'practice', now: t0, intervalMin: 5, keywords: ['ospf', 'area', 'router'], source: 'x' }), f = C.makeFlag(s, t0, { label: 'possibly-unrelated', hits: 0, checked: 3 });
    expect(Object.keys(f).sort()).toEqual(['at', 'checked', 'correction', 'hits', 'id', 'label', 'sessionId']); expect(C.effectiveLabel(f)).toBe('possibly-unrelated');
    expect(C.effectiveLabel({ ...f, correction: 'wrong' })).toBe('on-task'); expect(C.effectiveLabel({ ...f, correction: 'right' })).toBe('off-task'); expect(C.effectiveLabel({ ...f, label: 'related', correction: 'wrong' })).toBe('off-task'); expect(C.effectiveLabel({ ...f, label: 'unreadable', correction: 'right' })).toBe('unreadable');
  });
});
