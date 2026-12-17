// Updates from the project's public GitHub Releases. A check asks GitHub for the latest release's version number and file list;
// nothing about the person or their data is sent. A newer version for this kind of install is downloaded in the background, its
// SHA-256 checked against its checksum file in the release, and installed only when the person chooses "Restart and update".
// No check runs during a Focus session. Installs as a .deb can't replace themselves (that needs the system's package manager),
// so those get a download link instead.
import * as fs from 'node:fs'; import * as path from 'node:path'; import * as crypto from 'node:crypto';

export const RELEASES_API = 'https://api.github.com/repos/LenDzech/Focus-App/releases/latest';
export const RELEASES_PAGE = 'https://github.com/LenDzech/Focus-App/releases/latest';
export const CHECK_EVERY_MS = 6 * 3600_000;

export type Kind = 'windows' | 'appimage' | 'deb' | 'dev';
export type Status = 'idle' | 'checking' | 'current' | 'downloading' | 'ready' | 'manual' | 'error';
export interface UpdateView { enabled: boolean; installed: string; kind: Kind; status: Status; latest: string | null; notes: string; progress: number; lastChecked: number | null; error: string; downloadUrl: string | null }
interface Saved { enabled: boolean; lastChecked: number | null }
interface Asset { name: string; browser_download_url: string; size?: number }
export interface Release { tag_name: string; body?: string; html_url?: string; draft?: boolean; prerelease?: boolean; assets: Asset[] }

/** Compares versions like 0.2.0 and 0.2.0-build.7; a version with a suffix is older than the same version without one. */
export function compareVersions(a: string, b: string): number {
  const p = (v: string) => { const [main, pre = ''] = v.replace(/^v/, '').split('-', 2); return { n: main.split('.').map(x => parseInt(x, 10) || 0), pre }; };
  const x = p(a), y = p(b); for (let i = 0; i < 3; i++) { const d = (x.n[i] ?? 0) - (y.n[i] ?? 0); if (d) return Math.sign(d); }
  if (x.pre === y.pre) return 0; if (!x.pre) return 1; if (!y.pre) return -1; return x.pre < y.pre ? -1 : 1;
}
/** The release file for this kind of install, if the release has one. */
export function pickAsset(r: Release, kind: Kind): Asset | null {
  const re = kind === 'windows' ? /^Focus[ .-]Setup[ .-][\d.]+\.exe$/i : kind === 'appimage' ? /\.AppImage$/i : kind === 'deb' ? /\.deb$/i : null;
  return re ? r.assets.find(a => re.test(a.name)) ?? null : null;
}
/** Reads a SHA256SUMS.txt ("<hex>  <file name>" per line). */
export function parseSums(text: string): Map<string, string> {
  const m = new Map<string, string>(); for (const line of text.split(/\r?\n/)) { const x = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i); if (x) m.set(x[2].trim(), x[1].toLowerCase()); } return m;
}
/** The release notes, as plain text for the "What's new" box. */
export function notesOf(r: Release): string { return String(r.body ?? '').replace(/\r/g, '').replace(/^#+\s*/gm, '').replace(/\*\*(.*?)\*\*/g, '$1').trim().slice(0, 4000); }

export class Updater {
  private saved: Saved; private status: Status = 'idle'; private latest: string | null = null; private notes = ''; private progress = 0; private error = ''; private readyFile: string | null = null; private downloadUrl: string | null = null; private busy = false;
  constructor(private o: { api?: string; dir: string; installed: string; kind: Kind; fetch: (url: string) => Promise<Response>; focusActive: () => boolean; changed: () => void; now?: () => number }) {
    try { this.saved = { enabled: true, lastChecked: null, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { this.saved = { enabled: true, lastChecked: null }; }
  }
  private get file() { return path.join(this.o.dir, 'updates.json'); }
  private now() { return (this.o.now ?? Date.now)(); }
  private save() { try { fs.mkdirSync(this.o.dir, { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.saved)); } catch { /* not critical */ } }
  view(): UpdateView { return { enabled: this.saved.enabled, installed: this.o.installed, kind: this.o.kind, status: this.status, latest: this.latest, notes: this.notes, progress: this.progress, lastChecked: this.saved.lastChecked, error: this.error, downloadUrl: this.downloadUrl }; }
  setEnabled(on: boolean) { this.saved.enabled = !!on; this.save(); this.o.changed(); }
  /** Called every few seconds: checks when one is due, never during a Focus session. */
  tick() { if (!this.saved.enabled || this.busy || this.o.focusActive() || this.status === 'ready' || this.o.kind === 'dev') return; const last = this.saved.lastChecked ?? 0; if (this.now() - last >= CHECK_EVERY_MS) void this.check(); }
  async check(): Promise<UpdateView> {
    if (this.busy) return this.view(); if (this.o.focusActive()) { this.error = 'Updates are not checked during a Focus session.'; this.o.changed(); return this.view(); }
    this.busy = true; this.status = 'checking'; this.error = ''; this.o.changed();
    try {
      const res = await this.o.fetch(this.o.api ?? RELEASES_API); if (!res.ok) throw new Error(res.status === 404 ? 'No public release found yet.' : `GitHub answered ${res.status}.`);
      const r = await res.json() as Release; this.saved.lastChecked = this.now(); this.save(); const v = r.tag_name.replace(/^v/, '');
      if (compareVersions(v, this.o.installed) <= 0) { this.status = 'current'; this.latest = v; this.notes = ''; return this.view(); }
      this.latest = v; this.notes = notesOf(r); const asset = pickAsset(r, this.o.kind); this.downloadUrl = asset?.browser_download_url ?? r.html_url ?? RELEASES_PAGE;
      if (this.o.kind === 'deb' || this.o.kind === 'dev' || !asset) { this.status = 'manual'; return this.view(); }
      await this.download(r, asset, v); return this.view();
    } catch (e: any) { this.status = 'error'; this.error = e?.message || 'The check failed.'; return this.view(); }
    finally { this.busy = false; this.o.changed(); }
  }
  private async download(r: Release, asset: Asset, v: string) {
    // Each download has its own "<name>.sha256" next to it (or one SHA256SUMS.txt for all); without a checksum nothing is installed.
    const own = r.assets.find(a => a.name === asset.name + '.sha256'), all = r.assets.find(a => a.name === 'SHA256SUMS.txt'), sumsAsset = own ?? all; if (!sumsAsset) throw new Error('The release has no checksum for this download, so it was not downloaded.');
    const text = await (await this.o.fetch(sumsAsset.browser_download_url)).text(), want = own ? (text.match(/[a-f0-9]{64}/i)?.[0] ?? '').toLowerCase() : parseSums(text).get(asset.name); if (!want) throw new Error('The release checksum file does not list this download.');
    const dir = path.join(this.o.dir, 'updates'); fs.mkdirSync(dir, { recursive: true }); for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f), { force: true });
    const dest = path.join(dir, asset.name), part = dest + '.part'; this.status = 'downloading'; this.progress = 0; this.o.changed();
    const res = await this.o.fetch(asset.browser_download_url); if (!res.ok || !res.body) throw new Error(`The download failed (${res.status}).`);
    const total = Number(res.headers.get('content-length')) || asset.size || 0, hash = crypto.createHash('sha256'), out = fs.createWriteStream(part); let got = 0, lastPing = 0;
    const reader = (res.body as any).getReader(); for (;;) { const { done, value } = await reader.read(); if (done) break; hash.update(value); got += value.length; if (!out.write(value)) await new Promise<void>(r2 => out.once('drain', () => r2()));
      if (total) { this.progress = Math.min(99, Math.round(got / total * 100)); if (this.progress - lastPing >= 5) { lastPing = this.progress; this.o.changed(); } } }
    await new Promise<void>((ok, bad) => out.end((e?: Error | null) => e ? bad(e) : ok()));
    if (hash.digest('hex') !== want) { fs.rmSync(part, { force: true }); throw new Error('The download did not match its checksum, so it was discarded.'); }
    fs.renameSync(part, dest); if (this.o.kind === 'appimage') fs.chmodSync(dest, 0o755); this.readyFile = dest; this.progress = 100; this.status = 'ready'; this.latest = v;
  }
  /** The downloaded installer or AppImage, once verified. */
  ready(): string | null { return this.status === 'ready' ? this.readyFile : null; }
}
