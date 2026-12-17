// Loads every extension page in a real Chromium (Electron) and fails on any script error or security-policy violation.
// It also checks that a quiz really renders. Needs a display (on a headless Linux machine: xvfb-run -a npm run check:pages).
import { execSync, spawnSync } from 'node:child_process'; import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-pages-'));
execSync('node build.mjs', { cwd: root, stdio: 'ignore' }); fs.cpSync(path.join(root, 'dist'), dir, { recursive: true });
execSync(`npx esbuild ${JSON.stringify(path.join(root, 'scripts', 'page-harness.ts'))} --bundle --format=iife --outfile=${JSON.stringify(path.join(dir, 'harness.js'))} --log-level=error`, { cwd: root, stdio: 'inherit' });
for (const p of ['app', 'popup', 'blocked']) { const f = path.join(dir, `${p}.html`); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/<script src="(common|blocked)\.js">/, '<script src="harness.js"></script><script src="$1.js">')); }
fs.writeFileSync(path.join(dir, 'run.cjs'), `
const { app, BrowserWindow, nativeTheme } = require('electron'); const fs = require('fs'), path = require('path'); const w8 = ms => new Promise(r => setTimeout(r, ms)), out = { errors: [], audits: 0 }, AXE = fs.readFileSync(process.argv.at(-1), 'utf8');
const audit = async (js, where) => { const v = await js(AXE + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id + ": " + v.nodes[0].target.join(" ")))'); out.audits++; for (const x of v) out.errors.push('accessibility (' + nativeTheme.themeSource + ') ' + where + ': ' + x); };
const qs = JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ type: 'mc', prompt: 'Which statement about topic' + i + ' alpha' + i + ' is correct?', options: ['right ' + i, 'wrong ' + i], answer: 0 })));
const open = async (file, w = 1000, h = 800) => { const win = new BrowserWindow({ width: w, height: h, show: false }); win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3 || /Content Security Policy|Refused to/.test(msg)) out.errors.push(file + ' ' + path.basename(String(src)) + ':' + line + ' ' + msg); });
  await win.loadURL('file://' + path.join(__dirname, file)); await win.webContents.executeJavaScript('window.__ready'); await w8(700); return c => win.webContents.executeJavaScript(c); };
app.whenReady().then(async () => { try { for (const theme of ['light', 'dark']) { nativeTheme.themeSource = theme;
  const js = await open('app.html#quiz'); out['bg_' + theme] = await js('getComputedStyle(document.body).backgroundColor'); await js("chrome.runtime.sendMessage({type:'api',name:'addSite',arg:{domain:'example.com',includeSubdomains:true}}).then(() => chrome.runtime.sendMessage({type:'api',name:'addQuestions',arg:{inputs:" + qs + "}})).then(r => r.ok)");
  for (const t of ['sites', 'study', 'quiz', 'insights', 'settings']) { await js("document.getElementById('tab-" + t + "').click(); true"); await w8(900); await audit(js, 'app ' + t); }
  await js("document.getElementById('tab-quiz').click(); document.getElementById('quizStart').click(); true"); await w8(1500);
  out.question = await js("document.getElementById('qLegend').textContent"); out.options = await js("document.querySelectorAll('#qBody button.opt').length");
  await audit(js, 'app quiz in progress');
  await js("document.querySelector('#qBody button.opt').click(); true"); await w8(400); out['fb_' + theme] = await js("document.getElementById('qFb').textContent + '|' + document.querySelector('#qBody button.opt').className");
  // the other style and palette: Bold + Indigo Blue, in this light/dark mode
  await js("applyAppearance({ style: 'bold', palette: 'indigo', theme: '" + theme + "' }); true"); await w8(300); out['look_' + theme] = await js("document.documentElement.dataset.style + '/' + document.documentElement.dataset.palette + '/' + document.documentElement.dataset.mode");
  out['ticks_' + theme] = await js("(() => { const c = document.createElement('span'); c.className = 'chip ok'; document.body.append(c); const v = getComputedStyle(c, '::before').content; c.remove(); return v; })()");
  await audit(js, 'app quiz (bold, indigo blue)'); await js("document.getElementById('tab-settings').click(); true"); await w8(500); await audit(js, 'app settings (bold, indigo blue)'); await js("applyAppearance({ style: 'calm', palette: 'default', theme: 'system' }); true");
  // Settings sections, then Skeuomorphic Glass (pink/blue blend) + Bold + Soft Blush on Settings and on the gate screen with its logo
  await js("document.getElementById('tab-settings').click(); true"); await w8(400);
  out['set_' + theme] = await js("JSON.stringify({ order: [...document.querySelectorAll('#setList > details > summary h2')].map(h => h.textContent), open: [...document.querySelectorAll('#setList > details:not(#extUpdates)')].filter(d => d.open).length /* Updates opens by itself when a newer release exists */ })");
  await js("document.querySelector('#appearanceCard > summary').click(); ['apFinish=glassBlend', 'apStyle=bold', 'apPalette=blush', 'apTheme=" + theme + "'].forEach(x => { const [n, v] = x.split('='); document.querySelector('input[name=' + n + '][value=' + v + ']').click(); }); true"); await w8(500);
  out['saved_' + theme] = await js("chrome.storage.local.get('appearance').then(r => JSON.stringify(r.appearance))");
  out['glass_' + theme] = await js("getComputedStyle(document.getElementById('appearanceCard')).backdropFilter + '|' + document.querySelector('input[name=apFinish]:checked').value"); await audit(js, 'app settings (glass, bold, soft blush)');
  const gate = await open('blocked.html?site=example.com&url=https://example.com/', 700, 560);
  out['gate_' + theme] = await gate("(() => { const i = document.querySelector('.gbrand img'), r = i.getBoundingClientRect(); return JSON.stringify({ src: i.getAttribute('src'), w: i.naturalWidth, h: i.naturalHeight, rw: r.width, rh: r.height, finish: document.documentElement.dataset.finish, blur: getComputedStyle(document.querySelector('main')).backdropFilter }); })()");
  await audit(gate, 'block page (glass, bold, soft blush)'); await js("applyAppearance({ finish: 'soft', style: 'calm', palette: 'default', theme: 'system' }); true"); await w8(200);
  await audit(await open('popup.html', 340, 470), 'popup'); await audit(await open('blocked.html?site=example.com&url=https://example.com/', 700, 560), 'block page'); }
} catch (e) { out.errors.push('check script: ' + e.message); } fs.writeFileSync(path.join(__dirname, 'out.json'), JSON.stringify(out)); app.quit(); });`);
const electron = path.join(root, '..', '..', 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
spawnSync(electron, ['--no-sandbox', path.join(dir, 'run.cjs'), path.join(root, '..', '..', 'node_modules', 'axe-core', 'axe.min.js')], { stdio: 'ignore', timeout: 240_000 });
const out = fs.existsSync(path.join(dir, 'out.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'out.json'), 'utf8')) : { errors: ['the page check did not finish'] };
if (!out.bg_light || out.bg_light === out.bg_dark) out.errors.push(`the dark theme did not apply (background light ${out.bg_light}, dark ${out.bg_dark})`);
if (out.audits !== 24) out.errors.push(`expected 24 accessibility audits (2 themes x 12 views), ran ${out.audits}`);
if (out.look_light !== 'bold/indigo/light' || out.look_dark !== 'bold/indigo/dark') out.errors.push(`Settings > Appearance did not apply (${out.look_light}, ${out.look_dark})`);
if (!out.question || out.options !== 2) out.errors.push(`the quiz did not render (question: ${JSON.stringify(out.question)}, options: ${out.options})`);
for (const t of ['light', 'dark']) if (out['ticks_' + t] !== 'none') out.errors.push(`a green chip shows a check mark in Bold (${t}: ${out['ticks_' + t]})`);
for (const t of ['light', 'dark']) if (out['fb_' + t] !== 'Correct|opt picked right') out.errors.push(`clicking a choice did not show right/wrong, without a check mark (${t}: ${out['fb_' + t]})`);
for (const t of ['light', 'dark']) { const st = JSON.parse(out['set_' + t] || '{}'), g = JSON.parse(out['gate_' + t] || '{}');
  if (JSON.stringify(st.order) !== JSON.stringify(['Updates', 'Appearance', 'Delete my data', 'Desktop app', 'Focus and quiz settings', 'Scheduled Focus sessions', 'Sounds']) || st.open !== 0) out.errors.push(`Settings sections are not alphabetical and folded (${t}: ${out['set_' + t]})`);
  const sv = JSON.parse(out['saved_' + t] || '{}'); if (sv.finish !== 'glassBlend' || sv.palette !== 'blush' || sv.style !== 'bold') out.errors.push(`the chosen look was not saved (${t}: ${out['saved_' + t]})`);
  if (!/^blur\(.*\|glassBlend$/.test(out['glass_' + t] || '')) out.errors.push(`Skeuomorphic Glass did not apply on Settings (${t}: ${out['glass_' + t]})`);
  if (g.src !== 'icon128.png' || g.w !== 128 || g.h !== 128 || g.rw !== g.rh || g.rw < 18 || g.finish !== 'glassBlend' || !/blur/.test(g.blur || '')) out.errors.push(`the gate screen does not show the extension logo at square proportions under the chosen look (${t}: ${out['gate_' + t]})`); }
fs.rmSync(dir, { recursive: true, force: true });
if (out.errors.length) { console.error(`Page check FAILED:\n  ${out.errors.join('\n  ')}`); process.exit(1); } console.log(`Backgrounds: light ${out.bg_light}, dark ${out.bg_dark}`); console.log('Page check passed: app, popup and block page load with no errors, a quiz renders, and 24 accessibility audits (light and dark, Calm and Bold, palettes, Soft Neumorphic and Skeuomorphic Glass) found no violations.');
