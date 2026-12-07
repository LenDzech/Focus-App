// Minimal POSIX path helpers for the browser preview.
export const sep = '/';
export function basename(p: string, ext?: string) { const b = String(p).split(/[\\/]/).pop() ?? ''; return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b; }
export function extname(p: string) { const b = basename(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; }
export function dirname(p: string) { const s = String(p).split('/'); s.pop(); return s.join('/') || '/'; }
export function join(...a: string[]) { return a.filter(Boolean).join('/').replace(/\/+/g, '/'); }
export const resolve = join;
export default { sep, basename, extname, dirname, join, resolve };
