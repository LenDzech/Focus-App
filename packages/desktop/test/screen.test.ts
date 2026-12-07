import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
import * as C from '@focus/core';
import { ScreenCheckService, emptyScreen } from '../src/screenCheckService'; import { FileStore } from '../src/store'; import { createOcr } from '../src/ocr';
const t0 = Date.UTC(2026, 11, 1, 12);
const MATERIAL = 'OSPF areas reduce routing overhead. The backbone area connects every other OSPF area. Routers exchange link-state advertisements inside an area. An area border router connects areas.';
function svc(o: { supported?: boolean; text?: string | Error; image?: () => Buffer | null } = {}) {
  const clock = { t: t0 }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-sc-')), sess = { focus: 'f1' as string | null, practice: null as string | null }, captured: Buffer[] = [], seenByOcr: number[] = [];
  const ocr = { recognize: async (b: Buffer | string) => { seenByOcr.push((b as Buffer).length); if (o.text instanceof Error) throw o.text; return { text: o.text ?? 'Configure the OSPF backbone area and the area border router, then check link-state advertisements in this zebrafish lab today now', confidence: 90 }; }, close: async () => {} };
  let changes = 0;
  const s = new ScreenCheckService({ store: new FileStore(path.join(dir, 'screen.json')), ocr, now: () => clock.t, onChange: () => changes++, support: () => ({ supported: o.supported ?? true, reason: 'Wayland asks you to pick the screen every time, so automatic checks are not possible there.' }),
    capture: async () => { const b = o.image ? o.image() : Buffer.from('fake-png-bytes-of-the-screen'); if (b) captured.push(b); return b; }, currentSession: k => sess[k], materialText: id => (id === 'm1' ? { name: 'ospf.md', text: MATERIAL } : null) });
  return { s, clock, dir, sess, captured, seenByOcr, changes: () => changes };
}
const tick = async (x: ReturnType<typeof svc>, ms: number) => { x.clock.t += ms; await x.s.tick(); };

describe('screen checks are opt-in per session', () => {
  it('are off by default, need a running session, something to compare with, and a supported system', () => {
    const x = svc(); expect(x.s.view().session).toBeNull(); x.sess.focus = null; expect(() => x.s.enable({ kind: 'focus', materialId: 'm1' })).toThrow(/Start a Focus session first/); x.sess.focus = 'f1';
    expect(() => x.s.enable({ kind: 'focus' })).toThrow(/study material/); expect(() => x.s.enable({ kind: 'focus', materialId: 'nope' })).toThrow(/not found/); expect(() => x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 7 })).toThrow(/interval/);
    expect(() => svc({ supported: false }).s.enable({ kind: 'focus', materialId: 'm1' })).toThrow(/Wayland/);
    x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); expect(x.s.view().session).toMatchObject({ kind: 'focus', source: 'ospf.md', nextInMs: 5 * C.MIN });
    const w = svc(); w.s.enable({ kind: 'focus', words: 'subnetting vlsm masks binary' }); expect(w.s.view().session!.source).toBe('your task words');
  });
  it('end by themselves when that session ends (a new session needs a new opt-in), and can be switched off at any time', async () => {
    const x = svc(); x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); x.sess.focus = 'f2'; await tick(x, 1000); expect(x.s.view().session).toBeNull(); expect(x.captured).toHaveLength(0);
    const y = svc(); y.sess.practice = 'p1'; y.s.enable({ kind: 'practice', materialId: 'm1', intervalMin: 5 }); y.s.disable(); await tick(y, 6 * 60_000); expect(y.captured).toHaveLength(0);
  });
});

describe('a check', () => {
  it('runs only when due, keeps a label (no text, no picture), wipes the captured bytes, and spaces the next check one interval later', async () => {
    const x = svc(); x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(x, 4 * 60_000); expect(x.captured).toHaveLength(0);
    await tick(x, 60_000); expect(x.captured).toHaveLength(1); expect(x.captured[0].every(b => b === 0)).toBe(true); expect(x.seenByOcr).toEqual(['fake-png-bytes-of-the-screen'.length]);
    const f = x.s.view().flags[0]; expect(f).toMatchObject({ label: 'related', correction: null, effective: 'related' }); expect(Object.keys(x.s.s.flags[0]).sort()).toEqual(['at', 'checked', 'correction', 'hits', 'id', 'label', 'sessionId']);
    const saved = fs.readFileSync(path.join(x.dir, 'screen.json'), 'utf8'); expect(saved).not.toMatch(/zebrafish|Configure|configure|fake-png/); // words only seen on screen are never stored expect(fs.readdirSync(x.dir)).toEqual(['screen.json']);
    expect(x.s.view().session!.nextInMs).toBe(5 * C.MIN); await tick(x, 60 * 60_000); expect(x.captured).toHaveLength(2); // a long gap gives one check, not a burst
  });
  it('unrelated screens are "possibly unrelated"; failed captures or OCR errors are "unreadable", never "unrelated"', async () => {
    const a = svc({ text: 'Trending videos: funny cats compilation, best football goals this week, celebrity gossip roundup, cooking recipes for dinner tonight' }); a.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(a, 5 * 60_000); expect(a.s.view().flags[0].label).toBe('possibly-unrelated');
    const b = svc({ image: () => null }); b.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(b, 5 * 60_000); expect(b.s.view().flags[0].label).toBe('unreadable');
    const c = svc({ text: new Error('ocr crashed') }); c.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(c, 5 * 60_000); expect(c.s.view().flags[0].label).toBe('unreadable'); expect(c.captured[0].every(v => v === 0)).toBe(true);
  });
  it('switching off while a check is running keeps nothing from that check', async () => {
    const x = svc(); x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); x.clock.t += 5 * 60_000; const p = x.s.tick(); x.s.disable(); await p; expect(x.s.view().flags).toHaveLength(0); expect(x.captured[0].every(v => v === 0)).toBe(true);
  });
});

describe('review', () => {
  it('the person can confirm or correct a label; unreadable checks have nothing to review; flags can be cleared', async () => {
    const x = svc({ text: 'Trending videos: funny cats compilation, best football goals this week, celebrity gossip roundup, cooking recipes for dinner tonight' }); x.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(x, 5 * 60_000);
    const id = x.s.view().flags[0].id; x.s.review(id, 'wrong'); expect(x.s.view().flags[0]).toMatchObject({ correction: 'wrong', effective: 'on-task' }); x.s.review(id, null); expect(x.s.view().flags[0].effective).toBe('possibly-unrelated'); expect(() => x.s.review(id, 'maybe' as any)).toThrow();
    const u = svc({ image: () => null }); u.s.enable({ kind: 'focus', materialId: 'm1', intervalMin: 5 }); await tick(u, 5 * 60_000); expect(() => u.s.review(u.s.view().flags[0].id, 'right')).toThrow(/nothing to review/);
    x.s.clearFlags(); expect(x.s.view().flags).toEqual([]); x.s.reset(); expect(x.s.s).toEqual(emptyScreen());
  });
});

describe('real on-device OCR of a screen-like image', () => {
  it('reads a rendered picture and labels it against the material, all offline', async () => {
    const ocr = createOcr(); try { const img = fs.readFileSync(path.join(__dirname, 'fixtures', 'notes.png')), r = await ocr.recognize(img);
      const k = C.extractKeywords('A router forwards packets between networks. TCP uses a three-way handshake with SYN and ACK segments. OSPF is a link-state routing protocol.');
      expect(C.scoreScreenText(r.text, k)).toMatchObject({ label: 'related' }); } finally { await ocr.close(); }
  }, 60_000);
});
