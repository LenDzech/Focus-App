/** A labelled piece of study material, so questions can cite where they came from (page, heading or line range). */
export interface Chunk { label: string; text: string }
export type SourceKind = 'markdown' | 'text' | 'code' | 'pdf' | 'docx' | 'image' | 'topic';
export const CHUNK_CHARS = 3500, MAX_MATERIAL_CHARS = 500_000;
const clean = (t: string) => t.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n');
export function splitLong(label: string, text: string, max = CHUNK_CHARS): Chunk[] {
  text = clean(text).trim(); if (!text) return []; if (text.length <= max) return [{ label, text }];
  const out: string[] = []; let cur = '';
  for (const p of text.split(/\n{2,}/)) {
    if (cur && (cur + '\n\n' + p).length > max) { out.push(cur); cur = ''; }
    if (p.length > max) { for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max)); continue; }
    cur = cur ? cur + '\n\n' + p : p;
  }
  if (cur) out.push(cur); return out.map((t, i) => ({ label: out.length > 1 ? `${label} (part ${i + 1})` : label, text: t }));
}
export function chunkMarkdown(text: string): Chunk[] {
  const stack: { level: number; title: string }[] = [], secs: { path: string; lines: string[] }[] = [{ path: 'start', lines: [] }]; let fence = false;
  for (const line of clean(text).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence; const m = !fence && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (m) { while (stack.length && stack[stack.length - 1].level >= m[1].length) stack.pop(); stack.push({ level: m[1].length, title: m[2] }); secs.push({ path: stack.map(s => s.title).join(' > '), lines: [] }); } else secs[secs.length - 1].lines.push(line);
  }
  return secs.flatMap(s => splitLong(s.path === 'start' ? 'beginning' : `§ ${s.path}`, s.lines.join('\n')));
}
export function chunkPlain(text: string): Chunk[] {
  const out: Chunk[] = []; let cur = '', n = 0;
  for (const p of clean(text).split(/\n{2,}/).map(x => x.trim()).filter(Boolean)) { if (cur && (cur + '\n\n' + p).length > CHUNK_CHARS) { out.push({ label: `section ${++n}`, text: cur }); cur = ''; } cur = cur ? cur + '\n\n' + p : p; }
  if (cur) out.push({ label: `section ${++n}`, text: cur }); return out.flatMap(c => c.text.length > CHUNK_CHARS ? splitLong(c.label, c.text) : [c]);
}
export function chunkCode(text: string): Chunk[] {
  const lines = clean(text).split('\n'), out: Chunk[] = []; let start = 0;
  while (start < lines.length) { let end = Math.min(lines.length, start + 60); if (end < lines.length) for (let i = end; i > start + 30; i--) if (lines[i - 1].trim() === '') { end = i; break; }
    const body = lines.slice(start, end).join('\n').trim(); if (body) out.push({ label: `lines ${start + 1}-${end}`, text: body.slice(0, CHUNK_CHARS * 2) }); start = end; }
  return out;
}
export const chunkPages = (pages: { page: number; text: string }[]): Chunk[] => pages.flatMap(p => splitLong(`p.${p.page}`, p.text));
const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&amp;/g, '&');
const htmlText = (h: string) => decode(h.replace(/<\/(p|li|tr|div|h[1-6])>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
/** Word documents arrive as simple HTML (headings, paragraphs, lists, tables); sections follow the heading outline. */
export function chunkHtml(html: string): Chunk[] {
  const stack: { level: number; title: string }[] = [], secs: { path: string; text: string }[] = []; let last = 0, path = 'beginning';
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(html))) { secs.push({ path, text: htmlText(html.slice(last, m.index)) }); last = re.lastIndex; const level = Number(m[1]), title = htmlText(m[2]).trim();
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop(); stack.push({ level, title }); path = `§ ${stack.map(s => s.title).join(' > ')}`; }
  secs.push({ path, text: htmlText(html.slice(last)) }); return secs.flatMap(s => splitLong(s.path, s.text));
}
/** Caps very large material so one upload cannot exhaust memory or an AI budget. */
export function capChunks(chunks: Chunk[]): { chunks: Chunk[]; truncated: boolean } {
  let n = 0; const out: Chunk[] = []; for (const c of chunks) { if (n + c.text.length > MAX_MATERIAL_CHARS) return { chunks: out, truncated: true }; out.push(c); n += c.text.length; } return { chunks: out, truncated: false };
}
export const materialText = (chunks: Chunk[]) => chunks.map(c => c.text).join('\n\n');
