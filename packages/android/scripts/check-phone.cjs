// Opens the phone pages in Chromium at Pixel size and checks them: no script errors, the Today timer works, a running timer and saved
// data survive moving between pages and a restart, the bottom bar links work, and the Appearance choices apply. Screenshots go to argv dir.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
const www = path.resolve(__dirname, '..', 'www'), shots = process.argv.at(-1), w8 = ms => new Promise(r => setTimeout(r, ms)), out = { errors: [] };
app.on('window-all-closed', () => { /* keep running between the two windows of the restart step */ });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 412, height: 915, show: false, webPreferences: { partition: 'persist:phonecheck' } });
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3 || /Refused|Uncaught/.test(msg)) out.errors.push(`${path.basename(src || '')}:${line} ${msg}`); });
  const js = c => win.webContents.executeJavaScript(c), shot = async n => fs.writeFileSync(path.join(shots, n + '.png'), (await win.webContents.capturePage()).toPNG());
  const open = async f => { await win.loadURL('file://' + path.join(www, f)); await js('window.__ready'); await w8(1300); };
  try {
    await win.webContents.session.clearStorageData();
    await open('index.html'); await shot('phone-today');
    out.nav = await js("[...document.querySelectorAll('.pnav a')].map(a => a.textContent + '>' + a.getAttribute('href'))");
    out.idle = await js("document.getElementById('time').firstChild.nodeValue");
    await js("document.getElementById('start').click()"); await w8(2300);
    out.running = await js("document.getElementById('status').textContent");
    await w8(800); out.plan = await js("(() => { const p = JSON.parse(localStorage.getItem('CapacitorStorage.focus:notifyPlan') || 'null'); return p && { phases: p.phases.length, kind: p.phases[0] && p.phases[0].kind, alertTitles: p.alerts.slice(0, 1).map(a => a.title) }; })()");
    await js("document.querySelector('.pnav a[href=\"app.html#quiz\"]').click()"); await w8(2000); await js('window.__ready'); await w8(800);
    out.onApp = await js("location.pathname.endsWith('app.html') && document.getElementById('pageTitle').textContent"); await shot('phone-quiz');
    out.barTabs = await js("[...document.querySelectorAll('.side .navlink, .side [role=tab]')].map(b => b.textContent)");
    out.barAtBottom = await js("(() => { const r = document.querySelector('.side').getBoundingClientRect(); return Math.round(r.bottom) === innerHeight && r.height < 90; })()");
    await js("document.getElementById('tab-settings').click()"); await w8(500); await shot('phone-settings');
    await js("document.querySelector('#appearanceCard > summary').click(); ['apFinish=glassBlend', 'apPalette=blush'].forEach(x => { const [n, v] = x.split('='); document.querySelector('input[name=' + n + '][value=' + v + ']').click(); }); true"); await w8(800);
    await shot('phone-settings-glass-blush');
    await js("document.querySelectorAll('#setList > details').forEach(d => { d.open = /Desktop app sync/.test(d.querySelector('h2').textContent); }); document.getElementById('pairTypeOpen').click(); true"); await w8(300);
    await js("document.getElementById('pairCode').value = 'abc'; document.getElementById('pairTypeGo').click(); true"); await w8(500);
    out.pairUi = await js("({ scan: !!document.getElementById('pairScan').checkVisibility(), typed: document.getElementById('pairType').checkVisibility(), msg: document.getElementById('pairMsg').textContent, cls: document.getElementById('pairMsg').className, paired: document.getElementById('pairDone').hidden === false })");
    await shot('phone-desktop-sync');
    await js("document.querySelectorAll('#setList > details').forEach(d => { d.open = d.id === 'notifyCard'; }); true"); await w8(300);
    out.notify = await js("({ shown: document.getElementById('ntTimer').checkVisibility(), on: ['ntTimer','ntAlerts','ntRem','ntMat'].map(i => document.getElementById(i).checked) })");
    await js("document.getElementById('ntRem').click(); document.getElementById('ntPause').click(); true"); await w8(500);
    out.notifyAfter = await js("({ prefs: JSON.parse(localStorage.getItem('CapacitorStorage.focus:phoneNotify')), pause: document.getElementById('ntPause').textContent })");
    await shot('phone-notifications');
    await js("document.getElementById('tab-sites').click()"); await w8(400); out.note = await js("document.querySelector('.phonenote') && document.querySelector('.phonenote').checkVisibility()"); await shot('phone-sites');
    await js("document.querySelector('.side .navlink').click()"); await w8(1800); await js('window.__ready'); await w8(1300);
    out.back = await js("location.pathname.endsWith('index.html') && document.getElementById('status').textContent");
    out.look = await js("document.documentElement.dataset.finish + '/' + document.documentElement.dataset.palette"); await shot('phone-today-running-glass-blush');
    await js('window.__focusFlush()'); win.destroy(); await w8(600); // "restart the app": a new window over the same storage
    const w2 = new BrowserWindow({ width: 412, height: 915, show: false, webPreferences: { partition: 'persist:phonecheck' } });
    await w2.loadURL('file://' + path.join(www, 'index.html')).catch(async e => { out.firstLoad = e.message; await w8(500); await w2.loadURL('file://' + path.join(www, 'index.html')); }); await w2.webContents.executeJavaScript('window.__ready'); await w8(1500);
    out.afterRestart = await w2.webContents.executeJavaScript("document.getElementById('status').textContent + '|' + document.getElementById('time').firstChild.nodeValue");
    out.prefKeys = await w2.webContents.executeJavaScript("Object.keys(localStorage).filter(k => k.includes('focus:')).length");
    await w2.webContents.executeJavaScript("document.getElementById('stop').click()"); await w8(800);
    await w2.webContents.executeJavaScript("window.__focusFlush()");
  } catch (e) { out.errors.push('check: ' + e.message); }
  fs.writeFileSync(path.join(shots, 'phone-check.json'), JSON.stringify(out, null, 1)); app.quit();
});
