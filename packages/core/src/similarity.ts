/** Bottom-k sketch of word-bigram hashes; lets us estimate how much of new material already exists in old material. */
export interface Fingerprint { sketch: number[]; size: number }
const K = 256;
const fnv = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };
export const words = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w));
export function fingerprint(text: string): Fingerprint {
  const w = words(text); if (!w.length) return { sketch: [], size: 0 };
  const n = Math.min(2, w.length), set = new Set<number>();
  for (let i = 0; i <= w.length - n; i++) set.add(fnv(w.slice(i, i + n).join(' ')));
  const all = [...set].sort((a, b) => a - b);
  return { sketch: all.slice(0, K), size: all.length };
}
/** Estimated fraction (0-1) of `a`'s content that also appears in `b`. */
export function containment(a: Fingerprint, b: Fingerprint): number {
  if (!a.size || !b.size) return 0;
  const A = new Set(a.sketch), B = new Set(b.sketch);
  const union = [...new Set([...a.sketch, ...b.sketch])].sort((x, y) => x - y).slice(0, K);
  let both = 0; for (const u of union) if (A.has(u) && B.has(u)) both++;
  const j = both / union.length;
  return Math.min(1, (j * (a.size + b.size)) / (1 + j) / a.size);
}
