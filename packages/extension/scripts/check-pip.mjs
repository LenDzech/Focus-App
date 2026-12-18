// Real-browser check of the in-page countdown: loads the built extension into Chromium, starts a session from the popup page,
// then drives the overlay on an ordinary web page with the mouse and keyboard, across navigation and a browser restart.
// Run: node scripts/check-pip.mjs <out-dir>   (under xvfb-run on a machine without a display)
import { createRequire } from 'node:module'; import * as http from 'node:http'; import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const require = createRequire(import.meta.url), { chromium } = require('playwright');
const ext = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'dist'), out = path.resolve(process.argv[2] ?? 'pip-check'); fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-profile-')), errors = [], notes = {};
const ok = (cond, msg) => { if (!cond) errors.push(msg); };
const wait = ms => new Promise(r => setTimeout(r, ms));
// an ordinary page with its own high z-index header and a lot of content
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><title>${q.url}</title><style>body{font:16px Georgia;margin:0}header{position:fixed;inset:0 0 auto;height:60px;background:#c33;z-index:99999;color:#fff;padding:16px}main{padding:80px 24px}</style><header>A busy site ${q.url}</header><main>${'<p>Lorem ipsum dolor sit amet. <a href="#">link</a></p>'.repeat(40)}</main>`); });
await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;

const launch = () => chromium.launchPersistentContext(profile, { headless: false, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
const workerOf = async ctx => ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
const store = (sw, k) => sw.evaluate(k => chrome.storage.local.get(k).then(r => r[k]), k);
const box = async page => ((await page.locator('focus-timer-overlay').count()) ? page.locator('focus-timer-overlay').boundingBox({ timeout: 3000 }) : null);
/** The browser's accessibility tree (it includes the overlay's closed shadow root): "role:name" per node, with focused nodes marked. */
const axNodes = async page => { const cdp = await page.context().newCDPSession(page); const { nodes } = await cdp.send('Accessibility.getFullAXTree'); await cdp.detach();
  return nodes.filter(n => !n.ignored).map(n => ({ role: n.role?.value, name: n.name?.value ?? '', focused: (n.properties ?? []).some(p => p.name === 'focused' && p.value?.value) })); };
const ax = async page => (await axNodes(page)).map(n => `${n.role}:${n.name}`).join('\n');
const shot = (page, name) => page.screenshot({ path: path.join(out, name + '.png') });

let ctx = await launch(), sw = await workerOf(ctx); const id = new URL(sw.url()).host; notes.extensionId = id;
try {
  const site = await ctx.newPage(); await site.goto(base + '/article'); await wait(800);
  ok(!(await box(site)), 'no overlay before any session');
  // 1. start from the toolbar popup, then dismiss it
  const popup = await ctx.newPage(); await popup.goto(`chrome-extension://${id}/popup.html`); await popup.click('#start'); await wait(400);
  ok(await popup.locator('#showRow').isHidden(), 'Show timer is not offered while the overlay is visible'); ok(!(await popup.locator('#popout').count()), 'the popup has no Pop out button');
  notes.soundPlayer = await sw.evaluate(() => chrome.offscreen.hasDocument()); ok(notes.soundPlayer === true, 'starting a session opens the sound player (offscreen document) for its cue'); await popup.close();
  await site.bringToFront(); await wait(900);
  let b = await box(site); notes.mini = b; await shot(site, 'mini');
  ok(b && Math.round(b.width) === 216 && Math.round(b.height) === 56, `starts as the compact pill (216x56), got ${JSON.stringify(b)}`);
  ok(b && Math.round(b.x) === 1280 - 216 - 16 && Math.round(b.y) === 800 - 56 - 16, 'pill starts in the bottom-right corner');
  let tree = await ax(site); ok(/Expand the timer/.test(tree) && /Focus timer/.test(tree), 'pill exposes its controls to assistive technology');
  ok(!/Pause|Stop Focus Mode/.test(tree), 'the pill shows only ring, time, FOCUS and the chevron');
  const pt1 = await store(sw, 'pipTimer');
  // 2. expand with one click on the chevron
  await site.mouse.click(b.x + b.width - 8 - 16, b.y + b.height / 2); await wait(500);
  b = await box(site); notes.expanded = b; await shot(site, 'expanded'); tree = await ax(site);
  ok(b && Math.round(b.width) === 380 && Math.round(b.height) === 244, `expands to 380x244, got ${JSON.stringify(b)}`);
  for (const n of ['Pause', 'Rewind', 'Stop Focus Mode', 'Collapse to the compact timer', 'Hide the timer']) ok(tree.includes(n), `expanded panel has "${n}"`);
  ok(JSON.stringify(await store(sw, 'pipTimer')) === JSON.stringify(pt1), 'expanding did not touch the timer');
  // 3. drag it; both modes share the anchor
  await site.mouse.move(b.x + 40, b.y + 30); await site.mouse.down(); await site.mouse.move(b.x - 300, b.y - 250, { steps: 8 }); await site.mouse.up(); await wait(400);
  const moved = await box(site), pos = (await store(sw, 'pip')).pos; notes.dragged = { moved, pos };
  ok(pos && Math.abs(pos.x - moved.x) < 2 && Math.abs(pos.y - moved.y) < 2 && moved.x < b.x - 250, 'dragging moves it and saves the place');
  // 4. Pause / Resume / Rewind with the mouse
  const tl = await box(site); await site.mouse.click(tl.x + 70, tl.y + tl.height - 30); await wait(400); ok((await store(sw, 'pipTimer')).status === 'paused', 'Pause pauses');
  await shot(site, 'expanded-paused'); await site.mouse.click(tl.x + 70, tl.y + tl.height - 30); await wait(400); ok((await store(sw, 'pipTimer')).status === 'running', 'Resume resumes');
  // 5. collapse; same anchor
  tree = await ax(site); await site.keyboard.press('Escape');
  const before = await box(site); await site.mouse.click(before.x + before.width - 12 - 32 - 4 - 16, before.y + 12 + 18); await wait(500);
  const mini2 = await box(site); ok(Math.round(mini2.width) === 216 && Math.abs(mini2.x - before.x) < 2 && Math.abs(mini2.y - before.y) < 2, `collapse returns to the pill at the same anchor (${JSON.stringify(before)} -> ${JSON.stringify(mini2)})`);
  ok((await store(sw, 'pipTimer')).status === 'running', 'collapsing did not pause');
  // 6. keyboard: reach it with Tab, move with arrows, expand with Enter, focus lands on Collapse
  await site.focus('body'); let reached = false; for (let i = 0; i < 80 && !reached; i++) { await site.keyboard.press('Tab'); reached = await site.evaluate(() => document.activeElement?.localName === 'focus-timer-overlay'); }
  ok(reached, 'Tab reaches the timer'); const k0 = await box(site); await site.keyboard.press('ArrowLeft'); await site.keyboard.press('ArrowUp'); await wait(300); const k1 = await box(site);
  ok(Math.round(k0.x - k1.x) === 16 && Math.round(k0.y - k1.y) === 16, 'arrow keys move it');
  await site.keyboard.press('Tab'); await site.keyboard.press('Enter'); await wait(500); ok(Math.round((await box(site)).width) === 380, 'Enter on the chevron expands');
  const focused = (await axNodes(site)).filter(n => n.focused).map(n => n.name); notes.focusAfterExpand = focused;
  ok(focused.some(n => /Collapse/.test(n)), 'focus moves to the collapse control after expanding');
  // 7. it follows navigation and other tabs
  await site.goto(base + '/another-page'); await wait(900); const nav = await box(site); ok(nav && Math.round(nav.width) === 380 && Math.abs(nav.x - k1.x) < 2, 'same mode and place after navigating');
  const other = await ctx.newPage(); await other.goto(base + '/second-tab'); await wait(900); ok(!!(await box(other)), 'shown in other tabs too');
  { // side-by-side panes: moving and collapsing the countdown in one tab leaves the other tab's where it was
    const a0 = await site.bringToFront().then(() => box(site)); await other.bringToFront(); const o0 = await box(other);
    await other.mouse.move(o0.x + 40, o0.y + 30); await other.mouse.down(); await other.mouse.move(o0.x - 200, o0.y - 120, { steps: 6 }); await other.mouse.up(); await wait(400);
    const o1 = await box(other); await site.bringToFront(); await wait(600); const a1 = await box(site); notes.panes = { a0, a1, o0, o1 };
    ok(o1.x < o0.x - 150 && Math.abs(a1.x - a0.x) < 2 && Math.abs(a1.y - a0.y) < 2 && Math.round(a1.width) === Math.round(a0.width), 'dragging the countdown in one pane does not move the other pane\'s'); }
  await other.close();
  // 8. resize the viewport: kept on screen
  await site.setViewportSize({ width: 420, height: 300 }); await wait(400); const small = await box(site);
  ok(small && small.x >= 0 && small.y >= 0 && small.x + small.width <= 420 && small.y + small.height <= 300, `stays on screen in a small window (${JSON.stringify(small)})`);
  await site.setViewportSize({ width: 1280, height: 800 }); await wait(400); ok(Math.abs((await box(site)).x - k1.x) < 2, 'returns to its place when the window grows');
  // 9. dark appearance from the extension's Settings
  await sw.evaluate(() => chrome.storage.local.set({ appearance: { style: 'calm', palette: 'indigo', theme: 'dark' } })); await wait(400); await shot(site, 'expanded-dark-indigo');
  await sw.evaluate(() => chrome.storage.local.set({ appearance: { style: 'bold', palette: 'default', theme: 'light' } })); await wait(400); await shot(site, 'expanded-bold');
  // 10. X hides; the timer keeps running; Show timer in the popup restores mode, size and place
  const ex = await box(site); await site.mouse.click(ex.x + ex.width - 12 - 16, ex.y + 12 + 18); await wait(500);
  ok(!(await box(site)), 'X hides it'); ok((await store(sw, 'pipTimer')).status === 'running', 'the timer keeps running after X');
  const p2 = await ctx.newPage(); await p2.goto(`chrome-extension://${id}/popup.html`); await wait(1300); ok(await p2.locator('#showTimer').isVisible(), 'the popup offers Show timer'); await shot(p2, 'popup-show-timer');
  await p2.click('#showTimer'); await wait(500); await p2.close(); await site.bringToFront(); await wait(700);
  const back = await box(site); ok(back && Math.round(back.width) === 380 && Math.abs(back.x - ex.x) < 2 && Math.abs(back.y - ex.y) < 2, 'Show timer restores the same mode, size and place');
  // 11. browser restart: visible before -> visible after
  await ctx.close(); ctx = await launch(); sw = await workerOf(ctx); let page = await ctx.newPage(); await page.goto(base + '/after-restart'); await wait(1200);
  ok(!!(await box(page)), 'after a restart, it is back because it was visible'); await shot(page, 'after-restart');
  const r = await box(page); await page.mouse.click(r.x + r.width - 12 - 16, r.y + 12 + 18); await wait(400);
  await ctx.close(); ctx = await launch(); sw = await workerOf(ctx); page = await ctx.newPage(); await page.goto(base + '/after-second-restart'); await wait(1200);
  ok(!(await box(page)), 'after a restart, it stays hidden when X was used'); ok((await store(sw, 'pipTimer')).status === 'running', 'the session is still running');
  // 12. Stop ends Focus Mode
  const p3 = await ctx.newPage(); await p3.goto(`chrome-extension://${id}/popup.html`); await p3.click('#showTimer'); await p3.close(); await page.bringToFront(); await wait(700);
  const s = await box(page); await page.mouse.click(s.x + s.width - 14 - 20, s.y + s.height - 12 - 18); await wait(600);
  ok((await store(sw, 'pipTimer')).status === 'idle' && !(await box(page)), 'Stop ends Focus Mode and removes the timer');
  // 12b. a break: the countdown counts the break down with a BREAK label and the break-ring colour (drawn from the stored timer copy,
  //      as the worker publishes it when a session it was showing for ends in a break)
  { const now = Date.now(), brk = { startedAt: now - 60000, until: now + 240000, pausedMs: null, lengthMs: 300000, auto: true };
    await sw.evaluate(({ brk }) => chrome.storage.local.get(['pip', 'pipTimer']).then(r => chrome.storage.local.set({ pip: { ...r.pip, visibleFor: brk.startedAt, mode: 'mini' }, pipTimer: { ...r.pipTimer, status: 'idle', endsAt: null, remainingMs: null, startedAt: null, brk }, pipTabs: {}, appearance: { style: 'calm', palette: 'default', theme: 'light', breakRing: 'accent' } })), { brk });
    await wait(900); const bm = await box(page); ok(bm && Math.round(bm.width) === 216, 'a break shows the compact countdown'); await shot(page, 'break-mini');
    let t = await ax(page); ok(/Break timer: 4 minutes left/.test(t), 'the break countdown is labelled as a break: ' + (t.match(/(Focus|Break) timer[^\n]*/) || [''])[0]);
    await sw.evaluate(() => chrome.storage.local.get('pip').then(r => chrome.storage.local.set({ pip: { ...r.pip, mode: 'expanded' } }))); await wait(700); await shot(page, 'break-expanded'); t = await ax(page); // set in storage like the break itself (the worker did not start this break)
    notes.breakTree = t.split('\n').filter(x => /button/.test(x)); ok(/End break/.test(t) && /button:Pause/.test(t) && !/Stop Focus Mode/.test(t) && !/Rewind/.test(t), 'during an automatic break: Pause and End break, no Stop or Rewind');
    await sw.evaluate(() => chrome.storage.local.get('appearance').then(r => chrome.storage.local.set({ appearance: { ...r.appearance, breakRing: 'blend' } }))); await wait(500); await shot(page, 'break-expanded-blend');
    await sw.evaluate(() => chrome.storage.local.set({ pip: { visibleFor: null, mode: 'mini', pos: null, size: { w: 380, h: 244 } }, pipTimer: { status: 'idle', endsAt: null, remainingMs: null, originalMs: 0, startedAt: null, rewindMs: 300000, brk: null } })); await wait(600);
    ok(!(await box(page)), 'the countdown goes when the break is over'); }
  // 13. pages the browser does not let extensions draw on
  const ntp = await ctx.newPage(); await ntp.goto('chrome://version'); notes.browserPageHasOverlay = !!(await ntp.locator('focus-timer-overlay').count());
} catch (e) { errors.push('check script: ' + (e.stack || e.message)); }
await ctx.close().catch(() => {}); srv.close(); fs.rmSync(profile, { recursive: true, force: true });
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ errors, notes }, null, 1));
console.log(errors.length ? 'FAILED:\n- ' + errors.join('\n- ') : 'Countdown check passed in Chromium (' + Object.keys(notes).length + ' notes).');
process.exit(errors.length ? 1 : 0);
