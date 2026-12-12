import { describe, it, expect } from 'vitest';
import * as C from '../src';

const t0 = Date.UTC(2026, 11, 12, 15), H = 3600_000;
const JIT = 'PLIhvC56v63IJVXv0GJcl9vO5Z6znCVb1P', P2 = 'PL5Zbq3nKBN9shXyQz0VZB6t6Yjq3FMzcd', P3 = 'PLx7aa0q8hTb0sQ2yJ6K_Ce-Q8D9Gg2Vpq', P4 = 'PLabcdefghij1234567890', P5 = 'PLzzzzzzzzzz9876543210';
function core(focus = { on: false }) { const clock = { t: t0 }, d = C.emptyGateData(); const c = new C.GateCore(d, { now: () => clock.t, commit() {}, focus: () => focus.on }); c.addSite('youtube.com', true); return { c, d, clock, focus }; }

describe('allowed YouTube playlists: links', () => {
  it('reads playlist links in their usual forms and refuses Mixes, YouTube Music and links that are not playlists', () => {
    for (const l of [`https://www.youtube.com/playlist?list=${JIT}`, `youtube.com/watch?v=H8W9oMNSuwo&list=${JIT}&index=3`, `https://m.youtube.com/playlist?list=${JIT}`, `https://youtu.be/H8W9oMNSuwo?list=${JIT}`, JIT]) expect(C.parsePlaylistLink(l)).toBe(JIT);
    expect(() => C.parsePlaylistLink('https://www.youtube.com/watch?v=abc&list=RDabcdefghijkl')).toThrow(/Mixes change all the time/);
    expect(() => C.parsePlaylistLink('https://www.youtube.com/watch?v=H8W9oMNSuwo')).toThrow(/not a playlist/);
    expect(() => C.parsePlaylistLink('https://vimeo.com/showcase?list=PLabcdefghij123')).toThrow(/not a YouTube link/);
    expect(() => C.parsePlaylistLink(`https://music.youtube.com/playlist?list=${JIT}`)).toThrow(/YouTube Music/);
    expect(() => C.parsePlaylistLink('https://www.youtube.com/playlist?list=WL')).toThrow(/incomplete|Watch later/);
    expect(() => C.parsePlaylistLink('')).toThrow(/Paste a YouTube playlist link/); expect(() => C.parsePlaylistLink('not a link at all')).toThrow(/not a link|not a YouTube/);
  });
});

describe('allowed YouTube playlists: when changes take effect', () => {
  it('the first opens at once, later ones after 3 hours, up to 4; cancel and remove work any time, Focus Mode included; no adding during Focus Mode', () => {
    const { c, clock, focus } = core();
    expect(c.ytAdd(`https://www.youtube.com/playlist?list=${JIT}`).activeAt).toBe(t0); expect(c.ytActiveIds()).toEqual([JIT]);
    const p2 = c.ytAdd(P2); expect(p2.activeAt).toBe(t0 + 3 * H); expect(c.ytView().find(p => p.id === P2)).toMatchObject({ pending: true }); expect(c.ytActiveIds()).toEqual([JIT]);
    expect(() => c.ytAdd(JIT)).toThrow(/already on your list/); c.ytAdd(P3); c.ytAdd(P4); expect(() => c.ytAdd(P5)).toThrow(/up to 4/);
    c.ytRemove(P4); expect(c.ytView()).toHaveLength(3); // cancelled before it took effect
    clock.t = t0 + 3 * H; expect(c.ytActiveIds()).toEqual([JIT, P2, P3]);
    focus.on = true; expect(() => c.ytAdd(P5)).toThrow(/during Focus Mode/); c.ytRemove(P2); expect(c.ytActiveIds()).toEqual([JIT, P3]); // removing works during Focus Mode, at once
    focus.on = false; c.ytAdd(P2); expect(c.ytView().find(p => p.id === P2)).toMatchObject({ pending: true, activeAt: clock.t + 3 * H }); // changing one = remove + add, which waits
    c.ytRemove(JIT); c.ytRemove(P3); c.ytRemove(P2); expect(c.ytView()).toEqual([]); expect(c.ytAdd(P5).activeAt).toBe(clock.t); // the list is empty again: the next one opens at once
  });
  it('the name and video count are kept once the playlist is opened', () => {
    const { c } = core(); c.ytAdd(JIT); c.ytInfo(JIT, 'Free CCNA 200-301 Course', 142); expect(c.ytView()[0]).toMatchObject({ name: 'Free CCNA 200-301 Course', count: 142 }); c.ytInfo('PLnotOnTheList123', 'x', 1); expect(c.ytView()).toHaveLength(1);
  });
});

describe('allowed YouTube playlists: what is open and what is blocked', () => {
  const v = (u: string) => C.ytVerdict(u, [JIT])?.kind;
  it('only the playlist page, its videos (checked by the page) and links out of YouTube; everything else is blocked', () => {
    expect(v(`https://www.youtube.com/playlist?list=${JIT}`)).toBe('allow');
    expect(C.ytVerdict(`https://www.youtube.com/watch?v=H8W9oMNSuwo&list=${JIT}&index=2`, [JIT])).toEqual({ kind: 'check', list: JIT, video: 'H8W9oMNSuwo' });
    expect(v('https://www.youtube.com/redirect?q=https%3A%2F%2Fjeremysitlab.com')).toBe('allow');
    for (const u of ['https://www.youtube.com/', 'https://www.youtube.com/results?search_query=ccna', 'https://www.youtube.com/shorts/abcdefghijk', 'https://www.youtube.com/@JeremysITLab', 'https://www.youtube.com/watch?v=H8W9oMNSuwo',
      `https://www.youtube.com/watch?v=H8W9oMNSuwo&list=${P2}`, `https://www.youtube.com/playlist?list=${P2}`, 'https://www.youtube.com/feed/subscriptions', `https://m.youtube.com/watch?v=H8W9oMNSuwo`]) expect(v(u)).toBe('block');
    expect(v('https://example.com/watch?v=x&list=' + JIT)).toBeUndefined();
  });
  it('browser rules: allow rules (above the block) only while YouTube is blocked; none when it is unlocked, and a waiting playlist schedules a resync', () => {
    const { c, d, clock } = core(); c.ytAdd(JIT); c.ytAdd(P2);
    const g = (): any => ({ rules: d.sites, unlocks: d.unlocks, brk: { until: null }, emergency: d.emergency, ytActive: c.ytActiveIds(), ytNextAt: C.nextYtActivation(d.ytPlaylists, clock.t) });
    const plan = C.planSync(g(), clock.t, 'chrome-extension://x'), allow = plan.rules.filter(r => r.action.type === 'allow');
    expect(plan.rules[0].action.type).toBe('redirect'); expect(allow).toHaveLength(2); expect(allow.every(r => r.priority === 2)).toBe(true); expect(plan.nextAt).toBe(t0 + 3 * H);
    const re = new RegExp(allow[0].condition.regexFilter); expect(re.test(`https://www.youtube.com/watch?v=abc&list=${JIT}&index=4`)).toBe(true); expect(re.test(`https://www.youtube.com/playlist?list=${JIT}`)).toBe(true);
    expect(re.test(`https://www.youtube.com/watch?v=abc&list=${JIT}x`)).toBe(false); expect(re.test(`https://www.youtube.com/results?search_query=x&list=${JIT}`)).toBe(false); expect(re.test(`https://evil.com/?u=https://www.youtube.com/watch?v=a&list=${JIT}`)).toBe(false);
    d.unlocks.siteUnlocks['youtube.com'] = clock.t + 10 * 60_000; expect(C.planSync(g(), clock.t, 'chrome-extension://x').rules).toEqual([]);
  });
});

describe('allowed YouTube playlists: sync', () => {
  it('additions and removals from other browsers merge, newest change winning', () => {
    const a = core(), b = core(); a.c.ytAdd(JIT); b.clock.t += 1000; b.c.ytAdd(P2);
    const m = C.mergeYt(a.d.ytPlaylists, b.d.ytPlaylists); expect(m.map(p => p.id)).toEqual([JIT, P2]);
    a.clock.t += 5000; a.d.ytPlaylists = m; a.c.ytRemove(P2); expect(C.liveYt(C.mergeYt(a.d.ytPlaylists, b.d.ytPlaylists)).map(p => p.id)).toEqual([JIT]);
    expect(C.SYNC_KEYS).toContain('ytPlaylists'); const s = C.mergeSync(a.c.toSync(), b.c.toSync(), a.clock.t) as any; expect(C.liveYt(s.ytPlaylists).map((p: any) => p.id)).toEqual([JIT]);
  });
});
