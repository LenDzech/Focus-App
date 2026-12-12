/**
 * Small helper on youtube.com, active only while YouTube is blocked and you have allowed playlists:
 * - hides recommendations (sidebar, suggestions below the video, end screens, pop-up cards); comments and ads are left alone;
 * - tells the extension whether the video playing is really in the allowed playlist (YouTube's own playlist list marks it), plus the
 *   playlist's name and video count;
 * - stops autoplay from moving on when the playlist ends.
 * It reads only these few things on the page and sends nothing anywhere but to the extension.
 */
(() => {
  const w = window as any, c = (globalThis as any).chrome; if (w.__focusYt || !c?.runtime?.id) return; w.__focusYt = true;
  const send = (m: object): Promise<any> => c.runtime.sendMessage({ type: 'yt', ...m }).catch(() => null);
  const CSS = `
ytd-watch-next-secondary-results-renderer, #secondary #related, ytd-watch-flexy #related, ytd-rich-grid-renderer[is-watch-next], ytm-item-section-renderer[section-identifier="related-items"],
.ytp-endscreen-content, .ytp-ce-element, .ytp-cards-teaser, .ytp-cards-button, .ytp-suggestion-set, .ytp-videowall-still, .ytp-autonav-endscreen, .ytp-autonav-endscreen-upnext-container,
.ytp-pause-overlay, .ytp-related-on-error-overlay, .ytp-fullscreen-grid, .ytp-modern-videowall-still, ytd-compact-autoplay-renderer { display: none !important; }`;
  let on = false, lists: string[] = [], style: HTMLStyleElement | null = null, seq = 0, lastUrl = '';
  function css() {
    if (on && !style) { style = document.createElement('style'); style.id = 'focus-yt-hide'; style.textContent = CSS; (document.head ?? document.documentElement).append(style); }
    else if (!on && style) { style.remove(); style = null; }
  }
  const allowed = () => { if (!on) return null; const u = new URL(location.href), l = u.searchParams.get('list'); return l && lists.includes(l) ? { u, list: l } : null; };
  const text = (sel: string) => (document.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const countIn = (t: string) => { const m = /(\d[\d,.\s]*)\s*videos?\b/i.exec(t); return m ? parseInt(m[1].replace(/[^\d]/g, ''), 10) : null; };
  const vOf = (href: string | null) => { try { return href ? new URL(href, location.href).searchParams.get('v') : null; } catch { return null; } };
  /** YouTube's playlist list beside the video: the selected entry is the video playing. Window of entries around it, so long playlists work. */
  function panel(list: string) {
    const p = document.querySelector('ytd-playlist-panel-renderer#playlist, ytd-playlist-panel-renderer, ytm-playlist-panel-renderer, ytm-engagement-panel-section-list-renderer ytm-playlist');
    if (!p) return null; const items = Array.from(p.querySelectorAll('ytd-playlist-panel-video-renderer, ytm-playlist-panel-video-renderer'));
    const ofList = items.filter(i => { const a = i.querySelector('a[href*="list="]') as HTMLAnchorElement | null; try { return !!a && new URL(a.href).searchParams.get('list') === list; } catch { return false; } });
    const sel = items.find(i => i.hasAttribute('selected') || i.getAttribute('aria-selected') === 'true'), a = sel?.querySelector('a[href*="v="]') as HTMLAnchorElement | null;
    const idx = text('ytd-playlist-panel-renderer .index-message, ytd-playlist-panel-renderer #publisher-container span, ytm-playlist-panel-renderer .playlist-index'), m = /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/.exec(idx);
    const name = text('ytd-playlist-panel-renderer #header-description h3 a, ytd-playlist-panel-renderer .title, ytm-playlist-panel-renderer .playlist-title') || null;
    return { loaded: ofList.length > 0, selected: vOf(a?.getAttribute('href') ?? null), index: m ? parseInt(m[1].replace(/,/g, ''), 10) : null, count: m ? parseInt(m[2].replace(/,/g, ''), 10) : null, name };
  }
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  async function check() {
    const me = ++seq, a = allowed(); if (!a) return; const path = a.u.pathname.replace(/\/+$/, '');
    if (path === '/playlist') {
      for (let i = 0; i < 40 && me === seq; i++) { const head = text('ytd-playlist-header-renderer, yt-page-header-renderer, ytd-browse[page-subtype="playlist"] #header, ytm-playlist-header-renderer'), n = countIn(head);
        const name = (text('yt-page-header-renderer h1, ytd-playlist-header-renderer #title, ytd-playlist-header-renderer .title, ytm-playlist-header-renderer .playlist-title') || document.title.replace(/\s*-\s*YouTube\s*$/, '')).trim() || null;
        if (n !== null && name) { send({ op: 'playlist', list: a.list, name, count: n }); return; } await sleep(500); }
      return;
    }
    if (path !== '/watch') return; const v = a.u.searchParams.get('v'); if (!v) return; let seenLoaded = 0;
    for (let i = 0; i < 60 && me === seq; i++) { // up to 15 s for YouTube to show its playlist list
      const p = panel(a.list);
      if (p?.loaded) {
        if (p.selected === v) { send({ op: 'watch', list: a.list, video: v, inList: true, name: p.name, count: p.count ?? undefined, url: location.href }); watchEnd(a.list, p); return; }
        if (++seenLoaded >= 16) { send({ op: 'watch', list: a.list, video: v, inList: false, url: location.href }); return; } // the list is there but this video is not the one selected in it
      }
      await sleep(250);
    }
    if (me === seq) send({ op: 'watch', list: a.list, video: v, inList: false, url: location.href });
  }
  /** At the last video of the playlist, YouTube's autoplay would move on to a recommendation: cancel it (the extension blocks it anyway). */
  function watchEnd(list: string, p: { index: number | null; count: number | null }) {
    const video = document.querySelector('video'); if (!video || (video as any).__focusEnd) return; (video as any).__focusEnd = true;
    video.addEventListener('ended', () => { const q = panel(list); if (q && q.index !== null && q.count !== null && q.index >= q.count) {
      (document.querySelector('.ytp-autonav-endscreen-upnext-cancel-button') as HTMLElement | null)?.click(); video.pause(); } });
    void p;
  }
  async function refresh() { const r = await send({ op: 'state' }); on = !!r?.on; lists = Array.isArray(r?.lists) ? r.lists : []; css(); lastUrl = ''; moved(); }
  function moved() { if (location.href === lastUrl) return; lastUrl = location.href; void check(); }
  document.addEventListener('yt-navigate-finish', moved); window.addEventListener('popstate', moved); setInterval(moved, 1000);
  let t: ReturnType<typeof setTimeout> | undefined; c.storage?.onChanged?.addListener((ch: any, area: string) => { if (area === 'local' && ch.gateData) { clearTimeout(t); t = setTimeout(refresh, 400); } });
  setInterval(refresh, 60_000); // a playlist waiting its 3 hours, or an unlock ending, changes this without a page load
  void refresh();
})();
