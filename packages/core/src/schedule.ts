export interface Schedule { id: string; days: number[]; start: string; durationMs: number; enabled: boolean }
export const SCHEDULE_GRACE_MIN = 5;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Local calendar parts for a timestamp in the given (or the device's) time zone. */
export function localParts(ts: number, tz?: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { dateKey: `${p.year}-${p.month}-${p.day}`, weekday: WD.indexOf(p.weekday), minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** A schedule is due from its start time until 5 minutes later, once per day. A computer that was off at the time does not start it later. */
export function dueSchedules(list: Schedule[], fired: Record<string, string>, now: number, tz?: string): Schedule[] {
  const { dateKey, weekday, minutes } = localParts(now, tz);
  return list.filter(s => s.enabled && s.days.includes(weekday) && fired[s.id] !== dateKey && minutes >= toMinutes(s.start) && minutes < toMinutes(s.start) + SCHEDULE_GRACE_MIN);
}
export function validateSchedule(x: any): Schedule {
  const days = Array.isArray(x?.days) ? [...new Set<number>(x.days.map(Number))].filter(d => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [];
  if (!days.length) throw new Error('Choose at least one day');
  if (typeof x.start !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.start)) throw new Error('Start time must look like 09:30');
  const ms = Number(x.durationMs); if (!(ms >= 25 * 60_000 && ms <= 180 * 60_000)) throw new Error('Duration must be 25-180 minutes');
  return { id: String(x.id ?? ''), days, start: x.start, durationMs: ms, enabled: x.enabled !== false };
}
/** The next time a schedule starts, from now on (today later, or a following day within a week): its start and length, or null. */
export function nextSchedule(list: Schedule[], now: number, tz?: string): { dayOffset: number; start: string; durationMs: number } | null {
  const { weekday, minutes } = localParts(now, tz); let best: { dayOffset: number; start: string; durationMs: number } | null = null;
  for (const s of list) { if (!s.enabled) continue;
    for (let off = 0; off < 8; off++) { const wd = (weekday + off) % 7; if (!s.days.includes(wd) || (off === 0 && toMinutes(s.start) <= minutes)) continue;
      if (!best || off < best.dayOffset || (off === best.dayOffset && s.start < best.start)) best = { dayOffset: off, start: s.start, durationMs: s.durationMs }; break; } }
  return best;
}
