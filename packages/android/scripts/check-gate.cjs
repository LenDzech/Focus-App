// Phone gate pages in Chromium at Pixel size: an app on the list is gated by name, appears in the quiz's menu, and cannot be removed while gated.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
const www = path.resolve(__dirname, '..', 'www'), shots = process.argv.at(-1), w8 = ms => new Promise(r => setTimeout(r, ms)), out = { errors: [] };
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 412, height: 915, show: false, webPreferences: { partition: 'persist:gatecheck' } });
  win.webContents.on('console-message', (_e, level, msg, line, src) => { if (level >= 3) out.errors.push(`${path.basename(src || '')}:${line} ${msg}`); });
  const js = c => win.webContents.executeJavaScript(c), shot = async n => fs.writeFileSync(path.join(shots, n + '.png'), (await win.webContents.capturePage()).toPNG());
  try {
    await win.webContents.session.clearStorageData();
    await win.loadURL('file://' + path.join(www, 'app.html') + '#sites'); await js('window.__ready'); await w8(800);
    await js("window.focusBlock.add({ pkg: 'com.instagram.android', label: 'Instagram' }).then(() => true)"); await w8(700);
    out.list = await js("[...document.querySelectorAll('#appList li strong')].map(x => x.textContent)"); out.setup = await js("document.getElementById('blockState').textContent");
    await shot('phone-sites-blocking');
    out.remove = await js("window.focusBlock.remove('com.instagram.android').then(() => 'removed', e => e.message)");
    await js("document.getElementById('tab-quiz').click()"); await w8(500);
    out.quizMenu = await js("[...document.getElementById('quizSite').options].map(o => o.value + '=' + o.textContent)");
    await win.loadURL('file://' + path.join(www, 'blocked.html') + '?site=app:com.instagram.android&url=https://app.focus.invalid/com.instagram.android'); await js('window.__ready'); await w8(1500);
    out.gateTitle = await js("document.getElementById('title').textContent"); out.gateRoutes = await js("[...document.querySelectorAll('#routes li')].map(li => li.textContent)");
    await shot('phone-gate-app');
    const st = await js("chrome.storage.local.get('gateData').then(r => r.gateData.interceptions.map(i => i.site))"); out.interceptions = st;
  } catch (e) { out.errors.push('check: ' + e.message); }
  fs.writeFileSync(path.join(shots, 'gate-check.json'), JSON.stringify(out, null, 1)); app.quit();
});
