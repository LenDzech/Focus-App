import type { ActionResult } from '@focus/core';
import type { StudyService } from './study';
import type { ChallengeService } from './challengeService';
import type { PracticeService } from './practiceService';
import type { ScreenCheckService } from './screenCheckService';
/** Async IPC actions for study material (file reading, OCR and model calls take time). */
export async function handleStudyAction(s: StudyService, name: string, a: any, extra: { wipeApp?: () => void; sc?: ScreenCheckService; ch?: ChallengeService; pr?: PracticeService; wipePractice?: () => void } = {}): Promise<ActionResult | null> {
  try {
    switch (name) {
      case 'studyState': return { ok: true, value: s.view() };
      case 'studyAddFile': return { ok: true, value: await s.addFile(a.path) }; case 'studyAddTopic': return { ok: true, value: await s.addTopic(a.text) };
      case 'studyDelete': s.deleteMaterial(a); return { ok: true };
      case 'studyGenerate': return { ok: true, value: await s.generate(a.id, { count: Number(a.count) || 20, consent: a.consent === true }) };
      case 'draftUpdate': s.updateDraftQuestion(a.id, a.index, a.input); return { ok: true }; case 'draftRemove': s.removeDraftQuestion(a.id, a.index); return { ok: true };
      case 'draftDiscard': s.discardDraft(a); return { ok: true }; case 'draftActivate': return { ok: true, value: s.activateDraft(a) };
      case 'aiSet': s.setProvider(a.config ?? {}, a.clearKey ? null : a.apiKey); return { ok: true }; case 'aiDetect': return { ok: true, value: await s.detectLocal(a?.baseUrl) };
      case 'deleteAllData': s.deleteAll(); extra.wipePractice?.(); extra.wipeApp?.(); return { ok: true };
      // ---- challenges (an unlock route the person switches on, per material) ----
      case 'challengeState': return extra.ch ? { ok: true, value: extra.ch.view() } : null;
      case 'challengeUse': extra.ch!.setUse(a.id, { enabled: !!a.enabled, kinds: a.kinds }); return { ok: true };
      case 'challengePrompt': return { ok: true, value: extra.ch!.chatbotPrompt(a) }; case 'challengePaste': return { ok: true, value: extra.ch!.pasteChallenges(a.materialId, a.text) };
      case 'challengeGenerate': return { ok: true, value: await extra.ch!.generate(a.id, { count: Number(a.count) || 3, consent: a.consent === true }) };
      case 'challengeAdd': return { ok: true, value: extra.ch!.addManual(a.materialId, a.input) }; case 'challengeRemove': extra.ch!.remove(a); return { ok: true };
      case 'challengeVariantPrompt': return { ok: true, value: extra.ch!.variantPrompt(a) }; case 'challengeVariantPaste': return { ok: true, value: extra.ch!.pasteVariant(a.id, a.text) };
      case 'challengeReminder': extra.ch!.setReminder(!!a); return { ok: true }; case 'challengeReminderPause': extra.ch!.pauseReminderToday(!!a); return { ok: true };
      case 'challengeDraftRemove': extra.ch!.removeDraftItem(a.id, a.index); return { ok: true }; case 'challengeDraftDiscard': extra.ch!.discardDraft(a); return { ok: true }; case 'challengeDraftActivate': return { ok: true, value: extra.ch!.activateDraft(a) };
      case 'challengeStart': extra.ch!.start(a.site); return { ok: true }; case 'challengeAbandon': extra.ch!.abandon(); return { ok: true };
      case 'forestData': return { ok: true, value: extra.ch!.forest() };
      case 'challengeRedoItem': return { ok: true, value: extra.ch!.redoItem(a) };
      case 'practiceLabsPrompt': return { ok: true, value: extra.ch!.labsPrompt(a.materialId, a.format, a.kind) };
      case 'challengePractice': return { ok: true, value: await extra.ch!.practice(a.id, { text: a.text, code: a.code }) };
      case 'challengeSubmit': return { ok: true, value: await extra.ch!.submit(a.id, { text: a.text, code: a.code, file: a.file }) }; case 'challengeFinish': return { ok: true, value: extra.ch!.finish() };
      // ---- optional screen checks (opt-in per session; never an unlock route, never affects streaks) ----
      case 'screenState': return extra.sc ? { ok: true, value: extra.sc.view() } : null;
      case 'screenEnable': extra.sc!.enable({ kind: a.kind === 'practice' ? 'practice' : 'focus', materialId: a.materialId || undefined, words: typeof a.words === 'string' ? a.words : '', intervalMin: Number(a.intervalMin) || undefined }); return { ok: true };
      case 'screenDisable': extra.sc!.disable(); return { ok: true }; case 'screenReview': extra.sc!.review(a.id, a.correction ?? null); return { ok: true }; case 'screenClear': extra.sc!.clearFlags(); return { ok: true };
      // ---- practice sessions (never an unlock route) ----
      case 'practiceState': return extra.pr ? { ok: true, value: extra.pr.view() } : null;
      case 'practiceInsights': return { ok: true, value: extra.pr!.insights() };
      case 'practiceStart': extra.pr!.start(a ?? {}); return { ok: true }; case 'practiceStop': extra.pr!.stop(); return { ok: true };
      case 'practiceWrapSave': extra.pr!.saveWrap(a ?? {}); return { ok: true }; case 'practiceWrapSkip': extra.pr!.skipWrap(); return { ok: true };
      case 'practiceToolToggle': extra.pr!.toggleTool(a.id, !!a.selected); return { ok: true }; case 'practiceToolAdd': return { ok: true, value: extra.pr!.addTool(a) }; case 'practiceToolRemove': extra.pr!.removeTool(a); return { ok: true };
      case 'practiceSkillTool': extra.pr!.skillTool(a.skillId, a.toolId, !!a.on); return { ok: true };
      case 'practiceSkillAdd': return { ok: true, value: extra.pr!.addSkill(a ?? {}) }; case 'practiceSkillUpdate': extra.pr!.updateSkill(a.id, a); return { ok: true }; case 'practiceSkillDelete': extra.pr!.deleteSkill(a); return { ok: true };
      case 'practiceTaskAdd': return { ok: true, value: extra.pr!.addTask(a.skillId, a.task ?? {}) }; case 'practiceTaskUpdate': extra.pr!.updateTask(a.id, a.task ?? {}); return { ok: true };
      case 'practiceTaskDelete': extra.pr!.deleteTask(a); return { ok: true }; case 'practiceTaskMove': extra.pr!.moveTask(a.id, Number(a.dir)); return { ok: true }; case 'practiceTaskStep': extra.pr!.tickStep(a.id, Number(a.index), !!a.ticked); return { ok: true };
      case 'practiceParse': return { ok: true, value: extra.pr!.parse(a) }; case 'practicePrompt': return { ok: true, value: extra.pr!.chatbotPrompt(a) };
      case 'practiceExport': return { ok: true, value: extra.pr!.exportTasks(a) }; case 'practiceImport': return { ok: true, value: extra.pr!.importTasks(a.skillId, a.text) }; case 'practicePack': return { ok: true, value: extra.pr!.addPack(a) };
      case 'practiceRedoCheck': return { ok: true, value: extra.pr!.redoLab(a.id, a.outputs ?? {}) }; case 'practiceRedoTests': return { ok: true, value: await extra.pr!.redoTests(a.id, a.code) };
      case 'practiceCheck': return { ok: true, value: extra.pr!.checkLab(a.id, a.outputs ?? {}) }; case 'practiceRunTests': return { ok: true, value: await extra.pr!.runTests(a.id, a.code) };
      case 'practiceUnlock': extra.pr!.unlock(a.doneId, a.site); return { ok: true }; case 'practiceBookSettings': extra.pr!.setBookSettings(a ?? {}); return { ok: true };
      case 'practiceReminder': extra.pr!.setReminder(!!a); return { ok: true }; case 'practiceReminderPause': extra.pr!.pauseReminderToday(!!a); return { ok: true };
      case 'practiceSuggest': return { ok: true, value: await extra.pr!.suggest(a.skillId, { count: a.count, consent: a.consent }) };
      case 'practiceSuggestAccept': return { ok: true, value: extra.pr!.acceptSuggested(a) }; case 'practiceSuggestDiscard': extra.pr!.discardSuggested(); return { ok: true };
      default: return null;
    }
  } catch (e: any) { return { ok: false, error: e.message }; }
}
