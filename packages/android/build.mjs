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
for (const f of ['nav.js', 'android.css', 'pair.js', 'notify.js']) fs.copyFileSync(path.join(here, 'web', f), path.join(out, f));
await build({ entryPoints: [path.join(here, 'src', 'backend.ts')], bundle: true, format: 'iife', target: 'chrome120', outfile: path.join(out, 'backend.js'), logLevel: 'warning' });

/** Replaces each `from` exactly as often as `n` says (default: at least once; null: any number), so a change upstream fails the build instead of slipping through. */
const swap = (text, file, pairs) => { for (const [from, to, n] of pairs) { const c = text.split(from).length - 1; if (n === null ? false : n === undefined ? c < 1 : c !== n) throw new Error(`${file}: expected ${n ?? '1+'} of ${JSON.stringify(from)}, found ${c}`); text = text.split(from).join(to); } return text; };
// Settings > Desktop app sync: pairing (web/pair.js drives it)
const PAIR_UI = `<div id="pairUi">
 <div id="pairNone"><div class="form"><button class="btn primary" id="pairScan" type="button">Scan the QR code</button><button class="btn" id="pairTypeOpen" type="button">Type a code instead</button></div>
  <div id="pairType" hidden><label class="col">Pairing code (20 letters and numbers)<input id="pairCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" /></label><div class="form"><button class="btn primary" id="pairTypeGo" type="button">Pair</button></div></div>
  <p class="muted">On your computer: Focus > Settings > Phone sync > Pair a phone.</p></div>
 <div id="pairDone" hidden><p>Paired with <strong id="pairName"></strong>.</p><div class="form"><button class="btn" id="pairForget" type="button">Stop syncing with this computer</button></div></div>
 <p id="pairMsg" class="muted" role="status" aria-live="polite"></p>
 <div class="scansheet" id="scanSheet" hidden role="dialog" aria-modal="true" aria-labelledby="scanHint"><video id="scanVideo" playsinline muted></video><div class="scanframe" aria-hidden="true"></div><p id="scanHint"></p><button class="btn" id="scanCancel" type="button">Cancel</button></div>
</div>`;
// Settings > Notifications (web/notify.js), between "Focus and quiz settings" and "Scheduled Focus sessions"
const NOTIFY_UI = `<details class="card setsec" id="notifyCard"><summary class="card-head"><span class="badge yellow" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg></span><h2>Notifications</h2></summary><div class="setbody">
 <div class="callout" id="ntPerm" hidden><p>Android is not allowing Focus to show notifications.</p><div class="form"><button class="btn primary" id="ntAllow" type="button">Allow notifications</button></div></div>
 <p class="muted" id="ntExact" hidden>Exact alarms are off for Focus, so alerts may arrive a few minutes late. Turn on Alarms &amp; reminders for Focus in Android settings for on-time alerts.</p>
 <label class="row">Timer in the notification shade<input id="ntTimer" type="checkbox" role="switch" /></label>
 <label class="row">Alerts when a session or break ends<input id="ntAlerts" type="checkbox" role="switch" /></label>
 <label class="row">Focus reminders<input id="ntRem" type="checkbox" role="switch" aria-describedby="ntRemHelp" /></label>
 <p class="muted" id="ntRemHelp">Monday to Saturday at 8 AM, 11 AM, 2 PM, 5 PM and 8 PM, until you have 60 minutes of focus that day. None during a session.</p>
 <div class="form"><button class="btn" id="ntPause" type="button">Pause reminders for today</button></div><p class="muted" id="ntPauseNote" role="status"></p>
 <label class="row">Material reminders<input id="ntMat" type="checkbox" role="switch" aria-describedby="ntMatHelp" /></label>
 <p class="muted" id="ntMatHelp">Every two hours from 8 AM to 8 PM once your current material has gone 2.5 days without being finished.</p>
 <p class="muted">These work while Focus is closed. If the desktop app also reminds you, you may get the same reminder on both; turn it off on whichever you prefer. A timer changed on your computer while this app is closed updates here when you open Focus.</p>
 <p class="muted" id="ntMsg" role="status"></p></div></details>
   `;
// Wording: this is a phone.
const PHONE = [['this browser', 'this phone', null], ['This browser', 'This phone', null]];
const page = (src, dest, extra) => {
  let t = fs.readFileSync(path.join(D, src), 'utf8');
  t = swap(t, src, [
    ['<html lang="en" data-surface="extension">', '<html lang="en" data-surface="extension" class="android">', 1],
    ['<link rel="stylesheet" href="styles.css" />', '<link rel="stylesheet" href="styles.css" /><link rel="stylesheet" href="android.css" />', 1],
    ['<script src="common.js"></script>', '<script src="backend.js"></script><script src="common.js"></script>', 1],
    ...extra]);
  t = t.replace(/<script src="pip\.js"><\/script>/g, ''); // no in-page countdown on the phone
  t = t.replace('</body>', (dest === 'app.html' ? '<script src="pair.js"></script><script src="notify.js"></script>' : '') + '<script src="nav.js"></script></body>');
  fs.writeFileSync(path.join(out, dest), t);
};
page('popup.html', 'index.html', [['<body class="popup">', '<body class="popup out">', 1], ['<title>Focus timer</title>', '<title>Today · Focus</title>', 1], ['Focus timer</h1>', 'Today</h1>', 1]]);
page('app.html', 'app.html', [
  ['<span>Browser extension</span>', '<span>Android</span>', 1],
  ['<h2>Desktop app</h2>', '<h2>Desktop app sync</h2>', 1],
  ['This extension works on its own. If you also run the Focus desktop app, the two share your sites, questions, unlocks and cooldown automatically. A cooldown or unlock earned in one place applies in the other.',
   'This phone works on its own. Paired with the Focus desktop app on your Wi-Fi, the two share your sites, questions, unlocks, cooldowns and timer settings whenever both are open on the same network, encrypted between them. Nothing goes through the internet.</p>' + PAIR_UI + '<p hidden>', 1],
  ['<section id="view-sites" role="tabpanel"', '<section id="view-sites" role="tabpanel" data-phone-note="1"', 1],
  ['<details class="card setsec" id="schedCard">', NOTIFY_UI + '<details class="card setsec" id="schedCard">', 1],
  ...PHONE]);
// a note on the Sites tab until phone blocking exists
{ const f = path.join(out, 'app.html'); let t = fs.readFileSync(f, 'utf8');
  t = t.replace(/(<section id="view-sites" role="tabpanel" data-phone-note="1"[^>]*>)/, '$1<p class="phonenote">Your sites list is kept here and will sync with the desktop app. Blocking apps and sites on this phone comes in a later version.</p>');
  fs.writeFileSync(f, t); }
for (const f of ['app.js', 'popup.js', 'backend.js']) { const p = path.join(out, f); fs.writeFileSync(p, swap(fs.readFileSync(p, 'utf8'), f, PHONE)); }
console.log(`Phone web layer: ${fs.readdirSync(out).length} entries in ${path.relative(process.cwd(), out) || '.'}`);
