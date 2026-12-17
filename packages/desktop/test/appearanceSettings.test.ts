import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import * as vm from 'node:vm';
import * as C from '@focus/core';
import { Engine } from '../src/engine'; import { FileStore } from '../src/store';

const t0 = Date.UTC(2026, 11, 7, 12), R = path.join(__dirname, '..', 'renderer'), X = path.join(__dirname, '..', '..', 'extension', 'public');
const read = (f: string) => fs.readFileSync(f, 'utf8');
const css = read(path.join(R, 'styles.css')), mainHtml = read(path.join(R, 'main.html')), extHtml = read(path.join(X, 'app.template.html'));

/** The Settings view of a page: the open General card (if any) and the folding sections, in page order. */
function settingsOf(html: string) {
  const a = html.indexOf('<section id="view-settings"'), sec = html.slice(a, html.indexOf('</section>', a));
  const list = sec.slice(sec.indexOf('<div class="setlist" id="setList">'));
  const folds = [...list.matchAll(/<details class="card setsec(?: rich)?"([^>]*)>(?:<svg class="qart"[\s\S]*?<\/svg>)?<summary class="card-head">[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>(?:<span[^>]*>[^<]*<\/span>)?<\/summary>/g)].map(m => ({ attrs: m[1], name: m[2].replace(/<[^>]+>/g, '') }));
  const includes = [...list.matchAll(/<!--include:(\w+):fold-->/g)].map(m => m[1]);
  return { sec, before: sec.slice(0, sec.indexOf('<div class="setlist"')), folds, includes };
}
const key = (n: string) => n.replace(/^[^A-Za-z0-9]+/, '').toLowerCase();

describe('Settings organization', () => {
  it('desktop: General comes first and stays a plain, always-open card, exactly as before', () => {
    const s = settingsOf(mainHtml);
    expect(s.before).toMatch(/^<section id="view-settings" role="tabpanel" class="setview" hidden>\s*<div class="card"><div class="card-head">[\s\S]*<h2>General<\/h2><\/div>\s*<label class="row">Start with the system<input id="login" type="checkbox" \/><\/label><label class="row">Show Get started on Today<input id="gsShow" type="checkbox" \/><\/label><p class="err" id="genErr" role="alert"><\/p><\/div>\s*$/);
    expect(s.folds.map(f => f.name)).not.toContain('General');
  });
  it('desktop: the other sections are in alphabetical order of their names, and all start closed', () => {
    const names = settingsOf(mainHtml).folds.map(f => f.name);
    expect(names).toEqual(['Updates', 'Appearance', 'Challenges', 'Compatibility check', 'Emergency bypass', 'Focus reminders', 'Phone sync', 'Practice reminder', 'Sounds', '"Still there?" for auto-Pomodoro']);
    const rest = names.slice(1); expect([...rest].sort((a, b) => key(a).localeCompare(key(b)))).toEqual(rest); // Updates first, the rest alphabetical
    for (const f of settingsOf(mainHtml).folds) expect(f.attrs).not.toMatch(/\bopen\b/);
  });
  it('desktop: each section keeps its controls in their order (spot checks)', () => {
    const s = settingsOf(mainHtml).sec, at = (id: string) => s.indexOf(`id="${id}"`);
    expect(at('sndOn')).toBeLessThan(at('sndVol')); expect(at('sndVol')).toBeLessThan(at('sndFocus')); expect(at('sndFocus')).toBeLessThan(at('sndLead'));
    expect(at('remOn')).toBeLessThan(at('remPause')); expect(at('remPause')).toBeLessThan(at('matRemOn'));
    expect(at('emReason')).toBeLessThan(at('emGo')); expect(at('emGo')).toBeLessThan(at('emYes'));
  });
  it('extension: sections (with the shared schedule card folded in at build time) are alphabetical and closed', () => {
    const s = settingsOf(extHtml); expect(s.includes).toEqual(['schedule']);
    const names = s.folds.map(f => f.name); // the schedule card ("Scheduled Focus sessions") is placed before Sounds
    expect(names).toEqual(['Appearance', 'Delete my data', 'Desktop app', 'Focus and quiz settings', 'Sounds']);
    expect(extHtml.indexOf('<!--include:schedule:fold-->')).toBeLessThan(extHtml.indexOf('id="soundCard"'));
    expect(extHtml.indexOf('<!--include:schedule:fold-->')).toBeGreaterThan(extHtml.indexOf('<h2>Focus and quiz settings</h2>'));
    const build = read(path.join(X, '..', 'build.mjs')); expect(build).toMatch(/replace\('<!--include:schedule:fold-->', fold\(part\('schedule'\)\)\)/);
    expect(mainHtml).toMatch(/<!--shared:schedule--><div class="card(?: rich)?" id="schedCard"><div class="card-head">/); // the shape fold() expects
  });
  it('clicking a section opens it and closes any other open one; General is not affected', () => {
    class Details { open = false; parentElement: any; constructor(p: any) { this.parentElement = p; } }
    let onToggle: ((e: any) => void) | null = null; const list: any = { dataset: {}, addEventListener: (t: string, f: any, cap: boolean) => { expect(t).toBe('toggle'); expect(cap).toBe(true); onToggle = f; } };
    const secs = [new Details(list), new Details(list), new Details(list)]; secs[1].open = true; list.querySelectorAll = () => secs;
    const w: any = { HTMLDetailsElement: Details, document: { getElementById: () => null } }; w.window = w; vm.createContext(w);
    vm.runInContext(read(path.join(R, 'common.js')), w); w.setupSettingsFold(list);
    expect(secs.map(d => d.open)).toEqual([false, false, false]); // all closed by default, even if the markup had one open
    const click = (i: number) => { secs[i].open = !secs[i].open; onToggle!({ target: secs[i] }); };
    click(0); expect(secs.map(d => d.open)).toEqual([true, false, false]);
    click(2); expect(secs.map(d => d.open)).toEqual([false, false, true]);
    click(2); expect(secs.map(d => d.open)).toEqual([false, false, false]); // clicking the open one closes it
  });
});

/** Runs appearance.js in a bare window with a shared localStorage (one app profile across launches). */
function page(storage: Map<string, string>, wpage = false) {
  const root = { dataset: {} as Record<string, string>, classList: { contains: (c: string) => wpage && c === 'wpage' } }, w: any = {
    document: { documentElement: root }, localStorage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); } },
    matchMedia: () => ({ matches: false, addEventListener() {} }) };
  w.window = w; vm.createContext(w); vm.runInContext(read(path.join(R, 'appearance.js')), w); return { w, root };
}

describe('appearance selection and persistence', () => {
  it('desktop: Soft Neumorphic stays the default; Skeuomorphic Glass, its pink/blue variant and Soft Blush are saved and survive a relaunch', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-as-')), file = path.join(dir, 'state.json');
    const e = new Engine(new FileStore(file), () => t0); expect(e.snapshot().settings).toMatchObject({ finish: 'soft', style: 'calm', palette: 'default' });
    e.updateSettings({ finish: 'glassBlend', palette: 'blush', style: 'bold' } as any);
    expect(() => e.updateSettings({ finish: 'chrome' } as any)).toThrow(/surface look/); expect(() => e.updateSettings({ palette: 'pink' } as any)).toThrow(/palette/);
    expect(new Engine(new FileStore(file), () => t0 + C.HOUR).snapshot().settings).toMatchObject({ finish: 'glassBlend', palette: 'blush', style: 'bold' });
    e.updateSettings({ finish: 'glass' } as any); expect(new Engine(new FileStore(file), () => t0 + 2 * C.HOUR).snapshot().settings.finish).toBe('glass');
  });
  it('desktop: a save from before the Surface look existed keeps the look the user had (Soft Neumorphic), and their other choices', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-as-')), file = path.join(dir, 'state.json'); new Engine(new FileStore(file), () => t0).updateSettings({ palette: 'indigo', style: 'bold' } as any);
    const raw = JSON.parse(read(file)); delete raw.settings.finish; fs.writeFileSync(file, JSON.stringify(raw));
    expect(new Engine(new FileStore(file), () => t0).snapshot().settings).toMatchObject({ finish: 'soft', palette: 'indigo', style: 'bold' });
  });
  it('every page: the chosen look is painted on the first frame of the next launch; unknown values fall back', () => {
    const store = new Map<string, string>(), a = page(store); expect(a.root.dataset).toMatchObject({ finish: 'soft', palette: 'default' });
    a.w.applyAppearance({ finish: 'glass', palette: 'blush' }); expect(a.root.dataset).toMatchObject({ finish: 'glass', palette: 'blush' });
    const b = page(store); expect(b.root.dataset).toMatchObject({ finish: 'glass', palette: 'blush' }); expect(b.w.currentAppearance()).toMatchObject({ finish: 'glass', palette: 'blush' });
    b.w.applyAppearance({ finish: 'glassBlend' }); expect(page(store).root.dataset.finish).toBe('glassBlend');
    b.w.applyAppearance({ finish: 'neon', palette: 'rainbow' }); expect(b.root.dataset).toMatchObject({ finish: 'soft', palette: 'default' });
  });
  it('both Appearance cards offer the three surface looks, the renamed palette, Soft Blush, and keep Calm and Bold', () => {
    for (const html of [mainHtml, extHtml]) {
      expect(html).toMatch(/<legend>Surface look<\/legend>[\s\S]*value="soft" \/><span class="finprev"[^>]*><\/span>Soft Neumorphic<small>[\s\S]*value="glass" \/><span class="finprev"[^>]*><\/span>Skeuomorphic Glass<small>[\s\S]*value="glassBlend" \/><span class="finprev"[^>]*><\/span>Glass, pink and blue<small>/);
      expect(html).toMatch(/name="apPalette" value="default" \/>Citrus &amp; Indigo<span class="swatches"[^>]*><i class="sw-o"><\/i><i class="sw-y"><\/i><i class="sw-i"><\/i><i class="sw-t"><\/i>/);
      expect(html).toMatch(/name="apPalette" value="indigo" \/>Indigo Blue/); expect(html).toMatch(/name="apPalette" value="blush" \/>Soft Blush/);
      expect(html).toMatch(/value="calm" \/>Calm<small>/); expect(html).toMatch(/value="bold" \/>Bold<small>/); expect(html).not.toMatch(/value="default" \/>Default</);
    }
    for (const js of ['main.js', path.join(X, 'app.js')]) expect(read(path.isAbsolute(js) ? js : path.join(R, js))).toMatch(/apFinish: 'finish'/);
    expect(read(path.join(R, 'common.js'))).toMatch(/finish: s\.settings\.finish/); // prompt windows and the widget follow the saved look
  });
});

/** WCAG contrast of two #RRGGBB colours. */
const lum = (h: string) => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rule = (sel: string) => { const i = css.indexOf(sel + ' {'); expect(i, sel).toBeGreaterThan(-1); return css.slice(i, css.indexOf('}', i)); };
const tok = (r: string, n: string) => (r.match(new RegExp(`--${n}: (#[0-9A-Fa-f]{6})`)) || [])[1];

describe('Soft Blush palette', () => {
  const calm = rule(':root[data-palette="blush"]'), calmDark = rule(':root[data-palette="blush"][data-mode="dark"]');
  const bold = rule(':root[data-style="bold"][data-palette="blush"]'), boldDark = rule(':root[data-style="bold"][data-palette="blush"][data-mode="dark"]');
  it('uses Soft Blush and Pastel Pink in both styles; Deep Pink appears only in Bold (and its swatch)', () => {
    expect(calm).toMatch(/#F7C2D1/); expect(calm).toMatch(/#FFE5EC/); expect(bold).toMatch(/#F7C2D1/); expect(bold).toMatch(/#FFE5EC|#FFF5F8/);
    expect(calm).not.toMatch(/#F53DBE/i); expect(calmDark).not.toMatch(/#F53DBE/i); expect(bold).toMatch(/--focus: #F53DBE/); expect(bold).toMatch(/--g3: #F53DBE/); expect(boldDark).toMatch(/#F53DBE/);
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, ''); // the selector of the rule around each use of Deep Pink
    const deep = [...noComments.matchAll(/#F53DBE/gi)].map(m => { const s = noComments.lastIndexOf('}', m.index!); return noComments.slice(s + 1, noComments.indexOf('{', s + 1)).trim(); });
    expect(deep.length).toBeGreaterThan(4); for (const sel of deep) expect(sel, sel).toMatch(/^:root\[data-style="bold"\]\[data-palette="blush"\]|\.sw-dp$/);
    expect(bold).not.toMatch(/--accent: #F53DBE/); // pastel controls; Deep Pink is a highlight, never a big fill
  });
  it('text on its colours stays readable (WCAG AA 4.5:1), and outlines and highlights reach 3:1', () => {
    expect(contrast(tok(calm, 'on-accent'), tok(calm, 'accent'))).toBeGreaterThanOrEqual(4.5); expect(contrast(tok(calmDark, 'on-accent'), tok(calmDark, 'accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok(bold, 'on-accent'), tok(bold, 'accent'))).toBeGreaterThanOrEqual(4.5); expect(contrast(tok(boldDark, 'on-accent'), tok(boldDark, 'accent'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok(calm, 'link'), '#FFFFFF')).toBeGreaterThanOrEqual(4.5); expect(contrast(tok(calm, 'badge-a-fg'), tok(calm, 'badge-a-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok(calm, 'badge-b-fg'), tok(calm, 'badge-b-bg'))).toBeGreaterThanOrEqual(4.5); expect(contrast(tok(calm, 'info-fg'), tok(calm, 'info-bg'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok(calm, 'focus'), '#FFFFFF')).toBeGreaterThanOrEqual(3); expect(contrast(tok(bold, 'focus'), tok(bold, 'canvas'))).toBeGreaterThanOrEqual(3);
    expect(contrast(tok(boldDark, 'focus'), tok(boldDark, 'surface'))).toBeGreaterThanOrEqual(3); expect(contrast(tok(calmDark, 'link'), '#21242C')).toBeGreaterThanOrEqual(4.5);
  });
  it('is not overridden by the Citrus & Indigo Bold rules, and existing palettes are untouched', () => {
    expect(css).toMatch(/:root\[data-style="bold"\]:not\(\[data-palette="indigo"\]\):not\(\[data-palette="blush"\]\) \{\n {2}--canvas: #FFF7F0;/);
    expect(rule(':root[data-palette="indigo"]')).toMatch(/--accent: #4338CA;/); expect(css).toMatch(/--accent: #22242A; --accent-2: #33363F;/); // Citrus & Indigo colours unchanged
  });
  it('the in-page countdown follows Soft Blush too', () => {
    const pip = read(path.join(X, '..', 'src', 'pipContent.ts'));
    expect(pip).toMatch(/\.pip\[data-palette="blush"\] \{ --accent:#F7C2D1;/); expect(pip).toMatch(/look\.palette === 'indigo' \|\| look\.palette === 'blush' \? look\.palette : 'default'/);
    expect(pip).not.toMatch(/\.pip\[data-palette="blush"\] \{[^}]*F53DBE/);
  });
});

describe('Skeuomorphic Glass', () => {
  const glassRules = css.split('\n').filter(l => /data-finish/.test(l) && /\{/.test(l) && !/^\s*\/\*/.test(l));
  it('every glass rule skips the floating timer (.wpage)', () => {
    expect(glassRules.length).toBeGreaterThan(10); for (const l of glassRules) for (const sel of l.slice(0, l.indexOf('{')).split(/,(?![^(]*\))/)) if (/data-finish/.test(sel)) expect(sel, sel).toMatch(/:root:not\(\.wpage\)\[data-finish/);
    expect(read(path.join(R, 'widget.html'))).toMatch(/<html lang="en" class="wpage">/);
  });
  it('covers desktop cards and side bar, Settings, the extension popup and the gate screen, with legible panel opacity', () => {
    const panels = css.match(/:root:not\(\.wpage\)\[data-finish\^="glass"\] :is\(([^)]*)\) \{\n {2}background: linear-gradient\(180deg, var\(--gl-top\), var\(--gl-bot\)\)/);
    expect(panels).not.toBeNull(); for (const p of ['.card', '.side', 'body > main', '.pwrap', '#routes li']) expect(panels![1]).toContain(p);
    const op = (n: string, dark = false) => Number((css.slice(css.indexOf(dark ? ':root:not(.wpage)[data-finish^="glass"][data-mode="dark"] {' : ':root:not(.wpage)[data-finish^="glass"] {')).match(new RegExp(`--${n}: rgba\\([^)]*, (\\.\\d+)\\)`)) || [])[1]);
    expect(op('gl-bot')).toBeGreaterThanOrEqual(0.66); expect(Number(css.match(/data-finish="glassBlend"\] \{[^}]*--gl-bot: rgba\([^)]*, (\.\d+)\)/)![1])).toBeGreaterThanOrEqual(0.66); expect(op('gl-top')).toBeGreaterThanOrEqual(0.8); expect(op('gl-bot', true)).toBeGreaterThanOrEqual(0.7);
    expect(css).toMatch(/@media \(prefers-reduced-transparency: reduce\)/); // fully opaque panels when asked
    expect(css).toMatch(/:root:not\(\.wpage\)\[data-finish="glassBlend"\] \{ --gl-c1: rgba\(184, 196, 255, \.62\); --gl-c2: rgba\(255, 190, 214, \.66\)/); // the lavender-blue to pink blend of the reference
    expect(css.indexOf(':root:not(.wpage)[data-finish="glassBlend"] :is(.card')).toBeGreaterThan(css.indexOf(':root:not(.wpage)[data-finish^="glass"] :is(.card')); // the tinted panels win
  });
});

describe('gate screen logo', () => {
  it('shows the extension logo file at square proportions in place of the old ring mark', () => {
    const html = read(path.join(X, 'blocked.html')), bcss = read(path.join(X, 'blocked.css'));
    expect(html).toMatch(/<div class="gbrand"><img class="glogo" src="icon128.png" width="22" height="22" alt="" \/> Focus site gate<\/div>/);
    expect(html).not.toMatch(/<div class="gbrand"><i[ >]/); expect(bcss).not.toMatch(/\.gbrand i \{/);
    expect(bcss).toMatch(/\.gbrand \.glogo \{ width: 22px; height: 22px; aspect-ratio: 1; object-fit: contain;/);
    const png = fs.readFileSync(path.join(X, 'icon128.png')); expect(png.readUInt32BE(16)).toBe(png.readUInt32BE(20)); // the file itself is square
  });
});
