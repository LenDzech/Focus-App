import { HOUR } from './constants';

/**
 * Allowed YouTube playlists: while youtube.com is blocked, up to 4 chosen playlists stay open (their page, and their videos played inside them).
 * Everything else on YouTube stays blocked. The first playlist (list empty) takes effect at once; later ones after 3 hours. No adding during
 * Focus Mode; removing works any time and takes effect at once.
 */
export interface YtPlaylist { id: string; addedAt: number; activeAt: number; name: string | null; count: number | null; at: number; removed?: boolean }
export const YT_MAX_PLAYLISTS = 4, YT_DELAY_MS = 3 * HOUR, YT_HOST = 'youtube.com';
const ID = /^[A-Za-z0-9_-]{10,64}$/;
const YT_HOSTS = /^(?:www\.|m\.)?youtube\.com$/i;

export const liveYt = (list: YtPlaylist[] | undefined) => (list ?? []).filter(p => !p.removed);
export const activeYt = (list: YtPlaylist[] | undefined, now: number) => liveYt(list).filter(p => p.activeAt <= now);
export const isYoutubeHost = (host: string) => YT_HOSTS.test(host);

/** A pasted playlist link (playlist page, a video inside a playlist, youtu.be with list=, or the bare ID). Mixes are refused. */
export function parsePlaylistLink(text: unknown): string {
  const t = String(text ?? '').trim(); if (!t) throw new Error('Paste a YouTube playlist link first.');
  let id: string | null = null;
  if (ID.test(t) && !/[./]/.test(t)) id = t;
  else {
    let u: URL; try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new Error('That is not a link. Paste the playlist link from YouTube (it has "list=" in it).'); }
    const h = u.hostname.toLowerCase(); if (!YT_HOSTS.test(h) && h !== 'youtu.be' && h !== 'music.youtube.com') throw new Error('That is not a YouTube link.');
    if (h === 'music.youtube.com') throw new Error('YouTube Music playlists are not supported. Use a playlist from youtube.com.');
    id = u.searchParams.get('list'); if (!id) throw new Error('That link is not a playlist. Open the playlist on YouTube and copy its link (it has "list=" in it).');
  }
  if (!ID.test(id)) throw new Error('That playlist link looks incomplete. Copy it again from YouTube.');
  if (/^RD/.test(id)) throw new Error('YouTube Mixes change all the time, so they cannot be allowed. Choose a regular playlist.');
  if (/^(WL|LL)$/.test(id)) throw new Error('Watch later and Liked videos cannot be allowed. Choose a regular playlist.');
  return id;
}

export function addYtPlaylist(list: YtPlaylist[], link: unknown, now: number, focusActive: boolean): { list: YtPlaylist[]; added: YtPlaylist } {
  if (focusActive) throw new Error('Playlists can\'t be added or changed during Focus Mode. Try again after your session.');
  const id = parsePlaylistLink(link), live = liveYt(list);
  if (live.some(p => p.id === id)) throw new Error('That playlist is already on your list.');
  if (live.length >= YT_MAX_PLAYLISTS) throw new Error(`You can allow up to ${YT_MAX_PLAYLISTS} playlists. Remove one first.`);
  const old = list.find(p => p.id === id), added: YtPlaylist = { id, addedAt: now, activeAt: live.length ? now + YT_DELAY_MS : now, name: old?.name ?? null, count: old?.count ?? null, at: now };
  return { list: [...list.filter(p => p.id !== id), added], added };
}
/** Removing (or cancelling one that is still waiting) works any time, Focus Mode included, and takes effect at once. */
export function removeYtPlaylist(list: YtPlaylist[], id: string, now: number): YtPlaylist[] {
  const p = liveYt(list).find(x => x.id === id); if (!p) throw new Error('That playlist is not on your list.');
  return list.map(x => x.id === id ? { ...x, removed: true, at: now } : x);
}
/** Name and video count, read from YouTube when the playlist is opened. */
export function recordYtInfo(list: YtPlaylist[], id: string, name: unknown, count: unknown, now: number): YtPlaylist[] | null {
  const n = typeof name === 'string' ? name.trim().slice(0, 120) || null : null, c = Number.isInteger(count) && (count as number) >= 0 && (count as number) < 100_000 ? count as number : null;
  const p = liveYt(list).find(x => x.id === id); if (!p || ((n === null || n === p.name) && (c === null || c === p.count))) return null;
  return list.map(x => x.id === id ? { ...x, name: n ?? x.name, count: c ?? x.count, at: now } : x);
}
/** Sync: newest change per playlist wins; removals are kept as tombstones (a short list, at most a few dozen entries). */
export function mergeYt(a: YtPlaylist[] | undefined, b: YtPlaylist[] | undefined): YtPlaylist[] {
  const m = new Map<string, YtPlaylist>(); for (const p of [...(a ?? []), ...(b ?? [])]) { const o = m.get(p.id); if (!o || p.at > o.at) m.set(p.id, p); }
  return [...m.values()].sort((x, y) => x.addedAt - y.addedAt).slice(-40);
}

/**
 * What to do with a YouTube address while youtube.com is blocked and not unlocked:
 * 'allow' (an allowed playlist's page, or a link out of YouTube), 'check' (a video inside an allowed playlist: the page must confirm the video
 * is really in it), or 'block'. `null` when the address is not YouTube.
 */
export type YtVerdict = { kind: 'allow' | 'check' | 'block'; list?: string; video?: string } | null;
export function ytVerdict(url: string, active: string[]): YtVerdict {
  let u: URL; try { u = new URL(url); } catch { return null; } if (!isYoutubeHost(u.hostname)) return null;
  const list = u.searchParams.get('list'), ok = !!list && active.includes(list), path = u.pathname.replace(/\/+$/, '') || '/';
  if (path === '/redirect') return { kind: 'allow' }; // a link in a description or comment to another website (that site's own rules apply)
  if (path === '/playlist' && ok) return { kind: 'allow', list: list! };
  if (path === '/watch' && ok) { const v = u.searchParams.get('v'); if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return { kind: 'check', list: list!, video: v }; }
  return { kind: 'block' };
}
/** Declarative rules (higher priority than the site's block) that let an allowed playlist's page and its videos load; the page then confirms the video. */
export function ytAllowRegexes(active: string[]): string[] {
  return active.map(id => `^https?://(?:www\\.|m\\.)?youtube\\.com/(?:playlist|watch)\\?(?:[^#]*&)?list=${id}(?:[&#].*)?$`)
    .concat(active.length ? ['^https?://(?:www\\.|m\\.)?youtube\\.com/redirect\\?.*$'] : []);
}
export const nextYtActivation = (list: YtPlaylist[] | undefined, now: number) => { const t = liveYt(list).map(p => p.activeAt).filter(x => x > now); return t.length ? Math.min(...t) : null; };
export const ytView = (list: YtPlaylist[] | undefined, now: number) => liveYt(list).map(p => ({ id: p.id, name: p.name, count: p.count, activeAt: p.activeAt, pending: p.activeAt > now }));
