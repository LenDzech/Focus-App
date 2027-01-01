import * as fs from 'node:fs';
import * as C from '@focus/core';
import { runCode as defaultRun, type RunResult } from './codeRunner';
import { callModel } from './providers';
import type { ChallengeDraft, StudyService } from './study';
const sha = (t: string) => C.sha256Hex(C.normalizeText(t));
export interface Submission { text?: string; code?: string; file?: string }
export interface SubmitResult { passed: boolean; message: string; failures?: RunResult['failures']; unlockedUntil?: number; allDone?: boolean }

/** Challenges are an unlock route the person must switch on, per material, themselves. Nothing here is inferred or enabled automatically. */
export class ChallengeService {
  constructor(private st: StudyService, private run: typeof defaultRun = defaultRun) {}
  private get s() { return this.st.s; } private get core() { return this.st.d.engine.core; }
  private meta(id: string) { const m = this.s.materials.find(x => x.id === id); if (!m) throw new Error('Material not found.'); return m; }
  /** The person's explicit choice: is this material suitable for challenges, and of which kinds? Can be switched off again at any time. */
  setUse(materialId: string, o: { enabled: boolean; kinds?: C.ChallengeKind[] }) {
    const m = this.meta(materialId); if (!o.enabled) { m.challenge = { enabled: false, kinds: m.challenge?.kinds ?? [] }; this.st.save(); return; }
    const kinds = [...new Set(o.kinds ?? [])].filter(k => C.CHALLENGE_KINDS.includes(k)); if (!kinds.length) throw new Error('Choose at least one kind of challenge (coding, math, networking or other).');
    m.challenge = { enabled: true, kinds }; this.st.save();
  }
  pool(): C.Challenge[] { const on = new Map(this.s.materials.filter(m => m.challenge?.enabled).map(m => [m.id, m.challenge!.kinds])); return this.s.challenges.filter(c => c.materialId && on.has(c.materialId) && on.get(c.materialId)!.includes(c.kind)); }
  /** The first challenge activated from a material counts it as new material (once), the same way activated questions do. */
  private toChallenge(i: C.ChallengeInput, m: { id: string; hash: string; kind: C.SourceKind }): C.Challenge {
    this.core.ensureMaterial({ hash: m.hash, text: C.materialText(this.st.d.blobs.read(m.id)), kind: m.kind === 'topic' ? 'topic' : 'upload' });
    return { id: 'c_' + sha(i.title + '|' + i.prompt).slice(0, 12), ...i, materialId: m.id, sourceHashes: [m.hash], usedBefore: false, additionsAt: [], additions: [], createdAt: this.st.now() };
  }
  addManual(materialId: string, input: unknown) {
    const m = this.meta(materialId); if (!m.challenge?.enabled) throw new Error('Turn on challenges for this material first.'); const v = C.validateChallengeInput(input); if (!v.ok) throw new Error(v.error);
    if (!m.challenge.kinds.includes(v.value.kind)) throw new Error(`"${v.value.kind}" challenges are not enabled for this material.`);
    if (this.s.challenges.some(x => x.id === 'c_' + sha(v.value.title + '|' + v.value.prompt).slice(0, 12))) throw new Error('You already have this challenge.');
    const c = this.toChallenge(v.value, m); this.s.challenges.push(c); this.st.save(); return c;
  }
  /** Remove a challenge for good. Not one in the set being done. Removing a variant frees its original for a new one. */
  remove(id: string) {
    if (this.s.run?.challengeIds.includes(id)) throw new Error('This challenge is in the set you are doing. Finish or abandon the set first.');
    const c = this.s.challenges.find(x => x.id === id); if (!c) return;
    if (c.variantOf) { const o = this.s.challenges.find(x => x.id === c.variantOf); if (o && o.variantId === id) delete o.variantId; }
    if (c.variantId) { const v = this.s.challenges.find(x => x.id === c.variantId); if (v) delete v.variantOf; }
    this.s.challenges = this.s.challenges.filter(x => x.id !== id); this.st.save();
  }
  async generate(materialId: string, o: { count: number; consent?: boolean }): Promise<ChallengeDraft> {
    const m = this.meta(materialId), ai = this.s.ai; if (!m.challenge?.enabled) throw new Error('Turn on challenges for this material first.');
    C.assertConsent(ai, o.consent ? { materialHash: m.hash, host: C.hostOf(ai.baseUrl) } : null, m.hash);
    return this.st.work(`Generating challenges from ${m.name}`, async p => {
      const chunks = this.st.d.blobs.read(m.id), topic = m.kind === 'topic', kinds = m.challenge!.kinds, want = Math.max(1, Math.min(o.count, 10));
      const plan = topic ? { batches: [{ chunks, count: want }] } : C.planBatches(chunks, want), prompts = plan.batches.map(b => C.buildChallengePrompt(topic ? { topic: chunks[0].text, count: Math.min(b.count, 10), kinds } : { chunks: b.chunks, count: Math.min(b.count, 10), kinds }));
      const kind = C.effectiveKind(ai) as 'local' | 'cloud', host = C.hostOf(ai.baseUrl);
      this.s.consentLog = [...this.s.consentLog, { at: this.st.now(), materialHash: m.hash, materialName: m.name + ' (challenges)', host, model: ai.model, bytes: prompts.reduce((a, x) => a + x.system.length + x.user.length, 0), provider: kind }].slice(-200); this.st.save();
      const found: C.ChallengeInput[] = [], dropped: ChallengeDraft['dropped'] = [], warnings: string[] = [], titles = new Set(this.s.challenges.map(c => C.normalizeText(c.title)));
      for (let i = 0; i < prompts.length; i++) { p(i, prompts.length, `Asking the model (${i + 1} of ${prompts.length})`);
        try { const r = C.parseGeneratedChallenges(await callModel(ai, this.st.d.secrets.get(), prompts[i].system, prompts[i].user, this.st.d.fetchFn), kinds, m.name); dropped.push(...r.dropped);
          for (const c of r.challenges) { const k = C.normalizeText(c.title); if (titles.has(k)) { dropped.push({ reason: 'You already have a challenge with this title', title: c.title }); continue; } titles.add(k); found.push(c); } }
        catch (e: any) { warnings.push(`Part ${i + 1} failed: ${e.message}`); if (!found.length && i === prompts.length - 1) throw new Error(e.message); } }
      if (!found.length) throw new Error('The model did not produce any usable challenges. Try again, or write your own.');
      const d: ChallengeDraft = { id: 'cd_' + this.st.now().toString(36) + Math.random().toString(36).slice(2, 5), materialId: m.id, name: m.name, createdAt: this.st.now(), challenges: found, dropped, warnings, provider: { kind, host, model: ai.model } };
      this.s.challengeDrafts = [d, ...this.s.challengeDrafts].slice(0, 20); this.st.save(); return d;
    });
  }
  /** "Copy chatbot prompt": for any chatbot the person chooses; the app sends nothing. */
  chatbotPrompt(materialId: string) {
    const m = this.meta(materialId); if (!m.challenge?.enabled) throw new Error('Turn on challenges for this material first.'); const chunks = this.st.d.blobs.read(m.id);
    return C.chatbotChallengePrompt(m.kind === 'topic' ? { name: m.name, topic: chunks[0]?.text ?? m.name, count: 6, kinds: m.challenge.kinds } : { name: m.name, chunks, count: 6, kinds: m.challenge.kinds });
  }
  /** "Labs from your material" (Practice tab): a chatbot prompt with this material's text, for one big lab or a series. Any material can be used. */
  labsPrompt(materialId: string, format: unknown, kind: unknown) {
    const m = this.meta(materialId), f: C.LabFormat = format === 'code' ? 'code' : 'networking', k: C.LabKind = kind === 'big' ? 'big' : 'series', chunks = this.st.d.blobs.read(m.id);
    return C.labsPrompt(m.kind === 'topic' ? { name: m.name, topic: chunks[0]?.text ?? m.name, format: f, kind: k } : { name: m.name, chunks, format: f, kind: k });
  }
  /** "Paste challenges": read without AI into the same review list as AI drafts. */
  pasteChallenges(materialId: string, text: string): ChallengeDraft {
    const m = this.meta(materialId); if (!m.challenge?.enabled) throw new Error('Turn on challenges for this material first.');
    const r = C.parsePastedChallenges(text, m.challenge.kinds, m.name), titles = new Set(this.s.challenges.map(c => C.normalizeText(c.title))), found: C.ChallengeInput[] = [], dropped = [...r.dropped];
    for (const c of r.challenges) { if (titles.has(C.normalizeText(c.title))) { dropped.push({ reason: 'You already have a challenge with this title', title: c.title }); continue; } found.push(c); }
    if (!found.length) throw new Error(dropped.length ? `None of the ${dropped.length} challenge(s) could be used (${dropped[0].reason.replace(/\.$/, '')}).` : 'Focus could not find challenges in that text.');
    const d: ChallengeDraft = { id: 'cd_' + this.st.now().toString(36) + Math.random().toString(36).slice(2, 5), materialId: m.id, name: m.name, createdAt: this.st.now(), challenges: found, dropped, warnings: [], provider: { kind: 'chatbot', host: '', model: '' } };
    this.s.challengeDrafts = [d, ...this.s.challengeDrafts].slice(0, 20); this.st.save(); return d;
  }
  // ---- "Make a variant": one new version of a done challenge, from a chatbot; reviewed in the Draft list before it is added ----
  private original(id: string) {
    const c = this.s.challenges.find(x => x.id === id); if (!c) throw new Error('Challenge not found.'); if (!c.usedBefore) throw new Error('Do this challenge first, then make a variant of it.');
    if (c.variantOf) throw new Error('This is already a variant. A variant can\'t have its own variant.'); if (c.variantId) throw new Error('This challenge already has a variant.');
    const m = c.materialId ? this.meta(c.materialId) : null; if (!m?.challenge?.enabled) throw new Error('Turn on challenges for this material first.'); return { c, m };
  }
  variantPrompt(id: string) { const { c, m } = this.original(id), chunks = this.st.d.blobs.read(m.id); return C.chatbotVariantPrompt(m.kind === 'topic' ? { name: m.name, topic: chunks[0]?.text ?? m.name, original: c } : { name: m.name, chunks, original: c }); }
  pasteVariant(id: string, text: string): ChallengeDraft {
    const { c, m } = this.original(id), v = C.parseVariant(text, c, m.name), k = C.normalizeText(v.challenge.title);
    if (this.s.challenges.some(x => C.normalizeText(x.title) === k)) v.challenge.title = `${v.challenge.title.slice(0, 66)} (v${this.s.challenges.length})`;
    this.s.challengeDrafts = this.s.challengeDrafts.filter(d => d.variantOf !== id); // a newer paste replaces one still waiting for review
    const d: ChallengeDraft = { id: 'cd_' + this.st.now().toString(36) + Math.random().toString(36).slice(2, 5), materialId: m.id, name: m.name, createdAt: this.st.now(), challenges: [v.challenge], dropped: [], warnings: [], provider: { kind: 'chatbot', host: '', model: '' }, variantOf: id, working: v.working };
    this.s.challengeDrafts = [d, ...this.s.challengeDrafts].slice(0, 20); this.st.save(); return d;
  }
  // ---- challenge reminder ----
  private rem() { return this.s.chReminder ??= { on: true, pausedDay: null, state: C.emptyChallengeReminderState() }; }
  setReminder(on: boolean) { this.rem().on = !!on; this.st.save(); }
  pauseReminderToday(paused: boolean, tz?: string) { this.rem().pausedDay = paused ? C.localClock(this.st.now(), tz).day : null; this.st.save(); }
  waiting(): C.ChallengeWaiting { const run = this.s.run, inSet = run ? run.challengeIds.filter(id => !run.done[id]).length : 0; return { inSet, ready: this.poolItems().filter(c => !c.usedBefore).length }; }
  /** Called every second by the app; returns the notification to show now, if any. */
  reminderTick(focusActive: boolean, tz?: string) {
    const r = this.rem(), x = C.challengeReminderStep(r.state, { now: this.st.now(), tz, enabled: r.on, pausedDay: r.pausedDay, focusActive, waiting: this.waiting() });
    const changed = x.state.day !== r.state.day || x.state.handled !== r.state.handled; r.state = x.state; if (changed) this.st.save(); return x.send;
  }
  /** The pool by material (switched on for challenges), newest first; materials past "recent materials" days are marked older. */
  private groups() {
    const now = this.st.now(), recent = this.reuse().recentDays * 24 * 3600_000, inRun = new Set(this.s.run?.challengeIds ?? []);
    return this.s.materials.filter(m => m.challenge?.enabled).map(m => {
      const addedAt = this.core.d.materials.seen?.[m.hash]?.addedAt ?? m.addedAt, cs = this.s.challenges.filter(c => c.materialId === m.id);
      return { id: m.id, name: m.name, addedAt, older: now - addedAt >= recent, ready: cs.filter(c => !c.usedBefore).map(c => c.id), done: cs.filter(c => c.usedBefore).map(c => c.id), inRun: cs.filter(c => inRun.has(c.id)).map(c => c.id) };
    }).sort((a, b) => b.addedAt - a.addedAt);
  }
  private draft(id: string) { const d = this.s.challengeDrafts.find(x => x.id === id); if (!d) throw new Error('Draft not found.'); return d; }
  removeDraftItem(id: string, i: number) { this.draft(id).challenges.splice(i, 1); this.st.save(); }
  discardDraft(id: string) { this.draft(id); this.s.challengeDrafts = this.s.challengeDrafts.filter(d => d.id !== id); this.st.save(); }
  activateDraft(id: string) {
    const d = this.draft(id), m = this.meta(d.materialId); if (!m.challenge?.enabled) throw new Error('Challenges are turned off for this material.'); let added = 0;
    if (d.variantOf) { const o = this.s.challenges.find(x => x.id === d.variantOf); if (!o) throw new Error('The original challenge is gone.'); if (o.variantId) throw new Error('This challenge already has a variant.'); }
    for (const i of d.challenges) { const cid = 'c_' + sha(i.title + '|' + i.prompt).slice(0, 12); if (!this.s.challenges.some(x => x.id === cid)) { const n = this.toChallenge(i, m); if (d.variantOf) { n.variantOf = d.variantOf; this.s.challenges.find(x => x.id === d.variantOf)!.variantId = n.id; } this.s.challenges.push(n); added++; } }
    this.s.challengeDrafts = this.s.challengeDrafts.filter(x => x.id !== id); this.st.save(); return { added };
  }
  private materialAddedAt(c: C.Challenge): number | null { const t = c.sourceHashes.map(h => this.core.d.materials.seen?.[h]?.addedAt).filter((x): x is number => typeof x === 'number'); return t.length ? Math.max(...t) : null; }
  private poolItems(): C.PoolChallenge[] { return this.pool().map(c => ({ id: c.id, usedBefore: c.usedBefore, materialAddedAt: this.materialAddedAt(c), lastAt: c.lastAt ?? (c.usedBefore ? c.createdAt : null), struggled: !!c.struggled })); }
  private reuse() { return this.core.d.quizSettings.reuse; }
  /** Whether the route could be used right now: the rules (Focus Mode, cooldown, fresh material) and enough eligible challenges. Also tells the shared core. */
  /** Whether the route could be used right now (Focus Mode, a cooldown, fresh material, enough challenges), in one plain line for the card. Also tells the shared core. */
  readiness(): { ready: boolean; reason: string | null; eligible: number; line: string; getLink: boolean } {
    const count = this.core.d.quizSettings.challengeCount; let reason = this.core.challengeBlock(), getLink = false;
    const set = C.buildChallengeSet({ pool: this.poolItems(), count, now: this.st.now(), reuse: this.reuse() }), usable = set.ok ? set.ids.length : set.neverUsed + set.reusable;
    const fresh = this.poolItems().filter(c => !c.usedBefore).length, avail = Math.max(usable, fresh + (set.ok ? set.reused : set.reusable));
    if (!reason && !this.pool().length) { reason = 'Turn on challenges for a material, then add some.'; getLink = true; }
    if (!reason && !set.ok) { reason = usable ? `You need ${count} new challenges, and only ${usable} are ready.` : `You need ${count} new challenges, and none are ready.`; getLink = true; }
    const ready = !reason; this.core.challengesReady = ready;
    return { ready, reason, eligible: usable, getLink, line: ready ? `${avail} challenge${avail === 1 ? '' : 's'} ready. Finish a set to open a site for a while.` : reason! };
  }
  start(site: string) {
    if (this.s.run) throw new Error('A set of challenges is already in progress.'); const r = this.readiness(); if (!r.ready) throw new Error(r.reason!); if (!this.core.d.sites.some(x => x.domain === site)) throw new Error('Choose one of your blocked sites');
    const set = C.buildChallengeSet({ pool: this.poolItems(), count: this.core.d.quizSettings.challengeCount, now: this.st.now(), reuse: this.reuse() }); if (!set.ok) throw new Error('Not enough challenges.');
    const chosen = new Set(set.ids), at = this.st.now(); this.s.challenges.forEach(c => { if (chosen.has(c.id)) { c.usedBefore = true; c.lastAt = at; } }); this.s.run = { id: 'run' + this.st.now(), site, challengeIds: set.ids, startedAt: this.st.now(), done: {}, attempts: {} }; this.st.save();
  }
  abandon() { this.s.run = null; this.st.save(); }
  async submit(challengeId: string, sub: Submission): Promise<SubmitResult> {
    const run = this.s.run; if (!run) throw new Error('No set of challenges is in progress.'); const c = this.s.challenges.find(x => x.id === challengeId); if (!c || !run.challengeIds.includes(challengeId)) throw new Error('That challenge is not part of this set.'); if (run.done[challengeId]) throw new Error('Already completed.');
    const spec = c.spec; let res: SubmitResult; const done = (method: 'auto' | 'unverified', detail: string) => { run.done[challengeId] = { challengeId, at: this.st.now(), method, detail }; c.lastAt = this.st.now(); if (method === 'auto') { c.checkedAt = this.st.now(); this.s.checks = [...this.checks(), { at: c.checkedAt, challengeId: c.id, title: c.title }].slice(-20000); } c.struggled = C.struggledWith(spec.grading, run.attempts[challengeId] ?? 1); };
    if (spec.grading === 'answer') { if ((run.attempts[challengeId] ?? 0) >= C.MAX_ANSWER_ATTEMPTS) throw new Error('No attempts left for this challenge. Abandon this set and start another.'); run.attempts[challengeId] = (run.attempts[challengeId] ?? 0) + 1;
      if (C.gradeAnswerSubmission(spec, sub.text ?? '')) { done('auto', 'Correct answer'); res = { passed: true, message: 'Correct.' }; } else res = { passed: false, message: `Not correct. ${C.MAX_ANSWER_ATTEMPTS - run.attempts[challengeId]} attempt(s) left.` }; }
    else if (spec.grading === 'match') { run.attempts[challengeId] = (run.attempts[challengeId] ?? 0) + 1; const g = C.gradeMatch(spec, sub.text ?? ''); if (g.passed) { done('auto', `Output matched all ${spec.patterns.length} expected line(s)`); res = { passed: true, message: 'All expected lines were found in your output. (This checks the text you pasted, not that you did the work live.)' }; } else res = { passed: false, message: `Missing ${g.missing.length} expected line(s): ${g.missing.map(x => `"${x}"`).join(', ')}` }; }
    else if (spec.grading === 'code') { const r = await this.run(spec, sub.code ?? ''); run.attempts[challengeId] = (run.attempts[challengeId] ?? 0) + 1;
      if (r.unavailable) throw new Error(r.unavailable); if (r.ok) { done('auto', `Passed ${r.passed} of ${r.total} tests`); res = { passed: true, message: `All ${r.total} tests passed.` }; } else res = { passed: false, message: r.error ?? `${r.passed} of ${r.total} tests passed.`, failures: r.failures }; }
    else { if (!C.checkEvidence(sub.text ?? '')) throw new Error(`Describe what you did in more detail (at least ${C.MIN_EVIDENCE_WORDS} words).`); let file = '';
      if (sub.file) { const st = fs.statSync(sub.file); if (!st.isFile() || st.size > 50 * 1048576) throw new Error('Attach a file under 50 MB.'); file = ` Attached: ${sub.file.split(/[\\/]/).pop()} (${st.size} bytes).`; }
      done('unverified', `Self-reported. ${sub.text!.trim().slice(0, 300)}${file}`); res = { passed: true, message: 'Recorded as self-reported (unverified).' }; }
    this.st.save();
    if (res.passed && run.challengeIds.every(id => run.done[id])) { res.allDone = true; try { res.unlockedUntil = this.unlock(run); res.message += ` All done: ${run.site} is unlocked.`; } catch (e: any) { res.message += ` All challenges are done, but the unlock is on hold: ${e.message}`; } }
    return res;
  }
  /** Your forest: what grew each tree (oldest first) and the trees per calendar month, in this computer's time zone. */
  forest() { const core = this.core, items = C.forestItems({ sessions: core.d.sessions, book: core.book(), challenges: this.checks() }), now = this.st.now(), tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { items, months: C.forestMonths(items, now, tz), now, size: C.FOREST_SIZE, styles: C.FOREST_STYLES }; }
  /** Checked challenges for the forest, oldest first. Before this log existed, each challenge's last check stands in for it. */
  checks(): C.ChallengeCheck[] { return this.s.checks ?? this.s.challenges.filter(c => c.checkedAt).map(c => ({ at: c.checkedAt!, challengeId: c.id, title: c.title })).sort((a, b) => a.at - b.at); }
  /** Whether Redo can be used on a challenge: checked before (not self-reported), and not in the set in progress. */
  redoState(c: C.Challenge): 'ok' | 'in-set' | null {
    if (c.spec.grading === 'evidence' || !(c.checkedAt || c.usedBefore)) return null; return this.s.run?.challengeIds.includes(c.id) ? 'in-set' : 'ok';
  }
  /** One challenge as the Redo card shows it (the same fields as an item in a set, with unlimited tries). */
  redoItem(challengeId: string) {
    const c = this.s.challenges.find(x => x.id === challengeId); if (!c) throw new Error('That challenge is gone.'); const st = this.redoState(c);
    if (st === 'in-set') throw new Error('This challenge is in your current set. Finish or abandon the set first.'); if (st !== 'ok') throw new Error('Redo is for challenges you have completed and that are checked.'); const s = c.spec;
    return { id: c.id, title: c.title, kind: c.kind, grading: s.grading, prompt: c.prompt, additions: c.additions.map(a => a.text), language: s.grading === 'code' ? s.language : undefined, starter: s.grading === 'code' ? s.starter : undefined,
      examples: s.grading === 'code' ? s.cases.filter(x => !x.hidden).slice(0, 3).map(x => ({ args: x.args, expected: x.expected })) : undefined, hiddenTests: s.grading === 'code' ? s.cases.filter(x => x.hidden).length : undefined, expectedLines: s.grading === 'match' ? s.patterns.length : undefined };
  }
  /** Redo for practice: checked like a set, but nothing is saved: no unlock, no history, no change to when it comes back or "struggled"; unlimited tries. */
  async practice(challengeId: string, sub: Submission): Promise<SubmitResult> {
    const c = this.s.challenges.find(x => x.id === challengeId); if (!c) throw new Error('That challenge is gone.');
    const st = this.redoState(c); if (st === 'in-set') throw new Error('This challenge is in your current set. Finish or abandon the set first.'); if (st !== 'ok') throw new Error('Redo is for challenges you have completed and that are checked.');
    const spec = c.spec;
    if (spec.grading === 'answer') return C.gradeAnswerSubmission(spec, sub.text ?? '') ? { passed: true, message: 'Correct.' } : { passed: false, message: 'Not correct. Try again as often as you like.' };
    if (spec.grading === 'match') { const g = C.gradeMatch(spec, sub.text ?? ''); return g.passed ? { passed: true, message: 'All expected lines were found in your output.' } : { passed: false, message: `${g.missing.length} expected line(s) were not found: ${g.missing.slice(0, 3).join('; ')}` }; }
    const r = await this.run(spec as any, sub.code ?? ''); if (r.unavailable) throw new Error(r.unavailable);
    return r.ok ? { passed: true, message: `All ${r.total} tests passed.` } : { passed: false, message: r.error ?? `${r.passed} of ${r.total} tests passed.`, failures: r.failures };
  }
  private unlock(run: C.ChallengeRun) { const v = Object.values(run.done), until = this.core.completeChallenges(run.site, { count: v.length, auto: v.filter(x => x.method === 'auto').length, unverified: v.filter(x => x.method === 'unverified').length }); this.s.run = null; this.st.save(); return until; }
  /** Retry the unlock after Focus Mode or a cooldown ended, without redoing the work. */
  finish(): number { const run = this.s.run; if (!run || !run.challengeIds.every(id => run.done[id])) throw new Error('Not every challenge is done yet.'); return this.unlock(run); }
  view() {
    const r = this.readiness(), run = this.s.run, byId = new Map(this.s.challenges.map(c => [c.id, c])), allDone = !!run && run.challengeIds.every(id => run.done[id]), names = new Map(this.s.materials.map(m => [m.id, m.name])), live = new Set(this.pool().map(c => c.id));
    const pendingVar = new Set(this.s.challengeDrafts.map(d => d.variantOf).filter(Boolean)), rem = this.rem();
    const nowT = this.st.now(), openMs = C.siteUnlockMsOf(this.core.d.quizSettings), opened = Object.entries(this.core.d.unlocks.siteUnlocks).filter(([site, until]) => until > nowT && this.core.d.unlockBy?.[site] === 'challenge').map(([site, until]) => ({ site, until, total: openMs })).sort((a, b) => a.until - b.until);
    return { opened, ready: r.ready, reason: r.reason, eligible: r.eligible, line: r.line, getLink: r.getLink, count: this.core.d.quizSettings.challengeCount, reuse: this.reuse(), kinds: C.CHALLENGE_KINDS,
      reminder: { on: rem.on, pausedToday: rem.pausedDay === C.localClock(this.st.now()).day, waiting: this.waiting() },
      groups: this.groups(),
      pool: this.s.challenges.map(c => ({ redo: this.redoState(c), inRun: !!this.s.run?.challengeIds.includes(c.id), id: c.id, title: c.title, kind: c.kind, grading: c.spec.grading, used: c.usedBefore, material: c.materialId ? names.get(c.materialId) ?? '' : '', enabled: live.has(c.id), additions: c.additions.length, variant: c.variantOf ? 'is' : c.variantId ? 'added' : c.usedBefore && live.has(c.id) ? (pendingVar.has(c.id) ? 'pending' : 'can') : null, struggled: !!c.struggled, original: c.variantOf ? byId.get(c.variantOf)?.title ?? '' : '' })),
      drafts: this.s.challengeDrafts.map(d => ({ id: d.id, name: d.name, dropped: d.dropped, warnings: d.warnings, provider: d.provider, variantOf: d.variantOf ? byId.get(d.variantOf)?.title ?? '' : null, working: d.working ?? '', items: d.challenges.map(i => ({ title: i.title, kind: i.kind, grading: i.spec.grading })) })),
      run: run && { id: run.id, site: run.site, allDone, block: allDone ? this.core.challengeBlock() : null, items: run.challengeIds.map(id => { const c = byId.get(id)!, s = c.spec, d = run.done[id];
        return { id, title: c.title, kind: c.kind, grading: s.grading, prompt: c.prompt, additions: c.additions.map(a => a.text), done: d ? { method: d.method, detail: d.detail } : null, attemptsLeft: s.grading === 'answer' ? Math.max(0, C.MAX_ANSWER_ATTEMPTS - (run.attempts[id] ?? 0)) : null,
          language: s.grading === 'code' ? s.language : undefined, starter: s.grading === 'code' ? s.starter : undefined, examples: s.grading === 'code' ? s.cases.filter(x => !x.hidden).slice(0, 3).map(x => ({ args: x.args, expected: x.expected })) : undefined, hiddenTests: s.grading === 'code' ? s.cases.filter(x => x.hidden).length : undefined,
          instructions: s.grading === 'evidence' ? s.instructions : undefined, expectedLines: s.grading === 'match' ? s.patterns.length : undefined }; }) } };
  }
}
