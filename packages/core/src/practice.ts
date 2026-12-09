import { MIN } from './constants';
export interface PracticeTool { id: string; name: string; kind: 'app' | 'website'; processes: string[]; titles: string[]; hosts: string[]; selected: boolean; preset?: boolean }
export const PRESET_TOOLS: PracticeTool[] = [
  { id: 'vscode', name: 'VS Code', kind: 'app', processes: ['code', 'code - insiders', 'vscodium', 'codium'], titles: ['Visual Studio Code'], hosts: [], selected: true, preset: true },
  { id: 'packettracer', name: 'Cisco Packet Tracer', kind: 'app', processes: ['packettracer', 'packettracer7', 'packettracer8'], titles: ['Packet Tracer'], hosts: [], selected: true, preset: true },
  { id: 'gns3', name: 'GNS3', kind: 'app', processes: ['gns3', 'gns3-gui'], titles: ['GNS3'], hosts: [], selected: true, preset: true },
];
export const PRACTICE_TARGET_MS = 90 * MIN, PRACTICE_IDLE_MS = 5 * MIN, MAX_TICK_MS = 3000, TAB_REPORT_VALID_MS = 90_000;
export interface ActiveContext { app: { process: string; title: string } | null; tabMatch: string | null; idleMs: number | null; supported: boolean }
const base = (p: string) => p.toLowerCase().replace(/\.exe$/, '').trim();
/** Which selected tool is in front. Window titles are used only when the OS gives no process name, so a browser tab titled "GNS3 docs" is not mistaken for GNS3. */
export function matchTool(tools: PracticeTool[], ctx: ActiveContext): PracticeTool | null {
  for (const t of tools) { if (!t.selected) continue;
    if (t.kind === 'website') { if (ctx.tabMatch && t.hosts.some(h => ctx.tabMatch === h || ctx.tabMatch!.endsWith('.' + h))) return t; continue; }
    const p = ctx.app && base(ctx.app.process); if (p && t.processes.some(x => base(x) === p)) return t;
    if (ctx.app && !p && t.titles.some(x => ctx.app!.title.toLowerCase().includes(x.toLowerCase()))) return t; }
  return null;
}
export type PausedReason = '' | 'outside' | 'idle' | 'unsupported';
export interface PracticeSession { id: string; startedAt: number; targetMs: number; skillId?: string; goal?: string; taskId?: string | null; accumulatedMs: number; perTool: Record<string, number>; lastTickAt: number; paused: PausedReason; done: boolean }
/** `completed`: the session's time box was reached (activity, never "done": only checked work counts as done, see practiceBook.ts). */
export interface PracticeRecord { id: string; startedAt: number; endedAt: number; activeMs: number; targetMs: number; perTool: Record<string, number>; completed: boolean; skillId?: string; goal?: string; taskId?: string | null }
export const startPractice = (now: number): PracticeSession => ({ id: `pr${now}`, startedAt: now, targetMs: PRACTICE_TARGET_MS, accumulatedMs: 0, perTool: {}, lastTickAt: now, paused: '', done: false });
/** Counts active time only: a selected tool must be in front and the computer must have had input in the last 5 minutes. A gap of more than a few seconds (app closed, computer asleep) adds nothing. */
export function tickPractice(s: PracticeSession, tools: PracticeTool[], ctx: ActiveContext, now: number): PracticeSession {
  const dt = Math.max(0, Math.min(now - s.lastTickAt, MAX_TICK_MS)); if (s.done) return { ...s, lastTickAt: now };
  if (!ctx.supported) return { ...s, lastTickAt: now, paused: 'unsupported' };
  if (ctx.idleMs !== null && ctx.idleMs >= PRACTICE_IDLE_MS) return { ...s, lastTickAt: now, paused: 'idle' };
  const t = matchTool(tools, ctx); if (!t) return { ...s, lastTickAt: now, paused: 'outside' };
  const acc = Math.min(s.targetMs, s.accumulatedMs + dt), per = { ...s.perTool, [t.id]: (s.perTool[t.id] ?? 0) + dt };
  return { ...s, accumulatedMs: acc, perTool: per, lastTickAt: now, paused: '', done: acc >= s.targetMs };
}
export const toRecord = (s: PracticeSession, endedAt: number): PracticeRecord => ({ id: s.id, startedAt: s.startedAt, endedAt, activeMs: s.accumulatedMs, targetMs: s.targetMs, perTool: s.perTool, completed: s.done, ...(s.skillId ? { skillId: s.skillId } : {}), ...(s.goal ? { goal: s.goal } : {}), ...(s.taskId ? { taskId: s.taskId } : {}) });
export function validateTool(x: any, existing: PracticeTool[]): PracticeTool {
  const name = typeof x?.name === 'string' ? x.name.trim() : '', kind = x?.kind === 'website' ? 'website' : 'app';
  if (name.length < 2 || name.length > 60) throw new Error('Give the tool a name (2-60 characters).');
  const id = `u_${kind}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`; if (existing.some(t => t.id === id)) throw new Error('That tool is already in the list.');
  if (kind === 'website') { const host = String(x.host ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0]; if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error('Enter a website like example.com.'); return { id, name, kind, processes: [], titles: [], hosts: [host], selected: true }; }
  const proc = String(x.process ?? '').trim().toLowerCase(); if (!proc || proc.length > 60 || /[\\/]/.test(proc)) throw new Error('Enter the program name as it appears in your task manager or window class (for example "code").');
  return { id, name, kind, processes: [proc], titles: [], hosts: [], selected: true };
}
