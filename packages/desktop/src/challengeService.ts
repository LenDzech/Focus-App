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
  remove(id: string) { this.s.challenges = this.s.challenges.filter(c => c.id !== id); if (this.s.run?.challengeIds.includes(id)) this.s.run = null; this.st.save(); }
  /** An old challenge can be used again only with something new added to it, and only while its material is fresh. */
  addAddition(id: string, text: string) {
    const c = this.s.challenges.find(x => x.id === id); if (!c) throw new Error('Challenge not found.'); const t = (text ?? '').trim(); if (t.length < 10 || t.length > 800) throw new Error('Describe the new part in 10-800 characters.');
    const at = this.st.now(); c.additions.push({ at, text: t }); c.additionsAt.push(at); this.st.save();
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
  /** "Paste challenges": read without AI into the same review list as AI drafts. */
  pasteChallenges(materialId: string, text: string): ChallengeDraft {
    const m = this.meta(materialId); if (!m.challenge?.enabled) throw new Error('Turn on challenges for this material first.');
    const r = C.parsePastedChallenges(text, m.challenge.kinds, m.name), titles = new Set(this.s.challenges.map(c => C.normalizeText(c.title))), found: C.ChallengeInput[] = [], dropped = [...r.dropped];
    for (const c of r.challenges) { if (titles.has(C.normalizeText(c.title))) { dropped.push({ reason: 'You already have a challenge with this title', title: c.title }); continue; } found.push(c); }
    if (!found.length) throw new Error(dropped.length ? `None of the ${dropped.length} challenge(s) could be used (${dropped[0].reason.replace(/\.$/, '')}).` : 'Focus could not find challenges in that text.');
    const d: ChallengeDraft = { id: 'cd_' + this.st.now().toString(36) + Math.random().toString(36).slice(2, 5), materialId: m.id, name: m.name, createdAt: this.st.now(), challenges: found, dropped, warnings: [], provider: { kind: 'chatbot', host: '', model: '' } };
    this.s.challengeDrafts = [d, ...this.s.challengeDrafts].slice(0, 20); this.st.save(); return d;
  }
  private draft(id: string) { const d = this.s.challengeDrafts.find(x => x.id === id); if (!d) throw new Error('Draft not found.'); return d; }
  removeDraftItem(id: string, i: number) { this.draft(id).challenges.splice(i, 1); this.st.save(); }
  discardDraft(id: string) { this.draft(id); this.s.challengeDrafts = this.s.challengeDrafts.filter(d => d.id !== id); this.st.save(); }
  activateDraft(id: string) {
    const d = this.draft(id), m = this.meta(d.materialId); if (!m.challenge?.enabled) throw new Error('Challenges are turned off for this material.'); let added = 0;
    for (const i of d.challenges) { const cid = 'c_' + sha(i.title + '|' + i.prompt).slice(0, 12); if (!this.s.challenges.some(x => x.id === cid)) { this.s.challenges.push(this.toChallenge(i, m)); added++; } }
    this.s.challengeDrafts = this.s.challengeDrafts.filter(x => x.id !== id); this.st.save(); return { added };
  }
  private poolItems(): C.PoolChallenge[] { return this.pool().map(c => ({ id: c.id, sourceHashes: c.sourceHashes, usedBefore: c.usedBefore, additionsAt: c.additionsAt })); }
  /** Whether the route could be used right now: the rules (Focus Mode, cooldown, fresh material) and enough eligible challenges. Also tells the shared core. */
  readiness(): { ready: boolean; reason: string | null; eligible: number } {
    const count = this.core.d.quizSettings.challengeCount; let reason = this.core.challengeBlock();
    const set = C.buildChallengeSet({ pool: this.poolItems(), count, materials: this.core.d.materials, now: this.st.now() });
    if (!reason && !this.pool().length) reason = 'Turn on challenges for a material first, then generate or write some.';
    if (!reason && !set.ok) reason = `Not enough new challenges for a set of ${count} (${set.neverUsed} new, ${set.reusable} reusable). Generate or write more, or add something new to an old one.`;
    const ready = !reason; this.core.challengesReady = ready; return { ready, reason, eligible: set.ok ? set.ids.length : set.neverUsed + set.reusable };
  }
  start(site: string) {
    if (this.s.run) throw new Error('A set of challenges is already in progress.'); const r = this.readiness(); if (!r.ready) throw new Error(r.reason!); if (!this.core.d.sites.some(x => x.domain === site)) throw new Error('Choose one of your blocked sites');
    const set = C.buildChallengeSet({ pool: this.poolItems(), count: this.core.d.quizSettings.challengeCount, materials: this.core.d.materials, now: this.st.now() }); if (!set.ok) throw new Error('Not enough challenges.');
    const chosen = new Set(set.ids); this.s.challenges.forEach(c => { if (chosen.has(c.id)) c.usedBefore = true; }); this.s.run = { id: 'run' + this.st.now(), site, challengeIds: set.ids, startedAt: this.st.now(), done: {}, attempts: {} }; this.st.save();
  }
  abandon() { this.s.run = null; this.st.save(); }
  async submit(challengeId: string, sub: Submission): Promise<SubmitResult> {
    const run = this.s.run; if (!run) throw new Error('No set of challenges is in progress.'); const c = this.s.challenges.find(x => x.id === challengeId); if (!c || !run.challengeIds.includes(challengeId)) throw new Error('That challenge is not part of this set.'); if (run.done[challengeId]) throw new Error('Already completed.');
    const spec = c.spec; let res: SubmitResult; const done = (method: 'auto' | 'unverified', detail: string) => { run.done[challengeId] = { challengeId, at: this.st.now(), method, detail }; };
    if (spec.grading === 'answer') { if ((run.attempts[challengeId] ?? 0) >= C.MAX_ANSWER_ATTEMPTS) throw new Error('No attempts left for this challenge. Abandon this set and start another.'); run.attempts[challengeId] = (run.attempts[challengeId] ?? 0) + 1;
      if (C.gradeAnswerSubmission(spec, sub.text ?? '')) { done('auto', 'Correct answer'); res = { passed: true, message: 'Correct.' }; } else res = { passed: false, message: `Not correct. ${C.MAX_ANSWER_ATTEMPTS - run.attempts[challengeId]} attempt(s) left.` }; }
    else if (spec.grading === 'match') { const g = C.gradeMatch(spec, sub.text ?? ''); if (g.passed) { done('auto', `Output matched all ${spec.patterns.length} expected line(s)`); res = { passed: true, message: 'All expected lines were found in your output. (This checks the text you pasted, not that you did the work live.)' }; } else res = { passed: false, message: `Missing ${g.missing.length} expected line(s): ${g.missing.map(x => `"${x}"`).join(', ')}` }; }
    else if (spec.grading === 'code') { const r = await this.run(spec, sub.code ?? ''); run.attempts[challengeId] = (run.attempts[challengeId] ?? 0) + 1;
      if (r.unavailable) throw new Error(r.unavailable); if (r.ok) { done('auto', `Passed ${r.passed} of ${r.total} tests`); res = { passed: true, message: `All ${r.total} tests passed.` }; } else res = { passed: false, message: r.error ?? `${r.passed} of ${r.total} tests passed.`, failures: r.failures }; }
    else { if (!C.checkEvidence(sub.text ?? '')) throw new Error(`Describe what you did in more detail (at least ${C.MIN_EVIDENCE_WORDS} words).`); let file = '';
      if (sub.file) { const st = fs.statSync(sub.file); if (!st.isFile() || st.size > 50 * 1048576) throw new Error('Attach a file under 50 MB.'); file = ` Attached: ${sub.file.split(/[\\/]/).pop()} (${st.size} bytes).`; }
      done('unverified', `Self-reported. ${sub.text!.trim().slice(0, 300)}${file}`); res = { passed: true, message: 'Recorded as self-reported (unverified).' }; }
    this.st.save();
    if (res.passed && run.challengeIds.every(id => run.done[id])) { res.allDone = true; try { res.unlockedUntil = this.unlock(run); res.message += ` All done: ${run.site} is unlocked.`; } catch (e: any) { res.message += ` All challenges are done, but the unlock is on hold: ${e.message}`; } }
    return res;
  }
  private unlock(run: C.ChallengeRun) { const v = Object.values(run.done), until = this.core.completeChallenges(run.site, { count: v.length, auto: v.filter(x => x.method === 'auto').length, unverified: v.filter(x => x.method === 'unverified').length }); this.s.run = null; this.st.save(); return until; }
  /** Retry the unlock after Focus Mode or a cooldown ended, without redoing the work. */
  finish(): number { const run = this.s.run; if (!run || !run.challengeIds.every(id => run.done[id])) throw new Error('Not every challenge is done yet.'); return this.unlock(run); }
  view() {
    const r = this.readiness(), run = this.s.run, byId = new Map(this.s.challenges.map(c => [c.id, c])), allDone = !!run && run.challengeIds.every(id => run.done[id]), names = new Map(this.s.materials.map(m => [m.id, m.name])), live = new Set(this.pool().map(c => c.id));
    return { ready: r.ready, reason: r.reason, eligible: r.eligible, count: this.core.d.quizSettings.challengeCount, kinds: C.CHALLENGE_KINDS,
      pool: this.s.challenges.map(c => ({ id: c.id, title: c.title, kind: c.kind, grading: c.spec.grading, used: c.usedBefore, material: c.materialId ? names.get(c.materialId) ?? '' : '', enabled: live.has(c.id), additions: c.additions.length })),
      drafts: this.s.challengeDrafts.map(d => ({ id: d.id, name: d.name, dropped: d.dropped, warnings: d.warnings, provider: d.provider, items: d.challenges.map(i => ({ title: i.title, kind: i.kind, grading: i.spec.grading })) })),
      run: run && { id: run.id, site: run.site, allDone, block: allDone ? this.core.challengeBlock() : null, items: run.challengeIds.map(id => { const c = byId.get(id)!, s = c.spec, d = run.done[id];
        return { id, title: c.title, kind: c.kind, grading: s.grading, prompt: c.prompt, additions: c.additions.map(a => a.text), done: d ? { method: d.method, detail: d.detail } : null, attemptsLeft: s.grading === 'answer' ? Math.max(0, C.MAX_ANSWER_ATTEMPTS - (run.attempts[id] ?? 0)) : null,
          language: s.grading === 'code' ? s.language : undefined, starter: s.grading === 'code' ? s.starter : undefined, examples: s.grading === 'code' ? s.cases.filter(x => !x.hidden).slice(0, 3).map(x => ({ args: x.args, expected: x.expected })) : undefined, hiddenTests: s.grading === 'code' ? s.cases.filter(x => x.hidden).length : undefined,
          instructions: s.grading === 'evidence' ? s.instructions : undefined, expectedLines: s.grading === 'match' ? s.patterns.length : undefined }; }) } };
  }
}
