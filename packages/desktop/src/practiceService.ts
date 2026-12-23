import * as C from '@focus/core';
import type { Store } from './store';
import type { ActiveWin } from './activeWindow';
import type { CodeSpec, RunResult } from './codeRunner';

/** What the session's wrap-up is about: shown after a session ends until it is saved or skipped. */
export interface PendingWrap { sessionId: string; skillId: string; taskId: string | null; goal: string; activeMs: number; completed: boolean; endedAt: number }
export interface SuggestDraft { skillId: string; tasks: C.TaskInput[]; dropped: number; at: number }
export interface PracticeState {
  tools: C.PracticeTool[]; session: C.PracticeSession | null; wrap: PendingWrap | null;
  /** Practice reminder (this computer only; the phone has its own switch). Off by default. */
  reminderOn: boolean; reminderPausedDay: string | null; reminder: C.PracticeReminderState; suggest: SuggestDraft | null; migrated?: boolean;
}
export const emptyPractice = (): PracticeState => ({ tools: C.PRESET_TOOLS.map(t => ({ ...t })), session: null, wrap: null, reminderOn: false, reminderPausedDay: null, reminder: C.emptyPracticeReminderState(), suggest: null });
export interface Probe { activeWindow: () => Promise<ActiveWin | null>; idleMs: () => number | null; support: () => { supported: boolean; reason: string } }
/** The optional AI helper: provider info and one consented model call (StudyService.askForPractice). */
export interface PracticeAi { info: () => { kind: string; requiresConsent: boolean; host: string; model: string }; ask: (what: string, text: string, system: string, user: string, consent: boolean) => Promise<string> }
export interface PracticeDeps {
  store: Store<PracticeState>; core: C.GateCore; probe: Probe; onChange?: () => void; now?: () => number; tz?: () => string | undefined;
  runCode?: (spec: CodeSpec, code: string) => Promise<RunResult>; ai?: PracticeAi;
}
const clip = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n);

/**
 * Practice by skill. A session is a time box of active time in the skill's tools; it never unlocks anything and never counts toward streaks.
 * Only checked work counts as done: a lab whose checks all pass on pasted output, or a code exercise whose tests all pass.
 */
export class PracticeService {
  s: PracticeState; private tabMatch: { host: string | null; at: number } = { host: null, at: 0 }; private lastSave = 0; last: { tool: string | null; reason: string } = { tool: null, reason: '' };
  constructor(private d: PracticeDeps) {
    this.s = { ...emptyPractice(), ...(d.store.load() ?? {}) }; for (const p of C.PRESET_TOOLS) if (!this.s.tools.some(t => t.id === p.id)) this.s.tools.push({ ...p });
    // first run with skills: the tools that were selected become General's tools, and existing history stays under General
    if (!this.s.migrated) { const sel = this.s.tools.filter(t => t.selected).map(t => t.id); d.core.editBook((b, now) => { const g = b.skills.find(x => x.id === C.GENERAL_SKILL)!; if (!g.toolIds.length && sel.length) { g.toolIds = sel; g.at = now; } }); this.s.migrated = true; this.save(); }
  }
  private now() { return (this.d.now ?? Date.now)(); } private tz() { return this.d.tz?.(); } private today() { return C.localClock(this.now(), this.tz()).day; }
  private save() { this.d.store.save(this.s); this.lastSave = this.now(); } private change() { this.save(); this.d.onChange?.(); }
  private book() { return this.d.core.book(); }
  private skill(id: string) { const s = this.book().skills.find(x => x.id === id && !x.deleted); if (!s) throw new Error('That skill is gone.'); return s; }
  private task(id: string) { const t = this.book().tasks.find(x => x.id === id && !x.deleted); if (!t) throw new Error('That task is gone.'); return t; }
  private edit<T>(fn: (b: C.PracticeBook, now: number) => T): T { const r = this.d.core.editBook(fn); this.d.onChange?.(); return r; }

  // ---- tools (one list; each skill picks which of them count) ----
  /** Adds an app or website to the list, and to the given skill's tools (`skillId`, if any). */
  addTool(x: unknown) { const t = C.validateTool(x, this.s.tools), sid = (x as any)?.skillId; if (typeof sid === 'string') this.skill(sid); t.selected = false; this.s.tools.push(t); this.change(); if (typeof sid === 'string') this.skillTool(sid, t.id, true); return t; }
  removeTool(id: string) { const t = this.s.tools.find(x => x.id === id); if (!t) throw new Error('Tool not found.'); if (t.preset) throw new Error('Built-in tools can be switched off but not removed.'); this.s.tools = this.s.tools.filter(x => x.id !== id); this.change(); }
  skillTool(skillId: string, toolId: string, on: boolean) {
    if (!this.s.tools.some(t => t.id === toolId)) throw new Error('Tool not found.');
    this.edit((b, now) => { const s = b.skills.find(x => x.id === skillId && !x.deleted); if (!s) throw new Error('That skill is gone.'); s.toolIds = on ? [...new Set([...s.toolIds, toolId])] : s.toolIds.filter(x => x !== toolId); s.at = now; });
  }
  /** Old single-list switch: now toggles the tool for General. */
  toggleTool(id: string, selected: boolean) { this.skillTool(C.GENERAL_SKILL, id, selected); }
  private toolsFor(skillId: string): C.PracticeTool[] { const ids = new Set(this.skill(skillId).toolIds); return this.s.tools.map(t => ({ ...t, selected: ids.has(t.id) })); }

  // ---- skills ----
  addSkill(x: { name: unknown; weeklyGoal?: unknown; toolIds?: unknown }) {
    return this.edit((b, now) => { const name = C.validSkillName(x.name, b), goal = C.validWeeklyGoal(x.weeklyGoal), ids = Array.isArray(x.toolIds) ? x.toolIds.filter(i => this.s.tools.some(t => t.id === i)) : [];
      const s: C.Skill = { id: C.newId('s', now), name, toolIds: ids, weeklyGoal: goal, archived: false, lastLengthMs: 45 * C.MIN, nextGoal: '', quizSource: null, at: now }; b.skills.push(s); return s; });
  }
  updateSkill(id: string, p: { name?: unknown; weeklyGoal?: unknown; archived?: unknown; quizSource?: unknown }) {
    this.edit((b, now) => { const s = b.skills.find(x => x.id === id && !x.deleted); if (!s) throw new Error('That skill is gone.');
      if (p.name !== undefined) s.name = C.validSkillName(p.name, b, id); if (p.weeklyGoal !== undefined) s.weeklyGoal = C.validWeeklyGoal(p.weeklyGoal);
      if (p.archived !== undefined) { if (id === C.GENERAL_SKILL && p.archived) throw new Error('General cannot be archived.'); if (this.s.session?.skillId === id && p.archived) throw new Error('Stop the session first.'); s.archived = !!p.archived; }
      if (p.quizSource !== undefined) s.quizSource = p.quizSource ? clip(p.quizSource, 200) : null; s.at = now; });
  }
  /** Deletes a skill and its tasks. Its checked work stays in the history (and in Insights' monthly line). */
  deleteSkill(id: string) {
    if (id === C.GENERAL_SKILL) throw new Error('General cannot be deleted.'); if (this.s.session?.skillId === id) throw new Error('Stop the session first.');
    this.edit((b, now) => { const s = b.skills.find(x => x.id === id && !x.deleted); if (!s) throw new Error('That skill is gone.'); s.deleted = true; s.at = now; for (const t of b.tasks) if (t.skillId === id && !t.deleted) { t.deleted = true; t.at = now; } });
  }

  // ---- tasks ----
  /** The task editor sends checks as text (see checksToText); any line it cannot read is refused with its line number. */
  private input(x: C.TaskInput & { checksText?: unknown }, keep: C.Check[] = []): C.TaskInput {
    if (typeof x?.checksText !== 'string') return x; const r = C.checksFromText(x.checksText, this.now(), keep); if (r.errors.length) throw new Error(r.errors.slice(0, 3).join(' '));
    const { checksText: _, ...rest } = x; return { ...rest, checks: r.checks };
  }
  addTask(skillId: string, x0: C.TaskInput) { const x = this.input(x0); this.skill(skillId); return this.edit((b, now) => { const t = C.makeTask(x, skillId, b, now); b.tasks.push(t); return t; }); }
  updateTask(id: string, x0: C.TaskInput) {
    const x = this.input(x0, this.task(id).checks);
    this.edit((b, now) => { const t = b.tasks.find(y => y.id === id && !y.deleted); if (!t) throw new Error('That task is gone.'); const n = C.makeTask(x, t.skillId, b, now, id);
      Object.assign(t, { title: n.title, notes: n.notes, steps: n.steps, checks: n.checks, code: n.code, at: now }); });
  }
  deleteTask(id: string) { if (this.s.session?.taskId === id) throw new Error('Stop the session first.'); this.edit((b, now) => { const t = b.tasks.find(y => y.id === id && !y.deleted); if (!t) throw new Error('That task is gone.'); t.deleted = true; t.at = now; }); }
  moveTask(id: string, dir: number) {
    this.edit((b, now) => { const t = b.tasks.find(y => y.id === id && !y.deleted); if (!t) throw new Error('That task is gone.'); const list = C.liveTasks(b, t.skillId), i = list.indexOf(t), j = i + (dir < 0 ? -1 : 1);
      if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; list.forEach((x, k) => { if (x.order !== k) { x.order = k; x.at = now; } }); });
  }
  tickStep(id: string, index: number, ticked: boolean) { this.edit((b, now) => { const t = b.tasks.find(y => y.id === id && !y.deleted); if (!t?.steps[index]) throw new Error('Step not found.'); t.steps[index].ticked = ticked; t.at = now; }); }
  /** "Paste a task": read without AI; the person reviews the preview and adds it. */
  parse(text: unknown) { const t = clip(text, 400_000); if (t.length < 3) throw new Error('Paste the task text first.'); return C.parseTasksText(t, this.now()); }
  chatbotPrompt(skillId: string) { return C.chatbotPrompt(this.skill(skillId).name); }
  exportTasks(skillId: string) { const s = this.skill(skillId); return { name: `${s.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'tasks'} tasks.json`, text: C.exportTasks(C.liveTasks(this.book(), skillId), s.name) }; }
  importTasks(skillId: string, text: unknown) {
    this.skill(skillId); const r = C.importTasks(clip(text, 2_000_000)); let added = 0, skipped = r.skipped;
    this.edit((b, now) => { for (const x of r.tasks) { try { b.tasks.push(C.makeTask(x, skillId, b, now)); added++; } catch { skipped++; } } }); return { added, skipped };
  }
  /** Starter packs: added to a skill of the pack's name (made if needed). Every task in them is checkable. */
  addPack(id: string) {
    const p = C.STARTER_PACKS.find(x => x.id === id); if (!p) throw new Error('Pack not found.');
    return this.edit((b, now) => {
      let s = b.skills.find(x => !x.deleted && x.name.toLowerCase() === p.skill.toLowerCase());
      if (!s) { s = { id: C.newId('s', now), name: p.skill, toolIds: p.id.startsWith('net') ? ['packettracer', 'gns3'] : ['vscode'], weeklyGoal: null, archived: false, lastLengthMs: 45 * C.MIN, nextGoal: '', quizSource: null, at: now }; b.skills.push(s); }
      else if (s.archived) { s.archived = false; s.at = now; }
      const have = new Set(C.liveTasks(b, s.id).map(t => t.title)); let added = 0; for (const x of p.tasks) if (!have.has(x.title)) { b.tasks.push(C.makeTask(x, s.id, b, now)); added++; }
      return { skillId: s.id, added };
    });
  }

  // ---- checking (the only way work counts) ----
  checkLab(taskId: string, outputs: Record<string, unknown>) { const o: Record<string, string> = {}; for (const [k, v] of Object.entries(outputs ?? {})) o[k] = clip(v, 200_000); const r = this.d.core.checkLab(taskId, o); this.d.onChange?.(); return r; }
  async runTests(taskId: string, code: unknown) {
    const t = this.task(taskId); if (!t.code) throw new Error('This task has no code tests.'); if (!this.d.runCode) throw new Error('Running code is not available here.');
    const src = String(code ?? ''); if (!src.trim()) throw new Error('Write your code first.'); if (src.length > 100_000) throw new Error('That code is too long.');
    const r = await this.d.runCode(t.code as CodeSpec, src); if (r.unavailable) throw new Error(r.unavailable);
    const { newlyDone } = this.d.core.recordTests(taskId, r.passed, r.total); this.d.onChange?.();
    return { passed: r.passed, total: r.total, error: r.error ?? null, failures: r.failures.slice(0, 5).map(f => f.hidden ? { index: f.index, hidden: true } : f), newlyDone };
  }
  redoLab(taskId: string, outputs: Record<string, unknown>) { const o: Record<string, string> = {}; for (const [k, v] of Object.entries(outputs ?? {})) o[k] = clip(v, 200_000); return { ...this.d.core.redoLab(taskId, o), newlyDone: null }; }
  /** Redo for practice: runs an already-checked exercise's tests without recording the run. */
  async redoTests(taskId: string, code: unknown) {
    const t = this.task(taskId); if (t.doneAt === null) throw new Error('Redo is for tasks that are already checked.'); if (!t.code) throw new Error('This task has no code tests.'); if (!this.d.runCode) throw new Error('Running code is not available here.');
    const src = String(code ?? ''); if (!src.trim()) throw new Error('Write your code first.'); if (src.length > 100_000) throw new Error('That code is too long.');
    const r = await this.d.runCode(t.code as CodeSpec, src); if (r.unavailable) throw new Error(r.unavailable);
    return { passed: r.passed, total: r.total, error: r.error ?? null, failures: r.failures.slice(0, 5).map(f => f.hidden ? { index: f.index, hidden: true } : f), newlyDone: null };
  }
  unlock(doneId: string, site: string) { const r = this.d.core.practiceUnlock(doneId, site); this.d.onChange?.(); return r; }
  setBookSettings(p: { perDay?: unknown; unlockOnChecked?: unknown }) {
    this.edit((b, now) => { if (p.perDay !== undefined) { if (p.perDay !== 1 && p.perDay !== 2) throw new Error('Choose 1 or 2 a day.'); b.settings.perDay = p.perDay; }
      if (p.unlockOnChecked !== undefined) b.settings.unlockOnChecked = !!p.unlockOnChecked; b.settingsAt = now; });
  }

  // ---- sessions ----
  /** Website tools: the browser extension reports only that the front tab is one of the chosen sites, and only while a session runs. */
  reportTab(host: string | null) { this.tabMatch = { host, at: this.now() }; }
  trackedHosts(): string[] { const s = this.s.session; if (!s || s.done) return []; return this.toolsFor(s.skillId ?? C.GENERAL_SKILL).filter(t => t.selected && t.kind === 'website').flatMap(t => t.hosts); }
  start(o: { skillId?: unknown; lengthMs?: unknown; goal?: unknown; taskId?: unknown } = {}) {
    if (this.s.session) throw new Error('A practice session is already running.');
    const skillId = typeof o.skillId === 'string' ? o.skillId : C.GENERAL_SKILL, sk = this.skill(skillId); if (sk.archived) throw new Error('That skill is archived. Restore it first.');
    if (!this.toolsFor(skillId).some(t => t.selected)) throw new Error(`Choose at least one tool for ${sk.name}.`);
    const lengthMs = o.lengthMs === undefined ? sk.lastLengthMs : C.validLength(o.lengthMs), taskId = typeof o.taskId === 'string' && o.taskId ? this.task(o.taskId).id : null;
    const sup = this.d.probe.support(); if (!sup.supported) throw new Error(sup.reason);
    const goal = clip(o.goal, 300);
    this.d.core.editBook((b, now) => { const s = b.skills.find(x => x.id === skillId)!; if (s.lastLengthMs !== lengthMs) { s.lastLengthMs = lengthMs; s.at = now; } });
    this.s.session = { ...C.startPractice(this.now()), targetMs: lengthMs, skillId, goal, taskId }; this.s.wrap = null; this.last = { tool: null, reason: '' }; this.change();
  }
  private end(s: C.PracticeSession, now: number) {
    if (s.accumulatedMs > 0) this.d.core.recordPractice(C.toRecord(s, now)); this.s.session = null;
    this.s.wrap = { sessionId: s.id, skillId: s.skillId ?? C.GENERAL_SKILL, taskId: s.taskId ?? null, goal: s.goal ?? '', activeMs: s.accumulatedMs, completed: s.done, endedAt: now };
  }
  stop() { const s = this.s.session; if (!s) return; this.end(s, this.now()); this.change(); }
  /** Wrap-up: "What did you do?" and "What's next?" (which becomes the skill's next goal). Saved in the history. */
  saveWrap(x: { did?: unknown; next?: unknown }) {
    const w = this.s.wrap; if (!w) throw new Error('There is no session to wrap up.'); const did = clip(x.did, 1000), next = clip(x.next, 300);
    this.d.core.editBook((b, now) => { if (did || next) b.wraps = [...b.wraps, { id: C.newId('w', now), skillId: w.skillId, sessionId: w.sessionId, did, next, at: now }].slice(-1000);
      const s = b.skills.find(k => k.id === w.skillId); if (s && next) { s.nextGoal = next; s.at = now; } });
    this.s.wrap = null; this.change();
  }
  skipWrap() { this.s.wrap = null; this.change(); }
  /** Called about once a second while a session runs. */
  async tick() {
    const s = this.s.session; if (!s) return; const now = this.now(), sup = this.d.probe.support(), app = sup.supported ? await this.d.probe.activeWindow() : null;
    const tab = now - this.tabMatch.at < C.TAB_REPORT_VALID_MS ? this.tabMatch.host : null, ctx: C.ActiveContext = { app, tabMatch: tab, idleMs: this.d.probe.idleMs(), supported: sup.supported };
    if (this.s.session !== s) return; // stopped while waiting for the window probe
    let tools: C.PracticeTool[]; try { tools = this.toolsFor(s.skillId ?? C.GENERAL_SKILL); } catch { tools = this.s.tools.map(t => ({ ...t, selected: false })); }
    const next = C.tickPractice(s, tools, ctx, now), tool = C.matchTool(tools, ctx); this.s.session = next; const changed = next.paused !== s.paused || (tool?.id ?? null) !== this.last.tool; this.last = { tool: tool?.id ?? null, reason: next.paused };
    if (next.done) { this.end(next, now); this.change(); } else if (changed) this.change(); else if (now - this.lastSave > 10_000) this.save();
  }

  // ---- practice reminder (off by default) ----
  setReminder(on: boolean) { this.s.reminderOn = !!on; this.change(); }
  pauseReminderToday(paused: boolean) { this.s.reminderPausedDay = paused ? this.today() : null; this.change(); }
  /** Called every second by the app (with whether a focus session runs). Returns the notification to show now, if any. */
  reminderTick(focusActive: boolean) {
    const r = C.practiceReminderStep(this.s.reminder, this.book(), { now: this.now(), tz: this.tz(), enabled: this.s.reminderOn, pausedDay: this.s.reminderPausedDay, sessionActive: focusActive || !!this.s.session });
    const changed = r.state.handled !== this.s.reminder.handled || r.state.day !== this.s.reminder.day; this.s.reminder = r.state; if (changed) this.save(); return r.send;
  }

  // ---- quiz link (only when a skill is linked to a material) ----
  missed(skillId: string): string[] {
    const src = this.skill(skillId).quizSource; if (!src) return []; const d = this.d.core.d;
    return d.bank.filter(q => q.source === src && d.qstate[C.matchKey(q)]?.missed).map(q => q.prompt).slice(0, 5);
  }
  quizSources(): string[] { return [...new Set(this.d.core.d.bank.map(q => q.source).filter((x): x is string => !!x))].sort(); }

  // ---- optional AI helper: drafts tasks with checks or tests, same consent flow as materials ----
  async suggest(skillId: string, o: { count?: unknown; consent?: unknown }) {
    if (!this.d.ai) throw new Error('The AI helper is not available here.'); const s = this.skill(skillId), b = this.book();
    const p = C.suggestPrompt(s.name, Number(o.count) || 3, C.liveTasks(b, skillId).map(t => t.title), s.nextGoal);
    const text = await this.d.ai.ask(`Practice tasks for ${s.name}`, `practice:${s.name}`, p.system, p.user, o.consent === true);
    const r = C.parseSuggested(text, this.now()); if (!r.tasks.length) throw new Error('The model did not produce any checkable tasks. Try again, or paste a task yourself.');
    this.s.suggest = { skillId, tasks: r.tasks, dropped: r.dropped, at: this.now() }; this.change(); return this.s.suggest;
  }
  acceptSuggested(keep: unknown) {
    const d = this.s.suggest; if (!d) throw new Error('There are no suggested tasks.'); const idx = Array.isArray(keep) ? new Set(keep.map(Number)) : new Set(d.tasks.map((_, i) => i)); let added = 0;
    this.edit((b, now) => { for (const [i, x] of d.tasks.entries()) if (idx.has(i)) { try { b.tasks.push(C.makeTask(x, d.skillId, b, now)); added++; } catch { /* invalid task: skipped */ } } });
    this.s.suggest = null; this.change(); return { added };
  }
  discardSuggested() { this.s.suggest = null; this.change(); }

  // ---- views ----
  /** Per skill, per week: checked work against the goal, active time, and weeks in a row the goal was met. */
  insights(weeks = 6) { return C.skillInsights(this.book(), this.d.core.d.practiceSessions, this.now(), this.tz(), weeks); }
  view() {
    const s = this.s.session, sup = this.d.probe.support(), names = new Map(this.s.tools.map(t => [t.id, t.name])), b = this.book(), now = this.now(), tz = this.tz();
    const skills = b.skills.filter(k => !k.deleted).map(k => ({ ...k, doneThisWeek: C.doneInWeek(b, k.id, now, tz), streak: k.weeklyGoal ? C.goalStreak(b, k.id, now, tz) : 0, missed: k.quizSource ? this.missed(k.id) : [],
      tasks: C.liveTasks(b, k.id).map(t => ({ ...t, checkable: C.isCheckable(t), checksText: C.checksToText(t.checks), checkText: t.checks.map(c => ({ id: c.id, command: c.command, expect: c.expect.map(C.describeExpect) })) })) }));
    const done = b.done.slice().sort((x, y) => y.at - x.at).slice(0, 20).map(d => ({ ...d, task: b.tasks.find(t => t.id === d.taskId)?.title ?? 'Removed task', skill: b.skills.find(k => k.id === d.skillId)?.name ?? 'Removed skill' }));
    return { tools: this.s.tools, supported: sup.supported, supportNote: sup.reason, lengths: C.PRACTICE_LENGTHS, skills, packs: C.STARTER_PACKS.map(p => ({ id: p.id, name: p.name, skill: p.skill, count: p.tasks.length })),
      settings: b.settings, reminder: { on: this.s.reminderOn, pausedToday: this.s.reminderPausedDay === this.today() }, wrap: this.s.wrap, suggest: this.s.suggest, ai: this.d.ai?.info() ?? { kind: 'none', requiresConsent: false, host: '', model: '' },
      quizSources: this.quizSources(), done, sites: this.d.core.d.sites.map(r => r.domain), wraps: b.wraps.slice(-10).reverse().map(w => ({ ...w, skill: b.skills.find(k => k.id === w.skillId)?.name ?? '' })),
      session: s && { startedAt: s.startedAt, activeMs: s.accumulatedMs, target: s.targetMs, paused: s.paused, skillId: s.skillId ?? C.GENERAL_SKILL, goal: s.goal ?? '', taskId: s.taskId ?? null,
        current: this.last.tool ? names.get(this.last.tool) ?? null : null, perTool: Object.entries(s.perTool).map(([id, ms]) => ({ name: names.get(id) ?? id, ms })) },
      recent: this.d.core.d.practiceSessions.slice(-5).reverse().map(p => ({ endedAt: p.endedAt, activeMs: p.activeMs, completed: p.completed, skill: b.skills.find(k => k.id === (p.skillId ?? C.GENERAL_SKILL))?.name ?? '', goal: p.goal ?? '' })) };
  }
}
