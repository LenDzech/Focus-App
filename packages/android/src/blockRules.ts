/**
 * Blocking on the phone. The accessibility service (FocusBlockService.java) must decide on its own, with the app closed, whether the site
 * in a browser's address bar or the app being opened is blocked. The app hands it this rulebook: the sites and apps, until when each is
 * open (its own unlock), and the stretches of time when everything is open (a break, including the Auto-Pomodoro breaks planned ahead,
 * an all-sites unlock, the emergency bypass). These are exactly the conditions of @focus/core's isBlocked(); blockedAt() below is the
 * same check the Java side makes, kept here so it is tested.
 */
import * as C from '@focus/core';
import type { NotifyPlan } from './notifyPlan';

export interface PhoneApp { pkg: string; label: string }
export const appKey = (pkg: string) => `app:${pkg}`;
/** The address the gate's "Continue" uses for an app: opening it launches the app instead of a web page. */
export const APP_URL_HOST = 'app.focus.invalid';
export const appUrl = (pkg: string) => `https://${APP_URL_HOST}/${pkg}`;
export const validPkg = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(s) && s.length <= 200;
/** The browsers whose address bar the service reads (Chrome and Brave, in their release and test channels). */
export const BROWSERS = ['com.android.chrome', 'com.chrome.beta', 'com.chrome.dev', 'com.chrome.canary', 'com.brave.browser', 'com.brave.browser_beta', 'com.brave.browser_nightly'];
/** Social media apps that are suggested first when adding apps, when installed. */
export const SUGGESTED = ['com.instagram.android', 'com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.facebook.katana', 'com.twitter.android', 'com.snapchat.android', 'com.reddit.frontpage', 'com.google.android.youtube', 'com.instagram.barcelona', 'com.pinterest', 'com.facebook.orca', 'com.discord', 'com.linkedin.android', 'tv.twitch.android.app', 'com.bereal.ft'];

export interface Rulebook { made: number; sites: { domain: string; sub: boolean; openUntil: number }[]; apps: { pkg: string; label: string; openUntil: number }[]; open: [number, number][]; browsers: string[] }

export function buildRulebook(d: C.GateData, apps: PhoneApp[], plan: NotifyPlan | null | undefined, now: number): Rulebook {
  const open: [number, number][] = [];
  const add = (from: number, to: number | null | undefined) => { if (to && to > now && to > from) open.push([Math.max(from, now), to]); };
  add(now, d.emergency.activeUntil); add(now, d.unlocks.allUnlockUntil);
  if (d.activeBreak.until !== null) add(now, d.activeBreak.until); // a running break (a paused one keeps things blocked)
  for (const p of plan?.phases ?? []) if (p.kind === 'break') add(p.start, p.end); // Auto-Pomodoro breaks planned ahead
  open.sort((a, b) => a[0] - b[0]);
  const until = (key: string) => { const t = d.unlocks.siteUnlocks[key] ?? 0; return t > now ? t : 0; };
  return { made: now, sites: d.sites.map(r => ({ domain: r.domain.toLowerCase(), sub: r.includeSubdomains, openUntil: until(r.domain) })),
    apps: apps.filter(a => validPkg(a.pkg)).map(a => ({ pkg: a.pkg, label: a.label, openUntil: until(appKey(a.pkg)) })), open, browsers: BROWSERS };
}

/** The host in a browser's address bar ("instagram.com/p/x", "https://m.example.org:8080/a"), or null if it is not an address. */
export function hostOfBar(text: string | null | undefined): string | null {
  if (!text) return null; let t = text.trim().toLowerCase(); if (!t || /\s/.test(t)) return null; // a search, not an address
  t = t.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); const h = t.split(/[/?#]/)[0].replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) ? h : null;
}
const inOpen = (rb: Rulebook, t: number) => rb.open.some(([a, b]) => a <= t && t < b);
/** The listed domain blocking `host` at time t, or null. (FocusBlockService.java makes the same check.) */
export function blockedSite(rb: Rulebook, host: string, t: number): string | null {
  const h = host.toLowerCase(); const r = rb.sites.find(s => h === s.domain || (s.sub && h.endsWith('.' + s.domain)));
  return r && !(r.openUntil > t) && !inOpen(rb, t) ? r.domain : null;
}
export function blockedApp(rb: Rulebook, pkg: string, t: number): boolean { const a = rb.apps.find(x => x.pkg === pkg); return !!a && !(a.openUntil > t) && !inOpen(rb, t); }
