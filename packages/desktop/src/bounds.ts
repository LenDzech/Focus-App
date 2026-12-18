export interface Rect { x: number; y: number; width: number; height: number }
export const WIDGET_MIN = { width: 260, height: 220 };
export const WIDGET_DEFAULT = { width: 460, height: 290 };
/** The expanded panel's size before the Soft UI layout (0.2.4); a saved size no bigger than this is grown once to the new default. */
export const WIDGET_OLD_DEFAULT = { width: 300, height: 210 };
/** The compact pill: a fixed preset size (ring, time, "FOCUS", expand chevron). */
export const WIDGET_MINI = { width: 216, height: 56 };
/** Where the pill goes: its own saved spot, else the top-right corner of the expanded widget; kept on a visible display. */
export function miniBounds(pos: { x: number; y: number } | null, expanded: Rect, displays: Rect[]): Rect {
  const { width: w, height: h } = WIDGET_MINI, want = pos ?? { x: expanded.x + expanded.width - w, y: expanded.y }, p = displays[0] ?? { x: 0, y: 0, width: 1280, height: 720 };
  const visible = displays.some(d => overlap(want.x, want.x + w, d.x, d.x + d.width) >= 60 && overlap(want.y, want.y + h, d.y, d.y + d.height) >= h / 2);
  return visible ? { x: want.x, y: want.y, width: w, height: h } : { x: p.x + p.width - w - 24, y: p.y + p.height - h - 24, width: w, height: h };
}
const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);
/** Keeps the widget usable: enforces min size and falls back to the primary display's corner if it ended up off-screen. */
export function clampBounds(b: Rect | null, displays: Rect[]): Rect {
  const p = displays[0] ?? { x: 0, y: 0, width: 1280, height: 720 };
  const w = Math.max(b?.width ?? WIDGET_DEFAULT.width, WIDGET_MIN.width), h = Math.max(b?.height ?? WIDGET_DEFAULT.height, WIDGET_MIN.height);
  const fallback = { width: w, height: h, x: p.x + p.width - w - 24, y: p.y + p.height - h - 24 };
  if (!b) return fallback;
  const visible = displays.some(d => overlap(b.x, b.x + w, d.x, d.x + d.width) >= 80 && overlap(b.y, b.y + h, d.y, d.y + d.height) >= 40);
  return visible ? { x: b.x, y: b.y, width: w, height: h } : fallback;
}

/** Once, for the Soft UI panel: a saved expanded size no bigger than the old default grows to the new one, keeping its bottom-right corner. */
export function growOldWidget(b: Rect | null): Rect | null {
  if (!b || b.width > WIDGET_OLD_DEFAULT.width || b.height > WIDGET_OLD_DEFAULT.height) return b;
  const { width, height } = WIDGET_DEFAULT; return { x: b.x + b.width - width, y: b.y + b.height - height, width, height };
}
