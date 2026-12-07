import { DEFAULTS } from './constants';
export type NotifyLog = Record<string, number>;
/** One notification per tab per site per 5 minutes. Explicit unlock actions are not routed through this. */
export function tryNotify(log: NotifyLog, tabId: number | string, site: string, now: number): { allowed: boolean; log: NotifyLog } {
  const key = `${tabId}|${site}`, last = log[key];
  if (last !== undefined && now - last < DEFAULTS.notifyIntervalMs) return { allowed: false, log };
  return { allowed: true, log: { ...log, [key]: now } };
}
