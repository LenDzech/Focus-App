/**
 * The in-browser countdown ("PiP"): a small overlay drawn inside web pages by the content script (pipContent.ts), never a window or tab.
 *
 * Lifecycle (all kept in chrome.storage.local, so it survives navigation, other tabs and browser restarts):
 *  - A session started from the extension makes the overlay visible for that session, in mini mode.
 *  - X hides it for the rest of that session; the timer keeps running. "Show timer" in the toolbar popup shows it again in the
 *    mode, size and place it had. A session started in the desktop app does not open it by itself (the app has its own floating timer).
 *  - Visibility belongs to one session (`visibleFor` = the session's start time). A later session never inherits it, and after a
 *    browser restart the overlay comes back only if it was visible for the session that is still running.
 *  - Breaks: when a session the countdown is showing for ends in a break, the countdown stays and counts the break down (labelled
 *    BREAK, in the break-ring colour). If Auto-Pomodoro then starts the next session by itself, it stays for that session too.
 *    `visibleFor` then holds the break's start time instead of a session's.
 *  - Mini and expanded share one anchor (the top-left corner). Mini always uses the preset size; the expanded size is the user's own.
 */
export type PipMode = 'mini' | 'expanded';
export interface PipPrefs { visibleFor: number | null; mode: PipMode; pos: { x: number; y: number } | null; size: { w: number; h: number } }
/** A break between sessions: `until` while it runs, `pausedMs` while an automatic break is paused. */
export interface PipBreak { startedAt: number; until: number | null; pausedMs: number | null; lengthMs: number; auto: boolean }
export interface PipTimer { status: 'idle' | 'running' | 'paused'; endsAt: number | null; remainingMs: number | null; originalMs: number; startedAt: number | null; rewindMs: number; brk?: PipBreak | null }

export const PIP_MINI = { w: 216, h: 56 } as const;
export const PIP_EXPANDED_DEFAULT = { w: 380, h: 244 } as const;
export const PIP_EXPANDED_MIN = { w: 240, h: 200 } as const;
export const PIP_EXPANDED_MAX = { w: 520, h: 340 } as const;
export const PIP_MARGIN = 16;
export const defaultPipPrefs = (): PipPrefs => ({ visibleFor: null, mode: 'mini', pos: null, size: { ...PIP_EXPANDED_DEFAULT } });

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
export const clampSize = (s: { w: number; h: number }) => ({ w: Math.round(clamp(num(s?.w, PIP_EXPANDED_DEFAULT.w), PIP_EXPANDED_MIN.w, PIP_EXPANDED_MAX.w)), h: Math.round(clamp(num(s?.h, PIP_EXPANDED_DEFAULT.h), PIP_EXPANDED_MIN.h, PIP_EXPANDED_MAX.h)) });
/** Reads saved preferences defensively (older or damaged values fall back to defaults). */
export function readPrefs(x: any): PipPrefs {
  const d = defaultPipPrefs(); if (!x || typeof x !== 'object') return d;
  return { visibleFor: typeof x.visibleFor === 'number' ? x.visibleFor : null, mode: x.mode === 'expanded' ? 'expanded' : 'mini',
    pos: x.pos && Number.isFinite(x.pos.x) && Number.isFinite(x.pos.y) ? { x: Math.round(x.pos.x), y: Math.round(x.pos.y) } : null, size: clampSize(x.size) };
}
const breakOf = (b: any): PipBreak | null => {
  if (!b || typeof b !== 'object' || (typeof b.until !== 'number' && typeof b.pausedMs !== 'number')) return null;
  const until = typeof b.until === 'number' ? b.until : null, pausedMs = until === null && typeof b.pausedMs === 'number' ? b.pausedMs : null;
  const lengthMs = typeof b.lengthMs === 'number' && b.lengthMs > 0 ? b.lengthMs : (pausedMs ?? 5 * 60_000);
  return { startedAt: typeof b.startedAt === 'number' ? b.startedAt : (until !== null ? until - lengthMs : 0), until, pausedMs, lengthMs, auto: !!b.auto };
};
/** The countdown's copy of the timer. `activeBreak` is the shared break state; a stored copy keeps its own `brk`. */
export const pipTimerOf = (t: any, rewindMs?: number, activeBreak?: any): PipTimer => ({ status: t?.status === 'running' || t?.status === 'paused' ? t.status : 'idle', endsAt: t?.endsAt ?? null, remainingMs: t?.remainingMs ?? null, originalMs: t?.originalMs ?? 0, startedAt: t?.startedAt ?? null, rewindMs: rewindMs ?? (typeof t?.rewindMs === 'number' ? t.rewindMs : 5 * 60_000), brk: breakOf(activeBreak !== undefined ? activeBreak : t?.brk) });

/** True while a session is running or paused (a running one whose deadline passed counts as ended, even before the worker notices). */
export const sessionActive = (t: PipTimer, now: number) => t.status === 'paused' || (t.status === 'running' && t.endsAt !== null && now < t.endsAt);
export const pipRemaining = (t: PipTimer, now: number) => (t.status === 'running' ? Math.max(0, (t.endsAt ?? now) - now) : t.status === 'paused' ? t.remainingMs ?? 0 : 0);
/** True while a break is running or paused, with no session running. */
export const breakOn = (t: PipTimer, now: number) => !sessionActive(t, now) && !!t.brk && (t.brk.until !== null ? now < t.brk.until : t.brk.pausedMs !== null);
export const breakRemaining = (t: PipTimer, now: number) => (!t.brk ? 0 : t.brk.until !== null ? Math.max(0, t.brk.until - now) : t.brk.pausedMs ?? 0);
/** What the countdown shows now: a session, a break, or nothing. `id` is the start time visibility is tied to. */
export function pipPhase(t: PipTimer, now: number): { kind: 'focus' | 'break' | null; id: number | null; ms: number; total: number; paused: boolean } {
  if (sessionActive(t, now)) return { kind: 'focus', id: t.startedAt, ms: pipRemaining(t, now), total: t.originalMs || 1, paused: t.status === 'paused' };
  if (breakOn(t, now)) return { kind: 'break', id: t.brk!.startedAt, ms: breakRemaining(t, now), total: t.brk!.lengthMs || 1, paused: t.brk!.until === null };
  return { kind: null, id: null, ms: 0, total: 1, paused: false };
}
export const pipVisible = (p: PipPrefs, t: PipTimer, now: number) => { const ph = pipPhase(t, now); return ph.id !== null && p.visibleFor !== null && p.visibleFor === ph.id; };
/** The phase a stored timer describes, without looking at the clock (a session whose deadline passed still counts as that session). */
export const phaseIdOf = (t: PipTimer) => (t.status !== 'idle' ? t.startedAt : t.brk ? t.brk.startedAt : null);
/**
 * Keeps the countdown on screen from one phase to the next: from a session it was showing for into the break that follows it, and from
 * an automatic break into the session Auto-Pomodoro starts after it. A session started by hand after a break is not carried (one
 * started in the extension opens it anyway; one started in the desktop app does not, as before).
 */
export function carryVisibility(p: PipPrefs, prev: PipTimer, next: PipTimer): PipPrefs {
  const a = phaseIdOf(prev), b = phaseIdOf(next); if (p.visibleFor === null || a === null || b === null || a === b || p.visibleFor !== a) return p;
  const intoBreak = next.status === 'idle' && !!next.brk && prev.status !== 'idle', autoNext = prev.status === 'idle' && !!prev.brk?.auto && next.status !== 'idle';
  return intoBreak || autoNext ? { ...p, visibleFor: b } : p;
}

export type PipEvent =
  | { type: 'started-here'; startedAt: number } // a session was started from the extension
  | { type: 'show'; startedAt: number | null } // "Show timer" in the popup
  | { type: 'hide' } // X
  | { type: 'mode'; mode: PipMode } | { type: 'pos'; x: number; y: number } | { type: 'size'; w: number; h: number };
export function pipReduce(p: PipPrefs, e: PipEvent): PipPrefs {
  switch (e.type) {
    case 'started-here': return { ...p, visibleFor: e.startedAt, mode: 'mini' };
    case 'show': return e.startedAt === null ? p : { ...p, visibleFor: e.startedAt }; // mode, size and place stay as they were
    case 'hide': return { ...p, visibleFor: null };
    case 'mode': return { ...p, mode: e.mode === 'expanded' ? 'expanded' : 'mini' };
    case 'pos': return Number.isFinite(e.x) && Number.isFinite(e.y) ? { ...p, pos: { x: Math.round(e.x), y: Math.round(e.y) } } : p;
    case 'size': return { ...p, size: clampSize({ w: e.w, h: e.h }) };
  }
}
/** Box size for a mode. */
export const pipBox = (p: PipPrefs) => (p.mode === 'mini' ? { ...PIP_MINI } : clampSize(p.size));
/**
 * Where to draw it in a viewport of `vw` × `vh`: the saved anchor (or the bottom-right corner by default), moved just enough to stay
 * fully on screen. The saved anchor itself is not changed, so it returns to its place when the window grows again.
 */
export function pipPlace(p: PipPrefs, vw: number, vh: number) {
  const b = pipBox(p), anchor = p.pos ?? { x: vw - PIP_MINI.w - PIP_MARGIN, y: vh - PIP_MINI.h - PIP_MARGIN };
  const w = Math.min(b.w, Math.max(0, vw - 2 * 4)), h = Math.min(b.h, Math.max(0, vh - 2 * 4));
  return { x: Math.round(clamp(anchor.x, 4, vw - w - 4)), y: Math.round(clamp(anchor.y, 4, vh - h - 4)), w, h };
}
/** Short lines for the expanded panel. */
export const PIP_TAGLINES = ['Small sessions, repeated daily, beat heroic ones done rarely.', 'Stay with one thing.', "One task, one timer. You've got this.", 'Every focused minute counts.'];
export const pipTagline = (t: PipTimer, now = Date.now()) => { const ph = pipPhase(t, now); if (ph.kind === 'break') return ph.paused ? 'Break paused. Sites are gated until you resume.' : 'Break time. Rest your eyes.'; return t.status === 'paused' ? 'Paused. Pick it up when ready.' : PIP_TAGLINES[Math.floor((t.startedAt ?? 0) / 1000) % PIP_TAGLINES.length]; };
export const fmtClock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${String(m).padStart(2, '0')}:${x}`; };

/**
 * Side-by-side panes: each tab keeps its own place, size and compact/expanded state, so moving or expanding the countdown in one pane
 * leaves the other as it is. Visibility, the session and the timer stay shared. A tab gets its own layout the first time it shows the
 * countdown (copied from the last-used one); each change also becomes the last-used layout, which new tabs and the next browser start use.
 */
export interface PipLayout { mode: PipMode; pos: { x: number; y: number } | null; size: { w: number; h: number } }
export type PipTabs = Record<string, PipLayout>;
export const layoutOf = (p: PipPrefs): PipLayout => ({ mode: p.mode, pos: p.pos, size: p.size });
/** The preferences one tab draws with: shared visibility, its own layout (or the last-used one). */
export const prefsForTab = (p: PipPrefs, tabs: PipTabs | undefined, tabId: number | null): PipPrefs => {
  const own = tabId !== null ? tabs?.[String(tabId)] : undefined; return own ? { ...p, mode: own.mode === 'expanded' ? 'expanded' : 'mini', pos: own.pos, size: clampSize(own.size) } : p;
};
export function readTabs(x: any): PipTabs { const out: PipTabs = {}; if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { const r = readPrefs(v); out[k] = layoutOf(r); } return out; }
/** A layout change from one tab: that tab's layout changes, and it becomes the last-used layout. Other tabs keep theirs. */
export function pipTabEvent(p: PipPrefs, tabs: PipTabs, tabId: number | null, e: Extract<PipEvent, { type: 'mode' | 'pos' | 'size' }>): { prefs: PipPrefs; tabs: PipTabs } {
  if (tabId === null) return { prefs: pipReduce(p, e), tabs };
  const key = String(tabId), mine = pipReduce(prefsForTab(p, tabs, tabId), e), next = { ...tabs, [key]: layoutOf(mine) };
  return { prefs: { ...p, mode: mine.mode, pos: mine.pos, size: mine.size }, tabs: next };
}
/** The first time a tab shows the countdown it takes a copy of the last-used layout, so later changes elsewhere don't move it. */
export const adoptTab = (p: PipPrefs, tabs: PipTabs, tabId: number) => (tabs[String(tabId)] ? tabs : { ...tabs, [String(tabId)]: layoutOf(p) });
/** A new session starts compact everywhere. */
export const startCompact = (tabs: PipTabs): PipTabs => Object.fromEntries(Object.entries(tabs).map(([k, v]) => [k, { ...v, mode: 'mini' as PipMode }]));

/** Part of the day for the expanded timer's picture and greeting: morning 5-12, afternoon 12-17, evening 17-21, night 21-5. */
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export const dayPart = (hour: number): DayPart => hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : hour >= 17 && hour < 21 ? 'evening' : 'night';
export const DAY_GREETING: Record<DayPart, string> = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Working late. Go easy.' };
