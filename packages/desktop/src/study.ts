import * as fs from 'node:fs'; import * as path from 'node:path';
import * as C from '@focus/core';
import { type Extracted, extractFile } from './extract';
import type { OcrEngine } from './ocr';
import { type FetchFn, callModel, detectLocalModels } from './providers';
import type { Store } from './store';

export interface MaterialMeta { id: string; name: string; kind: C.SourceKind; hash: string; chars: number; sections: number; pages?: number; ocrPages: number; warnings: string[]; addedAt: number; activated: number; /** Set only by an explicit choice; never inferred. */ challenge?: { enabled: boolean; kinds: C.ChallengeKind[] } | null }
export interface Draft { id: string; materialId: string; name: string; createdAt: number; questions: C.QuestionInput[]; dropped: C.Dropped[]; warnings: string[]; provider: { kind: 'local' | 'cloud'; host: string; model: string }; capped: boolean }
export interface ChallengeDraft { id: string; materialId: string; name: string; createdAt: number; challenges: C.ChallengeInput[]; dropped: { reason: string; title?: string }[]; warnings: string[]; provider: { kind: 'local' | 'cloud' | 'chatbot'; host: string; model: string }; variantOf?: string; working?: string }
export interface StudyState { materials: MaterialMeta[]; drafts: Draft[]; consentLog: C.ConsentRecord[]; ai: C.ProviderConfig; challenges: C.Challenge[]; challengeDrafts: ChallengeDraft[]; run: C.ChallengeRun | null;
  /** Each challenge checked in a set (not self-reported), oldest first: it grows a tree in your forest. Missing before 0.2.8; filled from checkedAt. */
  checks?: C.ChallengeCheck[];
  /** Challenge reminder (this computer): on by default, hourly 8 AM to 8 PM while challenges wait. */
  chReminder?: { on: boolean; pausedDay: string | null; state: C.ChallengeReminderState } }
export const emptyStudy = (): StudyState => ({ materials: [], drafts: [], consentLog: [], ai: C.defaultProvider(), challenges: [], challengeDrafts: [], run: null });
export interface BlobStore { read(id: string): C.Chunk[]; write(id: string, chunks: C.Chunk[]): void; delete(id: string): void; clear(): void }
export interface SecretStore { get(): string | null; set(v: string): void; clear(): void; secure: boolean }
export class FileBlobs implements BlobStore {
  constructor(private dir: string) {} private f(id: string) { return path.join(this.dir, id.replace(/[^\w-]/g, '') + '.json'); }
  read(id: string) { return JSON.parse(fs.readFileSync(this.f(id), 'utf8')); } write(id: string, c: C.Chunk[]) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.f(id), JSON.stringify(c)); }
  delete(id: string) { fs.rmSync(this.f(id), { force: true }); } clear() { fs.rmSync(this.dir, { recursive: true, force: true }); }
}
export const memorySecrets = (): SecretStore => { let v: string | null = null; return { get: () => v, set: x => { v = x; }, clear: () => { v = null; }, secure: false }; };

/** Everything about study material, kept on this computer: extracted text, drafts, the AI settings and a log of what was sent where. */
export class StudyService {
  busy: { label: string; done: number; total: number } | null = null; s: StudyState;
  constructor(readonly d: { engine: { core: C.GateCore }; store: Store<StudyState>; blobs: BlobStore; secrets: SecretStore; ocr: OcrEngine; fetchFn?: FetchFn; now?: () => number }) { this.s = { ...emptyStudy(), ...(d.store.load() ?? {}) }; }
  now() { return (this.d.now ?? Date.now)(); } save() { this.d.store.save(this.s); }
  work<T>(label: string, fn: (p: (done: number, total: number, stage?: string) => void) => Promise<T>): Promise<T> {
    if (this.busy) throw new Error('Another task is still running. Wait for it to finish.'); this.busy = { label, done: 0, total: 1 };
    return fn((done, total, stage) => { this.busy = { label: stage ?? label, done, total }; }).finally(() => { this.busy = null; });
  }
  private add(x: Extracted | { name: string; kind: C.SourceKind; chunks: C.Chunk[]; ocrPages: number; warnings: string[] }, hashSeed = ''): MaterialMeta {
    const text = C.materialText(x.chunks), hash = C.sha256Hex(hashSeed + C.normalizeText(text));
    if (this.s.materials.some(m => m.hash === hash)) throw new Error('This material is already in your list.');
    const p = this.d.engine.core.previewMaterial(hash, text); if (!p.ok) throw new Error(p.message);
    const meta: MaterialMeta = { id: 'm_' + hash.slice(0, 10), name: x.name, kind: x.kind, hash, chars: text.length, sections: x.chunks.length, pages: (x as Extracted).pages, ocrPages: x.ocrPages, warnings: x.warnings, addedAt: this.now(), activated: 0 };
    this.d.blobs.write(meta.id, x.chunks); this.s.materials = [meta, ...this.s.materials]; this.save(); return meta;
  }
  addFile(file: string) { return this.work(`Reading ${path.basename(file)}`, async p => this.add(await extractFile(file, { ocr: this.d.ocr, onProgress: (a, b, s) => p(a, b, s) }))); }
  /** A typed topic is material too: it counts toward the 2.5-day rule, but it is sent to the model as text, so it needs the same consent. */
  async addTopic(text: string) {
    const t = (text ?? '').trim().replace(/\s+/g, ' '); if (t.length < 3) throw new Error('Type a topic of at least a few letters.'); if (t.length > 500) throw new Error('Keep the topic under 500 characters.');
    return this.add({ name: `Topic: ${t.length > 60 ? t.slice(0, 57) + '...' : t}`, kind: 'topic', chunks: [{ label: 'topic', text: t }], ocrPages: 0, warnings: [] }, 'topic:');
  }
  deleteMaterial(id: string) { this.d.blobs.delete(id); this.s.materials = this.s.materials.filter(m => m.id !== id); this.s.drafts = this.s.drafts.filter(x => x.materialId !== id); this.save(); }

  setProvider(cfg: Partial<C.ProviderConfig>, apiKey?: string | null) {
    const n: C.ProviderConfig = { ...this.s.ai, ...cfg };
    if (!['none', 'local', 'cloud'].includes(n.kind) || !['openai', 'anthropic'].includes(n.format)) throw new Error('Unknown provider type.');
    if (n.kind !== 'none') { let u: URL; try { u = new URL(n.baseUrl); } catch { throw new Error('Enter the service address, for example http://127.0.0.1:11434/v1'); }
      if (!/^https?:$/.test(u.protocol)) throw new Error('The address must start with http:// or https://'); if (u.protocol === 'http:' && !C.isLoopbackUrl(n.baseUrl) && !C.isPrivateNetworkUrl(n.baseUrl)) throw new Error('Services on the internet must use https://. Plain http:// is only allowed for this computer or your own network.');
      if (!n.model.trim()) throw new Error('Choose or type a model name.'); n.model = n.model.trim(); n.baseUrl = n.baseUrl.trim(); }
    this.s.ai = n; if (apiKey === null) this.d.secrets.clear(); else if (typeof apiKey === 'string' && apiKey) this.d.secrets.set(apiKey); this.save();
  }
  detectLocal(baseUrl?: string) { return detectLocalModels(baseUrl, this.d.fetchFn); }

  /** Generates reviewable draft questions. Nothing is activated and nothing is sent anywhere without the checks below. */
  async generate(id: string, o: { count: number; consent?: boolean }): Promise<Draft> {
    const meta = this.s.materials.find(m => m.id === id); if (!meta) throw new Error('Material not found.'); const ai = this.s.ai;
    C.assertConsent(ai, o.consent ? { materialHash: meta.hash, host: C.hostOf(ai.baseUrl) } : null, meta.hash);
    return this.work(`Generating questions from ${meta.name}`, async p => {
      const chunks = this.d.blobs.read(meta.id), topic = meta.kind === 'topic', labels = chunks.map(c => c.label), known = new Set(this.d.engine.core.d.bank.map(q => C.normalizeText(q.prompt)));
      const plan = topic ? { batches: [{ chunks, count: Math.max(1, Math.min(o.count, 20)) }], total: Math.max(1, Math.min(o.count, 20)), capped: o.count > 20 } : C.planBatches(chunks, o.count);
      const prompts = plan.batches.map(b => C.buildPrompt(topic ? { topic: chunks[0].text, count: b.count } : { chunks: b.chunks, count: b.count }));
      const kind = C.effectiveKind(ai) as 'local' | 'cloud', host = C.hostOf(ai.baseUrl);
      this.s.consentLog = [...this.s.consentLog, { at: this.now(), materialHash: meta.hash, materialName: meta.name, host, model: ai.model, bytes: prompts.reduce((a, x) => a + x.system.length + x.user.length, 0), provider: kind }].slice(-200); this.save();
      const questions: C.QuestionInput[] = [], dropped: C.Dropped[] = [], warnings: string[] = [], seen = new Set<string>(); let skipped = 0;
      for (let i = 0; i < prompts.length; i++) {
        p(i, prompts.length, `Asking the model (${i + 1} of ${prompts.length})`);
        try { const r = C.parseGenerated(await callModel(ai, this.d.secrets.get(), prompts[i].system, prompts[i].user, this.d.fetchFn), labels, meta.name); dropped.push(...r.dropped);
          for (const q of r.questions) { const k = C.normalizeText(q.prompt); if (known.has(k) || seen.has(k)) { skipped++; continue; } seen.add(k); questions.push(q); } }
        catch (e: any) { warnings.push(`Part ${i + 1} failed: ${e.message}`); if (!questions.length && i === prompts.length - 1) throw new Error(e.message); }
      }
      if (!questions.length) throw new Error('The model did not produce any usable questions. Try again, or enter questions yourself.');
      if (skipped) warnings.push(`${skipped} question(s) were skipped because you already have them.`); if (plan.capped) warnings.push(`Limited to ${plan.total} questions: that is about as many as this much material supports.`);
      const draft: Draft = { id: 'd_' + this.now().toString(36) + Math.random().toString(36).slice(2, 5), materialId: meta.id, name: meta.name, createdAt: this.now(), questions, dropped, warnings, provider: { kind, host, model: ai.model }, capped: plan.capped };
      this.s.drafts = [draft, ...this.s.drafts].slice(0, 20); this.save(); return draft;
    });
  }
  private draft(id: string) { const x = this.s.drafts.find(d => d.id === id); if (!x) throw new Error('Draft not found.'); return x; }
  updateDraftQuestion(id: string, i: number, input: unknown) { const d = this.draft(id), v = C.validateQuestionInput(input); if (!v.ok) throw new Error(v.error); if (!d.questions[i]) throw new Error('Question not found.'); d.questions[i] = v.value; this.save(); }
  removeDraftQuestion(id: string, i: number) { const d = this.draft(id); d.questions.splice(i, 1); this.save(); }
  discardDraft(id: string) { this.draft(id); this.s.drafts = this.s.drafts.filter(d => d.id !== id); this.save(); }
  /** The first moment generated questions become real quiz questions. Freshness is judged on the uploaded material or topic. */
  activateDraft(id: string) {
    const d = this.draft(id), meta = this.s.materials.find(m => m.id === d.materialId); if (!meta) throw new Error('The material for this draft was deleted.'); if (!d.questions.length) throw new Error('This draft has no questions left.');
    const r = this.d.engine.core.addQuestions(d.questions, d.name, { hash: meta.hash, text: C.materialText(this.d.blobs.read(meta.id)), kind: meta.kind === 'topic' ? 'topic' : 'upload' });
    meta.activated += r.added; this.s.drafts = this.s.drafts.filter(x => x.id !== id); this.save(); return r;
  }
  /** Practice helper: provider info, and one model call under the same consent rule (consent covers exactly this request). */
  aiInfo() { const ai = this.s.ai; return { kind: C.effectiveKind(ai), requiresConsent: C.requiresConsent(ai), host: C.hostOf(ai.baseUrl), model: ai.model }; }
  async askForPractice(what: string, key: string, system: string, user: string, consent: boolean): Promise<string> {
    const ai = this.s.ai, hash = C.sha256Hex(key); C.assertConsent(ai, consent ? { materialHash: hash, host: C.hostOf(ai.baseUrl) } : null, hash);
    const kind = C.effectiveKind(ai) as 'local' | 'cloud'; this.s.consentLog = [...this.s.consentLog, { at: this.now(), materialHash: hash, materialName: what, host: C.hostOf(ai.baseUrl), model: ai.model, bytes: system.length + user.length, provider: kind }].slice(-200); this.save();
    return this.work(what, async () => callModel(ai, this.d.secrets.get(), system, user, this.d.fetchFn));
  }
  view() { return { materials: this.s.materials, drafts: this.s.drafts, consentLog: this.s.consentLog.slice(-30).reverse(), ai: { ...this.s.ai, kind: C.effectiveKind(this.s.ai), hasKey: !!this.d.secrets.get(), keyStoredSecurely: this.d.secrets.secure }, busy: this.busy, requiresConsent: C.requiresConsent(this.s.ai) }; }
  /** Part of "delete all my data": material text, drafts, consent log, AI settings and the saved key. */
  deleteAll() { this.d.blobs.clear(); this.d.secrets.clear(); this.s = emptyStudy(); this.save(); }
}
