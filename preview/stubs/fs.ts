// In-memory stand-in for node:fs, used only by the browser preview. Uploaded files live here while the page is open.
const files = new Map<string, Uint8Array>();
const enc = new TextEncoder(), dec = new TextDecoder();
export function putFile(p: string, data: Uint8Array) { files.set(p, data); }
export function readFileSync(p: string, encoding?: string): any { const f = files.get(String(p)); if (!f) throw new Error(`File not found: ${p}`); return encoding ? dec.decode(f) : f; }
export function writeFileSync(p: string, d: string | Uint8Array) { files.set(String(p), typeof d === 'string' ? enc.encode(d) : d); }
export function existsSync(p: string) { return files.has(String(p)); }
export function statSync(p: string) { const f = files.get(String(p)); if (!f) throw new Error(`File not found: ${p}`); return { size: f.length, isFile: () => true, isDirectory: () => false }; }
export function mkdirSync() {}
export function rmSync(p: string) { files.delete(String(p)); }
export default { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, rmSync };
