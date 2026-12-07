import { type ActionResult, routeAction } from '@focus/core';
import type { Engine } from './engine';
export type { ActionResult };
/** Every renderer/IPC action goes through here so it can be tested without Electron. */
export function handleAction(e: Engine, name: string, a: any): ActionResult {
  try {
    switch (name) {
      case 'settings': e.updateSettings(a); break;
      case 'present': e.confirmPresence(); break;
      case 'remindersPauseToday': e.pauseRemindersToday(a?.paused !== false); break;
      default: return routeAction(e.core, e.focus, name, a) ?? { ok: false, error: 'Unknown action' };
    }
    return { ok: true };
  } catch (err: any) { return { ok: false, error: err.message }; }
}
