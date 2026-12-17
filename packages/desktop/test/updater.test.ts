import { describe, it, expect } from 'vitest'; import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import * as crypto from 'node:crypto';
import { compareVersions, pickAsset, parseSums, Updater, type Release } from '../src/updater';

const rel = (v: string, files: Record<string, string>, extra: Partial<Release> = {}): Release => ({ tag_name: 'v' + v, body: '## ' + v + '\n- **New** thing', assets: Object.keys(files).map(name => ({ name, browser_download_url: 'https://x/' + name })), ...extra });
const feed = (r: Release, files: Record<string, string>) => async (url: string) => { if (url.includes('api.github.com')) return new Response(JSON.stringify(r)); const n = url.split('/').pop()!; return n in files ? new Response(files[n]) : new Response('no', { status: 404 }); };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
const sha = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

describe('updates', () => {
  it('compares versions, with a suffixed build older than the release', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1); expect(compareVersions('v0.10.0', '0.9.0')).toBe(1); expect(compareVersions('0.2.0', '0.2.0')).toBe(0);
    expect(compareVersions('0.2.0-build.7', '0.2.0')).toBe(-1); expect(compareVersions('0.2.0', '0.2.0-build.7')).toBe(1);
  });
  it('picks the file for each kind of install and reads checksum files', () => {
    const r = rel('0.2.0', { 'Focus Setup 0.2.0.exe': '', 'Focus-0.2.0.AppImage': '', 'focus-app_0.2.0_amd64.deb': '', 'SHA256SUMS.txt': '' });
    expect(pickAsset(r, 'windows')!.name).toBe('Focus Setup 0.2.0.exe'); expect(pickAsset(r, 'appimage')!.name).toBe('Focus-0.2.0.AppImage'); expect(pickAsset(r, 'deb')!.name).toMatch(/\.deb$/); expect(pickAsset(r, 'dev')).toBeNull();
    expect(parseSums(`${'a'.repeat(64)}  Focus Setup 0.2.0.exe\n${'b'.repeat(64)} *x.deb\n`).get('Focus Setup 0.2.0.exe')).toBe('a'.repeat(64));
  });
  it('downloads a newer version, checks it, and marks it ready', async () => {
    const files: Record<string, string> = { 'Focus-0.2.0.AppImage': 'new build' }; files['SHA256SUMS.txt'] = `${sha('new build')}  Focus-0.2.0.AppImage\n`;
    const u = new Updater({ dir: tmp(), installed: '0.1.0', kind: 'appimage', fetch: feed(rel('0.2.0', files), files) as any, focusActive: () => false, changed: () => {} });
    const v = await u.check(); expect(v.status).toBe('ready'); expect(v.latest).toBe('0.2.0'); expect(v.notes).toContain('New thing'); expect(fs.readFileSync(u.ready()!, 'utf8')).toBe('new build');
  });
  it('uses the checksum file next to a download (release names have no spaces)', async () => {
    const files: Record<string, string> = { 'Focus-Setup-0.3.0.exe': 'setup', 'Focus-Setup-0.3.0.exe.sha256': `${sha('setup')}  Focus-Setup-0.3.0.exe\n` };
    const u = new Updater({ dir: tmp(), installed: '0.2.0', kind: 'windows', fetch: feed(rel('0.3.0', files), files) as any, focusActive: () => false, changed: () => {} });
    expect((await u.check()).status).toBe('ready'); expect(fs.readFileSync(u.ready()!, 'utf8')).toBe('setup');
  });
  it('discards a download that does not match its checksum', async () => {
    const files: Record<string, string> = { 'Focus Setup 0.2.0.exe': 'tampered', 'SHA256SUMS.txt': `${sha('original')}  Focus Setup 0.2.0.exe\n` };
    const u = new Updater({ dir: tmp(), installed: '0.1.0', kind: 'windows', fetch: feed(rel('0.2.0', files), files) as any, focusActive: () => false, changed: () => {} });
    const v = await u.check(); expect(v.status).toBe('error'); expect(v.error).toMatch(/checksum/); expect(u.ready()).toBeNull();
  });
  it('says it is up to date, offers a download for .deb installs, and never checks during a Focus session', async () => {
    const files = { 'focus-app_0.2.0_amd64.deb': 'x', 'SHA256SUMS.txt': '' };
    expect((await new Updater({ dir: tmp(), installed: '0.2.0', kind: 'deb', fetch: feed(rel('0.2.0', files), files) as any, focusActive: () => false, changed: () => {} }).check()).status).toBe('current');
    const d = await new Updater({ dir: tmp(), installed: '0.1.0', kind: 'deb', fetch: feed(rel('0.2.0', files), files) as any, focusActive: () => false, changed: () => {} }).check(); expect(d.status).toBe('manual'); expect(d.downloadUrl).toMatch(/\.deb$/);
    let asked = 0; const f = async (u: string) => { asked++; return feed(rel('0.2.0', files), files)(u); };
    const u = new Updater({ dir: tmp(), installed: '0.1.0', kind: 'deb', fetch: f as any, focusActive: () => true, changed: () => {} }); u.tick(); await u.check(); expect(asked).toBe(0);
  });
  it('remembers the switch, and a switched-off updater does not check by itself', async () => {
    const dir = tmp(); let asked = 0; const f = async () => { asked++; return new Response('{}', { status: 404 }); };
    const a = new Updater({ dir, installed: '0.1.0', kind: 'windows', fetch: f as any, focusActive: () => false, changed: () => {} }); a.setEnabled(false);
    const b = new Updater({ dir, installed: '0.1.0', kind: 'windows', fetch: f as any, focusActive: () => false, changed: () => {} }); expect(b.view().enabled).toBe(false); b.tick(); await new Promise(r => setTimeout(r, 10)); expect(asked).toBe(0);
  });
});
