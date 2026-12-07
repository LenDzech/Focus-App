import { describe, it, expect } from 'vitest';
import * as C from '@focus/core';
import { buildRulebook, blockedSite, blockedApp, hostOfBar, appKey, appUrl } from '../src/blockRules';
import { buildPlan, defaultNotifyPrefs } from '../src/notifyPlan';

const t0 = Date.UTC(2026, 11, 8, 14);
const data = () => { const d = C.emptyGateData(); d.sites = [{ domain: 'instagram.com', includeSubdomains: true }, { domain: 'reddit.com', includeSubdomains: false }]; return d; };
const ig = [{ pkg: 'com.instagram.android', label: 'Instagram' }];

describe('reading the address bar', () => {
  it('finds the host in what Chrome and Brave show, and ignores searches', () => {
    expect(hostOfBar('instagram.com/p/abc')).toBe('instagram.com'); expect(hostOfBar('https://M.Reddit.com:443/r/x?y#z')).toBe('m.reddit.com');
    expect(hostOfBar('user@www.example.org/')).toBe('www.example.org'); expect(hostOfBar('how to focus better')).toBeNull(); expect(hostOfBar('')).toBeNull(); expect(hostOfBar('localhost')).toBeNull();
  });
});

describe('the rulebook', () => {
  it('blocks listed sites (subdomains only where chosen) and listed apps; nothing else', () => {
    const rb = buildRulebook(data(), ig, null, t0);
    expect(blockedSite(rb, 'www.instagram.com', t0)).toBe('instagram.com'); expect(blockedSite(rb, 'reddit.com', t0)).toBe('reddit.com');
    expect(blockedSite(rb, 'old.reddit.com', t0)).toBeNull(); expect(blockedSite(rb, 'example.com', t0)).toBeNull();
    expect(blockedApp(rb, 'com.instagram.android', t0)).toBe(true); expect(blockedApp(rb, 'com.whatsapp', t0)).toBe(false);
  });
  it('a site or app unlock opens just that one until it ends, and blocking returns by itself', () => {
    const d = data(); d.unlocks.siteUnlocks = { 'instagram.com': t0 + 20 * C.MIN, [appKey('com.instagram.android')]: t0 + 10 * C.MIN };
    const rb = buildRulebook(d, ig, null, t0);
    expect(blockedSite(rb, 'instagram.com', t0 + 5 * C.MIN)).toBeNull(); expect(blockedSite(rb, 'reddit.com', t0 + 5 * C.MIN)).toBe('reddit.com');
    expect(blockedSite(rb, 'instagram.com', t0 + 20 * C.MIN)).toBe('instagram.com'); // ends exactly on time, with the app closed
    expect(blockedApp(rb, 'com.instagram.android', t0 + 9 * C.MIN)).toBe(false); expect(blockedApp(rb, 'com.instagram.android', t0 + 10 * C.MIN)).toBe(true);
  });
  it('everything opens during a break, an all-sites unlock or the emergency bypass; a paused break keeps things blocked', () => {
    for (const set of [(d: C.GateData) => { d.activeBreak = C.startBreak(t0, 5 * C.MIN); }, (d: C.GateData) => { d.unlocks.allUnlockUntil = t0 + 5 * C.MIN; }, (d: C.GateData) => { d.emergency.activeUntil = t0 + 5 * C.MIN; }]) {
      const d = data(); set(d); const rb = buildRulebook(d, ig, null, t0);
      expect(blockedSite(rb, 'reddit.com', t0 + C.MIN)).toBeNull(); expect(blockedApp(rb, 'com.instagram.android', t0 + C.MIN)).toBe(false);
      expect(blockedSite(rb, 'reddit.com', t0 + 6 * C.MIN)).toBe('reddit.com');
    }
    const d = data(); d.activeBreak = { until: null, auto: true, pausedMs: 3 * C.MIN }; expect(blockedApp(buildRulebook(d, ig, null, t0), 'com.instagram.android', t0)).toBe(true);
  });
  it('Auto-Pomodoro breaks planned ahead open things on time with the app closed, and close them again after', () => {
    const d = data(); d.focusSettings = { ...d.focusSettings, autoPomodoro: true }; new C.FocusCore(d, { now: () => t0, commit() {} }).startFocus();
    const plan = buildPlan(d, t0, defaultNotifyPrefs()), rb = buildRulebook(d, ig, plan, t0);
    expect(blockedApp(rb, 'com.instagram.android', t0 + 10 * C.MIN)).toBe(true); // focusing
    expect(blockedApp(rb, 'com.instagram.android', t0 + 27 * C.MIN)).toBe(false); // the 5-minute break from 25 min
    expect(blockedApp(rb, 'com.instagram.android', t0 + 31 * C.MIN)).toBe(true); // the next session
  });
  it('agrees with the core\'s own isBlocked in hundreds of random states', () => {
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = () => (rnd() < 0.5 ? null : t0 + Math.round((rnd() - 0.3) * 60) * C.MIN);
    for (let i = 0; i < 400; i++) {
      const d = data(); const su = pick(); if (su) d.unlocks.siteUnlocks['instagram.com'] = su; d.unlocks.allUnlockUntil = pick(); d.emergency.activeUntil = pick();
      const b = pick(); if (b && b > t0) d.activeBreak = { until: b, startedAt: t0 - C.MIN };
      const now = t0 + Math.round(rnd() * 40) * C.MIN, rb = buildRulebook(d, [], null, t0);
      const g: C.GateState = { rules: d.sites, unlocks: d.unlocks, brk: d.activeBreak, emergency: d.emergency };
      for (const host of ['instagram.com', 'a.instagram.com', 'reddit.com', 'x.com']) expect(blockedSite(rb, host, now) !== null, `${i} ${host}`).toBe(C.findRule(host, d.sites) ? C.isBlocked(host, g, now) : false);
    }
  });
  it('apps continue through their own address', () => { expect(appUrl('com.instagram.android')).toBe('https://app.focus.invalid/com.instagram.android'); });
});
