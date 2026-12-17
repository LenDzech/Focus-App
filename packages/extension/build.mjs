import { build } from 'esbuild'; import * as fs from 'node:fs';
import { EXTENSION_KEY } from '../core/src/extensionId.ts';
fs.rmSync('dist', { recursive: true, force: true }); fs.mkdirSync('dist', { recursive: true });
await build({ entryPoints: { background: 'src/backgroundEntry.ts', blocked: 'src/blockedEntry.ts', pip: 'src/pipContent.ts', yt: 'src/ytContent.ts' }, bundle: true, format: 'iife', target: 'chrome120', outdir: 'dist' });
for (const f of fs.readdirSync('public')) if (f !== 'app.template.html') fs.copyFileSync(`public/${f}`, `dist/${f}`);
// the extension page reuses the desktop app's screens, so both stay identical
const R = '../desktop/renderer/', main = fs.readFileSync(R + 'main.html', 'utf8');
// a shared card shown as a folding Settings section: <details class="card setsec"><summary class="card-head">…</summary><div class="setbody">…</div></details>
const fold = c => { const t = c.trim().replace(/^<div class="card( rich)?"([^>]*)><div class="card-head">([\s\S]*?<\/h2>)<\/div>([\s\S]*)<\/div>$/, (_, r, a, h, rest) => `<details class="card setsec${r || ''}"${a}><summary class="card-head">${h}</summary><div class="setbody">${rest}</div></details>`); if (t === c.trim()) throw new Error('fold: the shared card did not match'); return t; };
const part = n => main.match(new RegExp(`<!--shared:${n}-->([\\s\\S]*?)<!--/shared:${n}-->`))[1];
fs.writeFileSync('dist/app.html', fs.readFileSync('public/app.template.html', 'utf8').replace('<!--include:study-->', part('study')).replace('<!--include:quiz-->', part('quiz')).replace('<!--include:schedule:fold-->', fold(part('schedule'))).replace('<!--include:insights-->', part('insights')).replace('<!--include:celebrate-->', part('celebrate')));
for (const f of ['styles.css', 'appearance.js', 'common.js', 'sites.js', 'quiz.js', 'schedule.js', 'insights.js', 'sounds.js', 'soundSettings.js', 'getstarted.js']) fs.copyFileSync(R + f, 'dist/' + f);
fs.cpSync(R + 'fonts', 'dist/fonts', { recursive: true });
const m = JSON.parse(fs.readFileSync('public/manifest.json', 'utf8')); m.key = EXTENSION_KEY; fs.writeFileSync('dist/manifest.json', JSON.stringify(m, null, 2));
