import type { GateCore } from './gateCore';
export type ActionResult = { ok: true; value?: unknown } | { ok: false; error: string };
/** Shared router for everything gate-related, used by both the desktop IPC and the extension pages. Returns null for names it does not own. */
export function routeGateAction(c: GateCore, name: string, a: any): ActionResult | null {
  try {
    let value: unknown;
    switch (name) {
      case 'addSite': case 'setSubdomains': c.addSite(a.domain, !!a.includeSubdomains); break; case 'removeSite': c.removeSite(a); break;
      case 'ytAdd': value = c.ytAdd(a); break; case 'ytRemove': c.ytRemove(a); break;
      case 'addQuestions': value = c.addQuestions(a.inputs, a.label, undefined, { join: a.join === true }); break; case 'importQuestions': value = c.importQuestions(a.json, a.label); break;
      case 'listQuestions': value = c.listQuestions(); break; case 'getQuestion': value = c.getQuestion(a); break;
      case 'updateQuestion': c.updateQuestion(a.id, a.input); break; case 'removeQuestion': c.removeQuestion(a); break;
      case 'quizStart': c.startQuiz(a.site); break; case 'quizAnswer': value = c.answerQuiz(a.response, a.index); break; case 'quizContinue': c.continueQuiz(); break; case 'quizStop': c.stopQuiz(); break; case 'quizReview': value = c.getReview(); break;
      case 'emergencyRequest': c.requestEmergency(a.reason); break; case 'emergencyCancel': c.cancelEmergency(); break; case 'emergencyActivate': c.activateEmergency(a?.ms, a?.confirmed === true); break;
      case 'quizSettings': c.updateQuizSettings(a); break;
      case 'deleteAllData': c.resetAll(); break;
      default: return null;
    }
    return { ok: true, value };
  } catch (err: any) { return { ok: false, error: err.message }; }
}

import type { FocusCore } from './focusCore';
/** Gate + focus actions in one router (used by the extension pages and the desktop IPC). */
export function routeAction(g: GateCore, f: FocusCore, name: string, a: any): ActionResult | null {
  try {
    switch (name) {
      case 'start': f.startFocus(); break; case 'pause': f.pause(); break; case 'resume': f.resume(); break; case 'rewind': f.rewind(); break; case 'stop': f.stop(); break;
      case 'acceptBreak': f.acceptBreak(a); break; case 'declineBreak': f.declineBreak(); break; case 'endBreak': f.endBreak(); break; case 'confirmSchedule': f.confirmSchedule(); break; case 'dismissSchedule': f.dismissSchedule(); break;
      case 'insights': return { ok: true, value: f.insights(a ?? {}) }; case 'achievementsSeen': f.markAchievementsSeen(Array.isArray(a) ? a : []); break;
      case 'focusSettings': f.updateFocusSettings(a); break; case 'soundSettings': f.updateSound(a); break; case 'scheduleSave': f.saveSchedule(a); break; case 'scheduleRemove': f.removeSchedule(a); break;
      default: return routeGateAction(g, name, a);
    }
    return { ok: true };
  } catch (err: any) { return { ok: false, error: err.message }; }
}
