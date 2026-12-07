import { FRESH_MATERIAL_MS, HOUR } from './constants';
import { type Fingerprint, fingerprint } from './similarity';
export type MaterialKind = 'upload' | 'manual' | 'topic';
export interface MaterialState { seen: Record<string, { kind: MaterialKind; addedAt: number; fp: Fingerprint }>; lastFreshAt: number | null }
export const emptyMaterials = (): MaterialState => ({ seen: {}, lastFreshAt: null });
export type RegisterResult =
  | { state: MaterialState; accepted: true }
  | { state: MaterialState; accepted: false; reason: 'duplicate' | 'empty' };
/**
 * Non-mutating: would this material count as new? Only the exact same material (same content hash) is "already added". There is no fuzzy
 * or similar-topic check: material on a related subject counts as new. Repeated questions are limited per question-and-answer instead.
 */
export function checkMaterial(s: MaterialState, m: { hash: string; text: string }): { ok: true; fp: Fingerprint } | { ok: false; reason: 'duplicate' | 'empty' } {
  if (s.seen[m.hash]) return { ok: false, reason: 'duplicate' };
  const fp = fingerprint(m.text); if (!fp.size) return { ok: false, reason: 'empty' };
  return { ok: true, fp };
}
/** `hash` = content hash computed by the app. Material already registered never counts as new again. */
export function registerMaterial(s: MaterialState, m: { hash: string; kind: MaterialKind; addedAt: number; text: string }): RegisterResult {
  const c = checkMaterial(s, m); if (!c.ok) return { state: s, accepted: false, ...c } as RegisterResult; const fp = c.fp;
  return { state: { seen: { ...s.seen, [m.hash]: { kind: m.kind, addedAt: m.addedAt, fp } }, lastFreshAt: Math.max(m.addedAt, s.lastFreshAt ?? 0) }, accepted: true };
}
export type FreshnessStatus = 'fresh' | 'expiring' | 'stale' | 'none';
export const EXPIRING_SOON_MS = 12 * HOUR;
export function freshness(s: MaterialState, now: number): { status: FreshnessStatus; remainingMs: number } {
  if (s.lastFreshAt === null) return { status: 'none', remainingMs: 0 };
  const remaining = Math.min(FRESH_MATERIAL_MS, Math.max(0, s.lastFreshAt + FRESH_MATERIAL_MS - now));
  return { status: remaining === 0 ? 'stale' : remaining <= EXPIRING_SOON_MS ? 'expiring' : 'fresh', remainingMs: remaining };
}
/** "New material" = accepted within the last 2.5 days. */
export const isFreshSource = (s: MaterialState, hash: string, now: number) => { const r = s.seen[hash]; return !!r && now < r.addedAt + FRESH_MATERIAL_MS; };
