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

const copied = ['getstarted.js', 'extrich.js', 'styles.css', 'appearance.js', 'common.js', 'sites.js', 'quiz.js', 'schedule.js', 'insights.js', 'sounds.js', 'soundSettings.js', 'app.js', 'popup.js', 'popup.css', 'icon128.png'];
for (const f of copied) fs.copyFileSync(path.join(D, f), path.join(out, f));
fs.cpSync(path.join(D, 'fonts'), path.join(out, 'fonts'), { recursive: true });
for (const f of ['nav.js', 'android.css', 'pair.js', 'notify.js', 'apps.js', 'gate.js', 'practice.js', 'phoneSound.js']) fs.copyFileSync(path.join(here, 'web', f), path.join(out, f));
// The version Settings > Updates compares with the latest release (CI sets FOCUS_VERSION_NAME; a local build is marked as one)
const version = process.env.FOCUS_VERSION_NAME || `${JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')).version}-local`;
fs.writeFileSync(path.join(out, 'version.js'), `window.FOCUS_VERSION = ${JSON.stringify(version)};\n`);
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
 <label class="row">Practice reminder<input id="ntPrac" type="checkbox" role="switch" aria-describedby="ntPracHelp" /></label>
 <p class="muted" id="ntPracHelp">Off by default, and separate from the computer's. At the focus reminder times it names the skill furthest behind its weekly goal, until your goals are met. Only checked labs and exercises count. None during a session.</p>
 <div class="form"><button class="btn" id="ntPracPause" type="button">Pause practice reminder for today</button></div><p class="muted" id="ntPracNote" role="status"></p>
 <p class="muted">These work while Focus is closed. If the desktop app also reminds you, you may get the same reminder on both; turn it off on whichever you prefer. A timer changed on your computer while this app is closed updates here when you open Focus.</p>
 <p class="muted" id="ntMsg" role="status"></p></div></details>
   `;
// Sites tab: turning the gate on, and the apps to gate (web/apps.js)
const BLOCK_UI = `<div class="card rich" id="blockSetup"><svg class="qart" viewBox="0 0 190 120" aria-hidden="true"><ellipse class="qa-bg" cx="118" cy="66" rx="74" ry="46"/><rect class="qa-sheet" x="82" y="12" width="52" height="92" rx="11"/><rect class="qa-line" x="92" y="28" width="32" height="6" rx="3"/><rect class="qa-line" x="92" y="42" width="24" height="6" rx="3"/><rect class="qa-line" x="92" y="56" width="30" height="6" rx="3"/><path class="qa-tick" d="M102 94h12"/><circle class="qa-lock" cx="158" cy="84" r="17"/><path class="qa-tick qa-white" d="M158 74l-8 3v5c0 5 3.5 8 8 9 4.5-1 8-4 8-9v-5z"/><path class="qa-tick" d="M172 22l8-6M176 34h9"/></svg><div class="card-head"><span class="badge orange" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span><h2>Blocking on this phone</h2></div>
 <div class="chips"><span class="chip" id="blockState">Checking…</span><span class="chip warn" id="blockNeed" hidden>Needs Accessibility permission</span></div><div class="qhr"></div>
 <p id="blockText" class="muted"></p>
 <div id="blockSteps" hidden><div class="qcall qabout"><button class="qinfo" type="button" aria-expanded="false" aria-controls="blockHow" aria-label="How to turn it on"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg></button><span class="qdiv"></span><div><span class="qabout-t">How to turn it on</span><div id="blockHow" hidden><ol class="steps">
  <li>Tap <strong>Open accessibility settings</strong>, then <strong>Downloaded apps</strong> (or Installed apps) &gt; <strong>Focus site and app gate</strong>, and turn it on.</li>
  <li>If Android says the setting is unavailable: tap <strong>Open app info</strong>, then the <strong>⋮</strong> menu &gt; <strong>Allow restricted settings</strong>, confirm, and do step 1 again. (Android asks this of apps installed outside a store. It cannot be done during a phone call.)</li></ol></div></div></div>
  <div class="form"><button class="btn primary" id="blockOpen" type="button">Open accessibility settings</button><button class="btn" id="blockInfo" type="button">Open app info</button></div>
 <div class="qcall"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/></svg><span class="qdiv"></span><p>The gate looks only at whether one of your chosen apps opens and at the address bar of Chrome and Brave. When something on your lists is blocked it opens its gate here, where a quiz unlocks it as on your computer. It keeps nothing and sends nothing. You can turn it off in Android settings at any time.</p></div></div>
<div class="card rich" id="appsCard"><div class="card-head"><span class="badge indigo" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></span><h2>Apps on this phone</h2></div>
 <div class="chips"><span class="chip" id="appsCount"></span></div><div class="qhr"></div>
 <ul class="list" id="appList" aria-label="Gated apps"></ul>
 <div class="form"><button class="btn" id="appAdd" type="button">Add apps</button></div>
 <p class="muted">Apps are gated on this phone only. Unlocks, breaks and the emergency bypass apply to them as to sites, and a gated app can be removed only while it is unlocked.</p>
 <p class="muted" id="appsMsg" role="status" aria-live="polite"></p>
 <div class="appsheet" id="appSheet" hidden role="dialog" aria-modal="true" aria-labelledby="appSheetHead"><div class="appsheet-in"><h2 id="appSheetHead">Add apps to gate</h2>
  <input id="appSearch" type="search" placeholder="Search your apps" aria-label="Search your apps" autocomplete="off" /><div id="appChoices" class="appchoices"></div>
  <div class="form"><button class="btn primary" id="appDone" type="button">Done</button></div></div></div></div>
`;
// Insights tab: practice from the computer, read-only (web/practice.js). Labs are checked and sessions run on the computer.
const PRACTICE_UI = `<div class="card" id="phonePractice" hidden><div class="card-head"><span class="badge teal" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg></span><h2>Practice</h2></div>
 <p class="muted">From the Focus desktop app, read-only here. Labs are checked and practice sessions run on your computer. Only checked work counts.</p>
 <div id="phPrSkills"></div><h3>Recently checked</h3><ul class="list" id="phPrDone"></ul></div>
`;
// Wording: this is a phone.
const PHONE = [['this browser', 'this phone', null], ['This browser', 'This phone', null]];
const page = (src, dest, extra) => {
  let t = fs.readFileSync(path.join(D, src), 'utf8');
  t = swap(t, src, [
    ['<html lang="en" data-surface="extension">', '<html lang="en" data-surface="extension" class="android">', 1],
    ['<link rel="stylesheet" href="styles.css" />', '<link rel="stylesheet" href="styles.css" /><link rel="stylesheet" href="android.css" />', 1],
    ['<script src="common.js"></script>', '<script src="version.js"></script><script src="backend.js"></script><script src="common.js"></script>', 1],
    ...extra]);
  t = t.replace(/<script src="pip\.js"><\/script>/g, ''); // no in-page countdown on the phone
  t = t.replace('</body>', (dest === 'app.html' ? '<script src="pair.js"></script><script src="notify.js"></script><script src="apps.js"></script><script src="practice.js"></script><script src="phoneSound.js"></script>' : '') + '<script src="nav.js"></script></body>');
  fs.writeFileSync(path.join(out, dest), t);
};
page('popup.html', 'index.html', [['<body class="popup">', '<body class="popup out">', 1], ['<title>Focus timer</title>', '<title>Today · Focus</title>', 1], ['Focus timer</h1>', 'Today</h1>', 1]]);
page('app.html', 'app.html', [
  ['<span>Browser extension</span>', '<span>Android</span>', 1],
  ['<h2>Desktop app</h2>', '<h2>Desktop app sync</h2>', 1],
  ['This extension works on its own. If you also run the Focus desktop app, the two share your sites, questions, unlocks and cooldown automatically. A cooldown or unlock earned in one place applies in the other.',
   'This phone works on its own. Paired with the Focus desktop app on your Wi-Fi, the two share your sites, questions, unlocks, cooldowns and timer settings whenever both are open on the same network, encrypted between them. Nothing goes through the internet.</p>' + PAIR_UI + '<p hidden>', 1],
  ['<section id="view-sites" role="tabpanel"', '<section id="view-sites" role="tabpanel" data-phone-note="1"', 1],
  ['<details class="card setsec rich" id="schedCard">', NOTIFY_UI + '<details class="card setsec rich" id="schedCard">', 1],
  ['<section id="view-insights" role="tabpanel" class="insights" hidden>', '<section id="view-insights" role="tabpanel" class="insights" hidden>' + PRACTICE_UI, 1],
  ...PHONE]);
// the Sites tab: blocking setup and the phone's apps, above the synced sites list
{ const f = path.join(out, 'app.html'); let t = fs.readFileSync(f, 'utf8'); const before = t;
  t = t.replace(/(<section id="view-sites" role="tabpanel" data-phone-note="1"[^>]*>)/, '$1' + BLOCK_UI); if (t === before) throw new Error('app.html: the Sites tab was not found');
  fs.writeFileSync(f, t); }
// the gate page (blocked.html), as in the extension, with the phone's logic and app names
{ let t = fs.readFileSync(path.join(D, 'blocked.html'), 'utf8');
  t = swap(t, 'blocked.html', [['<html lang="en" data-surface="extension">', '<html lang="en" data-surface="extension" class="android">', 1], ['<script src="blocked.js"></script>', '<script src="backend.js"></script><script src="blocked.js"></script><script src="gate.js"></script>', 1], ...PHONE]);
  t = t.replace(/<script src="pip\.js"><\/script>/g, '').replace(/(<link rel="stylesheet" href="blocked\.css" \/>)/, '$1<link rel="stylesheet" href="android.css" />');
  fs.writeFileSync(path.join(out, 'blocked.html'), t); fs.copyFileSync(path.join(D, 'blocked.css'), path.join(out, 'blocked.css'));
  fs.writeFileSync(path.join(out, 'blocked.js'), swap(fs.readFileSync(path.join(D, 'blocked.js'), 'utf8'), 'blocked.js', [['Selected websites stay blocked', 'Your chosen sites and apps stay blocked', 1], ...PHONE])); }
for (const f of ['app.js', 'popup.js', 'backend.js']) { const p = path.join(out, f); fs.writeFileSync(p, swap(fs.readFileSync(p, 'utf8'), f, PHONE)); }
console.log(`Phone web layer: ${fs.readdirSync(out).length} entries in ${path.relative(process.cwd(), out) || '.'}`);
