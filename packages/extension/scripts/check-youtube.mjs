// Real-browser check of allowed YouTube playlists: loads the built extension into Chromium, points www.youtube.com at a small local stand-in
// (HTTPS, a single-page site that moves between pages without reloading, like YouTube), and checks what opens, what is blocked and what is hidden.
// Run: node scripts/check-youtube.mjs <out-dir>   (under xvfb-run on a machine without a display; binds port 443, so run it as root or with that right)
import { createRequire } from 'node:module'; import * as https from 'node:https'; import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path'; import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url), { chromium } = require('playwright');
const here = path.dirname(new URL(import.meta.url).pathname), ext = path.resolve(here, '..', 'dist'), out = path.resolve(process.argv[2] ?? 'yt-check'); fs.mkdirSync(out, { recursive: true });
const AXE = fs.readFileSync(path.resolve(here, '..', '..', '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-check-')), profile = path.join(tmp, 'profile'), errors = [], notes = {};
const ok = (cond, msg) => { if (!cond) errors.push(msg); }, wait = ms => new Promise(r => setTimeout(r, ms));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${tmp}/k.pem -out ${tmp}/c.pem -days 2 -subj /CN=www.youtube.com -addext subjectAltName=DNS:www.youtube.com,DNS:youtube.com,DNS:m.youtube.com`, { stdio: 'ignore' });

const JIT = 'PLIhvC56v63IJVXv0GJcl9vO5Z6znCVb1P', OTHER = 'PL5Zbq3nKBN9shXyQz0VZB6t6Yjq3FMzcd', N = 150, vid = i => 'jv' + String(i).padStart(4, '0');
// One page for every address; it draws itself from the address and moves with history.pushState, firing yt-navigate-finish like YouTube.
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>YouTube</title><style>body{font:14px sans-serif;margin:0}#secondary{float:right;width:300px}a{display:block;margin:2px}</style></head><body><div id="app"></div>
<script>
const JIT=${JSON.stringify(JIT)},N=${N},vid=i=>'jv'+String(i).padStart(4,'0'),app=document.getElementById('app');
const L=(h,t)=>'<a data-spa href="'+h+'">'+t+'</a>';
function draw(){const u=new URL(location.href),p=u.pathname,l=u.searchParams.get('list'),v=u.searchParams.get('v');let h='<header>'+L('/','YouTube home')+L('/results?search_query=ccna','Search')+L('/shorts/abcdefghijk','Shorts')+L('/@JeremysITLab','Channel')+'</header>';
 if(p==='/playlist'&&l===JIT){document.title='Free CCNA 200-301 Course - YouTube';h+='<ytd-playlist-header-renderer><h1 id="title">Free CCNA 200-301 Course</h1><span>'+N+' videos</span></ytd-playlist-header-renderer>';for(let i=1;i<=5;i++)h+=L('/watch?v='+vid(i)+'&list='+JIT+'&index='+i,'Day '+i);}
 else if(p==='/watch'){document.title='Video - YouTube';const idx=l===JIT?Array.from({length:N},(_,i)=>vid(i+1)).indexOf(v)+1:0;
  h+='<div id="secondary">';if(l===JIT){h+='<ytd-playlist-panel-renderer id="playlist"><div id="header-description"><h3><a>Free CCNA 200-301 Course</a></h3></div><div id="publisher-container"><span class="index-message">'+(idx||'-')+' / '+N+'</span></div>';
   const c=idx||1;for(let i=Math.max(1,c-50);i<=Math.min(N,c+50);i++)h+='<ytd-playlist-panel-video-renderer'+(i===idx?' selected':'')+'>'+L('/watch?v='+vid(i)+'&list='+JIT+'&index='+i,'Day '+i)+'</ytd-playlist-panel-video-renderer>';h+='</ytd-playlist-panel-renderer>';}
  h+='<ytd-watch-next-secondary-results-renderer id="recs">'+L('/watch?v=rec00001','A recommended video')+'</ytd-watch-next-secondary-results-renderer></div><video id="player" width="320" height="180"></video><div class="ytp-endscreen-content" id="endscreen">End screen</div><div class="ytp-ce-element" id="card">Card</div><div id="comments">Comments: great lesson '+L('/watch?v=cmt00001','a video linked in a comment')+'</div>';
  const vd=document.getElementById('player');if(vd)vd.addEventListener('ended',()=>{if(idx===N){const b=document.createElement('button');b.className='ytp-autonav-endscreen-upnext-cancel-button';b.onclick=()=>{window.__cancelled=true;};document.body.append(b);setTimeout(()=>{if(!window.__cancelled)go('/watch?v=rec00002');},1500);}});}
 else{document.title='YouTube';h+='<div>'+p+'</div><ytd-rich-grid-renderer>'+L('/watch?v=rec00003','Home recommendation')+'</ytd-rich-grid-renderer>';}
 app.innerHTML=h;}
function go(h){history.pushState({},'',h);draw();document.dispatchEvent(new Event('yt-navigate-finish'));}
document.addEventListener('click',e=>{const a=e.target.closest('a[data-spa]');if(a){e.preventDefault();go(a.getAttribute('href'));}});window.addEventListener('popstate',draw);draw();
</script></body></html>`;
const srv = https.createServer({ key: fs.readFileSync(`${tmp}/k.pem`), cert: fs.readFileSync(`${tmp}/c.pem`) }, (q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(PAGE); });
await new Promise(r => srv.listen(443, '127.0.0.1', r));

const ctx = await chromium.launchPersistentContext(profile, { headless: false, viewport: { width: 1200, height: 800 }, ignoreHTTPSErrors: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP www.youtube.com 127.0.0.1,MAP youtube.com 127.0.0.1,MAP m.youtube.com 127.0.0.1', '--ignore-certificate-errors', '--no-proxy-server'] });
const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker'), id = new URL(sw.url()).host;
const app = await ctx.newPage(); await app.goto(`chrome-extension://${id}/app.html#sites`); await wait(800);
const api = (name, arg) => app.evaluate(([n, a]) => chrome.runtime.sendMessage({ type: 'api', name: n, arg: a }), [name, arg]);
const yt = await ctx.newPage(), at = () => yt.url(), blocked = () => at().startsWith(`chrome-extension://${id}/blocked.html`);
const visit = async (u, ms = 2500) => { await yt.goto(u).catch(() => {}); await wait(ms); };
const click = async (text, ms = 2500) => { await yt.getByText(text, { exact: true }).first().click(); await wait(ms); };
const shown = sel => yt.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }, sel);
const audit = async (page, where) => { const v = await page.evaluate(AXE + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))'); for (const x of v) errors.push(`accessibility: ${where}: ${x}`); };
try {
  await api('addSite', { domain: 'youtube.com', includeSubdomains: true }); await wait(800);
  await visit('https://www.youtube.com/'); ok(blocked(), 'YouTube is blocked before any playlist is allowed');
  // add the first playlist through the Sites tab: it opens at once
  await app.reload(); await wait(900); await app.click('#tab-sites'); await wait(400); ok(await app.isVisible('#ytCard'), 'the Allowed playlists card shows while youtube.com is blocked');
  notes.noteEmpty = await app.textContent('#ytNote'); await app.fill('#ytIn', `https://www.youtube.com/playlist?list=${JIT}`); await app.click('#ytAdd'); await wait(900);
  notes.added = await app.textContent('#ytNote'); ok(/open now/.test(notes.added), `the first playlist opens at once (${notes.added})`);
  await app.fill('#ytIn', 'https://www.youtube.com/watch?v=x&list=RDabcdefghijklmn'); await app.click('#ytAdd'); await wait(500); notes.mixError = await app.textContent('#ytErr'); ok(/Mixes/.test(notes.mixError), 'a Mix is refused with a reason');
  await app.fill('#ytIn', `https://www.youtube.com/playlist?list=${OTHER}`); await app.click('#ytAdd'); await wait(900); notes.pendingChip = await app.textContent('#ytList');
  ok(/Takes effect at/.test(notes.pendingChip) && /Cancel/.test(notes.pendingChip), 'a second playlist waits 3 hours, with a Cancel button'); await app.screenshot({ path: path.join(out, 'sites-card.png') }); await audit(app, 'Sites tab with allowed playlists');
  // the playlist page opens, and its name and count are recorded
  await visit(`https://www.youtube.com/playlist?list=${JIT}`, 3500); ok(!blocked() && /playlist/.test(at()), 'the allowed playlist page opens');
  notes.info = await sw.evaluate(() => chrome.storage.local.get('gateData').then(r => r.gateData.ytPlaylists.filter(p => !p.removed).map(p => [p.name, p.count])));
  ok(JSON.stringify(notes.info[0]) === JSON.stringify(['Free CCNA 200-301 Course', N]), `the name and video count are recorded (${JSON.stringify(notes.info)})`);
  // inside the playlist: videos open (by clicking, Next, and a long playlist's later videos); recommendations hidden, comments kept
  await click('Day 1'); ok(!blocked() && at().includes(`v=${vid(1)}`), 'a video of the playlist opens from the playlist page (no page load)');
  notes.hidden = { recs: await shown('#recs'), end: await shown('#endscreen'), card: await shown('#card'), comments: await shown('#comments'), panel: await shown('#playlist') };
  ok(!notes.hidden.recs && !notes.hidden.end && !notes.hidden.card, 'recommendations, end screens and cards are hidden'); ok(notes.hidden.comments && notes.hidden.panel, 'comments and the playlist list stay visible'); await yt.screenshot({ path: path.join(out, 'watch.png') });
  await click('Day 2'); ok(!blocked() && at().includes(`v=${vid(2)}`), 'moving to the next video in the playlist stays open');
  await visit(`https://www.youtube.com/watch?v=${vid(140)}&list=${JIT}&index=140`, 4000); ok(!blocked(), 'a late video of a long (150-video) playlist opens');
  // leaving the playlist is blocked, inside YouTube (no page load) and by address
  await click('a video linked in a comment', 2000); ok(blocked() && /why=playlist/.test(at()), 'a link in a comment that leaves the playlist is blocked');
  notes.lead = await yt.textContent('#lead'); ok(/Only your allowed playlists are open on YouTube/.test(notes.lead), 'the block page says why');
  await visit(`https://www.youtube.com/watch?v=${vid(3)}&list=${JIT}`); await yt.evaluate(() => document.querySelector('#recs a').click()); await wait(2000); /* hidden from view, so clicked from script, like autoplay would */ ok(blocked(), 'a recommended video (moving without a page load) is blocked');
  await visit(`https://www.youtube.com/watch?v=${vid(4)}&list=${JIT}`); await click('YouTube home', 2000); ok(blocked(), 'the home page is blocked');
  for (const u of ['https://www.youtube.com/results?search_query=ccna', 'https://www.youtube.com/shorts/abcdefghijk', 'https://www.youtube.com/@JeremysITLab', `https://www.youtube.com/watch?v=${vid(5)}`, `https://www.youtube.com/playlist?list=${OTHER}`]) {
    await visit(u, 1500); ok(blocked(), `blocked: ${u}`); }
  await visit(`https://www.youtube.com/watch?v=notin12345&list=${JIT}`, 6000); ok(blocked(), 'a video that is not in the playlist is blocked even with the playlist\'s ID in its address');
  // the last video: autoplay does not move on
  await visit(`https://www.youtube.com/watch?v=${vid(N)}&list=${JIT}&index=${N}`, 3500); await yt.evaluate(() => document.getElementById('player').dispatchEvent(new Event('ended'))); await wait(2500);
  ok(!blocked() && at().includes(`v=${vid(N)}`), 'when the playlist ends, autoplay stops instead of moving to something new');
  // Focus Mode: no adding, but removing works at once
  await api('start', { ms: 25 * 60000 }); await wait(600); const add = await api('ytAdd', 'PLabcdefghij1234567890'); ok(!add.ok && /Focus Mode/.test(add.error), 'no adding during Focus Mode');
  await app.reload(); await wait(900); await app.click('#tab-sites'); await wait(400); notes.focusNote = await app.textContent('#ytNote'); ok(/during Focus Mode/.test(notes.focusNote) && await app.isDisabled('#ytAdd'), 'the add box says why during Focus Mode');
  const rm = await api('ytRemove', JIT); ok(rm.ok, 'removing works during Focus Mode'); await wait(800);
  await visit(`https://www.youtube.com/playlist?list=${JIT}`, 1500); ok(blocked(), 'a removed playlist is blocked at once');
} catch (e) { errors.push('check script: ' + e.message); }
await ctx.close(); srv.close();
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ errors, notes }, null, 1));
console.log(errors.length ? `YouTube check failed:\n- ${errors.join('\n- ')}` : 'YouTube check passed'); process.exit(errors.length ? 1 : 0);
