import * as C from '@focus/core';
import type { Store } from './store';
import type { ActiveWin } from './activeWindow';
export interface PracticeState { tools: C.PracticeTool[]; session: C.PracticeSession | null }
export const emptyPractice = (): PracticeState => ({ tools: C.PRESET_TOOLS.map(t => ({ ...t })), session: null });
export interface Probe { activeWindow: () => Promise<ActiveWin | null>; idleMs: () => number | null; support: () => { supported: boolean; reason: string } }
/** A separate 90-active-minute practice session in the tools you pick. It is never an unlock route and never counts toward streaks. */
export class PracticeService {
  s: PracticeState; private tabMatch: { host: string | null; at: number } = { host: null, at: 0 }; private lastSave = 0; last: { tool: string | null; reason: string } = { tool: null, reason: '' };
  constructor(private d: { store: Store<PracticeState>; core: C.GateCore; probe: Probe; onChange?: () => void; now?: () => number }) { this.s = { ...emptyPractice(), ...(d.store.load() ?? {}) }; for (const p of C.PRESET_TOOLS) if (!this.s.tools.some(t => t.id === p.id)) this.s.tools.push({ ...p }); }
  private now() { return (this.d.now ?? Date.now)(); } private save() { this.d.store.save(this.s); this.lastSave = this.now(); } private change() { this.save(); this.d.onChange?.(); }
  toggleTool(id: string, selected: boolean) { const t = this.s.tools.find(x => x.id === id); if (!t) throw new Error('Tool not found.'); t.selected = selected; this.change(); }
  addTool(x: unknown) { const t = C.validateTool(x, this.s.tools); this.s.tools.push(t); this.change(); return t; }
  removeTool(id: string) { const t = this.s.tools.find(x => x.id === id); if (t?.preset) throw new Error('Built-in tools can be switched off but not removed.'); this.s.tools = this.s.tools.filter(x => x.id !== id); this.change(); }
  /** Website tools: the browser extension reports only that the front tab is one of the chosen sites, and only while a session runs. */
  reportTab(host: string | null) { this.tabMatch = { host, at: this.now() }; }
  /** Hosts the extension should look for. Empty (so nothing is reported) when no session is running. */
  trackedHosts(): string[] { return this.s.session && !this.s.session.done ? this.s.tools.filter(t => t.selected && t.kind === 'website').flatMap(t => t.hosts) : []; }
  start() {
    if (this.s.session) throw new Error('A practice session is already running.'); if (!this.s.tools.some(t => t.selected)) throw new Error('Select at least one tool to practice in.');
    const sup = this.d.probe.support(); if (!sup.supported) throw new Error(sup.reason); this.s.session = C.startPractice(this.now()); this.last = { tool: null, reason: '' }; this.change();
  }
  stop() { const s = this.s.session; if (!s) return; if (s.accumulatedMs > 0) this.d.core.recordPractice(C.toRecord(s, this.now())); this.s.session = null; this.change(); }
  /** Called about once a second while a session runs. */
  async tick() {
    const s = this.s.session; if (!s) return; const now = this.now(), sup = this.d.probe.support(), app = sup.supported ? await this.d.probe.activeWindow() : null;
    const tab = now - this.tabMatch.at < C.TAB_REPORT_VALID_MS ? this.tabMatch.host : null, ctx: C.ActiveContext = { app, tabMatch: tab, idleMs: this.d.probe.idleMs(), supported: sup.supported };
    if (this.s.session !== s) return; // stopped while waiting for the window probe
    const next = C.tickPractice(s, this.s.tools, ctx, now), tool = C.matchTool(this.s.tools, ctx); this.s.session = next; const changed = next.paused !== s.paused || (tool?.id ?? null) !== this.last.tool; this.last = { tool: tool?.id ?? null, reason: next.paused };
    if (next.done) { this.d.core.recordPractice(C.toRecord(next, now)); this.s.session = null; this.change(); } else if (changed) this.change(); else if (now - this.lastSave > 10_000) this.save();
  }
  view() {
    const s = this.s.session, sup = this.d.probe.support(), names = new Map(this.s.tools.map(t => [t.id, t.name]));
    return { tools: this.s.tools, supported: sup.supported, supportNote: sup.reason, target: C.PRACTICE_TARGET_MS,
      session: s && { startedAt: s.startedAt, activeMs: s.accumulatedMs, paused: s.paused, current: this.last.tool ? names.get(this.last.tool) ?? null : null, perTool: Object.entries(s.perTool).map(([id, ms]) => ({ name: names.get(id) ?? id, ms })) },
      recent: this.d.core.d.practiceSessions.slice(-5).reverse().map(p => ({ endedAt: p.endedAt, activeMs: p.activeMs, completed: p.completed })) };
  }
}
