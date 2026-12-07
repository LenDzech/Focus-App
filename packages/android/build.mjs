// Builds the phone app's web layer into www/ from the extension's pages, which themselves share the desktop app's screens:
//   index.html  the Today page (the extension popup's timer, full screen)
//   app.html    Sites, Study, Quiz, Insights and Settings
// backend.js (src/backend.ts) runs the extension's own logic in each page over Android app storage. Then `npx cap sync android` copies www/
// into the Android project.
import { build } from 'esbuild'; import { execSync } from 'node:child_process'; import * as fs from 'node:fs'; import * as path from 'node:path'; import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), X = path.join(here, '..', 'extension'), out = path.join(here, 'www');
execSync('node build.mjs', { cwd: X, stdio: 'inherit' });
const D = path.join(X, 'dist');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

const copied = ['styles.css', 'appearance.js', 'common.js', 'sites.js', 'quiz.js', 'schedule.js', 'insights.js', 'sounds.js', 'soundSettings.js', 'app.js', 'popup.js', 'popup.css', 'icon128.png'];
for (const f of copied) fs.copyFileSync(path.join(D, f), path.join(out, f));
fs.cpSync(path.join(D, 'fonts'), path.join(out, 'fonts'), { recursive: true });
for (const f of ['nav.js', 'android.css']) fs.copyFileSync(path.join(here, 'web', f), path.join(out, f));
await build({ entryPoints: [path.join(here, 'src', 'backend.ts')], bundle: true, format: 'iife', target: 'chrome120', outfile: path.join(out, 'backend.js'), logLevel: 'warning' });

/** Replaces each `from` exactly as often as `n` says (default: at least once; null: any number), so a change upstream fails the build instead of slipping through. */
const swap = (text, file, pairs) => { for (const [from, to, n] of pairs) { const c = text.split(from).length - 1; if (n === null ? false : n === undefined ? c < 1 : c !== n) throw new Error(`${file}: expected ${n ?? '1+'} of ${JSON.stringify(from)}, found ${c}`); text = text.split(from).join(to); } return text; };
// Wording: this is a phone, and desktop sync will come through Wi-Fi pairing.
const PHONE = [['this browser', 'this phone', null], ['This browser', 'This phone', null]];
const page = (src, dest, extra) => {
  let t = fs.readFileSync(path.join(D, src), 'utf8');
  t = swap(t, src, [
    ['<html lang="en" data-surface="extension">', '<html lang="en" data-surface="extension" class="android">', 1],
    ['<link rel="stylesheet" href="styles.css" />', '<link rel="stylesheet" href="styles.css" /><link rel="stylesheet" href="android.css" />', 1],
    ['<script src="common.js"></script>', '<script src="backend.js"></script><script src="common.js"></script>', 1],
    ...extra]);
  t = t.replace(/<script src="pip\.js"><\/script>/g, ''); // no in-page countdown on the phone
  t = t.replace('</body>', '<script src="nav.js"></script></body>');
  fs.writeFileSync(path.join(out, dest), t);
};
page('popup.html', 'index.html', [['<body class="popup">', '<body class="popup out">', 1], ['<title>Focus timer</title>', '<title>Today · Focus</title>', 1], ['Focus timer</h1>', 'Today</h1>', 1]]);
page('app.html', 'app.html', [
  ['<span>Browser extension</span>', '<span>Android</span>', 1],
  ['<h2>Desktop app</h2>', '<h2>Desktop app sync</h2>', 1],
  ['This extension works on its own. If you also run the Focus desktop app, the two share your sites, questions, unlocks and cooldown automatically. A cooldown or unlock earned in one place applies in the other.',
   'This phone works on its own for now. Pairing with the Focus desktop app over your Wi-Fi comes in the next version; after that, the two share your sites, questions, unlocks and cooldown, and a cooldown or unlock earned in one place applies in the other.', 1],
  ['<section id="view-sites" role="tabpanel"', '<section id="view-sites" role="tabpanel" data-phone-note="1"', 1],
  ...PHONE]);
// a note on the Sites tab until phone blocking exists
{ const f = path.join(out, 'app.html'); let t = fs.readFileSync(f, 'utf8');
  t = t.replace(/(<section id="view-sites" role="tabpanel" data-phone-note="1"[^>]*>)/, '$1<p class="phonenote">Your sites list is kept here and will sync with the desktop app. Blocking apps and sites on this phone comes in a later version.</p>');
  fs.writeFileSync(f, t); }
for (const f of ['app.js', 'popup.js', 'backend.js']) { const p = path.join(out, f); fs.writeFileSync(p, swap(fs.readFileSync(p, 'utf8'), f, PHONE)); }
console.log(`Phone web layer: ${fs.readdirSync(out).length} entries in ${path.relative(process.cwd(), out) || '.'}`);
