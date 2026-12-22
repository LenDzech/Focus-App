import { DEFAULTS, FRESH_MATERIAL_MS, MAX_UNLOCK_MS, MIN } from './constants';
import { type BatchMeta, type GroupState, applyQuizResult, batchOf, batchStatus, currentBatch, eligibleQuestions, openBatches } from './batches';
import { type SoundSettings, defaultSound } from './pomodoro';
import { type CooldownState, type CooldownStatus, clearHardQuiz, planHardQuiz, cooldownRemainingMs, cooldownStatus, emptyCooldown, observe, startCooldown } from './cooldown';
import { type EmergencyState, activateBypass, emptyEmergency, isBypassActive, requestBypass, waitRemainingMs } from './emergency';
import { type SiteRule } from './gate';
import { type GateSnapshot } from './dnr';
import { type FreshnessStatus, type MaterialState, checkMaterial, emptyMaterials, freshness, registerMaterial } from './materials';
import { type PoolQuestion, MAX_REUSED_PER_QUIZ, type Availability, availableActions, buildQuiz, pickHardRetry, planNormalQuiz, resolveQuiz, usableCount } from './quiz';
import { type Question, type QuestionInput, DUPLICATE_CAP, correctAnswerText, gradeAnswer, matchKey, normalizeQuestionInput, normalizeText, questionListFrom, questionText, validateQuestionInput } from './questions';
import { type QuizSession, continueAfterCheckpoint, isFinished, pauseAtCheckpoint, scoreSession, settleSession, startSession, stopAtCheckpoint, submitAnswer } from './quizSession';
import { validateQuizLength } from './scoring';
import { sha256Hex } from './sha256';
import { type UnlockState, emptyUnlocks, grantAllUnlock, grantSiteUnlock, isUnlocked, pruneExpired } from './unlocks';
import { dayKey } from './history';
import { normalizeDomain } from './domain';
import { type Interception } from './types';
import { type FocusTimer, idleTimer } from './timer';
import { type BreakOffer, type BreakState, type BreakTracker } from './breaks';
import { type SessionRecord } from './history';
import { type Schedule } from './schedule';
import { type PracticeRecord } from './practice'; import { type PracticeBook, type PTask, type CheckResult, emptyPracticeBook, normalizeBook, newId, runChecks, isCheckable } from './practiceBook';
import { type SyncState, canon, mergeSync, toSync } from './sync';
import { type ReuseRules, DEFAULT_REUSE, validateReuse } from './challenges';
import { type YtPlaylist, addYtPlaylist, removeYtPlaylist, recordYtInfo, activeYt, ytView } from './ytPlaylists';
export type { Interception };

export type UnlockKind = 'site' | 'all' | 'grace' | 'none';
export interface QuizEvent { at: number; mode: 'normal' | 'hard'; site: string; correct: number; total: number; verdict: string; unlock?: UnlockKind }
export interface ReviewItem { prompt: string; kind: 'mc' | 'short'; options?: string[]; yourAnswer: string | null; correctAnswer: string; correct: boolean; explanation: string; source?: string }
export interface QuizResult { at: number; mode: 'normal' | 'hard'; site: string; correct: number; total: number; required: number | null; verdict: string; unlock: UnlockKind; answered?: number; batchFinished?: boolean; inviteFresh?: boolean; cooldownStarted: boolean; hardRetryNext: boolean; message: string; review: ReviewItem[] }
export interface QuizSettings { quizLength: number; siteUnlockMs: number; allUnlockMs: number; challengeCount: number; reuse: ReuseRules }
export const defaultQuizSettings = (): QuizSettings => ({ quizLength: 20, siteUnlockMs: DEFAULTS.siteUnlockMs, allUnlockMs: DEFAULTS.allUnlockMs, challengeCount: 3, reuse: { ...DEFAULT_REUSE } });
export interface ChallengeEvent { at: number; site: string; count: number; auto: number; unverified: number }
export const MAX_BANK = 2000;

/** Everything about sites, questions, quizzes, unlocks and emergency bypass. Shared by the desktop app and the extension. */
export interface GateData {
  sites: SiteRule[]; sitesAt: number; unlocks: UnlockState;
  /** What opened each site, so the Quiz tab lists quiz unlocks and the Challenges tab challenge ones (this device; unknown = quiz). */
  unlockBy?: Record<string, 'quiz' | 'challenge' | 'practice'>; emergency: EmergencyState; interceptions: Interception[];
  bank: Question[]; deletedQ: Record<string, number>; materials: MaterialState; cooldown: CooldownState; cooldownAt: number;
  activeQuiz: QuizSession | null; lastQuiz: string[]; hardAttempt: 1 | 2; quizHistory: QuizEvent[]; lastResult: QuizResult | null;
  quizSettings: QuizSettings; settingsAt: number; epoch: number;
  // Focus timer group (replicated last-writer-wins by timerAt), history, settings and schedules
  /** Material batches and per question-and-answer state (batches.ts) */
  qstate: Record<string, GroupState>; batches: Record<string, BatchMeta>;
  timer: FocusTimer; timerAt: number; schedulePrompt: SchedulePrompt | null; breaks: BreakTracker; breakOffer: BreakOffer; activeBreak: BreakState;
  sessions: SessionRecord[]; challengeHistory: ChallengeEvent[]; practiceSessions: PracticeRecord[]; practiceBook: PracticeBook; ytPlaylists: YtPlaylist[]; achievements: Record<string, Achievement>; focusSettings: FocusSettings; focusSettingsAt: number; schedules: Schedule[]; schedulesAt: number; fired: Record<string, string>;
}
export interface FocusSettings { focusMs: number; rewindMs: number; autoPomodoro?: boolean; sound?: SoundSettings }
/** A milestone the person earned. `seen` becomes true once it has been celebrated (on any device). */
export interface Achievement { at: number; seen: boolean }
/** A due schedule waits for the person to confirm (or skip) instead of starting by itself. */
export interface SchedulePrompt { scheduleId: string; durationMs: number; expiresAt: number }
export const emptyGateData = (): GateData => ({ sites: [], sitesAt: 0, unlocks: emptyUnlocks(), emergency: emptyEmergency(), interceptions: [], bank: [], deletedQ: {}, materials: emptyMaterials(),
  cooldown: emptyCooldown(), cooldownAt: 0, activeQuiz: null, lastQuiz: [], hardAttempt: 1, quizHistory: [], lastResult: null, quizSettings: defaultQuizSettings(), settingsAt: 0, epoch: 0,
  qstate: {}, batches: {}, practiceBook: emptyPracticeBook(), ytPlaylists: [],
  timer: idleTimer(), timerAt: 0, schedulePrompt: null, breaks: { consecutive: 0 }, breakOffer: null, activeBreak: { until: null }, sessions: [], challengeHistory: [], practiceSessions: [], achievements: {}, focusSettings: { focusMs: DEFAULTS.focusMs, rewindMs: DEFAULTS.rewindMs, autoPomodoro: false, sound: defaultSound() }, focusSettingsAt: 0, schedules: [], schedulesAt: 0, fired: {} });
/** `extraSites`: gate keys besides the synced site list that may be quizzed and unlocked (the phone's blocked apps, as "app:<package>"). */
export interface GateEnv { now(): number; commit(): void; focus(): boolean; extraSites?(): string[] }

export interface QuizView {
  cooldownStatus: CooldownStatus; cooldownRemainingMs: number; freshness: { status: FreshnessStatus; remainingMs: number };
  bank: { total: number; unused: number; usable: number }; availability: Availability; hardAttempt: 1 | 2; batch: ReturnType<typeof batchStatus>;
  active: null | { mode: 'normal' | 'hard'; site: string; index: number; count: number; remainingMs: number; required: number | null; focusActive: boolean; question: { prompt: string; kind: 'mc' | 'short'; options?: string[] };
    /** At the checkpoint of a set under 30: every presented answer right; finish the rest or stop with the grace unlock. */
    checkpoint: null | { answered: number; remaining: number; total: number; passMark: number; graceMinutes: number; fullMinutes: number } };
  lastResult: Omit<QuizResult, 'review'> | null; unlocks: { site: string; until: number; by: 'quiz' | 'challenge' | 'practice' }[];
  emergency: { hasPending: boolean; reason: string | null; waitRemainingMs: number; activeUntil: number | null };
}
const mmss = (ms: number) => { const s = Math.ceil(ms / 1000); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const sha = (t: string) => sha256Hex(normalizeText(t));
const materialMessage = (reg: { reason: string }) => (reg.reason === 'duplicate' ? 'This exact material was already added.' : 'Nothing to add.');
/** An incoming item refused because its question-and-answer pair already has DUPLICATE_CAP items. `number` is its 1-based place in the import. */
export interface DuplicateRejection { number: number; prompt: string; copies: number }
export interface AddResult { added: number; skippedDuplicates: number; rejected: DuplicateRejection[]; summary: string }
const short = (s: string) => (s.length > 70 ? s.slice(0, 67) + '…' : s);
/** One line per refused item, e.g. Question 4 ("What is DNS?"): this question with this answer is already in your questions 10 times (the limit). */
export const describeRejections = (r: DuplicateRejection[]) => r.map(x => `Question ${x.number} ("${short(x.prompt)}"): this question with this answer is already in your questions ${x.copies} times (the limit is ${DUPLICATE_CAP}).`);

/** The normal site unlock is at least an hour (older saved settings below that are raised); the grace unlock is shorter. */
export const siteUnlockMsOf = (s: QuizSettings) => Math.max(DEFAULTS.minSiteUnlockMs, s.siteUnlockMs);
/** Picks `n` questions: the first ones in `order` that must be included (missed ones come first), in random order. */
const pickIds = (order: Question[], n: number) => { const head = order.slice(0, n); for (let i = head.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [head[i], head[j]] = [head[j], head[i]]; } return head.map(q => q.id); };
export class GateCore {
  bankRev = 0;
  /** Set by the desktop app when enough challenges are ready; never inferred here and never synced. */
  challengesReady = false;
  constructor(public d: GateData, private env: GateEnv) { d.quizSettings = { ...defaultQuizSettings(), ...d.quizSettings }; d.quizSettings.reuse = { ...DEFAULT_REUSE, ...d.quizSettings.reuse }; d.challengeHistory ??= []; d.practiceSessions ??= []; d.ytPlaylists ??= []; }
  private get now() { return this.env.now(); }

  /** Settles lapsed quiz questions, expired unlocks and the clock guard. Returns true when state needs saving. */
  tick(): boolean {
    const now = this.now, d = this.d; let changed = false;
    const aq = d.activeQuiz;
    if (aq) { const t = settleSession(aq, now); if (t !== aq) { d.activeQuiz = t; changed = true; } if (isFinished(d.activeQuiz!)) { this.finalizeQuiz(Math.min(now, d.activeQuiz!.deadline - DEFAULTS.questionSec * 1000)); changed = true; } }
    d.cooldown = observe(d.cooldown, now);
    const p = pruneExpired(d.unlocks, now);
    if (Object.keys(p.siteUnlocks).length !== Object.keys(d.unlocks.siteUnlocks).length || p.allUnlockUntil !== d.unlocks.allUnlockUntil || JSON.stringify(p.replaced) !== JSON.stringify(d.unlocks.replaced)) { d.unlocks = p; changed = true; }
    return changed;
  }
  // ---- sites ----
  /** Loosening a block (removing a site, or no longer covering its subdomains) needs the same website gate as visiting it:
   *  the site must currently be unlocked by a quiz or challenges (a site unlock or a perfect-score unlock of all sites).
   *  Breaks and the emergency bypass do not count. Adding sites or covering more of them is always allowed. */
  siteLooseningAllowed(domain: string) { return isUnlocked(this.d.unlocks, domain, this.now); }
  private requireGate(domain: string, what: string) {
    if (!this.siteLooseningAllowed(domain)) throw new Error(`To ${what}, unlock ${domain} first with a quiz or challenges, as you would to visit it. You can do it while it is unlocked.`);
  }
  addSite(input: string, includeSubdomains: boolean) {
    const domain = normalizeDomain(input); if (!domain) throw new Error('Enter a valid domain such as example.com');
    const cur = this.d.sites.find(r => r.domain === domain); if (cur?.includeSubdomains && !includeSubdomains) this.requireGate(domain, `stop blocking the subdomains of ${domain}`);
    this.d.sites = [...this.d.sites.filter(r => r.domain !== domain), { domain, includeSubdomains }].sort((a, b) => a.domain.localeCompare(b.domain)); this.d.sitesAt = this.now; this.env.commit();
  }
  /** On the synced site list, or one of the extra gate keys (see GateEnv). */
  private listed(site: string) { return this.d.sites.some(r => r.domain === site) || (this.env.extraSites?.() ?? []).includes(site); }
  // ---- allowed YouTube playlists (ytPlaylists.ts) ----
  ytAdd(link: unknown) { const r = addYtPlaylist(this.d.ytPlaylists ?? [], link, this.now, this.env.focus()); this.d.ytPlaylists = r.list; this.env.commit(); return r.added; }
  ytRemove(id: string) { this.d.ytPlaylists = removeYtPlaylist(this.d.ytPlaylists ?? [], String(id), this.now); this.env.commit(); }
  ytInfo(id: string, name: unknown, count: unknown) { const l = recordYtInfo(this.d.ytPlaylists ?? [], String(id), name, count, this.now); if (l) { this.d.ytPlaylists = l; this.env.commit(); } }
  ytActiveIds() { return activeYt(this.d.ytPlaylists, this.now).map(p => p.id); }
  ytView() { return ytView(this.d.ytPlaylists, this.now); }
  removeSite(domain: string) { if (this.d.sites.some(r => r.domain === domain)) this.requireGate(domain, `remove ${domain}`); this.d.sites = this.d.sites.filter(r => r.domain !== domain); this.d.sitesAt = this.now;
    // its unlock and countdown go too: the site is no longer blocked at all
    if (this.d.unlocks.siteUnlocks[domain] !== undefined) { const { [domain]: _, ...rest } = this.d.unlocks.siteUnlocks; this.d.unlocks = { ...this.d.unlocks, siteUnlocks: rest }; } if (this.d.unlockBy?.[domain]) { const { [domain]: _b, ...rb } = this.d.unlockBy; this.d.unlockBy = rb; } this.env.commit(); }
  recordInterception(site: string, at: number) {
    if (!this.listed(site) || this.d.interceptions.some(i => i.at === at && i.site === site)) return;
    this.d.interceptions = [...this.d.interceptions, { at, site }].slice(-5000); this.env.commit();
  }
  // ---- settings ----
  validateQuizSettings(p: Partial<QuizSettings>): QuizSettings {
    const n = { ...this.d.quizSettings, ...p }; validateQuizLength(n.quizLength); if (!Number.isInteger(n.challengeCount) || n.challengeCount < 3 || n.challengeCount > 10) throw new RangeError('Challenges per unlock must be 3-10'); n.reuse = { ...DEFAULT_REUSE, ...n.reuse }; if (p.reuse || p.challengeCount !== undefined) { if (p.challengeCount !== undefined && !p.reuse) n.reuse.perSet = Math.min(n.reuse.perSet, n.challengeCount); validateReuse(n.reuse, n.challengeCount); }
    if (!(n.siteUnlockMs >= DEFAULTS.minSiteUnlockMs && n.siteUnlockMs <= MAX_UNLOCK_MS)) throw new RangeError('The normal unlock must be 1 to 3 hours'); if (!(n.allUnlockMs >= MIN && n.allUnlockMs <= MAX_UNLOCK_MS)) throw new RangeError('Unlock duration must be 1 minute to 3 hours'); return n;
  }
  updateQuizSettings(p: Partial<QuizSettings>) { this.d.quizSettings = this.validateQuizSettings(p); this.d.settingsAt = this.now; this.env.commit(); }
  // ---- question bank ----
  private pool(): PoolQuestion[] { return this.d.bank.map(q => ({ id: q.id, sourceHashes: q.sourceHashes, usedBefore: q.usedBefore, group: matchKey(q) })); }
  /** `material` = the uploaded file or typed topic these questions came from; when given, freshness is judged on it rather than on the questions' own text. */
  /** `join`: questions typed one by one on the Study tab join the newest open batch instead of forming a batch of their own. */
  addQuestions(inputs: unknown, label?: string, material?: { hash: string; text: string; kind: 'upload' | 'topic' }, opts: { join?: boolean } = {}): AddResult {
    const d = this.d; if (d.activeQuiz) throw new Error('Finish the current quiz first');
    if (!Array.isArray(inputs) || !inputs.length) throw new Error('No questions provided');
    const valid: { v: QuestionInput; number: number }[] = [], errors: string[] = [];
    inputs.forEach((x, i) => { const v = validateQuestionInput(x); if (v.ok) valid.push({ v: v.value, number: i + 1 }); else errors.push(`Question ${i + 1}: ${v.error}`); });
    if (errors.length) throw new Error(errors.slice(0, 3).join('; ') + (errors.length > 3 ? ` (+${errors.length - 3} more)` : ''));
    // Duplicates: same question and same correct answer after removing harmless differences (matchKey). Each pair may have up to
    // DUPLICATE_CAP items, counting the bank and this import together. Only the incoming items over the cap are refused; nothing existing changes.
    const copies = new Map<string, number>(); for (const q of d.bank) { const k = matchKey(q); copies.set(k, (copies.get(k) ?? 0) + 1); }
    const accepted: QuestionInput[] = [], rejected: DuplicateRejection[] = [];
    for (const { v, number } of valid) { const k = matchKey(v), n = copies.get(k) ?? 0; if (n >= DUPLICATE_CAP) { rejected.push({ number, prompt: v.prompt, copies: n }); continue; } copies.set(k, n + 1); accepted.push(v); }
    if (!accepted.length) throw new Error(`Nothing was added. ${describeRejections(rejected).slice(0, 3).join(' ')}${rejected.length > 3 ? ` (+${rejected.length - 3} more like this)` : ''}`);
    if (d.bank.length + accepted.length > MAX_BANK) throw new Error(`The question bank is limited to ${MAX_BANK} questions. Remove some first.`);
    const text = material?.text ?? accepted.map(questionText).join('\n'), hash = material?.hash ?? sha(text), at = this.now;
    // New material renews the 2.5-day clock. Material already registered (the exact same content) is accepted but does not count as new again.
    if (!d.materials.seen[hash]) { const reg = registerMaterial(d.materials, { hash, kind: material?.kind ?? 'manual', addedAt: at, text }); if (reg.accepted) d.materials = reg.state; else if (reg.reason !== 'duplicate') throw new Error(materialMessage(reg)); }
    // Each material is a batch. If the same material was already finished (retired), these questions form a new batch of their own.
    const open = openBatches(d), joinTo = opts.join ? open[open.length - 1] : undefined;
    const batch = joinTo ?? (d.batches[hash]?.retiredAt != null ? `${hash}:${at}` : hash);
    if (!d.batches[batch]) d.batches = { ...d.batches, [batch]: { addedAt: at, seq: Object.keys(d.batches).length, releasedAt: null, retiredAt: null, at } };
    const ids = new Set([...d.bank.map(q => q.id), ...Object.keys(d.deletedQ)]);
    for (const v of accepted) {
      let id = 'q_' + sha(v.prompt).slice(0, 12); for (let i = 2; ids.has(id); i++) id = 'q_' + sha(`${v.prompt}\n${matchKey(v)}\n${i}`).slice(0, 12); ids.add(id); // copies get their own ids
      d.bank.push({ id, kind: v.type, prompt: v.prompt, options: v.type === 'mc' ? v.options : undefined, answer: v.type === 'mc' ? v.answer : v.answers, explanation: v.explanation ?? '', source: v.source ?? label, sourceHashes: batch === hash ? [hash] : [batch, hash], usedBefore: false, updatedAt: at });
    }
    this.bankRev++; this.env.commit();
    const summary = `Added ${accepted.length} question${accepted.length === 1 ? '' : 's'}.` + (rejected.length ? ` Not added (${rejected.length}): ${describeRejections(rejected).slice(0, 5).join(' ')}${rejected.length > 5 ? ` (+${rejected.length - 5} more like this)` : ''}` : '');
    return { added: accepted.length, skippedDuplicates: rejected.length, rejected, summary };
  }
  /** Counts uploaded material as new when its first question or challenge is activated. Material already registered is left as it is. */
  ensureMaterial(m: { hash: string; text: string; kind: 'upload' | 'topic' }) { if (this.d.materials.seen[m.hash]) return; const reg = registerMaterial(this.d.materials, { hash: m.hash, kind: m.kind, addedAt: this.now, text: m.text }); if (!reg.accepted) { if (reg.reason === 'duplicate') return; throw new Error(materialMessage(reg)); } this.d.materials = reg.state; this.env.commit(); }
  /** Before spending an AI request on material: refuses only material with no readable text. Material on a similar subject is new material;
   *  the exact same material is allowed again but does not renew the 2.5-day clock (`counts: false`). */
  previewMaterial(hash: string, text: string) { const c = checkMaterial(this.d.materials, { hash, text }); return c.ok ? { ok: true as const, counts: true } : c.reason === 'duplicate' ? { ok: true as const, counts: false } : { ok: false as const, reason: c.reason, message: 'No readable text found.' }; }
  /** Wipes everything and bumps the epoch so the other replica (app or browser) adopts the empty state instead of restoring old data. */
  resetAll() { const e = emptyGateData(); e.epoch = Math.max(this.now, (this.d.epoch ?? 0) + 1); for (const k of Object.keys(e) as (keyof GateData)[]) (this.d as any)[k] = (e as any)[k]; this.bankRev++; this.env.commit(); }
  importQuestions(json: string, label?: string) {
    if (typeof json !== 'string' || json.length > 2_000_000) throw new Error('Import is empty or too large');
    let data: any; try { data = JSON.parse(json); } catch { throw new Error('That is not valid JSON'); }
    const list = questionListFrom(data);
    return this.addQuestions(Array.isArray(list) ? list.map(normalizeQuestionInput) : list, label ?? 'Imported file');
  }
  listQuestions() { return this.d.bank.map(q => ({ id: q.id, kind: q.kind, prompt: q.prompt, source: q.source ?? null, usedBefore: q.usedBefore })); }
  getQuestion(id: string): QuestionInput {
    const q = this.d.bank.find(x => x.id === id); if (!q) throw new Error('Question not found');
    if (q.usedBefore) throw new Error('Questions that have appeared in a quiz are locked');
    return q.kind === 'mc' ? { type: 'mc', prompt: q.prompt, options: q.options!, answer: q.answer as number, explanation: q.explanation, source: q.source } : { type: 'short', prompt: q.prompt, answers: q.answer as string[], explanation: q.explanation, source: q.source };
  }
  updateQuestion(id: string, input: unknown) {
    const q = this.d.bank.find(x => x.id === id); if (!q) throw new Error('Question not found');
    if (q.usedBefore) throw new Error('Questions that have appeared in a quiz are locked');
    const v = validateQuestionInput(input); if (!v.ok) throw new Error(v.error);
    const k = matchKey(v.value), same = this.d.bank.filter(o => o.id !== id && matchKey(o) === k).length; if (same >= DUPLICATE_CAP) throw new Error(`This question with this answer is already in your questions ${same} times (the limit is ${DUPLICATE_CAP}).`);
    Object.assign(q, { kind: v.value.type, prompt: v.value.prompt, options: v.value.type === 'mc' ? v.value.options : undefined, answer: v.value.type === 'mc' ? v.value.answer : v.value.answers, explanation: v.value.explanation ?? '', source: v.value.source, updatedAt: this.now });
    this.bankRev++; this.env.commit();
  }
  removeQuestion(id: string) {
    if (this.d.activeQuiz?.questionIds.includes(id)) throw new Error('That question is in the quiz you are taking');
    this.d.bank = this.d.bank.filter(q => q.id !== id); this.d.deletedQ = { ...this.d.deletedQ, [id]: this.now }; this.bankRev++; this.env.commit();
  }
  // ---- quiz ----
  startQuiz(site: string) {
    const now = this.now, d = this.d, focus = this.env.focus();
    if (d.activeQuiz) throw new Error('A quiz is already in progress');
    if (!this.listed(site)) throw new Error('Choose one of your blocked sites');
    const cd = cooldownStatus(d.cooldown, now);
    if (cd === 'cooling') throw new Error(`Cooldown active. Quizzes are available again in ${mmss(cooldownRemainingMs(d.cooldown, now))}.`);
    // Quizzes come from the current material batch only (batches.ts): its questions not yet cleared and not cooling down.
    const batch = currentBatch(d, now), pool = eligibleQuestions(d, batch, now);
    if (!batch) throw new Error('Add study material first: a file or topic on the Materials tab in the desktop app, or your own questions on the Study tab.');
    if (!pool.length) { const st = batchStatus(d, now); throw new Error(st.nextEligibleAt ? `Every question left in this material was answered correctly within the last 60 hours. The next ones are available in ${mmss(st.nextEligibleAt - now)}.` : 'This material has no questions left to answer.'); }
    let ids: string[], required: number | null = null, mode: 'normal' | 'hard', checkpoint: number | null = null;
    if (cd === 'hard-quiz-due') {
      mode = 'hard'; const plan = planHardQuiz(pool.length); if ('needMoreMaterial' in plan) throw new Error('The harder quiz has no eligible questions.');
      // the second attempt prefers questions that were not in the first one
      const prev = new Set(d.hardAttempt === 2 ? d.lastQuiz : []), order = [...pool.filter(q => !prev.has(q.id)), ...pool.filter(q => prev.has(q.id))];
      ids = pickIds(order, plan.count); required = plan.required;
    } else {
      // At most the quiz length; with fewer than 30 eligible, the whole set (graded against its size), with the existing checkpoint.
      mode = 'normal'; const plan = planNormalQuiz(pool.length, d.quizSettings.quizLength);
      ids = pickIds(pool, plan.count); checkpoint = plan.checkpoint;
    }
    const used = new Set(ids), wasUnused = d.bank.filter(q => used.has(q.id) && !q.usedBefore).map(q => q.id); d.bank.forEach(q => { if (used.has(q.id)) { q.usedBefore = true; q.updatedAt = now; } });
    d.activeQuiz = { ...startSession({ id: `z${now}`, mode, hardAttempt: d.hardAttempt, site, required, focusActive: focus, ids, now, checkpoint, wasUnused }), batch }; this.env.commit();
  }
  answerQuiz(response: string | number, forIndex: number) {
    const aq = this.d.activeQuiz; if (!aq) throw new Error('No quiz in progress');
    if (typeof response !== 'string' && typeof response !== 'number') throw new Error('Invalid answer');
    const before = settleSession(aq, this.now), counted = !isFinished(before) && !before.awaiting && before.index === forIndex;
    const q = counted ? this.d.bank.find(x => x.id === before.questionIds[forIndex]) : undefined;
    let next = submitAnswer(aq, response, this.now, forIndex);
    // A set under 30 questions, longer than the quiz length: after the presented questions, someone with every answer right is asked
    // whether to finish the set (full unlock possible) or stop (grace unlock only). Not during Focus Mode, where only a perfect full set unlocks.
    const cp = next.checkpoint ?? null, bank = new Map(this.d.bank.map(x => [x.id, x]));
    if (cp !== null && !next.awaiting && next.index === cp && !isFinished(next) && !(next.focusActive || this.env.focus())
      && next.questionIds.slice(0, cp).every((id, i) => { const b = bank.get(id); return !!b && gradeAnswer(b, next.answers[i]); })) next = pauseAtCheckpoint(next);
    this.d.activeQuiz = next;
    if (isFinished(this.d.activeQuiz)) this.finalizeQuiz(this.now); this.env.commit();
    // Right or wrong only: the correct answer and explanation still wait for the end-of-quiz review.
    return { counted, correct: q ? gradeAnswer(q, response) : null };
  }
  /** At the checkpoint: answer the rest of the set. Its timer starts now. */
  continueQuiz() { const aq = this.d.activeQuiz; if (!aq?.awaiting) throw new Error('There is nothing to continue'); this.d.activeQuiz = continueAfterCheckpoint(aq, this.now); this.env.commit(); }
  /** At the checkpoint: stop with only the grace unlock. Questions that were never shown stay new for later quizzes. */
  stopQuiz() {
    const aq = this.d.activeQuiz; if (!aq?.awaiting) throw new Error('You can stop only at the checkpoint, after answering the presented questions');
    const s = stopAtCheckpoint(aq), unseen = new Set(s.questionIds.slice(s.stoppedAt!).filter(id => (aq.wasUnused ?? []).includes(id)));
    this.d.bank.forEach(q => { if (unseen.has(q.id)) { q.usedBefore = false; q.updatedAt = this.now; } });
    this.d.activeQuiz = s; this.finalizeQuiz(this.now); this.env.commit();
  }
  private finalizeQuiz(at: number) {
    const q = this.d.activeQuiz!, d = this.d, cfg = d.quizSettings;
    const bank = new Map(d.bank.map(x => [x.id, x])), total = q.questionIds.length, correct = scoreSession(q, bank), focus = q.focusActive || this.env.focus(), stopped = q.stoppedAt ?? null, siteMs = siteUnlockMsOf(cfg);
    const res = resolveQuiz({ correct, total, mode: q.mode, required: q.required ?? undefined, focusActive: focus, hardAttempt: q.hardAttempt, stoppedAfter: stopped ?? undefined });
    if (res.unlock === 'all') d.unlocks = grantAllUnlock(d.unlocks, at, cfg.allUnlockMs); else if (res.unlock === 'site') { d.unlocks = grantSiteUnlock(d.unlocks, q.site, at, siteMs); d.unlockBy = { ...d.unlockBy, [q.site]: 'quiz' }; }
    else if (res.unlock === 'grace') { d.unlocks = grantSiteUnlock(d.unlocks, q.site, at, DEFAULTS.graceUnlockMs); d.unlockBy = { ...d.unlockBy, [q.site]: 'quiz' }; }
    let cooldownStarted = false, hardRetryNext = false;
    if (res.verdict === 'cooldown') { d.cooldown = startCooldown(d.cooldown, at); d.cooldownAt = at; d.hardAttempt = 1; cooldownStarted = true; }
    else if (res.verdict === 'hard-retry') { d.hardAttempt = 2; hardRetryNext = true; }
    else if (q.mode === 'hard') { d.cooldown = clearHardQuiz(d.cooldown); d.cooldownAt = at; d.hardAttempt = 1; }
    // Material batch: a pass clears the questions answered correctly (60 hours out); a failure makes the whole batch due again.
    const shown = q.questionIds.slice(0, stopped ?? total).map((id, i) => ({ q: bank.get(id)!, answered: q.answers[i] !== null, correct: !!bank.get(id) && gradeAnswer(bank.get(id)!, q.answers[i]) })).filter(x => x.q);
    const passed = res.verdict === 'pass' || res.verdict === 'perfect', failed = res.verdict === 'retry' || res.verdict === 'cooldown' || res.verdict === 'hard-retry';
    const bt = applyQuizResult(d, { batch: q.batch ?? null, passed, failed, questions: shown, at }); if (bt.retired) this.bankRev++;
    const batchNote = bt.retired ? (bt.released ? ' You finished this material: every question answered correctly. Your next material is ready.' : ' You finished this material with every question answered correctly. Add fresh material to keep going.')
      : failed ? ' All of this material\'s questions are due again for your retake.' : passed && shown.some(x => x.answered && !x.correct) ? ' The questions you missed come back until you answer them correctly.' : '';
    const pct = `${correct}/${total}`;
    const message = res.verdict === 'grace' ? (res.unlock === 'grace' ? `${correct} of ${correct} correct. You stopped before the last ${total - correct} of the set, so ${q.site} has a short ${Math.round(DEFAULTS.graceUnlockMs / MIN)}-minute grace unlock. Answer all ${total} to earn the full ${Math.round(siteMs / MIN)}-minute unlock.` : `You stopped before the full set of ${total}. During Focus Mode only a perfect score on the full set unlocks sites.`)
      : res.verdict === 'perfect' ? `Perfect score (${pct}). All your blocked sites are unlocked for ${Math.round(cfg.allUnlockMs / MIN)} minutes.`
      : res.verdict === 'pass' ? (res.unlock === 'site' ? `Passed (${pct}). ${q.site} is unlocked for ${Math.round(siteMs / MIN)} minutes.` : `Passed (${pct}), but during Focus Mode only a perfect score unlocks sites.`)
      : res.verdict === 'retry' ? `${pct} is close. Nothing is unlocked, but you can retake it now.`
      : res.verdict === 'hard-retry' ? `${pct} did not reach the required ${q.required}. You get one immediate retry with new questions; failing again starts another two-hour cooldown.`
      : `${pct}. A two-hour cooldown has started. A harder quiz follows when it ends.`;
    const fullMessage = message + batchNote;
    const review: ReviewItem[] = q.questionIds.slice(0, stopped ?? total).map((id, i) => { const b = bank.get(id)!, a = q.answers[i]; // questions never shown are not revealed
      return { prompt: b.prompt, kind: b.kind, options: b.options, yourAnswer: a === null ? null : b.kind === 'mc' ? b.options![a as number] : String(a), correctAnswer: correctAnswerText(b), correct: gradeAnswer(b, a), explanation: b.explanation, source: b.source }; });
    d.lastQuiz = q.questionIds; d.activeQuiz = null;
    d.quizHistory = [...d.quizHistory, { at, mode: q.mode, site: q.site, correct, total, verdict: res.verdict, unlock: res.unlock }].slice(-2000);
    d.lastResult = { at, mode: q.mode, site: q.site, correct, total, answered: stopped ?? total, required: q.required, verdict: res.verdict, unlock: res.unlock, cooldownStarted, hardRetryNext, message: fullMessage, review, batchFinished: !!bt.retired, inviteFresh: bt.inviteFresh };
  }
  getReview() { return this.d.lastResult?.review ?? []; }
  // ---- challenges: unlock route (the challenges themselves live in the desktop app) ----
  /** Why the challenge route cannot be used right now, or null. Disabled during Focus Mode and cooldown, and when material is stale. */
  challengeBlock(): string | null {
    const now = this.now, cd = cooldownStatus(this.d.cooldown, now), fr = freshness(this.d.materials, now).status;
    if (this.env.focus()) return 'Challenges cannot unlock sites during Focus Mode. Only a perfect quiz score can.';
    if (cd === 'cooling') return `Cooldown active (${mmss(cooldownRemainingMs(this.d.cooldown, now))} left). Challenges and quizzes are paused.`;
    if (cd === 'hard-quiz-due') return 'Finish the harder quiz first. Challenges are not available until then.';
    if (fr === 'none' || fr === 'stale') return 'Add new study material first (it is needed at least every 2.5 days).'; return null;
  }
  /** Called when every selected challenge is done. Unlocks only the requested site for the ordinary duration. */
  completeChallenges(site: string, r: { count: number; auto: number; unverified: number }): number {
    const why = this.challengeBlock(); if (why) throw new Error(why); if (!this.d.sites.some(x => x.domain === site)) throw new Error('Choose one of your blocked sites');
    const at = this.now; this.d.unlocks = grantSiteUnlock(this.d.unlocks, site, at, siteUnlockMsOf(this.d.quizSettings)); this.d.unlockBy = { ...this.d.unlockBy, [site]: 'challenge' };
    this.d.challengeHistory = [...this.d.challengeHistory, { at, site, count: r.count, auto: r.auto, unverified: r.unverified }].slice(-2000); this.env.commit(); return this.d.unlocks.siteUnlocks[site];
  }
  // ---- practice by skill (practiceBook.ts) ----
  /** The practice book, ready to read (with its General skill). */
  book(): PracticeBook { this.d.practiceBook = normalizeBook(this.d.practiceBook, this.now); return this.d.practiceBook; }
  /** Changes the book and saves; every changed skill, task or wrap-up must have its `at` set by `fn`. */
  editBook<T>(fn: (b: PracticeBook, now: number) => T): T { const b = this.book(), r = fn(b, this.now); this.d.practiceBook = b; this.env.commit(); return r; }
  /** Checks a lab against pasted output; when every check passes it counts as done, once per task. Nothing else makes it count. */
  checkLab(taskId: string, outputs: Record<string, string>): { results: CheckResult[]; pass: boolean; newlyDone: string | null } {
    return this.editBook((b, now) => {
      const t = b.tasks.find(x => x.id === taskId && !x.deleted); if (!t) throw new Error('That task is gone.'); if (!t.checks.length) throw new Error('This lab has no checks yet. Add checks to count it.');
      const results = runChecks(t, outputs), pass = results.every(r => r.pass); t.lastRun = { at: now, passed: results.filter(r => r.pass).length, total: results.length, how: 'checks' }; t.at = now;
      return { results, pass, newlyDone: pass ? this.markDone(b, t, 'checks', now) : null };
    });
  }
  /** Redo for practice: checks a lab that is already checked, without saving anything (its result, time and done record stay as they were). */
  redoLab(taskId: string, outputs: Record<string, string>): { results: CheckResult[]; pass: boolean } {
    const t = this.book().tasks.find(x => x.id === taskId && !x.deleted); if (!t) throw new Error('That task is gone.'); if (t.doneAt === null) throw new Error('Redo is for tasks that are already checked.');
    if (!t.checks.length) throw new Error('This lab has no checks.'); const results = runChecks(t, outputs); return { results, pass: results.every(r => r.pass) };
  }
  /** Records a code exercise's test run (graded on the computer); all tests passing counts it as done, once per task. */
  recordTests(taskId: string, passed: number, total: number): { newlyDone: string | null } {
    return this.editBook((b, now) => {
      const t = b.tasks.find(x => x.id === taskId && !x.deleted); if (!t?.code) throw new Error('That exercise has no tests.');
      t.lastRun = { at: now, passed, total, how: 'tests' }; t.at = now; return { newlyDone: total > 0 && passed === total ? this.markDone(b, t, 'tests', now) : null };
    });
  }
  private markDone(b: PracticeBook, t: PTask, how: 'checks' | 'tests', now: number): string | null {
    if (!isCheckable(t) || t.doneAt !== null || b.done.some(d => d.taskId === t.id)) return null;
    const id = newId('d', now); b.done.push({ id, skillId: t.skillId, taskId: t.id, at: now, how }); t.doneAt = now; return id;
  }
  /** Optional (off by default): a checked lab or exercise earns one site unlock, as a passed quiz would. */
  practiceUnlock(doneId: string, site: string) {
    return this.editBook((b, now) => {
      if (!b.settings.unlockOnChecked) throw new Error('Practice unlocks are turned off.');
      const d = b.done.find(x => x.id === doneId); if (!d) throw new Error('That checked work is not recorded.'); if (d.unlockUsed) throw new Error('That checked work already earned its unlock.');
      if (!this.listed(site)) throw new Error('Choose one of your blocked sites');
      this.d.unlocks = grantSiteUnlock(this.d.unlocks, site, now, siteUnlockMsOf(this.d.quizSettings)); this.d.unlockBy = { ...this.d.unlockBy, [site]: 'practice' }; d.unlockUsed = true; return true;
    });
  }
  recordPractice(rec: PracticeRecord) { if (!this.d.practiceSessions.some(p => p.id === rec.id)) { this.d.practiceSessions = [...this.d.practiceSessions, rec].slice(-2000); this.env.commit(); } }
  // ---- emergency bypass ----
  requestEmergency(reason: string) { this.d.emergency = requestBypass(this.d.emergency, this.now, reason); this.env.commit(); }
  cancelEmergency() { this.d.emergency = { ...this.d.emergency, pending: null }; this.env.commit(); }
  activateEmergency(ms: number, confirmed = false) { this.d.emergency = activateBypass(this.d.emergency, this.now, ms, confirmed); this.env.commit(); }

  quizGate() { const m = this.d.materials; return { cooldownUntil: this.d.cooldown.until, hardQuizDue: this.d.cooldown.hardQuizDue, freshUntil: m.lastFreshAt === null ? null : m.lastFreshAt + FRESH_MATERIAL_MS }; }
  quizView(): QuizView {
    const now = this.now, d = this.d, fr = freshness(d.materials, now), cd = cooldownStatus(d.cooldown, now), focus = this.env.focus(), bt = batchStatus(d, now);
    const bank = new Map(d.bank.map(q => [q.id, q])), aq = d.activeQuiz && !isFinished(d.activeQuiz) ? d.activeQuiz : null, cur = aq ? bank.get(aq.questionIds[aq.index]) : undefined;
    const { review: _r, ...lastResult } = d.lastResult ?? ({} as QuizResult);
    return {
      cooldownStatus: cd, cooldownRemainingMs: cooldownRemainingMs(d.cooldown, now), freshness: fr, hardAttempt: d.hardAttempt,
      bank: { total: d.bank.length, unused: d.bank.filter(q => !q.usedBefore).length, usable: bt.eligible }, batch: bt,
      availability: availableActions({ focusActive: focus, cooldown: cd, challengesEnabled: this.challengesReady, freshness: fr.status, quizReady: bt.eligible > 0 }),
      active: aq && cur ? { mode: aq.mode, site: aq.site, index: aq.index, count: aq.questionIds.length, remainingMs: Math.min(DEFAULTS.questionSec * 1000, Math.max(0, aq.deadline - now)), required: aq.required, focusActive: aq.focusActive, question: aq.awaiting ? { prompt: '', kind: cur.kind } : { prompt: cur.prompt, kind: cur.kind, options: cur.options },
        checkpoint: aq.awaiting ? { answered: aq.index, remaining: aq.questionIds.length - aq.index, total: aq.questionIds.length, passMark: Math.floor((85 * aq.questionIds.length + 99) / 100), graceMinutes: Math.round(DEFAULTS.graceUnlockMs / MIN), fullMinutes: Math.round(siteUnlockMsOf(d.quizSettings) / MIN) } : null } : null,
      lastResult: d.lastResult ? lastResult : null,
      unlocks: [...(d.unlocks.allUnlockUntil && d.unlocks.allUnlockUntil > now ? [{ site: '*', until: d.unlocks.allUnlockUntil, by: 'quiz' as const }] : []), ...Object.entries(d.unlocks.siteUnlocks).filter(([site, u]) => u > now && d.sites.some(r => r.domain === site)).map(([site, until]) => ({ site, until, by: d.unlockBy?.[site] ?? 'quiz' as const }))],
      emergency: { hasPending: !!d.emergency.pending, reason: d.emergency.pending?.reason ?? null, waitRemainingMs: waitRemainingMs(d.emergency, now), activeUntil: isBypassActive(d.emergency, now) ? d.emergency.activeUntil : null },
    };
  }
  interceptionsToday() { const t = dayKey(this.now); return this.d.interceptions.filter(i => dayKey(i.at) === t).length; }
  // ---- two-way sync between replicas (desktop app <-> extension) ----
  toSync(): SyncState { return toSync(this.d); }
  /** Merges another replica's state in. Never shortens a cooldown or an unlock deadline. Returns true if anything changed. */
  applySync(remote: SyncState): boolean {
    const local = toSync(this.d), m = mergeSync(local, remote, this.now);
    if (canon(m) === canon(local)) return false;
    const keep = this.d.activeQuiz?.questionIds ?? [], have = new Set(m.bank.map(q => q.id));
    for (const id of keep) if (!have.has(id)) { const q = this.d.bank.find(x => x.id === id); if (q) m.bank.push(q); } // never pull a question out from under a running quiz
    Object.assign(this.d, m); this.bankRev++; this.env.commit(); return true;
  }
}
