import type { GateData, QuizEvent } from './gateCore';
import { type SessionRecord, activeDays, addDays, dayKey, qualifiesForStreak, streaks } from './history';
import { STREAK_STEPS, achievementInfo, earnedIds } from './achievements';
import { skillInsights } from './practiceBook';
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], pad = (n: number) => String(n).padStart(2, '0');
const monthLabel = (y: number, m: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 1)));
const weekday = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

/**
 * Everything on the Insights screen, derived only from recorded events. A day or month with no records is reported as having none
 * ("no data"), never as zero progress or an estimate. These counts show activity on this device set, not learning or productivity.
 */
export function buildInsights(d: Pick<GateData, 'sessions' | 'interceptions' | 'quizHistory' | 'emergency' | 'achievements'> & Partial<Pick<GateData, 'challengeHistory' | 'practiceSessions' | 'practiceBook'>>, now: number, opts: { year?: number; month?: number } = {}, tz?: string) {
  const today = dayKey(now, tz), [ty, tm] = today.split('-').map(Number), year = opts.year ?? ty, month = opts.month ?? tm, ym = `${year}-${pad(month)}`;
  const inMonth = (t: number) => dayKey(t, tz).startsWith(ym + '-'), sessions = d.sessions, mine = sessions.filter(s => inMonth(s.endedAt));
  const days = activeDays(sessions, tz), st = streaks(days, today), n = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const byDay = new Map<string, SessionRecord[]>(); for (const s of mine) { const k = dayKey(s.endedAt, tz); byDay.set(k, [...(byDay.get(k) ?? []), s]); }
  const cells = Array.from({ length: n }, (_, i) => { const key = `${ym}-${pad(i + 1)}`, list = byDay.get(key) ?? [], done = list.filter(s => s.outcome === 'completed');
    return { day: i + 1, key, hasRecords: list.length > 0, active: days.has(key), completed: done.length, other: list.length - done.length, minutes: Math.round(done.reduce((a, s) => a + s.actualMs, 0) / 60000), future: key > today }; });
  const dayDetails: Record<string, { startedAt: number; endedAt: number; plannedMin: number; actualMin: number; outcome: string }[]> = {};
  for (const [k, list] of byDay) dayDetails[k] = list.map(s => ({ startedAt: s.startedAt, endedAt: s.endedAt, plannedMin: Math.round(s.plannedMs / 60000), actualMin: Math.round(s.actualMs / 60000), outcome: s.outcome }));
  const done = mine.filter(s => s.outcome === 'completed');
  const rolling = Array.from({ length: 7 }, (_, i) => { const key = addDays(today, i - 6), list = sessions.filter(s => dayKey(s.endedAt, tz) === key), c = list.filter(s => s.outcome === 'completed');
    return { key, label: WD[weekday(key)], hasRecords: list.length > 0, completed: c.length, other: list.length - c.length, minutes: Math.round(c.reduce((a, s) => a + s.actualMs, 0) / 60000) }; });
  const qEvents = d.quizHistory.filter((e: QuizEvent) => inMonth(e.at)), verdicts: Record<string, number> = {}; for (const e of qEvents) verdicts[e.verdict] = (verdicts[e.verdict] ?? 0) + 1;
  const siteRows = new Map<string, { site: string; visits: number; unlocks: number }>(), row = (site: string) => { if (!siteRows.has(site)) siteRows.set(site, { site, visits: 0, unlocks: 0 }); return siteRows.get(site)!; };
  for (const i of d.interceptions) if (inMonth(i.at)) row(i.site).visits++;
  for (const e of qEvents) if (e.unlock === 'site') row(e.site).unlocks++;
  const allUnlocks = qEvents.filter(e => e.unlock === 'all').length, unknownUnlocks = qEvents.filter(e => e.unlock === undefined && (e.verdict === 'pass' || e.verdict === 'perfect')).length;
  const earned = new Set(earnedIds(sessions, today, tz)), milestones = [...STREAK_STEPS.map(x => `streak-${x}`), ...[...new Set([...earned, ...Object.keys(d.achievements)].filter(i => i.startsWith('full-month-')))].sort()]
    .map(id => ({ id, ...achievementInfo(id), earned: !!d.achievements[id] || earned.has(id), at: d.achievements[id]?.at ?? null, progress: id.startsWith('streak-') ? { have: Math.min(st.current, Number(id.slice(7))), need: Number(id.slice(7)) } : null }));
  const thisMonth = `${ty}-${pad(tm)}`, nextOk = ym < thisMonth;
  return {
    today, selected: { year, month, label: monthLabel(year, month), canNext: nextOk, isCurrent: ym === thisMonth },
    streak: { current: st.current, longest: st.longest, hasData: sessions.some(qualifiesForStreak) },
    month: { hasData: mine.length > 0, completed: done.length, totalMin: Math.round(done.reduce((a, s) => a + s.actualMs, 0) / 60000), activeDays: cells.filter(c => c.active).length, daysInMonth: n, firstWeekday: weekday(`${ym}-01`), cells },
    dayDetails, rolling, rollingHasData: rolling.some(r => r.hasRecords),
    quiz: { total: qEvents.length, verdicts, hasData: qEvents.length > 0 },
    challenges: (() => { const ev = (d.challengeHistory ?? []).filter(e => inMonth(e.at)); return { total: ev.length, auto: ev.reduce((a, e) => a + e.auto, 0), unverified: ev.reduce((a, e) => a + e.unverified, 0), hasData: ev.length > 0 }; })(),
    practice: (() => { const ps = (d.practiceSessions ?? []).filter(p => inMonth(p.endedAt)); const checked = (d.practiceBook?.done ?? []).filter(x => inMonth(x.at)).length; return { sessions: ps.length, completed: ps.filter(p => p.completed).length, totalMin: Math.round(ps.reduce((a, p) => a + p.activeMs, 0) / 60000), checked, hasData: ps.length > 0 || checked > 0 }; })(),
    practiceSkills: skillInsights(d.practiceBook, d.practiceSessions ?? [], now, tz),
    sites: { rows: [...siteRows.values()].sort((a, b) => b.visits - a.visits || a.site.localeCompare(b.site)), allUnlocks, unknownUnlocks, emergencyUses: d.emergency.log.filter(l => inMonth(l.at)).length, hasData: siteRows.size > 0 || allUnlocks > 0 || d.emergency.log.some(l => inMonth(l.at)) },
    milestones,
  };
}
export type Insights = ReturnType<typeof buildInsights>;
