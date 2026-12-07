import * as C from '@focus/core';
import type { Store } from './store';
import type { OcrEngine } from './ocr';
export interface ScreenState { session: C.ScreenSession | null; flags: C.ScreenFlag[]; intervalMin: number }
export const emptyScreen = (): ScreenState => ({ session: null, flags: [], intervalMin: 10 });
export interface ScreenDeps {
  store: Store<ScreenState>; ocr: OcrEngine; now?: () => number; onChange?: () => void;
  /** Captures the screen into memory (never to disk). Returns null when nothing could be captured. */
  capture: () => Promise<Buffer | null>;
  support: () => { supported: boolean; reason: string };
  /** The id of the running Focus or practice session, or null when none is running. */
  currentSession: (kind: 'focus' | 'practice') => string | null;
  /** Text of a study material, used only to pick comparison words. */
  materialText: (materialId: string) => { name: string; text: string } | null;
}
/** Optional screen checks: opted into per session, shown while on, read on this computer, and discarded at once. Only a label is kept. */
export class ScreenCheckService {
  s: ScreenState; busy = false; lastCheckAt = 0;
  constructor(private d: ScreenDeps) { this.s = { ...emptyScreen(), ...(d.store.load() ?? {}) }; }
  private now() { return (this.d.now ?? Date.now)(); } private save() { this.d.store.save(this.s); this.d.onChange?.(); }
  get active() { return !!this.s.session; }
  /** Opt in for the session that is running now. Ends by itself when that session ends. */
  enable(o: { kind: 'focus' | 'practice'; materialId?: string; words?: string; intervalMin?: number }) {
    const sup = this.d.support(); if (!sup.supported) throw new Error(sup.reason);
    const sessionId = this.d.currentSession(o.kind); if (!sessionId) throw new Error(o.kind === 'focus' ? 'Start a Focus session first. Screen checks are switched on for one session at a time.' : 'Start a practice session first. Screen checks are switched on for one session at a time.');
    const mat = o.materialId ? this.d.materialText(o.materialId) : null; if (o.materialId && !mat) throw new Error('That material was not found.');
    const words = (o.words ?? '').slice(0, 300), keywords = C.extractKeywords(mat?.text ?? '', words), intervalMin = o.intervalMin ?? this.s.intervalMin;
    this.s.session = C.startScreenSession({ sessionId, kind: o.kind, now: this.now(), intervalMin, keywords, source: mat ? mat.name : 'your task words' }); this.s.intervalMin = intervalMin; this.save();
  }
  disable() { if (!this.s.session) return; this.s.session = null; this.save(); }
  /** Called about once a second. Ends the checks when their session ended; otherwise runs a check when one is due. */
  async tick(): Promise<void> {
    const s = this.s.session; if (!s || this.busy) return;
    if (this.d.currentSession(s.kind) !== s.sessionId) { this.disable(); return; }
    const now = this.now(); if (!C.isDue(s, now)) return;
    this.busy = true; this.d.onChange?.();
    let img: Buffer | null = null, label: { label: C.ScreenLabel; hits: number; checked: number };
    try { img = await this.d.capture(); if (!img) label = { label: 'unreadable', hits: 0, checked: s.keywords.length }; else { const r = await this.d.ocr.recognize(img); label = C.scoreScreenText(r.text, s.keywords); } }
    catch { label = { label: 'unreadable', hits: 0, checked: s.keywords.length }; }
    finally { if (img) img.fill(0); img = null; this.busy = false; } // the picture is wiped and dropped right away; the read text was never kept
    if (this.s.session?.sessionId !== s.sessionId) { this.d.onChange?.(); return; } // switched off while checking: keep nothing
    this.lastCheckAt = now; this.s.flags = [...this.s.flags, C.makeFlag(s, now, label)].slice(-C.MAX_FLAGS); this.s.session = C.scheduleNext(s, this.now()); this.save();
  }
  review(id: string, correction: 'right' | 'wrong' | null) {
    const f = this.s.flags.find(x => x.id === id); if (!f) throw new Error('Check not found.'); if (f.label === 'unreadable') throw new Error('Unreadable checks have nothing to review.');
    if (correction !== null && correction !== 'right' && correction !== 'wrong') throw new Error('Invalid review.'); f.correction = correction; this.save();
  }
  clearFlags() { this.s.flags = []; this.save(); }
  reset() { this.s = emptyScreen(); this.save(); }
  view() {
    const s = this.s.session, sup = this.d.support(), now = this.now();
    return { supported: sup.supported, supportNote: sup.reason, intervals: C.SCREEN_INTERVALS_MIN, intervalMin: this.s.intervalMin, checking: this.busy,
      session: s && { kind: s.kind, source: s.source, keywords: s.keywords.length, nextInMs: Math.max(0, s.nextAt - now), startedAt: s.startedAt },
      flags: this.s.flags.slice(-30).reverse().map(f => ({ ...f, effective: C.effectiveLabel(f) })) };
  }
}
