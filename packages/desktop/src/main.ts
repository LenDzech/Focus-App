import { createRequire } from 'node:module';
import * as C from '@focus/core';
import { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, nativeTheme, screen, powerMonitor, Notification, dialog, safeStorage, desktopCapturer, clipboard } from 'electron';
import { ScreenCheckService } from './screenCheckService';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
import { StudyService, FileBlobs, emptyStudy, type SecretStore } from './study'; import { handleStudyAction } from './studyActions'; import { createOcr } from './ocr'; import { ChallengeService } from './challengeService'; import { PracticeService, emptyPractice } from './practiceService'; import { getActiveWindow, activeWindowSupport, stopActiveWindowWatcher } from './activeWindow';
import * as http from 'node:http'; import { spawn } from 'node:child_process'; import { Updater, type Kind as UpdateKind } from './updater'; import { net, shell } from 'electron';
import { Engine, type WidgetMode } from './engine'; import { handleAction } from './actions'; import { FileStore } from './store'; import { clampBounds, miniBounds, shrinkBigWidget, WIDGET_MIN, WIDGET_MINI } from './bounds';
import { detectCompat, fullCompat } from './compat'; import { findPython, runCode } from './codeRunner'; import { startHostLink, type HostLink } from './hostLink'; import { startPhoneLink, type PhoneLink } from './phoneLink'; import { ipcPaths } from './ipcPaths'; import { registerNativeHost, type Reg } from './registration'; import { linuxDesktopEntry, stableLaunch } from './autostart';

// Wayland: GNOME ignores always-on-top from native Wayland windows, so run through XWayland (to be verified on real Ubuntu).
if (process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || process.env.WAYLAND_DISPLAY)) app.commandLine.appendSwitch('ozone-platform', 'x11');
// Only one Focus may run. A second launch (desktop icon, Start menu, autostart) brings the running one forward ('second-instance')
// and ends at once, before it creates a tray icon, windows or the browser-connection pipe, which the first copy owns.
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.exit(0);
// Windows: the installer gives the Start menu shortcut this ID; notifications only show when the running app uses the same one.
if (process.platform === 'win32') app.setAppUserModelId('com.focusapp.desktop');

let updater: Updater | null = null; let promptWin: BrowserWindow | null = null, confirmWin: BrowserWindow | null = null, dismissedCue = 0, lastCue = 0, lastOffer = ''; let main: BrowserWindow | null = null, widget: BrowserWindow | null = null, tray: Tray | null = null, quitting = false;
let screenChecks: ScreenCheckService; let engine: Engine; let study: StudyService; let challenges: ChallengeService; let practice: PracticeService; let practiceSupport = { supported: false, reason: 'Checking...' }; let smokeWin: { process: string; title: string } | null = { process: 'code', title: 'main.py - Visual Studio Code' }; const ocr = createOcr(); let registrations: Reg[] = [];
app.setPath('userData', ipcPaths(process.platform, process.env, os.homedir()).dir); // same folder the native host uses
const web = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true };
// Sounds play from a hidden window that is never throttled, so lead-in beats stay evenly spaced while Focus sits in the tray.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
let soundWin: BrowserWindow | null = null; let forestWin: BrowserWindow | null = null; let hostLink: HostLink | null = null, phoneLink: PhoneLink | null = null;
function createSoundWindow() { soundWin = new BrowserWindow({ show: false, width: 200, height: 100, skipTaskbar: true, title: 'Focus sounds', webPreferences: { ...web, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } }); soundWin.loadFile(page('sound.html')); soundWin.on('closed', () => { soundWin = null; }); }
const page = (f: string) => path.join(__dirname, '..', 'renderer', f);

function icon(active: boolean, screenOn = false) { // procedurally drawn ring: indigo while Focus Mode is active, grey otherwise; an amber dot while screen checks are on
  const n = 32, buf = Buffer.alloc(n * n * 4), [r, g, b] = active ? [74, 74, 200] : [120, 120, 140];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5), on = d <= 14 && d >= 8, dot = screenOn && Math.hypot(x - 25, y - 25) <= 6, o = (y * n + x) * 4;
    if (dot) { buf[o] = 20; buf[o + 1] = 150; buf[o + 2] = 235; buf[o + 3] = 255; continue; }
    buf[o] = b; buf[o + 1] = g; buf[o + 2] = r; buf[o + 3] = on ? 255 : 0;
  }
  return nativeImage.createFromBitmap(buf, { width: n, height: n });
}
const fmt = (ms: number) => { const s = Math.ceil(ms / 1000), m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };

function applyAutostart(enabled: boolean) {
  const argv = stableLaunch({ packaged: app.isPackaged, execPath: process.execPath, appPath: app.getAppPath(), env: process.env });
  if (process.platform === 'linux') {
    const file = path.join(os.homedir(), '.config', 'autostart', 'focus-app.desktop');
    if (enabled) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, linuxDesktopEntry(argv)); } else fs.rmSync(file, { force: true });
  } else app.setLoginItemSettings({ openAtLogin: enabled, path: argv[0], args: [...argv.slice(1), '--hidden'] });
}

function showMain() { if (!main) createMain(); main!.show(); main!.focus(); }
function createMain(hidden = false) {
  main = new BrowserWindow({ width: 1200, height: 780, minWidth: 860, minHeight: 600, show: false, title: 'Focus', backgroundColor: nativeTheme.shouldUseDarkColors ? '#181A20' : '#F4F5F8', webPreferences: web });
  main.setMenuBarVisibility(false); main.loadFile(page('main.html'));
  main.once('ready-to-show', () => { if (!hidden) main!.show(); });
  main.on('close', e => { if (!quitting) { e.preventDefault(); main!.hide(); } }); // closing minimizes to tray
}
/** Your whole forest, in its own window (one at a time; the Today card pauses its picture while this is open). */
function openForest() {
  if (forestWin && !forestWin.isDestroyed()) { if (forestWin.isMinimized()) forestWin.restore(); forestWin.focus(); return; }
  forestWin = new BrowserWindow({ width: 1200, height: 780, minWidth: 860, minHeight: 560, show: false, title: 'Your forest', backgroundColor: nativeTheme.shouldUseDarkColors ? '#181A20' : '#F4F5F8', webPreferences: web });
  forestWin.setMenuBarVisibility(false); forestWin.loadFile(page('forest.html')); forestWin.once('ready-to-show', () => forestWin?.show());
  forestWin.on('closed', () => { forestWin = null; broadcast(); }); broadcast();
}
/** Bounds for the widget's current mode: the expanded panel keeps its own size and spot, the compact pill a preset size and its own spot. */
function widgetBoundsFor(mode: WidgetMode) {
  const displays = screen.getAllDisplays().map(d => d.workArea), expanded = clampBounds(engine.s.settings.widgetBounds, displays);
  return mode === 'mini' ? miniBounds(engine.s.settings.widgetMiniPos, expanded, displays) : expanded;
}
function toggleWidget() {
  if (!engine.s.settings.widgetSized) engine.updateSettings({ widgetSized: true, widgetBounds: shrinkBigWidget(engine.s.settings.widgetBounds) }); // undo 0.2.4's bigger default once
  if (widget && !widget.isDestroyed()) { widget.close(); return; }
  const mode = engine.s.settings.widgetMode, b = widgetBoundsFor(mode), min = mode === 'mini' ? WIDGET_MINI : WIDGET_MIN;
  // Transparent so the pill and the panel keep their rounded shapes; the page draws the surface.
  widget = new BrowserWindow({ ...b, minWidth: min.width, minHeight: min.height, frame: false, transparent: true, backgroundColor: '#00000000', alwaysOnTop: true, resizable: mode !== 'mini', maximizable: false, skipTaskbar: true, title: 'Focus widget', webPreferences: web });
  widget.setAlwaysOnTop(true, 'screen-saver'); widget.loadFile(page('widget.html'));
  let t: NodeJS.Timeout; const save = () => { clearTimeout(t); t = setTimeout(() => { if (!widget || widget.isDestroyed()) return; const r = widget.getBounds();
    engine.updateSettings(engine.s.settings.widgetMode === 'mini' ? { widgetMiniPos: { x: r.x, y: r.y } } : { widgetBounds: r }); }, 400); };
  widget.on('move', save); widget.on('resize', save); widget.on('closed', () => { widget = null; });
}
/** Mini <-> expanded. Only the window changes; the Focus timer is not touched. */
function setWidgetMode(mode: WidgetMode) {
  engine.updateSettings({ widgetMode: mode }); if (!widget || widget.isDestroyed()) return;
  const b = widgetBoundsFor(mode), min = mode === 'mini' ? WIDGET_MINI : WIDGET_MIN;
  widget.setMinimumSize(Math.min(min.width, b.width), Math.min(min.height, b.height)); widget.setResizable(mode !== 'mini'); widget.setBounds(b); widget.setMinimumSize(min.width, min.height);
}
const notifiedCheers = new Set<string>();
function notify(title: string, body: string) { if (Notification.isSupported()) new Notification({ title, body, silent: false }).show(); }
/** Focus reminder. Windows toasts and Linux notification servers show an image, so there it carries the message's 3D artwork
 *  (Microsoft Fluent Emoji, MIT, shipped in renderer/reminders); elsewhere, or if the image is missing, the plain emoji goes in the title. */
function reminderNotification(m: C.ReminderMessage) {
  const file = path.join(__dirname, '..', 'renderer', 'reminders', `${m.art}.png`), img = (process.platform === 'win32' || process.platform === 'linux') && fs.existsSync(file) ? nativeImage.createFromPath(file) : null;
  const art = img && !img.isEmpty() ? img : null;
  return { options: { title: art ? m.title : `${m.emoji} ${m.title}`, body: m.body, silent: false, ...(art ? { icon: art } : {}) }, art: !!art };
}
/** A material reminder; clicking it opens the quiz for the current material. */
function showMaterialReminder(m: { title: string; body: string }) {
  if (!Notification.isSupported()) return; const n = new Notification({ title: m.title, body: m.body, silent: false });
  n.on('click', () => { showMain(); const w = main!.webContents, go = () => w.send('focus:open', { view: 'quiz' }); if (w.isLoading()) w.once('did-finish-load', go); else go(); }); n.show();
}
/** Challenge reminder (Settings > Challenges, on by default): hourly while challenges wait; opens the Challenges tab. */
function showChallengeReminder(m: { title: string; body: string }) {
  if (!Notification.isSupported()) return; const n = new Notification({ title: m.title, body: m.body, silent: false });
  n.on('click', () => { showMain(); const w = main!.webContents, go = () => w.send('focus:open', { view: 'challenges' }); if (w.isLoading()) w.once('did-finish-load', go); else go(); }); n.show();
}
/** Practice reminder (Settings > Practice reminder, off by default): opens the Practice tab. */
function showPracticeReminder(m: { title: string; body: string }) {
  if (!Notification.isSupported()) return; const n = new Notification({ title: m.title, body: m.body, silent: false });
  n.on('click', () => { showMain(); const w = main!.webContents, go = () => w.send('focus:open', { view: 'practice' }); if (w.isLoading()) w.once('did-finish-load', go); else go(); }); n.show();
}
function showReminder(m: C.ReminderMessage) {
  if (!Notification.isSupported()) return; const n = new Notification(reminderNotification(m).options);
  n.on('click', () => showMain()); n.show();
}
function managePrompt(snap: ReturnType<Engine['snapshot']>) {
  if (snap.idlePrompt && !promptWin) {
    promptWin = new BrowserWindow({ width: 400, height: 330, frame: false, alwaysOnTop: true, resizable: false, minimizable: false, skipTaskbar: true, center: true, title: 'Still there?', backgroundColor: nativeTheme.shouldUseDarkColors ? '#20232B' : '#FFFFFF', webPreferences: web });
    promptWin.setAlwaysOnTop(true, 'screen-saver'); promptWin.loadFile(page('prompt.html')); promptWin.on('closed', () => { promptWin = null; });
  } else if (!snap.idlePrompt && promptWin) { promptWin.close(); promptWin = null; }
  // a due schedule asks before starting; closing the window leaves the question answerable from the main window, widget and tray
  if (snap.schedulePrompt && !confirmWin && dismissedCue !== lastCue) {
    confirmWin = new BrowserWindow({ width: 420, height: 330, frame: false, alwaysOnTop: true, resizable: false, minimizable: false, skipTaskbar: true, center: true, title: 'Start Focus?', backgroundColor: nativeTheme.shouldUseDarkColors ? '#20232B' : '#FFFFFF', webPreferences: web });
    confirmWin.setAlwaysOnTop(true, 'screen-saver'); confirmWin.loadFile(page('confirm.html'));
    confirmWin.on('closed', () => { confirmWin = null; if (engine.snapshot().schedulePrompt) dismissedCue = lastCue; });
  } else if (!snap.schedulePrompt && confirmWin) { const w = confirmWin; confirmWin = null; w.close(); }
}
function cues(snap: ReturnType<Engine['snapshot']>) {
  if (snap.schedulePromptAt && snap.schedulePromptAt !== lastCue && snap.schedulePrompt) { lastCue = snap.schedulePromptAt; notify('Scheduled Focus session', `Start your ${Math.round(snap.schedulePrompt.durationMs / 60000)}-minute session? Nothing starts until you confirm.`); }
  const key = snap.breakOffer ? `${snap.breakOffer.kind}-${snap.sessionsToday.length}` : '';
  if (key && key !== lastOffer) notify('Session complete', snap.breakOffer!.kind === 'short' ? 'Take a 5-minute break?' : 'Take a longer break?'); lastOffer = key;
}
function broadcast() {
  const snap: any = engine.snapshot(); cues(snap); managePrompt(snap);
  snap.updates = updater?.view() ?? null;
  const sc = screenChecks?.view(); snap.screenCheck = sc && sc.session ? { on: true, checking: sc.checking, kind: sc.session.kind } : { on: false, checking: false };
  // Session moments (start, finish, two in a row, break) appear on one window only: the floating timer when it is showing, else the main window.
  const visible = (w: BrowserWindow | null) => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  snap.cheerTarget = visible(widget) ? 'widget' : visible(main) ? 'main' : null;
  if (!snap.cheerTarget) for (const c of snap.cheers ?? []) if (c.kind === 'focus-pair' && !notifiedCheers.has(c.id)) { notifiedCheers.add(c.id); notify('Congratulations!', 'Two Focus sessions in a row today. Great rhythm.'); }
  snap.forestOpen = !!forestWin && !forestWin.isDestroyed(); snap.forestTrees = engine.core.d.sessions.reduce((n, x) => n + (x.outcome === 'completed' ? 1 : 0), 0) + (engine.core.d.practiceBook?.done?.length ?? 0) + (challenges ? challenges.checks().length : 0);
  for (const w of [main, widget, promptWin, confirmWin, soundWin, forestWin]) if (w && !w.isDestroyed()) w.webContents.send('focus:state', snap); // every open window gets live updates (countdowns included)
  if (tray) { tray.setImage(icon(snap.focusActive, snap.screenCheck.on)); tray.setToolTip((snap.focusActive ? `Focus ${snap.timer.status === 'paused' ? '(paused) ' : ''}${fmt(snap.remainingMs)}` : 'Focus - idle') + (snap.screenCheck.on ? ' · Screen checks ON' : '')); }
}
function buildTrayMenu() {
  const act = engine.snapshot().focusActive;
  tray!.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Focus', click: showMain }, { label: 'Show / hide floating widget', click: toggleWidget },
    ...(engine.snapshot().schedulePrompt ? [{ label: 'Start scheduled session now', click: () => engine.focus.confirmSchedule() }, { label: 'Skip today\'s scheduled session', click: () => engine.focus.dismissSchedule() }] : []),
    { label: act ? 'Stop Focus Mode' : 'Start Focus Mode', click: () => (act ? engine.stop() : engine.startFocus()) },
    { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
}

app.whenReady().then(() => {
  if (!primaryInstance) return;
  engine = new Engine(new FileStore(path.join(app.getPath('userData'), 'state.json')));
  nativeTheme.themeSource = engine.s.settings.theme; applyAutostart(engine.s.settings.startAtLogin); createSoundWindow();
  Menu.setApplicationMenu(null);
  // The AI key is encrypted with the operating system's secure storage. Where that is unavailable it is kept only in memory until you quit.
  const keyFile = path.join(app.getPath('userData'), 'ai-key.bin'); let memKey: string | null = null;
  const secrets: SecretStore = { get secure() { return safeStorage.isEncryptionAvailable(); },
    get: () => { if (memKey) return memKey; try { return safeStorage.decryptString(fs.readFileSync(keyFile)); } catch { return null; } },
    set: v => { memKey = v; if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(keyFile, safeStorage.encryptString(v), { mode: 0o600 }); },
    clear: () => { memKey = null; fs.rmSync(keyFile, { force: true }); } };
  study = new StudyService({ ocr, engine, store: new FileStore(path.join(app.getPath('userData'), 'study.json')), blobs: new FileBlobs(path.join(app.getPath("userData"), "materials")), secrets });
  challenges = new ChallengeService(study);
  void activeWindowSupport().then(r => { practiceSupport = r; });
  // Under the headless check there is no window manager or real input, so the probes are simulated there (FOCUS_SMOKE_DIR only).
  practice = new PracticeService({ store: new FileStore(path.join(app.getPath('userData'), 'practice.json')), core: engine.core, onChange: () => engine.ping(),
    runCode: (spec, code) => runCode(spec, code, { timeoutMs: 8000 }), ai: { info: () => study.aiInfo(), ask: (w, k, sys, u, c) => study.askForPractice(w, k, sys, u, c) },
    probe: { activeWindow: () => (process.env.FOCUS_SMOKE_DIR ? Promise.resolve(smokeWin) : getActiveWindow()), idleMs: () => (process.env.FOCUS_SMOKE_DIR ? 1000 : powerMonitor.getSystemIdleTime() * 1000), support: () => practiceSupport } });
  // Optional screen checks: the capture stays in memory, is read by the local OCR, and is wiped right after. Nothing is written to disk.
  const screenSupport = (): { supported: boolean; reason: string } => process.env.FOCUS_SMOKE_DIR ? { supported: true, reason: 'Simulated for this check.' }
    : process.platform === 'win32' ? { supported: true, reason: 'Windows: the screen is captured in memory and read on this computer.' }
    : process.platform === 'linux' && !(process.env.XDG_SESSION_TYPE === 'wayland' || process.env.WAYLAND_DISPLAY) ? { supported: true, reason: 'X11: the screen is captured in memory and read on this computer.' }
    : { supported: false, reason: process.platform === 'linux' ? 'Wayland asks you to pick the screen every time, so automatic checks are not possible there. Log in with an X11 session to use them.' : 'Screen checks are supported on Windows and Ubuntu (X11).' };
  screenChecks = new ScreenCheckService({ store: new FileStore(path.join(app.getPath('userData'), 'screen.json')), ocr, onChange: () => engine.ping(), support: screenSupport,
    capture: async () => { const d = screen.getPrimaryDisplay(), scale = Math.min(1, 1920 / (d.size.width * d.scaleFactor)); const [src] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor * scale), height: Math.round(d.size.height * d.scaleFactor * scale) } }); return src && !src.thumbnail.isEmpty() ? src.thumbnail.toPNG() : null; },
    currentSession: k => (k === 'focus' ? (engine.s.timer.status !== 'idle' ? `s${engine.s.timer.startedAt}` : null) : practice.s.session?.id ?? null),
    materialText: id => { const m = study.s.materials.find(x => x.id === id); return m ? { name: m.name, text: C.materialText(study.d.blobs.read(m.id)) } : null; } });
  const paths = ipcPaths(process.platform, process.env, os.homedir(), os.userInfo().username);
  hostLink = startHostLink(engine, paths, { onListenError: e => { registrations.push({ browser: 'All', status: 'error', message: `The browser connection could not start (${(e as NodeJS.ErrnoException).code ?? e.message}). Restart Focus; if it keeps happening, another program may be using it.` }); }, onOpen: (view, site) => { showMain(); main?.webContents.send('focus:open', { view, site }); }, onTabMatch: h => practice.reportTab(h), practiceHosts: () => practice.trackedHosts() });
  // Phone sync over Wi-Fi: listens only while a phone is paired or a pairing is in progress (Settings > Phone sync).
  phoneLink = startPhoneLink({ dir: app.getPath('userData'), hub: () => hostLink, onChange: v => engine.setPhoneSync(v), log: m => console.log('Phone sync:', m) }); engine.setPhoneSync(phoneLink.view());
  try { registrations = registerNativeHost({ platform: process.platform, home: os.homedir(), env: process.env, dir: paths.dir, electronPath: process.env.APPIMAGE || process.execPath, hostScript: path.join(__dirname, 'native-host.js') }); }
  catch (e: any) { registrations = [{ browser: 'All', status: 'error', message: `Could not register the browser connection: ${e.message}` }]; }
  { // Updates (Settings > Updates): the kind of install decides how an update is applied
    const kind: UpdateKind = (process.env.FOCUS_UPDATE_KIND as UpdateKind) || (!app.isPackaged ? 'dev' : process.platform === 'win32' ? 'windows' : process.env.APPIMAGE ? 'appimage' : 'deb');
    updater = new Updater({ api: !app.isPackaged ? process.env.FOCUS_UPDATE_FEED : undefined, dir: app.getPath('userData'), installed: app.getVersion(), kind, fetch: url => (!app.isPackaged && process.env.FOCUS_UPDATE_FEED ? fetch : net.fetch)(url, { headers: { 'User-Agent': 'Focus-App-updater', Accept: url.includes('api.github.com') ? 'application/vnd.github+json' : '*/*' } }), focusActive: () => engine.focus.active, changed: () => broadcast() }); }
  tray = new Tray(icon(false)); tray.on('click', showMain); buildTrayMenu();
  createMain(process.argv.includes('--hidden'));
  engine.subscribe(() => { broadcast(); buildTrayMenu(); });
  const idleOk = detectCompat(process.platform, process.env).find(i => i.id === 'idleDetection')?.status === 'ok'; engine.idleSupported = idleOk;
  let beat = 0; setInterval(() => { void practice.tick(); void screenChecks.tick(); if (++beat % 5 === 0) challenges.readiness(); if (beat > 30 && beat % 10 === 0 && !process.env.FOCUS_SMOKE_DIR) updater?.tick(); engine.tick(); if (!process.env.FOCUS_SMOKE_DIR) { const rm = engine.reminderTick(); if (rm) showReminder(rm.message); const br = engine.batchReminderTick(); if (br) showMaterialReminder(br); const pr = practice.reminderTick(engine.focus.active); if (pr) showPracticeReminder(pr); const cr = challenges.reminderTick(engine.focus.active); if (cr) showChallengeReminder(cr); } if (!process.env.FOCUS_SMOKE_DIR) engine.reportIdle(idleOk ? powerMonitor.getSystemIdleTime() * 1000 : null); broadcast(); }, 1000);
  ipcMain.handle('focus:state', () => engine.snapshot());
  ipcMain.handle('focus:compat', () => fullCompat({ platform: process.platform, env: process.env, frontWindow: () => activeWindowSupport(), screen: screenSupport,
    ocrData: () => { try { return fs.existsSync(createRequire(path.join(__dirname, 'x.js')).resolve('@tesseract.js-data/eng/4.0.0/eng.traineddata.gz')); } catch { return false; } }, python: findPython,
    secureStorage: () => safeStorage.isEncryptionAvailable(), notifications: () => Notification.isSupported(), browsers: () => registrations, extensions: () => engine.extensions }));
  ipcMain.handle('focus:action', (_e, name: string, arg: any) => {
    if (name === 'phonePair') return phoneLink ? phoneLink.startPairing().then(value => ({ ok: true, value }), (e: Error) => ({ ok: false, error: `Could not start pairing: ${e.message}` })) : { ok: false, error: 'Phone sync is not running.' };
    if (name === 'phonePairCancel') { phoneLink?.cancelPairing(); return { ok: true }; }
    if (name === 'phoneForget') return phoneLink?.forget(String(arg)) ? { ok: true } : { ok: false, error: 'That phone is not paired.' };
    if (name === 'openPlaylist') { const id = String(arg ?? ''); if (!/^[A-Za-z0-9_-]{10,64}$/.test(id)) return { ok: false, error: 'Not a playlist.' }; void shell.openExternal(`https://www.youtube.com/playlist?list=${id}`); return { ok: true }; } // opens in the default browser
    if (name === 'updatesCheck') return updater ? updater.check().then(value => ({ ok: true, value })) : { ok: false, error: 'Updates are not available.' };
    if (name === 'updatesEnabled') { updater?.setEnabled(!!arg); return { ok: true }; }
    if (name === 'updatesDownload') { const u = updater?.view().downloadUrl; if (u && /^https:\/\/github\.com\/LenDzech\/Focus-App\//.test(u)) void shell.openExternal(u); return { ok: true }; }
    if (name === 'updatesInstall') { const file = updater?.ready(); if (!file) return { ok: false, error: 'No update is ready.' }; if (engine.focus.active) return { ok: false, error: 'Finish or stop the Focus session first.' };
      try { if (process.platform === 'win32') { spawn(file, ['/S'], { detached: true, stdio: 'ignore' }).unref(); quitting = true; setTimeout(() => app.quit(), 300); } // the installer closes Focus, installs, and starts it again
        else { const target = process.env.APPIMAGE; if (!target) return { ok: false, error: 'This install can\'t replace itself.' }; const tmp = target + '.new'; fs.copyFileSync(file, tmp); fs.chmodSync(tmp, 0o755); fs.renameSync(tmp, target); app.relaunch({ execPath: target, args: [] }); quitting = true; app.exit(0); }
        return { ok: true }; } catch (e: any) { return { ok: false, error: `Could not start the update: ${e.message}` }; } }
    if (name === 'toggleWidget') { toggleWidget(); return { ok: true }; }
    if (name === 'openForest') { openForest(); return { ok: true }; }
    if (name === 'closeForest') { if (forestWin && !forestWin.isDestroyed()) forestWin.close(); return { ok: true }; }
    if (name === 'hideWidget') { if (widget && !widget.isDestroyed()) widget.close(); return { ok: true }; } // the timer keeps running
    if (name === 'widgetMode') { if (arg !== 'mini' && arg !== 'expanded') return { ok: false, error: 'Unknown widget mode' }; setWidgetMode(arg); return { ok: true }; }
    if (name === 'studyPickFile') return (async () => { const r = await dialog.showOpenDialog(main!, { title: 'Choose study material', properties: ['openFile'], filters: [{ name: 'Study material', extensions: ['pdf', 'docx', 'txt', 'md', 'markdown', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'py', 'js', 'ts', 'java', 'c', 'cpp', 'cs', 'go', 'rs', 'sh', 'sql', 'html', 'css', 'json', 'yaml', 'yml', 'xml'] }, { name: 'All files', extensions: ['*'] }] });
      return r.canceled ? { ok: true, value: null } : handleStudyAction(study, 'studyAddFile', { path: r.filePaths[0] }); })();
    const extra = { sc: screenChecks, ch: challenges, pr: practice, wipeApp: () => engine.core.resetAll(), wipePractice: () => { screenChecks.reset(); practice.s = emptyPractice(); fs.rmSync(path.join(app.getPath('userData'), 'practice.json'), { force: true }); stopActiveWindowWatcher(); } };
    if (name === 'soundTest') { if (!soundWin || soundWin.isDestroyed()) createSoundWindow(); const w = soundWin!.webContents, go = () => w.executeJavaScript(`window.FocusSounds.test(${JSON.stringify(engine.focus.view().sound)})`).catch(() => {}); if (w.isLoading()) w.once('did-finish-load', go); else go(); return { ok: true }; }
    if (name === 'copyText') { clipboard.writeText(String(arg ?? '').slice(0, 200_000)); return { ok: true }; }
    // Practice task packs: saved and opened through the system dialogs; nothing is read without the person choosing the file
    if (name === 'practiceExportFile') return (async () => { try { const x = practice.exportTasks(arg); const r = await dialog.showSaveDialog(main!, { title: 'Export tasks', defaultPath: path.join(app.getPath('documents'), x.name), filters: [{ name: 'Focus task pack', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return { ok: true, value: null }; fs.writeFileSync(r.filePath, x.text); return { ok: true, value: path.basename(r.filePath) }; } catch (e: any) { return { ok: false, error: e.message }; } })();
    if (name === 'practiceImportFile') return (async () => { try { const r = await dialog.showOpenDialog(main!, { title: 'Import tasks', properties: ['openFile'], filters: [{ name: 'Focus task pack', extensions: ['json'] }] }); if (r.canceled || !r.filePaths[0]) return { ok: true, value: null };
      if (fs.statSync(r.filePaths[0]).size > 2_000_000) return { ok: false, error: 'That file is too large for a task pack.' }; return { ok: true, value: practice.importTasks(arg, fs.readFileSync(r.filePaths[0], 'utf8')) }; } catch (e: any) { return { ok: false, error: e.message }; } })();
    if (name === 'challengePickFile') return (async () => { const r = await dialog.showOpenDialog(main!, { title: 'Attach your work (optional)', properties: ['openFile'] }); return { ok: true, value: r.canceled ? null : r.filePaths[0] }; })();
    if (name === 'deleteAllData' || /^(study|draft|ai|challenge|practice|screen|forest)/.test(name)) return handleStudyAction(study, name, arg, extra).then(r => { if (r?.ok) challenges.readiness(); return r ?? { ok: false, error: 'Unknown action' }; });
    const r = handleAction(engine, name, arg);
    if (r.ok && name === 'settings') { nativeTheme.themeSource = engine.s.settings.theme; applyAutostart(engine.s.settings.startAtLogin); }
    return r;
  });
});
// Headless check only: every script error or security-policy violation in any window is recorded, so a broken screen cannot pass silently.
const pageErrors: string[] = [];
if (process.env.FOCUS_SMOKE_DIR) app.on('browser-window-created', (_e, w) => w.webContents.on('console-message', (_ev, level, message, line, src) => {
  if (level >= 3 || /Content Security Policy|Refused to/.test(message)) pageErrors.push(`${path.basename(String(src))}:${line} ${message}`.slice(0, 300));
}));
if (process.env.FOCUS_SMOKE_DIR) app.whenReady().then(async () => { // headless verification hook, inert unless the env var is set
  const dir = process.env.FOCUS_SMOKE_DIR!, wait = (ms: number) => new Promise(r => setTimeout(r, ms)), js = (c: string) => main!.webContents.executeJavaScript(c).catch((e: Error) => { throw new Error('JS failed: ' + c.slice(0, 110) + ' :: ' + e.message); });
  const shot = async (n: string) => fs.writeFileSync(path.join(dir, n + '.png'), (await main!.webContents.capturePage()).toPNG());
  await wait(2500); showMain(); const out: any = { tray: !!tray };
  // FOCUS_THEME=dark runs the whole check in the dark theme (saved as the app's own setting, so nothing switches it back).
  if (process.env.FOCUS_THEME === 'dark' || process.env.FOCUS_THEME === 'light') { engine.updateSettings({ theme: process.env.FOCUS_THEME }); nativeTheme.themeSource = process.env.FOCUS_THEME; await wait(500); }
  // FOCUS_STYLE=bold / FOCUS_PALETTE=indigo run it in the other Settings > Appearance choices.
  if (process.env.FOCUS_STYLE || process.env.FOCUS_PALETTE) { engine.updateSettings({ ...(process.env.FOCUS_STYLE ? { style: process.env.FOCUS_STYLE as any } : {}), ...(process.env.FOCUS_PALETTE ? { palette: process.env.FOCUS_PALETTE as any } : {}) }); await wait(800); }
  out.look = await js("document.documentElement.dataset.style + '/' + document.documentElement.dataset.palette + '/' + document.documentElement.dataset.mode"); out.theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const axeIn = (w: BrowserWindow) => w.webContents.executeJavaScript(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id + ":" + v.nodes[0].target.join(" ")))');
  const qs = Array.from({ length: 60 }, (_, i) => ({ type: i % 5 === 4 ? 'short' : 'mc', prompt: `Which statement about topic${i} alpha${i} is correct?`, options: [`right answer ${i}`, `wrong one ${i}`, `wrong two ${i}`], answer: 0, answers: [`ans${i}`], explanation: `Because rule ${i} says so.`, source: 'networking.md §' + i }));
  engine.addSite('youtube.com', true); await wait(300); await js("document.getElementById('tab-quiz').click()"); await wait(600);
  const quizCardState = () => js("(() => { const b = document.getElementById('quizStart'), c = document.querySelector('#quizChips .qcount'); return { disabled: b.disabled, lock: getComputedStyle(b.querySelector('.lock')).display !== 'none', play: getComputedStyle(b.querySelector('.play')).display !== 'none', box: !document.getElementById('quizErrBox').hidden, text: document.getElementById('quizErr').textContent, em: [...document.querySelectorAll('#quizErr i')].map(i => i.textContent), described: b.getAttribute('aria-describedby'), chip: c ? c.textContent : '', globe: !!document.querySelector('#startCard .qsel svg'), rule: document.getElementById('quizNote').querySelectorAll('b').length }; })()");
  out.quizZero = await quizCardState(); await shot('quiz-zero');
  await js("document.getElementById('tab-study').click()"); await wait(500);
  const studyState = () => js("(() => ({ stats: [...document.querySelectorAll('#bankStats b')].map(b => b.textContent), chips: [...document.querySelectorAll('#bankChips .chip')].map(c => c.textContent), count: document.getElementById('qCount').textContent, rows: document.querySelectorAll('#qList li:not(.qempty)').length, empty: !!document.querySelector('#qList li.qempty'), aboutOpen: document.getElementById('aboutBtn').getAttribute('aria-expanded'), aboutHidden: document.getElementById('aboutText').hidden, locked: document.querySelectorAll('#qList li .chip').length, edits: document.querySelectorAll('#qList li button').length, even: Math.abs(document.getElementById('addCard').getBoundingClientRect().bottom - document.getElementById('importCard').getBoundingClientRect().bottom) < 2 }))()");
  out.studyZero = await studyState(); await js("document.getElementById('aboutBtn').click()"); await wait(150); out.studyAboutOpen = await studyState(); await shot('study-zero');
  await js("document.getElementById('aboutBtn').click()"); await wait(150); out.studyAboutClosed = await studyState();
  engine.addQuestions(qs, 'Networking notes'); await wait(900); out.studyFilled = await studyState(); await shot('study-filled');
  await js("document.getElementById('tab-quiz').click()"); await wait(500); out.quizReady = await quizCardState();
  { // hover help: the usual blocked-sites line and the Auto-Pomodoro text show in small windows on hover or keyboard focus; live states stay visible
    const wc = main!.webContents, rectOf = async (sel: string) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    const tipOf = (id: string) => js(`(() => { const t = document.getElementById(${JSON.stringify(id)}), r = t.getBoundingClientRect(); return { shown: !t.hidden, text: t.textContent, x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; })()`);
    const hover = async (sel: string) => { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoView({ block: 'center' })`); await wait(200); const r = await rectOf(sel); wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) }); return r; };
    const away = async () => { wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); await wait(250); };
    const inside = (t: any) => t.x >= 0 && t.y >= 0 && t.x + t.w <= t.vw && t.y + t.h <= t.vh, apart = (t: any, r: any) => t.y >= r.y + r.h || t.y + t.h <= r.y || t.x >= r.x + r.w || t.x + t.w <= r.x;
    const H: any = {}; await js("document.getElementById('tab-today').click()"); await wait(500);
    H.hintHidden = await js("document.getElementById('hint').hidden && !document.getElementById('hint').textContent"); H.autoTextHidden = await js("document.getElementById('autoPomoHelp').hidden");
    const sr = await hover('#start'); await wait(120); H.tooEarly = (await tipOf('focusTip')).shown; await wait(500); const st = await tipOf('focusTip'); H.start = st.shown && /^1 site is blocked, whether or not Focus Mode is on/.test(st.text) && inside(st) && apart(st, sr); await shot('hover-start');
    H.axeTip = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))'); await away(); H.leaveHides = !(await tipOf('focusTip')).shown;
    const rr = await hover('.ringbox'); await wait(600); const rt = await tipOf('focusTip'); H.ring = rt.shown && inside(rt) && apart(rt, rr); await away();
    const ar = await hover('label.autosw'); await wait(600); const at = await tipOf('autoPomoHelp'); H.auto = at.shown && /^Runs focus, its break/.test(at.text) && inside(at) && apart(at, ar); await away();
    wc.focus(); await js("document.querySelector('input[name=durPick][value=custom]').focus()"); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await wait(150); H.tabbedTo = await js('document.activeElement.id'); if (H.tabbedTo !== 'autoPomo') await js("document.getElementById('autoPomo').focus()"); await wait(150); H.keyboard = (await tipOf('autoPomoHelp')).shown;
    H.describedBy = await js("document.getElementById('autoPomo').getAttribute('aria-describedby') === 'autoPomoHelp' && document.getElementById('start').getAttribute('aria-describedby') === 'focusTip'");
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(150); H.escHides = !(await tipOf('autoPomoHelp')).shown; await js('document.activeElement.blur()');
    const hint = () => js("(() => { const h = document.getElementById('hint'); return h.hidden ? '' : h.textContent; })()");
    engine.s.activeBreak = C.startBreak(Date.now(), 5 * 60000); broadcast(); await wait(1300); H.breakLine = await hint();
    engine.s.activeBreak = { ...engine.s.activeBreak!, until: null, pausedMs: 3 * 60000 }; broadcast(); await wait(1300); H.pausedLine = await hint();
    engine.s.activeBreak = { until: null }; engine.s.emergency = { ...engine.s.emergency, activeUntil: Date.now() + 10 * 60000 }; broadcast(); await wait(1300); H.bypassLine = await hint(); await shot('hint-bypass');
    engine.s.emergency = { ...engine.s.emergency, activeUntil: null }; broadcast(); await wait(1300); H.backToHidden = (await hint()) === '';
    await js("document.getElementById('tab-practice').click()"); await wait(800); const pr2 = await hover('#prPromptBtn'); await wait(600); const pt = await tipOf('prPromptTip'); H.prompt = pt.shown && /^Get a task from a chatbot/.test(pt.text) && /count toward your weekly goal\.$/.test(pt.text) && inside(pt) && apart(pt, pr2); await shot('hover-prompt'); await away();
    await js("document.getElementById('prPromptBtn').click()"); await wait(500); H.copied = await js("document.getElementById('prMsg').textContent"); H.clip = clipboard.readText().startsWith('You are helping me practise') || clipboard.readText().length > 100;
    out.hoverHelp = H;
  }
  { // Your forest: the Today card shows this month; a finished session grows a tree; the forest window opens with the time machine and tells what grew a tree on hover
    const F: any = {}; await js("document.getElementById('tab-today').click()"); await wait(800);
    F.card = await js("({ month: document.getElementById('fcMonth').textContent, count: document.getElementById('fcCount').textContent, frame: /forestCardFrame\\.html\\?n=\\d+&season=(winter|spring|summer|autumn)/.test(document.getElementById('fcFrame').src), notice: !document.getElementById('extNotice').hidden && document.getElementById('extChip').hidden })");
    const before = +F.card.count, at = Date.now(); engine.core.d.sessions.push({ id: 'sforest', startedAt: at - 1500000, endedAt: at, plannedMs: 1500000, actualMs: 1500000, outcome: 'completed' }); broadcast(); await wait(1500);
    F.grew = +(await js("document.getElementById('fcCount').textContent")) === before + 1;
    await js("document.getElementById('fcHow').click()"); F.about = await js("!document.getElementById('fcAbout').hidden && document.getElementById('fcHow').getAttribute('aria-expanded') === 'true'"); await js("document.getElementById('fcHow').click()");
    const data: any = await challenges.forest(); F.items = data.items.length; F.last = data.items.at(-1)?.kind;
    await js("document.getElementById('fcOpen').click()"); await wait(3500); F.win = !!forestWin && !forestWin.isDestroyed();
    if (forestWin) { const fj = (c: string) => forestWin!.webContents.executeJavaScript(c); F.when = await fj("document.getElementById('fwWhen').textContent"); F.strip = await fj("document.querySelectorAll('#fwStrip span').length");
      await fj("document.getElementById('fwStart').click()"); await wait(1500); F.start = await fj("document.getElementById('fwWhen').textContent");
      F.paused = await js("document.getElementById('fcFrame').hidden"); F.axe = await axeIn(forestWin); await fj("document.getElementById('fwToday').click()"); await wait(2500);
      F.hover = await fj(`(() => { const c = document.querySelector('#fwForest > div').shadowRoot.querySelector('canvas'), b = c.getBoundingClientRect(); for (let y = b.top + b.height * .45; y < b.bottom; y += 8) for (let x = b.left + 10; x < b.right; x += 8) { c.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true })); const t = document.getElementById('fwTip'); if (!t.hidden) return t.textContent; } return ''; })()`);
      forestWin.close(); await wait(800); F.resumed = await js("!document.getElementById('fcFrame').hidden"); }
    out.forest = F; }
  await js("document.getElementById('tab-study').click()"); await wait(500); await shot('study');
  await js("document.getElementById('tab-quiz').click()"); await wait(400); await shot('quiz-idle');
  engine.startQuiz('youtube.com'); await wait(1500); await shot('quiz-active');
  out.emInSettings = await js("!!document.querySelector('#view-settings #emCard') && !!document.getElementById('emConfirm')"); out.emInQuiz = await js("!!document.querySelector('#view-quiz #emCard')");
  { // emergency bypass, Settings: reason, then (wait fast-forwarded here) an explicit confirmation step; answered "Keep blocking"
    await js("document.getElementById('tab-settings').click(); document.querySelector('#emCard > summary').click()"); await wait(500); await shot('settings-top'); engine.requestEmergency('Need the bank site for a payment'); engine.s.emergency.pending!.requestedAt -= C.DEFAULTS.emergencyWaitMs; engine.tick(); await wait(1300);
    out.emGoEnabled = await js("!document.getElementById('emGo').disabled"); await js("document.getElementById('emGo').click()"); await wait(300);
    out.emConfirmText = await js("document.getElementById('emConfirm').hidden ? null : document.getElementById('emConfirmQ').textContent"); out.emConfirmFocused = await js("document.activeElement && document.activeElement.id");
    out.axeConfirm2 = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ";axe.run(document.getElementById('emCard'),{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))"); await shot('emergency-confirm');
    await js("document.getElementById('emNo').click()"); await wait(200); out.emStillOff = !engine.s.emergency.activeUntil; engine.cancelEmergency(); await wait(300); await js("document.getElementById('emCard').open = false; document.getElementById('tab-quiz').click()"); await wait(300); }
  out.soundUi = !!soundWin && !soundWin.isVisible() && await js("!!document.querySelector('#view-settings #soundCard #sndVol') && !!document.querySelector('#view-settings #idleCard #aiMin') && !document.querySelector('#view-today #soundCard') && document.getElementById('aiMin').value === '90' && document.getElementById('sndLead').value === '6' && !!document.querySelector('#view-today #autoPomo') && document.getElementById('autoPomo').checked === false");
  { // Settings > Sounds > Test plays through the hidden sound window (the same player as the timer), planned a few seconds ahead
    const sw = soundWin!.webContents; await sw.executeJavaScript("window.__osc = 0; (() => { const P = BaseAudioContext.prototype, co = P.createOscillator; P.createOscillator = function () { window.__osc++; return co.call(this); }; })()");
    out.soundTestBtn = await js("!!document.querySelector('#view-settings #sndTest') && document.getElementById('sndTest').getAttribute('aria-describedby') === 'sndTestNote'");
    await js("window.focusApi.action('soundTest')"); await wait(700); out.soundTestOsc = await sw.executeJavaScript('window.__osc');
  }
  out.remCard = await js("document.getElementById('remOn').checked && document.getElementById('remPause').textContent"); out.reminderArt = C.REMINDER_MESSAGES.filter(m => reminderNotification(m).art).length;
  out.activeText = await js("document.getElementById('qLegend').textContent"); out.questionKind = await js("window.__q && window.__q.kind"); out.optionCount = await js("document.querySelectorAll('#qBody button.opt').length"); out.shortInput = await js("!!document.getElementById('shortIn')"); out.timer = await js("document.getElementById('qTime').textContent");
  { // answering by clicking: one click counts, shows right or wrong (not the correct answer), then moves on by itself
    const first = engine.snapshot().quiz.active!.index; out.clickedKind = out.questionKind;
    if (out.questionKind === 'mc') await js("document.querySelector('#qBody button.opt').click()"); else await js("document.getElementById('shortIn').value = 'definitely wrong'; document.getElementById('qSubmit').click()");
    await wait(400); out.feedback = await js("document.getElementById('qFb').textContent"); out.feedbackHidesAnswer = !(await js("document.getElementById('activeCard').textContent")).includes('Because rule'); await shot('quiz-feedback');
    out.advancedTooEarly = (await js("window.__q && window.__q.index")) !== first; await wait(1700); out.advancedAfter = (await js("window.__q && window.__q.index")) === first + 1; }
  let n = out.clickedKind === 'mc' ? 1 : 0; while (engine.snapshot().quiz.active) { const a = engine.snapshot().quiz.active!; engine.answerQuiz(n++ < 16 ? 0 : 1, a.index); } // 16/20 -> retry verdict
  await wait(1200);
  { // completion comes forward as a dialog over a blurred page; Esc puts it back in place
    out.done = await js("(() => { const c = document.getElementById('resultCard'), b = document.getElementById('resultBackdrop'); return { modal: c.classList.contains('result-modal'), role: c.getAttribute('role'), ariaModal: c.getAttribute('aria-modal'), title: document.getElementById('resultTitle').textContent, backdrop: !b.hidden, blur: getComputedStyle(b).backdropFilter, fixed: getComputedStyle(c).position, focus: document.activeElement && document.activeElement.id }; })()");
    await shot('quiz-complete-dialog'); out.axeDone = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ";axe.run(document.getElementById('resultCard'),{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))");
    await js("document.getElementById('resultClose').focus(); document.getElementById('resultCard').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await wait(200);
    out.doneClosed = await js("(() => { const c = document.getElementById('resultCard'); return { modal: c.classList.contains('result-modal'), visible: !c.hidden, backdrop: !document.getElementById('resultBackdrop').hidden, title: document.getElementById('resultTitle').textContent }; })()"); }
  out.lastQuizCard = await js("(() => ({ noChip: !document.getElementById('resultChip'), badge: document.getElementById('resultBadge').className, right: document.getElementById('resRight').textContent, score: document.getElementById('resScore').textContent, unlock: document.getElementById('resUnlock').textContent, note: document.getElementById('resultNote').className, msg: document.getElementById('resultMsg').textContent, fitsContent: document.getElementById('resultCard').getBoundingClientRect().height < document.getElementById('startCard').getBoundingClientRect().height + 400, even: (() => { const v = [...document.querySelectorAll('#view-quiz > .card')].filter(c => !c.hidden && getComputedStyle(c).position !== 'fixed'), s = document.getElementById('startCard'); return !s.hidden && Math.abs(s.getBoundingClientRect().bottom - v[v.length - 1].getBoundingClientRect().bottom) < 2; })() }))()");
  { // Practise the ones I missed: shown after a failed quiz, instant feedback, wrong ones come back, ends without touching unlocks or cooldown
    const keep = () => JSON.stringify([engine.s.unlocks, engine.core.d.cooldown?.until, engine.core.d.cooldown?.hardQuizDue]), before = keep(); out.pm = await js("(() => { const b = document.getElementById('practiseMissed'); return { shown: !b.hidden, text: b.textContent, note: !document.getElementById('practiseNote').hidden }; })()");
    await js("document.getElementById('practiseMissed').click()"); await wait(500); await shot('quiz-practice');
    out.pmCard = await js("(() => ({ card: !document.getElementById('pracCard').hidden, result: document.getElementById('resultCard').hidden, count: document.getElementById('pracCount').textContent, q: document.getElementById('pracLegend').textContent.length > 0 }))()");
    const total = Number((out.pmCard.count.match(/of (\d+)/) || [])[1]); let rounds = 0, sawWrong = false, sawBack = false;
    for (let i = 0; i < 80; i++) { const st = await js("(() => ({ mc: document.querySelectorAll('#pracBody button.opt').length, next: document.getElementById('pracNext').hidden, done: /answered correctly/.test(document.getElementById('pracCount').textContent) }))()"); if (st.done) break; rounds++;
      const wrongNow = i === 0; // first answer deliberately wrong
      if (st.mc) await js(wrongNow ? "(() => { const r = window.__pracRight; [...document.querySelectorAll('#pracBody button.opt')].find(b => !b.dataset.right).click(); })()" : "[...document.querySelectorAll('#pracBody button.opt')].find(b => b.dataset.right).click()");
      else await js(`(() => { const i = document.getElementById('pracIn'); i.value = ${wrongNow ? "'definitely wrong'" : "i.dataset.right"}; i.nextSibling.click(); })()`);
      await wait(150); const fb = await js("(() => ({ cls: document.getElementById('pracFb').className, t: document.getElementById('pracFbText').textContent, picked: !!document.querySelector('#pracBody .opt.wrong'), right: !!document.querySelector('#pracBody .opt.right') }))()");
      if (wrongNow) { sawWrong = /bad/.test(fb.cls) && /comes back/.test(fb.t) && (st.mc ? fb.picked && fb.right : true); if (st.mc && i === 0) await shot('quiz-practice-wrong'); }
      await js("document.getElementById('pracNext').click()"); await wait(120); }
    out.pmRun = { total, rounds, sawWrong, backAgain: rounds === total + 1, done: await js("/answered correctly/.test(document.getElementById('pracCount').textContent)"), untouched: before === keep() };
    await js("document.getElementById('pracEnd').click()"); await wait(200); out.pmEnd = await js("document.getElementById('pracCard').hidden && !document.getElementById('resultCard').hidden"); }
  await js("document.getElementById('showReview').click()"); await wait(600); await shot('quiz-result');
  out.result = engine.s.lastResult && { verdict: engine.s.lastResult.verdict, correct: engine.s.lastResult.correct }; out.reviewShown = await js("document.getElementById('review').children.length");
  try { // a set under 30 questions (25 eligible, quiz length 20): after 20 right answers it offers to finish the set or stop with the grace unlock
    try { engine.stop(); } catch { /* not running */ } engine.core.d.cooldown = { until: null, hardQuizDue: false, lastSeen: 0 }; engine.core.d.hardAttempt = 1; const d = engine.core.d, bank = d.bank, now = Date.now(), h = C.currentBatch(d, now)!, keys = [...new Set(C.batchQuestions(d, h).map(C.matchKey))];
    d.qstate = Object.fromEntries(keys.map((k, i) => [k, i < 25 ? { cleared: false, missed: false, coolUntil: null, at: now } : { cleared: true, missed: false, coolUntil: now + C.CORRECT_COOLDOWN_MS, at: now }])); // 25 eligible in the current material
    engine.core.startQuiz('youtube.com'); out.cpSet = engine.core.d.activeQuiz?.questionIds.length; const right = (q: C.Question) => (q.kind === 'mc' ? q.answer as number : (q.answer as string[])[0]);
    while (engine.core.d.activeQuiz && !engine.core.d.activeQuiz.awaiting) { const aq = engine.core.d.activeQuiz; engine.answerQuiz(right(bank.find(q => q.id === aq.questionIds[aq.index])!), aq.index); }
    await js("document.getElementById('tab-quiz').click()"); await wait(900);
    out.cp = await js("({ shown: !document.getElementById('cpCard').hidden, questionHidden: document.getElementById('activeCard').hidden, head: document.getElementById('cpHead').textContent, text: document.getElementById('cpText').textContent, go: document.getElementById('cpGo').textContent, stop: document.getElementById('cpStop').textContent, focus: document.activeElement && document.activeElement.id })");
    out.axeCheckpoint = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ";axe.run(document.getElementById('cpCard'),{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))"); await shot('quiz-checkpoint');
    await js("document.getElementById('cpStop').click()"); await wait(700); const lr = engine.core.d.lastResult; out.cpResult = lr && { verdict: lr.verdict, unlock: lr.unlock, total: lr.total, answered: lr.answered, msg: await js("document.getElementById('resultMsg').textContent") };
    out.cpGraceMin = Math.round(((engine.core.d.unlocks.siteUnlocks['youtube.com'] ?? 0) - Date.now()) / 60000); await shot('quiz-grace-result');
    engine.core.d.unlocks = { siteUnlocks: {}, allUnlockUntil: null }; engine.tick(); } catch (e) { out.cpError = String(e); engine.core.d.activeQuiz = null; }
  engine.stop(); { const n = new Date(), hh = String(n.getHours()).padStart(2, '0'), mm = String(n.getMinutes()).padStart(2, '0');
    engine.focus.saveSchedule({ days: [0, 1, 2, 3, 4, 5, 6], start: `${hh}:${mm}`, durationMs: 50 * 60000 }); engine.tick(); await wait(1200);
    const cw = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Start Focus?'); out.confirmShown = !!cw; out.axeConfirm = cw ? await axeIn(cw) : 'no window'; out.startedBeforeConfirm = engine.snapshot().focusActive; if (cw) fs.writeFileSync(path.join(dir, 'confirm.png'), (await cw.webContents.capturePage()).toPNG());
    engine.focus.confirmSchedule(); await wait(600); out.startedAfterConfirm = engine.snapshot().focusActive; out.confirmClosed = !BrowserWindow.getAllWindows().some(w => w.getTitle() === 'Start Focus?'); engine.stop(); engine.focus.removeSchedule(engine.snapshot().schedules[0].id); }
  { // focus length under the timer: 25 / 45 / Custom (25-180), the same setting as the Focus tab field; Bold drops the check on "unlocked" and "Completed" chips
    await js("document.getElementById('tab-today').click()"); await wait(400); const ms = () => engine.snapshot().settings.focusMs / 60000;
    await js("document.querySelector('input[name=durPick][value=\"45\"]').click()"); await wait(500); const d45 = ms();
    await js("document.querySelector('input[name=durPick][value=custom]').click()"); await wait(200); const customShown = await js("!document.getElementById('durCustom').hidden && document.activeElement.id");
    await js("document.getElementById('durMin').value = '200'; document.getElementById('durSet').click()"); await wait(500); const badErr = await js("document.getElementById('durErr').textContent"), afterBad = ms();
    await js("document.getElementById('durMin').value = '60'; document.getElementById('durSet').click()"); await wait(700); const d60 = ms(); const field = await js("document.getElementById('focusMin').value");
    await shot('today-duration'); const axeDur = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ";axe.run(document.querySelector('#view-today .durpick'),{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))");
    const sw = await js("(() => { const i = document.getElementById('autoPomo'); return { role: i.getAttribute('role'), w: i.getBoundingClientRect().width, look: getComputedStyle(i).appearance, inToday: !!i.closest('#view-today') }; })()");
    await js("document.querySelector('input[name=durPick][value=\"25\"]').click()"); await wait(500);
    const bold = await js("(() => { const prev = document.documentElement.dataset.style; document.documentElement.dataset.style = 'bold'; const a = document.createElement('span'), b = document.createElement('span'); a.className = 'chip ok nocheck'; b.className = 'chip ok'; document.body.append(a, b); const r = { nocheck: getComputedStyle(a, '::before').content, plain: getComputedStyle(b, '::before').content }; a.remove(); b.remove(); document.documentElement.dataset.style = prev; return r; })()");
    out.dur = { d45, customShown, badErr, afterBad, d60, field, axeDur, sw, back: ms(), bold }; }
  engine.updateSettings({ focusMs: 90 * 60000 }); engine.startFocus(); toggleWidget(); engine.focus.saveSchedule({ days: [1, 2, 3, 4, 5], start: '09:00', durationMs: 50 * 60000 });
  engine.reportIdle(5 * 60000); await wait(900); const pw = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Still there?');
  out.promptShown = !!pw; out.axePrompt = pw ? await axeIn(pw) : 'no window'; out.promptText = pw ? await pw.webContents.executeJavaScript("document.getElementById('pc').textContent") : null; await wait(2100); out.promptTextLater = pw && !pw.isDestroyed() ? await pw.webContents.executeJavaScript("document.getElementById('pc').textContent") : null; if (pw) fs.writeFileSync(path.join(dir, 'prompt.png'), (await pw.webContents.capturePage()).toPNG());
  engine.reportIdle(100); await wait(600); out.promptClosedAfterInput = !BrowserWindow.getAllWindows().some(w => w.getTitle() === 'Still there?'); out.stillFocusing = engine.snapshot().focusActive;
  await js("document.getElementById('tab-focus').click()"); await wait(500); await shot('focus-tab');
  engine.reportIdle(5 * 60000); await wait(5500); engine.reportIdle(5 * 60000 + 5500); out.stoppedWhenUnanswered = !engine.snapshot().focusActive && engine.s.sessions.at(-1)?.outcome === 'idle-stopped';
  { // study materials: real fixture files + real OCR, a mock model on this computer, the consent step, drafts and activation
    const FX = process.env.FOCUS_FIXTURES!, srv = http.createServer((q, r) => { let b = ''; q.on('data', c => (b += c)); q.on('end', () => { const msgs = JSON.parse(b).messages, user: string = msgs[1].content;
      if (msgs[0].content.includes('practice challenges')) { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ challenges: [{ kind: 'math', title: 'Hosts in a /26', prompt: 'How many usable host addresses are in a /26 network? Give just the number.', answers: ['62'] }, { kind: 'code', title: 'Add two numbers', prompt: 'Write add(a, b) that returns the sum of the two numbers.', language: 'javascript', fn: 'add', starter: 'function add(a, b) {\n  // your code\n}', cases: [{ args: [1, 2], expected: 3 }, { args: [-5, 5], expected: 0 }, { args: [2.5, 0.5], expected: 3, hidden: true }] }, { kind: 'networking', title: 'Address the interface', prompt: 'Give G0/0 the address 192.168.1.1/24, enable it, and paste the interface configuration.', patterns: ['ip address 192.168.1.1 255.255.255.0', 'no shutdown'] }, { kind: 'other', title: 'Explain the root bridge', prompt: 'In your own words, explain how STP chooses the root bridge.', instructions: 'Paste your explanation.' }] }) } }] })); return; }
      const count = Number(/exactly (\d+) questions/.exec(user)![1]), label = /\[\[(.*?)\]\]/.exec(user)?.[1] ?? 'topic';
      const qs = Array.from({ length: count }, (_, i) => i % 3 === 2 ? { type: 'short', prompt: `Which term in ${label} names idea number ${i}?`, answers: [`term${i}`], explanation: `Stated in ${label}.`, ref: label } : { type: 'mc', prompt: `According to ${label}, which statement ${i} is correct?`, options: [`Correct statement ${i}`, 'A wrong statement', 'Another wrong one'], answer: 0, explanation: `See ${label}.`, ref: label });
      r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions: qs.concat([{ type: 'essay', prompt: 'Write about everything in detail please' } as any]) }) } }] })); }); });
    await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); const port = (srv.address() as any).port;
    study.setProvider({ kind: 'local', format: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'mock-llama' });
    const t1 = Date.now(); const md = await study.addFile(path.join(FX, 'guide.md')); const pdf = await study.addFile(path.join(FX, 'text.pdf')); const scan = await study.addFile(path.join(FX, 'scanned.pdf')); await study.addFile(path.join(FX, 'routing.docx')); await study.addTopic('OSPF areas');
    out.materials = study.view().materials.map(m => `${m.kind}:${m.sections}s:${m.ocrPages}ocr`); out.extractMs = Date.now() - t1; out.ocrWarning = scan.warnings.join(' ');
    await js("document.getElementById('tab-materials').click()"); await wait(1500); await shot('materials-list');
    out.dupRefused = (await handleAction(engine, 'noop', null)).ok === false && await study.addFile(path.join(FX, 'guide.md')).then(() => false, (e: Error) => e.message);
    study.setProvider({ kind: 'cloud', format: 'anthropic', baseUrl: 'https://api.example.com', model: 'claude-x' }); await wait(1300);
    await js("[...document.querySelectorAll('#matList button')].find(b => b.textContent === 'Generate questions').click()"); await wait(500);
    out.consentShown = await js("!document.getElementById('consentCard').hidden"); out.sendDisabledBefore = await js("document.getElementById('consentGo').disabled"); await shot('materials-consent');
    await js("document.getElementById('consentBox').click()"); out.sendEnabledAfterTick = !(await js("document.getElementById('consentGo').disabled")); await js("document.getElementById('consentCancel').click()"); out.logAfterCancel = study.view().consentLog.length;
    study.setProvider({ kind: 'local', format: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'mock-llama' }); await wait(1200);
    await js("[...document.querySelectorAll('#matList button')].find(b => b.textContent === 'Generate questions').click()"); await wait(2500);
    out.drafts = study.view().drafts.map(d => `${d.questions.length}q/${d.dropped.length}dropped:${d.questions[0].source}`); await shot('materials-drafts');
    await js("[...document.querySelectorAll('#draftList button')].find(b => b.textContent === 'Edit').click()"); await wait(500); out.editFormShown = await js("!!document.querySelector('#draftList textarea')"); await shot('materials-edit'); await js("[...document.querySelectorAll('#draftList button')].find(b => b.textContent === 'Cancel').click()"); await wait(600);
    const before = engine.s.bank.length; await js("[...document.querySelectorAll('#draftList button')].find(b => b.textContent.startsWith('Activate')).click()"); await wait(1200); out.bankGrew = engine.s.bank.length - before; out.logEntries = study.view().consentLog.map(l => l.provider); (globalThis as any).__mock = srv; // kept running for the challenge steps below
  }
  { // challenges: opt-in through the real UI, generation by the mock model, solving a full set (real code runner), then a practice session
    const L: any = (out.lab = {}), axeSrc = fs.readFileSync(process.env.FOCUS_AXE!, 'utf8');
    const click = (sel: string, text?: string) => js(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const el = ${text === undefined ? 'els[0]' : `els.find(b => b.textContent.trim() === ${JSON.stringify(text)})`}; if (!el) return false; el.click(); return true; })()`);
    const inRow = (name: string, label: string) => js(`(() => { const li = [...document.querySelectorAll('#matList li.matrow')].find(x => x.querySelector('strong').textContent === ${JSON.stringify(name)}); const b = li && [...li.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    const section = (title: string) => `[...document.querySelectorAll('#runList section.chal')].find(x => x.querySelector('h3').textContent.startsWith(${JSON.stringify(title)}))`;
    const fill = (title: string, value: string) => js(`(() => { const s = ${section(title)}; if (!s) return false; s.querySelector('textarea, input[type=text]').value = ${JSON.stringify(value)}; s.querySelector('button.primary').click(); return true; })()`);
    const fbOf = (title: string) => js(`(() => { const s = ${section(title)}; return s ? (s.querySelector('.fb') ? s.querySelector('.fb').textContent : '') : 'GONE'; })()`);
    try {
      engine.stop(); engine.core.d.cooldown = { until: null, hardQuizDue: false, lastSeen: 0 }; engine.core.d.unlocks = { siteUnlocks: {}, allUnlockUntil: null };
      L.noChoiceYet = (study.view().materials.find(m => m.name === 'guide.md')!.challenge ?? null) === null;
      await js("document.getElementById('tab-materials').click()"); await wait(1200); L.panelOpened = await inRow('guide.md', 'Challenges'); await wait(500);
      await click('.chpanel button', 'Turn challenges on'); await wait(700); L.needsAKind = await js("document.querySelector('.chpanel .err').textContent");
      await js("document.querySelectorAll('.chpanel input[type=checkbox]').forEach(c => c.click())"); await click('.chpanel button', 'Turn challenges on'); await wait(1300);
      L.enabledKinds = study.view().materials.find(m => m.name === 'guide.md')!.challenge; await shot('lab-materials-panel');
      L.gen = await click('.chpanel button', 'Generate challenges'); await wait(3000); L.genError = await js("document.getElementById('matErr').textContent"); L.draftItems = challenges.view().drafts.map(d => d.items.length);
      await js("document.getElementById('tab-challenges').click()"); await wait(1500); await shot('lab-drafts'); await click('#chDrafts button', 'Activate 4'); await wait(1300); L.pool = challenges.view().pool.map(c => `${c.kind}:${c.grading}`);
      { // challenges from any chatbot: hover help, copy (the material goes only to the clipboard), paste into the review list, then discard so the pool stays the same
        const wc = main!.webContents; L.chMats = await js("[...document.querySelectorAll('#poolList .pgrp .ptools button')].slice(0, 2).map(b => b.textContent)");
        await js("document.querySelector('#poolList .ptools button').scrollIntoView({ block: 'center' })"); await wait(300); const r = await js("(() => { const b = document.querySelector('#poolList .ptools button').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
        wc.sendInputEvent({ type: 'mouseMove', x: Math.round(r.x), y: Math.round(r.y) }); await wait(700); L.chTip = await js("(() => { const t = document.getElementById('chPromptTip'); return !t.hidden && /^Get challenges from a chatbot/.test(t.textContent) && /check each challenge before adding it\.$/.test(t.textContent); })()"); await shot('chal-hover');
        L.axeChTip = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))'); wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); await wait(200);
        await click('#poolList .ptools button', 'Copy chatbot prompt'); await wait(600); L.chCopied = await js("document.getElementById('chMsg').textContent"); L.chClip = /Use ONLY the material below/.test(clipboard.readText()) && clipboard.readText().includes('guide.md');
        await click('#poolList .ptools button', 'Paste challenges'); await wait(300); L.chBox = await js("!document.getElementById('chPasteBox').hidden");
        const reply = 'Here you go:\n```json\n' + JSON.stringify({ challenges: [{ kind: 'math', title: 'Pasted subnet question', prompt: 'How many usable hosts are in a /27 network? Give just the number.', answers: ['30'] }, { kind: 'math', title: 'No answer given', prompt: 'How many usable hosts are in a /28 network?', answers: [] }] }) + '\n```';
        await js(`(() => { const t = document.getElementById('chPasteText'); t.value = ${JSON.stringify(reply)}; t.dispatchEvent(new Event('input')); })()`); await click('#chPasteRead'); await wait(1300);
        L.chPasted = await js("document.getElementById('chMsg').textContent"); L.chDraft = await js("[...document.querySelectorAll('#chDrafts .draft')].some(d => /Pasted from a chatbot/.test(d.textContent) && /Pasted subnet question/.test(d.textContent))"); await shot('chal-pasted');
        L.axeChDraft = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))');
        const pd = challenges.view().drafts.find(d => d.provider.kind === 'chatbot'); if (pd) challenges.discardDraft(pd.id); L.chPoolSame = challenges.view().pool.length === L.pool.length; broadcast(); await wait(800);
      }
      await js("(() => { const i = document.getElementById('chalCount'); i.value = 4; i.dispatchEvent(new Event('change')); })()"); await wait(1600); L.ready = challenges.view().ready; L.startEnabled = !(await js("document.getElementById('chalStart').disabled"));
      await click('#chalStart'); await wait(1600); L.runItems = await js("[...document.querySelectorAll('#runList section.chal h3')].map(h => h.firstChild.textContent)"); await shot('lab-run');
      L.labels = await js("[...document.querySelectorAll('#runList .chip')].map(c => c.textContent)");
      await js("(() => { const t = document.querySelector('#runList textarea.code'); t.value = 'function add(a, b) { return 0; }'; t.focus(); return true; })()"); await wait(2600); L.focusAndTextKept = await js("document.activeElement.classList.contains('code') && document.activeElement.value === 'function add(a, b) { return 0; }'");
      L.axeRun = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id + ":" + v.nodes[0].target.join(" ")))');
      await fill('Hosts in a /26', '64'); await wait(1000); L.wrongAnswer = await fbOf('Hosts in a /26'); await fill('Hosts in a /26', '62'); await wait(1000);
      await fill('Add two numbers', 'function add(a, b) { return a < 0 ? a + b : a - b; }'); await wait(3000); L.codeWrong = await fbOf('Add two numbers'); await fill('Add two numbers', 'function add(a, b) { return a + b; }'); await wait(3000);
      await fill('Address the interface', 'interface G0/0\n ip address 192.168.1.1 255.255.255.0'); await wait(1000); L.matchMissing = await fbOf('Address the interface'); await fill('Address the interface', 'interface G0/0\n ip address 192.168.1.1 255.255.255.0\n no shutdown'); await wait(1000);
      await shot('lab-halfway'); L.unlockedBeforeLast = Object.keys(engine.core.d.unlocks.siteUnlocks).length;
      await fill('Explain the root bridge', 'The switches compare bridge IDs and the one with the lowest priority, then the lowest MAC address, becomes the root bridge.'); await wait(1800);
      L.unlocked = Object.keys(engine.core.d.unlocks.siteUnlocks); L.history = engine.core.d.challengeHistory.map(h => `${h.count}:${h.auto}auto:${h.unverified}unverified`); L.runCleared = !challenges.view().run; await shot('lab-done');
      { // Redo: practise a completed, checked challenge; nothing is saved; self-reported ones have no Redo
        await js("document.getElementById('tab-challenges').click()"); await wait(1500); const snap = () => JSON.stringify([challenges.view().pool.map(p => [p.id, p.used]), engine.core.d.challengeHistory, engine.core.d.unlocks.siteUnlocks, (challenges as any).s.challenges.map((c: any) => [c.lastAt, c.struggled, c.checkedAt])]); const before = snap();
        L.redoButtons = await js("[...document.querySelectorAll('#poolList .pit')].map(li => [li.querySelector('strong').textContent, !![...li.querySelectorAll('button')].find(b => /^Redo$/.test(b.textContent.trim()))])");
        await js("(() => { const li = [...document.querySelectorAll('#poolList .pit')].find(l => /Address the interface/.test(l.textContent)); [...li.querySelectorAll('button')].find(b => /^Redo$/.test(b.textContent.trim())).click(); })()"); await wait(900);
        await js("(() => { const t = document.querySelector('#chRedoBody textarea'); t.value = 'interface G0/0\\n ip address 192.168.1.1 255.255.255.0\\n no shutdown'; t.dispatchEvent(new Event('input')); [...document.querySelectorAll('#chRedoBody button')].find(b => /Check output/.test(b.textContent)).click(); })()"); await wait(1200);
        L.redoCard = await js("(() => ({ shown: !document.getElementById('chRedoCard').hidden, title: document.getElementById('chRedoTitle').textContent, fb: (document.querySelector('#chRedoBody .fb.ok') || {}).textContent || '' }))()"); await shot('chal-redo');
        L.redoUnchanged = snap() === before; await js("document.getElementById('chRedoEnd').click()"); await wait(300); L.redoEnded = await js("document.getElementById('chRedoCard').hidden"); }
      { // Unlock card redesign, Make a variant, Settings > Challenges, and the card in every look
        const wc = main!.webContents; await js("document.getElementById('tab-challenges').click()"); await wait(1200);
        L.openStrip = await js("[...document.querySelectorAll('#chalOpen .ulk-open')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())"); L.openSite = Object.keys(engine.core.d.unlocks.siteUnlocks).find(k => engine.core.d.unlockBy?.[k] === 'challenge') ?? null;
        await js("document.getElementById('tab-quiz').click()"); await wait(600); L.quizUnlockList = await js("document.getElementById('unlockList').textContent");
        await js("document.getElementById('tab-sites').click()"); await wait(600); L.sitesFirst = await js("(() => { const li = document.querySelector('#siteList li'); return li ? li.textContent.replace(/\\s+/g, ' ').trim() : ''; })()"); await shot('sites-unlocked');
        await js("document.getElementById('tab-challenges').click()"); await wait(800);
        L.ulkLine = await js("document.getElementById('chalWhy').textContent"); L.ulkGet = await js("!document.getElementById('chalGet').hidden"); L.ulkOldGone = await js("!document.getElementById('chalChips') && !document.querySelector('#chalCard details')");
        L.ulkGrey = await js("(() => { const b = document.getElementById('chalStart'), cs = getComputedStyle(b); return b.disabled && getComputedStyle(b.querySelector('.lock')).display !== 'none' && !/gradient/.test(cs.backgroundImage) && cs.boxShadow === 'none'; })()");
        await js("document.querySelector('#chalCard .ulk-note').scrollIntoView({ block: 'center' })"); await wait(400); wc.focus(); await js("document.getElementById('chalCount').focus()"); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await wait(200);
        L.ulkTabbedTo = await js("document.activeElement.className"); if (!/ulk-note/.test(L.ulkTabbedTo) || await js("document.getElementById('chalRules').hidden")) { await js("document.querySelector('#chalCard .ulk-note').blur()"); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' }); await js("document.querySelector('#chalCard .ulk-note').focus()"); await wait(250); }
        L.ulkRules = await js("(() => { const t = document.getElementById('chalRules'); return !t.hidden && /Rules for challenge unlocks/.test(t.textContent); })()"); await shot('ulk-rules'); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await wait(150);
        // Make a variant on a done challenge (built from it, with new details), through the real buttons
        const orig = study.s.challenges.find(c => c.usedBefore && !c.variantOf && c.spec.grading !== 'evidence')!, sp: any = orig.spec, v: any = { kind: orig.kind, title: orig.title + ' two', prompt: orig.prompt.replace(/\.?$/, ' This time with new values.') };
        if (sp.grading === 'answer') v.answers = ['zz-new-1']; else if (sp.grading === 'match') v.patterns = ['zz new expected line']; else { Object.assign(v, { language: sp.language, fn: sp.fn, starter: sp.starter, cases: [{ args: [101, 202], expected: 303 }, { args: [7, 8], expected: 15 }, { args: [0, 0], expected: 0 }] }); }
        const row = `#poolList button[aria-label="Make a variant: ${orig.title.replace(/"/g, '\\"')}"]`; L.varBtn = await js(`!!document.querySelector(${JSON.stringify(row)})`);
        await js(`document.querySelector(${JSON.stringify(row)}).scrollIntoView({ block: 'center' })`); await wait(300); const vr = await js(`(() => { const b = document.querySelector(${JSON.stringify(row)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
        wc.sendInputEvent({ type: 'mouseMove', x: Math.round(vr.x), y: Math.round(vr.y) }); await wait(700); L.varTip = await js("(() => { const t = document.getElementById('chVariantTip'); return !t.hidden && /^Make a variant with a chatbot/.test(t.textContent); })()"); await shot('variant-hover'); wc.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 }); await wait(200);
        await js(`document.querySelector(${JSON.stringify(row)}).click()`); await wait(600); L.varClip = clipboard.readText().includes(orig.prompt.slice(0, 40)) && /Stay strictly inside the material/.test(clipboard.readText());
        await js(`document.querySelector(${JSON.stringify(row.replace('Make a variant', 'Paste variant'))}).click()`); await wait(300);
        await js(`(() => { const t = document.querySelector('#poolList textarea'); t.value = ${JSON.stringify('```json\n' + JSON.stringify({ variant: v, working: 'Changed the values; worked out the new answer.' }) + '\n```')}; })()`); await click('#poolList button', 'Read variant'); await wait(1300);
        L.varDraft = await js("[...document.querySelectorAll('#chDrafts .draft')].some(d => /A variant of/.test(d.textContent))"); await shot('variant-draft');
        L.axeVariant = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))');
        const vd = challenges.view().drafts.find(d => d.variantOf); if (vd) challenges.discardDraft(vd.id); broadcast(); await wait(600);
        // the pool by material: header with counts, READY/DONE sections, kind tiles; Remove asks first (Cancel keeps it)
        L.poolHead = await js("[...document.querySelectorAll('#poolList > .pgrp > summary')].map(x => [...x.querySelectorAll('span')].map(e => e.textContent).join(' '))");
        L.poolSecs = await js("[...document.querySelectorAll('#poolList > .pgrp[open] .psec')].map(x => x.textContent)"); L.poolTiles = await js("document.querySelectorAll('#poolList .pit .ptile svg').length === document.querySelectorAll('#poolList .pit').length");
        L.poolCount = challenges.view().pool.length; const firstRm = "#poolList .pit .pacts button[aria-label^='Remove challenge']";
        await js(`document.querySelector("${firstRm}").scrollIntoView({ block: 'center' })`); await js(`document.querySelector("${firstRm}").click()`); await wait(300);
        L.rmAsk = await js("(document.querySelector('#poolList .pacts .cfm') || {}).textContent || ''"); await shot('pool-confirm'); await click('#poolList .pacts button', 'Cancel'); await wait(300);
        L.rmKept = challenges.view().pool.length === L.poolCount && await js(`!!document.querySelector("${firstRm}")`); await shot('pool-grouped');
        L.axePool = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))');
        // a blocked site's Remove asks first too (Cancel keeps it)
        await js("document.getElementById('tab-sites').click()"); await wait(600); const siteCount = engine.core.d.sites.length; await js("document.querySelector('#siteList li .btn[aria-label^=\"Remove\"], #siteList li button.danger, #siteList li button:last-child').click()"); await wait(300);
        L.siteAsk = await js("(document.querySelector('#siteList .cfm') || {}).textContent || ''"); await shot('site-confirm'); await click('#siteList button', 'Cancel'); await wait(300); L.siteKept = engine.core.d.sites.length === siteCount;
        await js("document.getElementById('tab-challenges').click()"); await wait(600);
        // open/closed groups are remembered: close the newest one, reload, it stays closed; open it again
        await js("(() => { const d = document.querySelector('#poolList > .pgrp'); d.open = false; })()"); await wait(200); wc.reload(); await wait(2500); await js("document.getElementById('tab-challenges').click()"); await wait(900);
        L.poolRemembered = await js("(() => { const d = document.querySelector('#poolList > .pgrp'); return !!d && d.open === false; })()"); await js("(() => { const d = document.querySelector('#poolList > .pgrp'); d.open = true; })()"); await wait(200);
        // Settings > Challenges
        await js("document.getElementById('tab-settings').click()"); await wait(500); await js("document.getElementById('chSetCard').open = true; document.getElementById('chSetCard').dispatchEvent(new Event('toggle'))"); await wait(900);
        L.setVals = await js("['chRecent','chWait','chStruggle','chPerSet'].map(i => document.getElementById(i).value).join(',')");
        await js("document.getElementById('chWait').value = 2; document.getElementById('chStruggle').value = 3"); await click('#chReuseSave'); await wait(600); L.setErr = await js("document.getElementById('chReuseErr').textContent");
        await js("document.getElementById('chWait').value = 7; document.getElementById('chStruggle').value = 3; document.getElementById('chPerSet').value = 2"); await click('#chReuseSave'); await wait(600); L.setSaved = engine.core.d.quizSettings.reuse.perSet;
        L.remOn = await js("document.getElementById('chRemOn').checked"); L.axeSettings = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))'); await shot('settings-challenges');
        engine.core.updateQuizSettings({ reuse: { recentDays: 14, waitDays: 7, struggleDays: 3, perSet: 1 } });
        // the card in every look: readable (axe color contrast) in both states, and screenshots of a few
        await js("document.getElementById('tab-challenges').click()"); await wait(900); L.ulkLooks = []; const looks: string[] = [];
        for (const style of ['calm', 'bold']) for (const finish of ['soft', 'glass', 'glassBlend']) for (const palette of ['default', 'indigo', 'blush']) for (const theme of ['light', 'dark']) {
          engine.updateSettings({ style, finish, palette, theme } as any); broadcast(); await wait(450);
          for (const ready of [false, true]) {
            await js(`(() => { const b = document.getElementById('chalStart'); b.disabled = ${!ready}; document.getElementById('chalGet').hidden = ${ready}; })()`); await wait(80);
            const bad = await js(axeSrc + `;axe.run({ include: [['#chalCard'], ['#poolList']] },{runOnly:['color-contrast'],resultTypes:['violations']}).then(r => r.violations.flatMap(v => v.nodes.map(n => n.target.join(' '))))`);
            if (bad.length) L.ulkLooks.push(`${style}/${finish}/${palette}/${theme}/${ready ? 'ready' : 'greyed'}: ${bad.join(', ')}`);
            if ((style === 'calm' && finish === 'soft' && palette === 'indigo' && theme === 'light') || (finish === 'glass' && palette === 'indigo' && theme === 'light' && style === 'calm') || (finish === 'glassBlend' && palette === 'blush' && theme === 'dark' && style === 'calm') || (style === 'bold' && finish === 'soft' && palette === 'default' && theme === 'dark')) {
              const r = await js("(() => { const c = document.getElementById('chalCard'); c.scrollIntoView({ block: 'start' }); const b = c.getBoundingClientRect(), e = c.querySelector('.ulk-go').getBoundingClientRect(); return { x: Math.floor(b.left), y: Math.max(0, Math.floor(b.top)), width: Math.ceil(b.width), height: Math.ceil(e.bottom + 24 - Math.max(0, b.top)) }; })()"); await wait(150);
              fs.writeFileSync(path.join(dir, `ulk-${style}-${finish}-${palette}-${theme}-${ready ? 'ready' : 'greyed'}.png`), (await wc.capturePage(r)).toPNG()); looks.push(`${style}-${finish}-${palette}-${theme}`); }
            if (!ready && ((style === 'calm' && finish === 'soft' && palette === 'indigo' && theme === 'light') || (style === 'calm' && finish === 'glassBlend' && palette === 'blush' && theme === 'dark') || (style === 'bold' && finish === 'glass' && palette === 'default' && theme === 'light'))) {
              const pr = await js("(() => { const c = document.getElementById('poolList'); c.scrollIntoView({ block: 'start' }); const b = c.getBoundingClientRect(); return { x: Math.floor(b.left), y: Math.max(0, Math.floor(b.top)), width: Math.ceil(b.width), height: Math.min(Math.ceil(b.height), 740) }; })()"); await wait(150);
              fs.writeFileSync(path.join(dir, `pool-${style}-${finish}-${palette}-${theme}.png`), (await wc.capturePage(pr)).toPNG()); }
          } }
        engine.updateSettings({ style: 'calm', finish: 'soft', palette: 'default', theme: 'system' } as any); broadcast(); await wait(400); L.ulkLooksChecked = 36;
        // the quiz cards in every look: "Unlock with a quiz" greyed out with its red box, and ready; "Last quiz" beside it
        await js("document.getElementById('tab-quiz').click()"); await wait(900); L.quizLooks = []; L.quizHasResult = await js("!document.getElementById('resultCard').hidden");
        for (const style of ['calm', 'bold']) for (const finish of ['soft', 'glass', 'glassBlend']) for (const palette of ['default', 'indigo', 'blush']) for (const theme of ['light', 'dark']) {
          engine.updateSettings({ style, finish, palette, theme } as any); broadcast(); await wait(450);
          for (const ready of [false, true]) {
            await js(`(() => { document.getElementById('quizStart').disabled = ${!ready}; const x = document.getElementById('quizErrBox'); x.hidden = ${ready}; if (!${ready}) document.getElementById('quizErr').textContent = 'Add study material first (Materials tab in the desktop app), or your own questions on the Study tab.'; })()`); await wait(80);
            const bad = await js(axeSrc + `;axe.run({ include: [['#startCard'], ['#resultCard']] },{runOnly:['color-contrast'],resultTypes:['violations']}).then(r => r.violations.flatMap(v => v.nodes.map(n => n.target.join(' '))))`);
            if (bad.length) L.quizLooks.push(`${style}/${finish}/${palette}/${theme}/${ready ? 'ready' : 'greyed'}: ${bad.join(', ')}`);
            if (!ready && ((style === 'calm' && finish === 'soft' && palette === 'indigo' && theme === 'light') || (style === 'calm' && finish === 'glassBlend' && palette === 'blush' && theme === 'dark') || (style === 'bold' && finish === 'glass' && palette === 'default' && theme === 'light') || (style === 'bold' && finish === 'soft' && palette === 'default' && theme === 'dark'))) {
              const r = await js("(() => { const c = document.getElementById('view-quiz'); c.scrollIntoView({ block: 'start' }); const b = c.getBoundingClientRect(); return { x: Math.floor(b.left), y: Math.max(0, Math.floor(b.top)), width: Math.ceil(b.width), height: Math.min(Math.ceil(b.height), 760) }; })()"); await wait(150);
              fs.writeFileSync(path.join(dir, `quiz-${style}-${finish}-${palette}-${theme}.png`), (await wc.capturePage(r)).toPNG()); }
          } }
        engine.updateSettings({ style: 'calm', finish: 'soft', palette: 'default', theme: 'system' } as any); broadcast(); await wait(400); L.quizLooksChecked = 36;
        await js("document.getElementById('tab-study').click(); document.getElementById('aboutBtn').click()"); await wait(700); L.studyLooks = [];
        for (const style of ['calm', 'bold']) for (const finish of ['soft', 'glass', 'glassBlend']) for (const palette of ['default', 'indigo', 'blush']) for (const theme of ['light', 'dark']) {
          engine.updateSettings({ style, finish, palette, theme } as any); broadcast(); await wait(450);
          const bad = await js(axeSrc + `;axe.run(document.getElementById('view-study'),{runOnly:['color-contrast'],resultTypes:['violations']}).then(r => r.violations.flatMap(v => v.nodes.map(n => n.target.join(' '))))`);
          if (bad.length) L.studyLooks.push(`${style}/${finish}/${palette}/${theme}: ${bad.join(', ')}`);
          if ((style === 'calm' && finish === 'soft' && palette === 'indigo' && theme === 'light') || (style === 'bold' && finish === 'glass' && palette === 'blush' && theme === 'light') || (style === 'calm' && finish === 'glassBlend' && palette === 'default' && theme === 'dark')) {
            const r = await js("(() => { const c = document.getElementById('view-study'); c.scrollIntoView({ block: 'start' }); const b = c.getBoundingClientRect(); return { x: Math.floor(b.left), y: Math.max(0, Math.floor(b.top)), width: Math.ceil(b.width), height: Math.min(Math.ceil(b.height), 760) }; })()"); await wait(150);
            fs.writeFileSync(path.join(dir, `study-${style}-${finish}-${palette}-${theme}.png`), (await wc.capturePage(r)).toPNG()); } }
        await js("document.getElementById('aboutBtn').click()"); engine.updateSettings({ style: 'calm', finish: 'soft', palette: 'default', theme: 'system' } as any); broadcast(); await wait(400); L.studyLooksChecked = 36;
      }
      practiceSupport = { supported: true, reason: 'Simulated for this check (no window manager here).' }; await js("document.getElementById('tab-practice').click()"); await wait(1200); await shot('practice-idle');
      L.axePractice = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))'); L.skillOptions = await js("[...document.querySelectorAll('#prSkill option')].map(o => o.textContent)");
      await click('#prStart'); await wait(3600); L.counting = await js("document.getElementById('prState').textContent");
      smokeWin = { process: 'slack', title: 'chat' }; await wait(2500); L.outside = await js("document.getElementById('prState').textContent"); smokeWin = { process: 'gns3', title: 'GNS3' }; await wait(2300); await shot('practice-running'); L.perTool = practice.view().session?.perTool.map(t => t.name);
      await click('#prStop'); await wait(900); L.practiceRecorded = engine.core.d.practiceSessions.length; L.wrapShown = await js("!document.getElementById('prWrapCard').hidden");
      await js("document.getElementById('prWrapDid').value = 'Warm-up'; document.getElementById('prWrapNext').value = 'VLAN lab'"); await click('#prWrapSave'); await wait(900);
      L.wrapSaved = practice.view().wraps[0]; L.nextGoal = await js("document.getElementById('prGoal').value");
      // a starter pack lab: checked only when every check passes on pasted output, through the real UI
      await click('#prPacks button'); await wait(1200); L.packTasks = await js("[...document.querySelectorAll('#prTasks strong')].map(x => x.textContent)"); await click('#prTasks button', 'Open'); await wait(900);
      const VL = 'VLAN Name                             Status    Ports\n---- -------------------------------- --------- -------------------------------\n1    default                          active    Gi0/1, Gi0/2\n10   Sales                            active    Fa0/1, Fa0/2\n20   IT                               active    Fa0/3, Fa0/4';
      const PING = 'Pinging 192.168.10.12 with 32 bytes of data:\nReply from 192.168.10.12: bytes=32 time<1ms TTL=128\n\nPing statistics for 192.168.10.12:\n    Packets: Sent = 4, Received = 4, Lost = 0 (0% loss),';
      const fillOut = (i: number, v: string) => js(`(() => { const t = document.querySelectorAll('#prTasks .ptask textarea.out')[${i}]; t.focus(); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input')); })()`);
      await fillOut(0, VL.replace('IT  ', 'HR  ')); await fillOut(1, PING); await wait(2500); L.focusKeptPractice = await js("document.activeElement.getAttribute('aria-label')");
      await click('#prTasks button', 'Check now'); await wait(1200); L.firstCheck = await js("[...document.querySelectorAll('#prTasks .ptask [role=status] .chip')].map(c => c.textContent)"); L.doneAfterFail = engine.core.d.practiceBook.done.length;
      await fillOut(0, VL); await click('#prTasks button', 'Check now'); await wait(1200); L.secondCheck = await js("document.querySelector('#prTasks .ptask [role=status] .chip').textContent"); L.doneAfterPass = engine.core.d.practiceBook.done.length;
      L.decidingLine = await js("(document.querySelector('#prTasks .ptask code.decide') || {}).textContent"); await shot('practice-checked');
      { // Redo on a checked practice task: fresh inputs, checked again, nothing saved
        const book = () => JSON.stringify([engine.core.d.practiceBook.done, engine.core.d.practiceBook.tasks.map(t => [t.id, t.doneAt, t.lastRun, t.at])]), b0 = book();
        await js("[...document.querySelectorAll('#prTasks .ptask h3 button')].find(b => /Redo/.test(b.textContent)).click()"); await wait(900);
        L.prRedoFresh = await js("[...document.querySelectorAll('#prTasks .ptask textarea.out')].every(t => t.value === '') && /Doesn't count/.test(document.querySelector('#prTasks .ptask h3').textContent)");
        await fillOut(0, VL); await fillOut(1, PING); await click('#prTasks button', 'Check now'); await wait(1200);
        L.prRedoResult = await js("(document.querySelector('#prTasks .ptask [role=status]') || {}).textContent || ''"); await shot('practice-redo'); L.prRedoUnchanged = book() === b0;
        await click('#prTasks button', 'End practice'); await wait(600); L.prRedoEnded = await js("!/Doesn't count/.test(document.querySelector('#prTasks .ptask h3').textContent)"); }
      { // Labs from your material: the prompt carries the chosen material; a pasted series adds several tasks with their topology
        await js("document.getElementById('tab-practice').click()"); await wait(1500);
        L.labsMats = await js("document.getElementById('labsMat').options.length"); await js("document.querySelector('input[name=labsKind][value=big]').click()"); await wait(900);
        L.labsBig = await js("document.getElementById('labsText').textContent.slice(0, 4000)"); await js("document.querySelector('input[name=labsKind][value=series]').click()"); await wait(900);
        await js("document.getElementById('labsPrev').open = true; document.getElementById('labsCard').scrollIntoView({ block: 'start' })"); await wait(400); await shot('practice-labs');
        await js("document.getElementById('labsCopy').click()"); await wait(500); L.labsClip = clipboard.readText().slice(0, 4000);
        const before = engine.core.d.practiceBook.tasks.length, lab = (n: number) => ({ title: `Series lab ${n}`, topology: { devices: ['R1 (2911 router)', 'SW1 (2960 switch)'], links: [['R1 G0/0', 'SW1 G0/1']], addressing: ['R1 G0/0 192.168.1.1/24'] }, start: n > 1 ? 'vlan 10' : '', steps: ['Configure it'], checks: [{ command: 'show vlan brief', expect: [{ vlan: 10, name: 'Sales' }] }] });
        await js("document.getElementById('labsPaste').click()"); await wait(400);
        await js(`(() => { const t = document.getElementById('prPasteText'); t.value = ${JSON.stringify('```json\n' + JSON.stringify({ focusTasks: 1, tasks: [lab(1), lab(2)] }) + '\n```')}; t.dispatchEvent(new Event('input')); document.getElementById('prPastePreview').click(); })()`); await wait(800);
        L.labsAddAll = await js("[...document.querySelectorAll('#prPasteOut button')].map(b => b.textContent).join('|')"); await js("[...document.querySelectorAll('#prPasteOut button')].find(b => /^Add all 2/.test(b.textContent)).click()"); await wait(1500);
        const added = engine.core.d.practiceBook.tasks.filter(t => /^Series lab/.test(t.title)); L.labsAdded = engine.core.d.practiceBook.tasks.length - before; L.labsNotes = added.map(t => t.notes).join('\n---\n').slice(0, 2000); } L.axePracticeChecked = await js(axeSrc + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id))');
      L.practiceNeverUnlocks = Object.keys(engine.core.d.unlocks.siteUnlocks).length === L.unlocked.length; L.streakUnaffected = engine.core.d.sessions.filter(x => x.outcome === 'completed').length;
    } catch (e: any) { L.error = String(e.message).slice(0, 400); }
    (globalThis as any).__mock?.close(); fs.writeFileSync(path.join(dir, 'partial.json'), JSON.stringify(out, null, 1));
  }
  { // screen checks: opt in through the real UI, force one check now (real capture of the virtual screen + real OCR), verify indicators and that nothing image-like is left on disk
    const V: any = (out.screen = {});
    try {
      engine.stop(); engine.startFocus(); if (!widget || widget.isDestroyed()) toggleWidget(); await js("document.getElementById('tab-focus').click()"); await wait(1500);
      V.offByDefault = !screenChecks.view().session; V.chipHiddenBefore = await js("document.getElementById('scChip').hidden");
      await js("(() => { const m = [...document.querySelectorAll('#scMat option')].find(o => o.textContent === 'guide.md'); document.getElementById('scMat').value = m ? m.value : ''; document.getElementById('scWords').value = 'switching vlan trunk'; document.getElementById('scInt').value = '5'; document.getElementById('scOn').click(); return true; })()"); await wait(1500);
      V.enabled = screenChecks.view().session; V.scErr = await js("document.getElementById('scErr').textContent"); V.chipShown = !(await js("document.getElementById('scChip').hidden")); V.widgetShown = widget ? !(await widget.webContents.executeJavaScript("document.getElementById('wsc').hidden")) : null; V.trayTip = (tray as any)?.getToolTip?.() ?? null;
      await shot('screen-on'); screenChecks.s.session!.nextAt = Date.now(); const t1 = Date.now(); while (Date.now() - t1 < 60_000 && !screenChecks.s.flags.length) await wait(500); await wait(1500);
      V.flags = screenChecks.view().flags.map(f => ({ label: f.label, hits: f.hits, checked: f.checked })); V.nextInMin = Math.round((screenChecks.view().session?.nextInMs ?? 0) / 60000);
      const ud = app.getPath('userData'), walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
      V.imageFilesOnDisk = walk(ud).filter(f => /\.(png|jpe?g|bmp|webp)$/i.test(f)).length; V.savedHasNoScreenText = !/Screen checks|Insights|Practice/.test(fs.readFileSync(path.join(ud, 'screen.json'), 'utf8'));
      await js("document.getElementById('tab-focus').click()"); await wait(1500); await shot('screen-flag');
      if (screenChecks.view().flags[0] && screenChecks.view().flags[0].label !== 'unreadable') { await js("[...document.querySelectorAll('#scFlags button')].find(b => b.textContent === 'Label is wrong').click()"); await wait(800); V.corrected = screenChecks.view().flags[0].effective; }
      V.axeFocus = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r => r.violations.map(v => v.id + ":" + v.nodes[0].target.join(" ")))');
      engine.stop(); await wait(1800); V.endedWithSession = !screenChecks.view().session; V.chipHiddenAfter = await js("document.getElementById('scChip').hidden");
      V.compat = await js("[...document.querySelectorAll('#compat li')].map(li => li.querySelector('strong').textContent + ' = ' + li.querySelector('.chip').textContent)"); V.compatChip = await js("(document.querySelector('#chips .linkchip') || {}).textContent || ''"); await shot('compat');
    } catch (e: any) { V.error = String(e.message).slice(0, 400); }
  }
  { // synthetic history so the Insights screen and the accessibility audit see realistic content
    const day = 86_400_000, base = Date.now(), S = engine.s;
    for (let i = 0; i < 40; i++) { if (i === 5 || i === 22) continue; const mins = i === 11 ? 24 : 25 + (i % 4) * 10, end = base - i * day - 3600_000;
      S.sessions.push({ id: `h${i}`, startedAt: end - mins * 60000, endedAt: end, plannedMs: mins * 60000, actualMs: mins * 60000, outcome: i === 9 ? 'stopped' : 'completed' }); if (i % 6 === 0) S.sessions.push({ id: `h${i}b`, startedAt: end - 5400_000, endedAt: end - 3600_000, plannedMs: 30 * 60000, actualMs: 30 * 60000, outcome: 'completed' }); }
    for (let i = 0; i < 14; i++) S.interceptions.push({ at: base - i * day / 2, site: i % 3 ? 'youtube.com' : 'reddit.com' });
    S.quizHistory.push({ at: base - 2 * day, mode: 'normal', site: 'youtube.com', correct: 18, total: 20, verdict: 'pass', unlock: 'site' }, { at: base - 1 * day, mode: 'normal', site: 'reddit.com', correct: 20, total: 20, verdict: 'perfect', unlock: 'all' }, { at: base - 3 * day, mode: 'normal', site: 'youtube.com', correct: 15, total: 20, verdict: 'cooldown', unlock: 'none' }, { at: base - 4 * day, mode: 'normal', site: 'youtube.com', correct: 16, total: 20, verdict: 'retry', unlock: 'none' });
    engine.tick(); await wait(300);
    await js("document.getElementById('tab-insights').click()"); await wait(1200); out.celebrationShown = await js("!document.getElementById('celebrate').hidden"); out.celebrationText = await js("document.getElementById('celT').textContent"); await shot('insights-celebration');
    await js("document.getElementById('celOk').click()"); await wait(500); out.celebrationGone = await js("document.getElementById('celebrate').hidden"); out.unseenAfter = engine.snapshot().newAchievements.length; await wait(900); await shot('insights');
    out.cal = await js("document.querySelectorAll('#calBody button.day').length"); out.activeDaysShown = await js("document.querySelectorAll('#calBody button.day.active').length");
    await js("document.querySelector('#calBody button.day[tabindex=\"0\"]').focus()"); await js("document.getElementById('calBody').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))"); await wait(300);
    out.arrowMovedFocus = await js("document.activeElement && document.activeElement.classList.contains('day') && document.activeElement.getAttribute('aria-label')");
    await js("document.getElementById('mPrev').click()"); await wait(900); out.prevMonthTitle = await js("document.getElementById('mTitle').textContent"); out.prevMonthActive = await js("document.querySelectorAll('#calBody button.day.active').length");
    await js("document.getElementById('mNext').click()"); await wait(900);
    out.focusKept = {}; for (const [tab, sel, ms] of [['sites', '#siteList button', 2600], ['materials', '#matList button', 2600], ['insights', '#calBody button.day[tabindex=\"0\"]', 5600]] as const) {
      await js(`document.getElementById('tab-${tab}').click()`); await wait(700); const label = await js(`(() => { const el = document.querySelector('${sel}'); if (!el) return 'MISSING'; el.focus(); return el.getAttribute('aria-label') || el.textContent; })()`);
      await wait(ms); out.focusKept[tab] = (await js("document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent)")) === label && label !== 'MISSING'; }
    { // a second launch must hand over to this copy and exit, without a tray icon, windows or the browser-connection pipe
      const { spawn } = await import('node:child_process'); const t0 = Date.now(); let shown = false; app.once('second-instance', () => { shown = true; });
      const child = spawn(process.execPath, process.argv.slice(1), { env: { ...process.env, FOCUS_SMOKE_DIR: '' }, stdio: 'ignore' });
      const code = await new Promise<number | null>(res => { const t = setTimeout(() => { child.kill(); res(null); }, 20000); child.on('exit', c => { clearTimeout(t); res(c); }); });
      await wait(500); out.secondInstance = { exitCode: code, ms: Date.now() - t0, firstAskedToShow: shown, linkErrors: registrations.filter(r => r.status === 'error').length };
    }
    { // floating timer: compact pill <-> expanded panel; only the window changes, the timer keeps running
      if (!widget || widget.isDestroyed()) toggleWidget(); await wait(1200); engine.stop(); engine.startFocus(); await wait(400);
      const W: any = {}, before = engine.snapshot().remainingMs; W.expandedBounds = widget!.getBounds();
      await widget!.webContents.executeJavaScript("document.getElementById('wcollapse').click()"); await wait(1200);
      W.miniBounds = widget!.getBounds(); W.miniShown = await widget!.webContents.executeJavaScript("!document.getElementById('wmini').hidden && document.getElementById('wfull').hidden");
      W.axeMini = await widget!.webContents.executeJavaScript(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r=>r.violations.map(v=>v.id))');
      await widget!.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-mini.png'), img.toPNG()));
      await widget!.webContents.executeJavaScript("document.getElementById('wexpand').click()"); await wait(1200);
      W.backBounds = widget!.getBounds(); W.stillRunning = engine.snapshot().timer.status === 'running' && engine.snapshot().remainingMs <= before && before - engine.snapshot().remainingMs < 6000;
      await widget!.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-expanded.png'), img.toPNG()));
      const jsT = (code: string) => Promise.race([widget!.webContents.executeJavaScript(code), new Promise(r => setTimeout(() => r("timeout"), 8000))]);
      W.dial = await jsT("(() => { const f = document.querySelector('.wdialface'), b = document.getElementById('wfbar'), r = f && f.getBoundingClientRect(), well = document.querySelector('.wdialwell'); return { w: r && Math.round(r.width), h: r && Math.round(r.height), shadow: !!well && getComputedStyle(well).boxShadow !== 'none', offset: b && +b.getAttribute('stroke-dashoffset'), time: document.getElementById('wtime').textContent }; })()");
      W.axeExpanded = await jsT("axe.run(document,{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))"); // axe is already loaded in this page (compact check)
      { // a break on every desktop timer surface: countdown and BREAK centred in the dial (same size as in Focus), the pill, the Today ring; break-ring colours; the logo
        const ringOf = `(() => { const c = r => ({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width) }); const f = document.querySelector('.wdialface'), t = document.getElementById('wtime'), l = document.getElementById('wdlabel'), m = document.querySelector('.wmini .wring'), mt = document.getElementById('wmtime');
          const box = e => e && e.getClientRects().length ? c(e.getBoundingClientRect()) : null; const tb = box(t), lb = box(l);
          return { dial: box(f), time: t.textContent, group: tb && lb ? { y: Math.round(((tb.y - t.getBoundingClientRect().height / 2) + (lb.y + l.getBoundingClientRect().height / 2)) / 2), x: tb.x } : tb, label: l.hidden ? null : l.textContent, mini: box(m), miniTime: mt.textContent, miniLabel: document.getElementById('wmlabel').textContent,
            stop: getComputedStyle(document.querySelector('#wfull .g1')).stopColor, offset: +document.getElementById('wfbar').getAttribute('stroke-dashoffset'), onbreak: document.getElementById('wfull').classList.contains('onbreak'),
            logo: (() => { const i = document.querySelector('.wlogo'); return i && { src: i.getAttribute('src'), nw: i.naturalWidth, nh: i.naturalHeight, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height }; })() }; })()`;
        const B: any = { focus: await jsT(ringOf) }; engine.stop(); engine.s.activeBreak = C.startBreak(Date.now() - 54400, 5 * 60000); broadcast(); await wait(5600); // past any 5-second encouragement in the pill
        B.expanded = await jsT(ringOf); await widget!.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-break-expanded.png'), img.toPNG()));
        await widget!.webContents.executeJavaScript("document.getElementById('wcollapse').click()"); await wait(1200); B.mini = await jsT(ringOf);
        await widget!.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-break-mini.png'), img.toPNG()));
        await widget!.webContents.executeJavaScript("document.getElementById('wexpand').click()"); await wait(1200);
        await js("document.getElementById('tab-today').click()"); await wait(500);
        B.today = await js("(() => { const b = document.querySelector('.ringbox'), t = document.getElementById('time'); return { onbreak: b.classList.contains('onbreak'), time: t.firstChild.nodeValue, status: document.getElementById('status').textContent, stop: getComputedStyle(b.querySelector('.g1')).stopColor, label: t.getAttribute('aria-label') }; })()");
        await shot('today-break'); engine.updateSettings({ breakRing: 'blend' }); broadcast(); await wait(700);
        B.blend = { widget: await jsT("[...document.querySelectorAll('#dialGrad .g1, #dialGrad .g2, #dialGrad .g3')].map(x => getComputedStyle(x).stopColor)"), today: await js("[...document.querySelectorAll('.ringbox .g1, .ringbox .g2, .ringbox .g3')].map(x => getComputedStyle(x).stopColor)") };
        await widget!.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-break-blend.png'), img.toPNG())); await shot('today-break-blend');
        await js("document.getElementById('tab-settings').click()"); await wait(500); B.apRadio = await js("(() => { const r = document.querySelector('input[name=apBreakRing]:checked'); return r && r.value; })()");
        await js("document.getElementById('appearanceCard').open = true; document.getElementById('appearanceCard').scrollIntoView()"); await wait(300); await shot('appearance-break-ring'); await js("document.getElementById('appearanceCard').open = false");
        await js("document.querySelector('input[name=apBreakRing][value=accent]').click()"); await wait(700); B.savedAccent = engine.s.settings.breakRing;
        engine.endBreak(); engine.startFocus(); broadcast(); await wait(700); B.after = await jsT(ringOf); out.breakRing = B; // focus again for the checks that follow
      }
      await jsT("setTimeout(() => document.getElementById('wclose').click(), 0); true"); await wait(800); /* clicked after the reply, so a closing window never leaves this waiting */ W.hiddenByX = !widget || widget.isDestroyed(); W.runningAfterX = engine.snapshot().focusActive;
      engine.stop(); toggleWidget(); await wait(1200); out.widgetModes = W;
    }
    { // Settings: General first and open, the rest alphabetical and folded (one open at a time); Surface look and Soft Blush applied and saved
      const S: any = {}, openIds = "[...document.querySelectorAll('#setList > details')].filter(d => d.open).map(d => d.querySelector('h2').textContent)", cssVar = (v: string) => `getComputedStyle(document.documentElement).getPropertyValue('${v}').trim().toUpperCase()`;
     
      S.order = await js("[...document.querySelectorAll('#view-settings > .card h2, #setList > details > summary h2')].map(h => h.textContent)");
      S.openAtStart = await js(openIds); S.generalShown = await js("document.getElementById('login').checkVisibility()"); S.soundFolded = await js("!document.getElementById('sndVol').checkVisibility()");
      await shot('settings-folded'); await js("document.querySelector('#soundCard > summary').click()"); await wait(250); S.afterSound = await js(openIds); S.soundShown = await js("document.getElementById('sndVol').checkVisibility()");
      await js("document.querySelector('#appearanceCard > summary').click()"); await wait(250); S.afterAp = await js(openIds);
      await js("document.querySelector('#appearanceCard > summary').click()"); await wait(250); S.afterClose = await js(openIds);
      await js("document.querySelector('#appearanceCard > summary').click()"); await wait(250); const theme0 = engine.s.settings.theme;
      S.labels = await js("[...document.querySelectorAll('input[name=apFinish], input[name=apPalette], input[name=apStyle]')].map(r => r.value + '=' + r.parentElement.childNodes[r.nextElementSibling && r.nextElementSibling.classList.contains('finprev') ? 2 : 1].nodeValue)");
      S.softChecked = await js("document.querySelector('input[name=apFinish]:checked').value");
      await js("document.querySelector('input[name=apFinish][value=glass]').click()"); await wait(800);
      S.glass = { saved: engine.s.settings.finish, root: await js("document.documentElement.dataset.finish"), blur: await js("getComputedStyle(document.getElementById('appearanceCard')).backdropFilter"), side: await js("getComputedStyle(document.querySelector('.side')).backdropFilter") };
      const hadWidget = !!widget && !widget.isDestroyed(); if (!hadWidget) toggleWidget(); await wait(1500); S.widget = widget ? await widget.webContents.executeJavaScript("({ finish: document.documentElement.dataset.finish, blur: getComputedStyle(document.querySelector('.widget')).backdropFilter, bg: getComputedStyle(document.querySelector('.widget')).backgroundImage })") : null;
      if (widget) await widget.webContents.capturePage().then(img => fs.writeFileSync(path.join(dir, 'widget-under-glass.png'), img.toPNG())); if (!hadWidget) { toggleWidget(); await wait(800); }
      await js("document.getElementById('appearanceCard').scrollIntoView()"); await wait(300); await shot('settings-glass-light');
      engine.updateSettings({ theme: 'dark' }); broadcast(); await wait(700); await shot('settings-glass-dark');
      await js("document.querySelector('input[name=apFinish][value=glassBlend]').click()"); await wait(700); S.blendSaved = engine.s.settings.finish; await shot('settings-glass-blend-dark');
      engine.updateSettings({ theme: 'light' }); broadcast(); await wait(700); await shot('settings-glass-blend-light');
      S.blendTint = await js("getComputedStyle(document.getElementById('appearanceCard')).backgroundImage.split('linear-gradient').length - 1");
      await js("document.getElementById('tab-today').click()"); await wait(600); await shot('today-glass-blend'); await js("document.getElementById('tab-settings').click()"); await wait(400);
      await js("document.querySelector('input[name=apPalette][value=blush]').click()"); await wait(700);
      S.blushCalm = { saved: engine.s.settings.palette, accent: await js(cssVar('--accent')), focus: await js(cssVar('--focus')) }; await shot('settings-blush-calm-glass-blend');
      await js("document.querySelector('input[name=apStyle][value=bold]').click()"); await wait(700);
      S.blushBold = { accent: await js(cssVar('--accent')), focus: await js(cssVar('--focus')), g3: await js(cssVar('--g3')) }; await shot('settings-blush-bold-glass-blend');
      await js("document.querySelector('input[name=apFinish][value=soft]').click()"); await wait(700); await js("document.getElementById('tab-today').click()"); await wait(600); await shot('today-blush-bold-soft');
      engine.updateSettings({ theme: 'dark' }); broadcast(); await wait(700); await shot('today-blush-bold-dark'); await js("document.getElementById('tab-settings').click()"); await wait(400);
      await js("document.querySelector('input[name=apStyle][value=calm]').click()"); await wait(400); await js("document.querySelector('input[name=apPalette][value=default]').click()"); await wait(400);
      S.softBack = { finish: engine.s.settings.finish, blur: await js("getComputedStyle(document.getElementById('appearanceCard')).backdropFilter") };
      engine.updateSettings({ theme: theme0 }); broadcast(); await wait(500); await js("document.querySelector('#appearanceCard > summary').click()"); await wait(200); out.setLook = S;
    }
    { // Settings > Phone sync: a pairing shows a working QR code and the typed code, then is cancelled; nothing listens before or after
      const P: any = {}; await js("document.getElementById('tab-settings').click(); document.querySelector('#phoneCard > summary').click()"); await wait(500);
      P.before = await js("document.getElementById('phoneNet').textContent"); P.listeningBefore = !!phoneLink?.view().listening;
      await js("document.getElementById('phonePair').click()"); await wait(1500);
      P.qr = await js("(() => { const i = document.getElementById('phoneQr'); return { w: i.naturalWidth, shown: i.checkVisibility() }; })()"); P.code = await js("document.getElementById('phoneCode').textContent");
      P.when = await js("document.getElementById('phonePairWhen').textContent"); P.listening = !!phoneLink?.view().listening;
      await js("document.getElementById('phoneCard').scrollIntoView()"); await wait(300); await shot('settings-phone-pairing');
      P.axe = await js(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ";axe.run(document.getElementById('phoneCard'),{resultTypes:['violations']}).then(r=>r.violations.map(v=>v.id))");
      await js("document.getElementById('phonePairCancel').click()"); await wait(800); P.after = { box: await js("document.getElementById('phonePairBox').hidden"), listening: !!phoneLink?.view().listening };
      await js("document.querySelector('#phoneCard > summary').click()"); out.phone = P;
    }
    out.axe = {}; out.axeWidget = widget ? await widget.webContents.executeJavaScript(fs.readFileSync(process.env.FOCUS_AXE!, 'utf8') + ';axe.run(document,{resultTypes:["violations"]}).then(r=>r.violations.map(v=>v.id))') : 'no widget'; const axeSrc = fs.readFileSync(process.env.FOCUS_AXE!, 'utf8'); await js(axeSrc);
    for (const id of ['today', 'focus', 'sites', 'study', 'materials', 'quiz', 'challenges', 'practice', 'insights', 'settings']) { await js(`document.getElementById('tab-${id}').click()`); await wait(1300);
      out.axe[id] = await js("axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].target.join(' ') })))"); }
  }
  out.pageErrors = pageErrors;
  // The run checks its own key results, so a broken screen fails loudly instead of only being recorded.
  const must: [string, boolean][] = [
    ['Phone sync: pairing shows a working QR code and the code, listens only while pairing, and Cancel stops it', !!out.phone && out.phone.listeningBefore === false && out.phone.qr.w > 100 && out.phone.qr.shown && /^[0-9A-Z]{4}(-[0-9A-Z]{4}){4}$/.test(out.phone.code) && /expires in \d+:\d\d/.test(out.phone.when) && out.phone.listening === true && out.phone.after.box === true && out.phone.after.listening === false && Array.isArray(out.phone.axe) && out.phone.axe.length === 0],
    ['Settings: General first and open; the other sections alphabetical, folded at start, one open at a time', !!out.setLook && JSON.stringify(out.setLook.order) === JSON.stringify(['General', 'Updates', 'Appearance', 'Challenges', 'Compatibility check', 'Emergency bypass', 'Focus reminders', 'Phone sync', 'Practice reminder', 'Sounds', '"Still there?" for auto-Pomodoro']) && out.setLook.openAtStart.length === 0 && out.setLook.generalShown && out.setLook.soundFolded && JSON.stringify(out.setLook.afterSound) === '["Sounds"]' && out.setLook.soundShown && JSON.stringify(out.setLook.afterAp) === '["Appearance"]' && out.setLook.afterClose.length === 0],
    ['Appearance: Soft Neumorphic is kept as the current choice; labels are Soft Neumorphic, Skeuomorphic Glass, Citrus & Indigo, Soft Blush, Calm, Bold', !!out.setLook && out.setLook.softChecked === 'soft' && ['soft=Soft Neumorphic', 'glass=Skeuomorphic Glass', 'glassBlend=Glass, pink and blue', 'default=Citrus & Indigo', 'indigo=Indigo Blue', 'blush=Soft Blush', 'calm=Calm', 'bold=Bold'].every(l => out.setLook.labels.includes(l))],
    ['Skeuomorphic Glass applies to the app and is saved; the floating timer keeps its solid look', !!out.setLook && out.setLook.glass.saved === 'glass' && out.setLook.glass.root === 'glass' && /blur/.test(out.setLook.glass.blur) && /blur/.test(out.setLook.glass.side) && !!out.setLook.widget && out.setLook.widget.finish === 'glass' && out.setLook.widget.blur === 'none' && out.setLook.blendSaved === 'glassBlend' && out.setLook.blendTint >= 2 && out.setLook.softBack.finish === 'soft' && out.setLook.softBack.blur === 'none'],
    ['Soft Blush: pastel controls in Calm and Bold, Deep Pink only as Bold highlights', !!out.setLook && out.setLook.blushCalm.saved === 'blush' && out.setLook.blushCalm.accent === '#F7C2D1' && out.setLook.blushCalm.focus === '#B8457A' && out.setLook.blushBold.accent === '#F7C2D1' && out.setLook.blushBold.focus === '#F53DBE' && out.setLook.blushBold.g3 === '#F53DBE'],
    ['the emergency bypass is in Settings (with its confirmation step), not on the Quiz tab', out.emInSettings === true && out.emInQuiz === false], ['the reminders card shows on, with Pause for today', out.remCard === 'Pause for today'], ['the bypass asks for explicit confirmation after the wait, naming the reason, and "Keep blocking" keeps it off', out.emGoEnabled === true && /every site for 15 minutes\?.*Need the bank site for a payment/.test(out.emConfirmText) && out.emConfirmFocused === 'emConfirmQ' && out.emStillOff === true && Array.isArray(out.axeConfirm2) && out.axeConfirm2.length === 0],
    ['every reminder has its 3D artwork in the notification', out.reminderArt === C.REMINDER_MESSAGES.length], ['a set of 25 pauses after 20 right answers, offering the last 5 or a stop', out.cpSet === 25 && out.cp?.shown === true && out.cp.questionHidden === true && out.cp.head === '20 of 20 correct!' && /5 more questions complete this set of 25\. Get at least 22 of 25 right for the full 60-minute unlock/.test(out.cp.text) && out.cp.go === 'Answer the last 5' && out.cp.stop === 'Stop here: 30-minute grace unlock' && out.cp.focus === 'cpGo' && Array.isArray(out.axeCheckpoint) && out.axeCheckpoint.length === 0],
    ['stopping there gives only the 30-minute grace unlock', out.cpResult?.verdict === 'grace' && out.cpResult.unlock === 'grace' && out.cpResult.total === 25 && out.cpResult.answered === 20 && /30-minute grace unlock/.test(out.cpResult.msg) && out.cpGraceMin >= 29 && out.cpGraceMin <= 30], ['a quiz question renders', !!out.activeText], ['quiz answer input renders', out.questionKind === 'short' ? out.shortInput === true && out.optionCount === 0 : out.optionCount === 3], ['a click answers and shows right or wrong', out.feedback === (out.clickedKind === 'mc' ? 'Correct' : '✗ Wrong') && out.feedbackHidesAnswer === true], ['the result stays briefly, then the next question comes', out.advancedTooEarly === false && out.advancedAfter === true], ['the answer review renders', out.reviewShown === 20],
    ['a second launch exits at once and hands over to the running copy', !!out.secondInstance && out.secondInstance.exitCode === 0 && out.secondInstance.firstAskedToShow && out.secondInstance.linkErrors === 0],
    ['the widget collapses to the compact pill (preset size) and back to its own size', !!out.widgetModes && out.widgetModes.miniShown && out.widgetModes.miniBounds.width === WIDGET_MINI.width && out.widgetModes.miniBounds.height === WIDGET_MINI.height && out.widgetModes.backBounds.width === out.widgetModes.expandedBounds.width && out.widgetModes.backBounds.height === out.widgetModes.expandedBounds.height],
    ['switching widget modes does not pause or reset the timer', !!out.widgetModes && out.widgetModes.stillRunning], ['the widget X hides it while Focus keeps running', !!out.widgetModes && out.widgetModes.hiddenByX && out.widgetModes.runningAfterX],
    ['the expanded widget shows the time inside a countdown ring with depth', !!out.widgetModes?.dial && out.widgetModes.dial.w >= 80 && out.widgetModes.dial.w === out.widgetModes.dial.h && out.widgetModes.dial.shadow && out.widgetModes.dial.offset >= 0 && /^(\d+:)?\d+:\d\d$/.test(out.widgetModes.dial.time)],
    ['no accessibility violations in the expanded widget', Array.isArray(out.widgetModes?.axeExpanded) && out.widgetModes.axeExpanded.length === 0],
    ['break: the floating dial keeps its Focus size and the countdown with BREAK sits centred in the ring', !!out.breakRing && out.breakRing.expanded.onbreak && out.breakRing.expanded.label === 'Break' && /^(4:0\d|3:\d\d)$/.test(out.breakRing.expanded.time) && out.breakRing.expanded.dial.w === out.breakRing.focus.dial.w && Math.abs(out.breakRing.expanded.group.y - out.breakRing.expanded.dial.y) <= 2 && Math.abs(out.breakRing.expanded.group.x - out.breakRing.expanded.dial.x) <= 1 && Math.abs(out.breakRing.expanded.offset - 314.16 * 0.2) < 3],
    ['break: the compact pill shows BREAK and the break countdown, with its ring', !!out.breakRing && /^(4:0\d|3:\d\d)$/.test(out.breakRing.mini.miniTime) && out.breakRing.mini.miniLabel === 'BREAK' && out.breakRing.mini.mini.w === 38],
    ['break: the Today ring shows the break countdown and label in the green accent; Focus colours come back after the break', !!out.breakRing && out.breakRing.today.onbreak && /^(4:0\d|3:\d\d)$/.test(out.breakRing.today.time) && out.breakRing.today.status === 'On a break' && out.breakRing.today.stop === 'rgb(30, 158, 122)' && out.breakRing.expanded.stop === 'rgb(30, 158, 122)' && !out.breakRing.after.onbreak && out.breakRing.after.stop === out.breakRing.focus.stop],
    ['Appearance > Break ring: Green blend applies to every ring, is shown as chosen, and Green accent is saved back', !!out.breakRing && new Set(out.breakRing.blend.widget).size === 3 && JSON.stringify(out.breakRing.blend.widget) === JSON.stringify(out.breakRing.blend.today) && out.breakRing.apRadio === 'blend' && out.breakRing.savedAccent === 'accent'],
    ['the floating timer shows the extension logo file at its square proportions', !!out.breakRing && out.breakRing.focus.logo && out.breakRing.focus.logo.src === 'extension-logo.png' && out.breakRing.focus.logo.nw === 128 && out.breakRing.focus.logo.nh === 128 && out.breakRing.focus.logo.w === out.breakRing.focus.logo.h],
    ['quiz completion comes forward as a dialog over a blurred page, focused on Close', !!out.done && out.done.modal && out.done.role === 'dialog' && out.done.ariaModal === 'true' && out.done.backdrop && /blur/.test(out.done.blur) && out.done.fixed === 'fixed' && out.done.focus === 'resultClose' && out.done.title === 'Quiz complete'],
    ['Esc closes the completion dialog and the result stays on the Quiz tab', !!out.doneClosed && !out.doneClosed.modal && out.doneClosed.visible && !out.doneClosed.backdrop && out.doneClosed.title === 'Last quiz'],
    ['no accessibility violations in the completion dialog', Array.isArray(out.axeDone) && out.axeDone.length === 0],
    ['25 / 45 / Custom under the timer set the focus length, Custom is checked against 25-180, and the Focus tab field follows', !!out.dur && out.dur.d45 === 45 && out.dur.customShown === 'durMin' && /25-180|25 to 180/.test(out.dur.badErr) && out.dur.afterBad === 45 && out.dur.d60 === 60 && out.dur.field === '60' && out.dur.back === 25],
    ['the Auto-Pomodoro control under the timer is a switch', !!out.dur && out.dur.sw.role === 'switch' && out.dur.sw.look === 'none' && out.dur.sw.w >= 40 && out.dur.sw.inToday],
    ['no accessibility violations in the focus-length controls', Array.isArray(out.dur?.axeDur) && out.dur.axeDur.length === 0],
    ['Bold shows no ✓ on any green chip', !!out.dur && out.dur.bold.nocheck === 'none' && out.dur.bold.plain === 'none'],
    ['sounds: a hidden sound window, the Sounds and "Still there?" cards in Settings, and the auto-Pomodoro switch under the timer', out.soundUi === true],
    ['sounds: "Test the timer sounds" plays the countdown and a cue through the hidden sound window', out.soundTestBtn === true && out.soundTestOsc >= 20],
    ['no accessibility violations in the compact widget', !!out.widgetModes && Array.isArray(out.widgetModes.axeMini) && out.widgetModes.axeMini.length === 0],
    ['no script errors or policy violations in any window', pageErrors.length === 0], ['no accessibility violations in the prompt windows', Array.isArray(out.axePrompt) && out.axePrompt.length === 0 && Array.isArray(out.axeConfirm) && out.axeConfirm.length === 0], ['no accessibility violations', Object.values(out.axe ?? {}).every((v: any) => v.length === 0) && (out.axeWidget ?? []).length === 0],
    ['the "Still there?" countdown ticks', Number(out.promptTextLater) < Number(out.promptText)], ['an unanswered prompt stops the session', out.stoppedWhenUnanswered === true],
    ['a scheduled session waits for confirmation', out.confirmShown === true && out.startedBeforeConfirm === false && out.startedAfterConfirm === true],
    ['Practice: a session counts active time only in the skill\'s tools, pauses outside them, and ends with a wrap-up whose "What\'s next" becomes the next goal', !!out.lab && JSON.stringify(out.lab.skillOptions) === '["General"]' && /^Counting/.test(out.lab.counting) && /^Paused: the front window/.test(out.lab.outside) && out.lab.practiceRecorded === 1 && out.lab.wrapShown === true && out.lab.wrapSaved?.next === 'VLAN lab' && out.lab.nextGoal === 'VLAN lab' && Array.isArray(out.lab.axePractice) && out.lab.axePractice.length === 0],
    ['Practice: a starter-pack lab counts only when every check passes on pasted output, shows pass or fail with the deciding line, and keeps typing focus', !!out.lab && out.lab.packTasks?.length === 5 && out.lab.doneAfterFail === 0 && out.lab.firstCheck?.[0] === 'Not all checks passed' && out.lab.firstCheck.includes('Fail') && out.lab.secondCheck === 'All checks passed' && out.lab.doneAfterPass === 1 && /^10\s+Sales/.test(out.lab.decidingLine || '') && /^Output of /.test(out.lab.focusKeptPractice || '') && Array.isArray(out.lab.axePracticeChecked) && out.lab.axePracticeChecked.length === 0 && out.lab.practiceNeverUnlocks === true],
    ['hover help: the blocked-sites line and the Auto-Pomodoro and chatbot-prompt help show on hover after a short delay (inside the window, never over the control), on keyboard focus, hide on leave and Esc, and stay linked for screen readers', !!out.hoverHelp && out.hoverHelp.hintHidden === true && out.hoverHelp.autoTextHidden === true && out.hoverHelp.tooEarly === false && out.hoverHelp.start === true && out.hoverHelp.leaveHides === true && out.hoverHelp.ring === true && out.hoverHelp.auto === true && out.hoverHelp.keyboard === true && out.hoverHelp.escHides === true && out.hoverHelp.describedBy === true && out.hoverHelp.prompt === true && out.hoverHelp.copied === 'Copied.' && out.hoverHelp.clip === true && Array.isArray(out.hoverHelp.axeTip) && out.hoverHelp.axeTip.length === 0],
    ['your forest: the Today card shows this month (the real valley in its season) and the notice bar replaces the extension chips; a finished session grows a tree; How it grows opens; the forest window opens with the month strip, Beginning shows the bare valley, the card pauses while it is open, hovering a tree tells what grew it, and no accessibility violations', !!out.forest && /^[A-Z][a-z]{2} \d{4}$/.test(out.forest.card?.month || '') && out.forest.card.frame === true && out.forest.card.notice === true && out.forest.grew === true && out.forest.about === true && out.forest.items > 0 && out.forest.last === 'session' && out.forest.win === true && /^Today · /.test(out.forest.when || '') && out.forest.strip >= 1 && /^The beginning/.test(out.forest.start || '') && out.forest.paused === true && out.forest.resumed === true && /(Focus session|Checked practice|Completed challenge)|grew it/.test(out.forest.hover || '') && Array.isArray(out.forest.axe) && out.forest.axe.length === 0],
    ['hover help: a running break, a paused break and an emergency bypass stay visible under the ring; the usual line hides again after', !!out.hoverHelp && /^Break: (5:00|4:5\d) left\. Sites are not blocked/.test(out.hoverHelp.breakLine) && /^Break paused with 3:00 left/.test(out.hoverHelp.pausedLine) && /^Emergency bypass: blocking is suspended for (10:00|9:5\d)/.test(out.hoverHelp.bypassLine) && out.hoverHelp.backToHidden === true],
    ['Challenges from a chatbot: each enabled material has Copy chatbot prompt and Paste challenges; hover shows the steps; copying says "Copied." and puts the material in the prompt; pasted answers go to the review list with unusable ones left out; no accessibility problems', !!out.lab && out.lab.chMats?.join('|') === 'Copy chatbot prompt|Paste challenges' && out.lab.chTip === true && out.lab.chCopied === 'Copied.' && out.lab.chClip === true && out.lab.chBox === true && out.lab.chPasted === '1 challenge ready to review below; 1 left out because they can\'t be checked or were repeats.' && out.lab.chDraft === true && out.lab.chPoolSame === true && Array.isArray(out.lab.axeChTip) && out.lab.axeChTip.length === 0 && Array.isArray(out.lab.axeChDraft) && out.lab.axeChDraft.length === 0],
    ['Unlock countdowns: a site opened by challenges shows a live countdown strip on the Challenges tab (not in the Quiz tab list), and goes to the top of the Sites list with "unlocked · m:ss left"', !!out.lab && !!out.lab.openSite && out.lab.openStrip?.length === 1 && new RegExp('^' + out.lab.openSite.replace(/\./g, '\\.') + ' is open · blocked again at .+?\\d+:\\d\\d$').test(out.lab.openStrip[0]) && !String(out.lab.quizUnlockList).includes(out.lab.openSite) && new RegExp('^' + out.lab.openSite.replace(/\./g, '\\.') + '\\s*unlocked · \\d+:\\d\\d left').test(out.lab.sitesFirst)],
    ['Challenge pool: grouped by material with ready/done counts, READY and DONE sections and kind icons; Remove asks first and Cancel keeps it; a blocked site\'s Remove asks too; no accessibility problems', !!out.lab && out.lab.poolHead?.length >= 1 && /^\S.* \d+ ready \d+ done$/.test(out.lab.poolHead[0]) && out.lab.poolSecs?.includes('DONE') && out.lab.poolTiles === true && /^Remove '.+'\? It won't come back\.$/.test(out.lab.rmAsk) && out.lab.rmKept === true && /^Stop blocking .+ for good\? It stays open after the unlock ends\.$/.test(out.lab.siteAsk) && out.lab.siteKept === true && out.lab.poolRemembered === true && Array.isArray(out.lab.axePool) && out.lab.axePool.length === 0],
    ['Challenges: the unlock card says why in one plain line with "Get challenges", greys out the start button with a padlock, and shows the rules on keyboard focus', !!out.lab && /^You need 4 new challenges, and none are ready\.$/.test(out.lab.ulkLine) && out.lab.ulkGet === true && out.lab.ulkOldGone === true && out.lab.ulkGrey === true && out.lab.ulkRules === true],
    ['Quiz: at 0 usable questions Start quiz is greyed out with a padlock and points to the red "Add study material first" box (with its emphasis); with questions it has its play icon and no box', !!out.quizZero && out.quizZero.disabled && out.quizZero.lock && !out.quizZero.play && out.quizZero.box && /^Add study material first \(Materials tab in the desktop app\), or your own questions on the Study tab\.$/.test(out.quizZero.text) && out.quizZero.em.join('|') === 'study material|your own' && out.quizZero.described === 'quizErr' && /^0 usable questions$/.test(out.quizZero.chip) && out.quizZero.globe && out.quizZero.rule === 2 && !!out.quizReady && !out.quizReady.disabled && !out.quizReady.lock && out.quizReady.play && !out.quizReady.box && !out.quizReady.described && /^\d+ usable questions?$/.test(out.quizReady.chip) && out.quizReady.chip !== '0 usable questions'],
    ['Practise the ones I missed: offered after a failed quiz with the no-unlock note; instant feedback (red pick, green answer, explanation), a wrong one comes back later in the round, ends with nothing unlocked and the cooldown unchanged', !!out.pm?.shown && /Practise the \d+ I missed/.test(out.pm.text) && out.pm.note && out.pmCard?.card && out.pmCard.result && out.pmRun?.total > 0 && out.pmRun.sawWrong && out.pmRun.backAgain && out.pmRun.done && out.pmRun.untouched && out.pmEnd],
    ['Last quiz: badge (no date chip), right / score / unlock, and the result in a note coloured by how it went (a failed attempt: amber for a close retry, red for a cooldown)', !!out.lastQuizCard && !!out.result && out.lastQuizCard.noChip && out.lastQuizCard.right === `${out.result.correct} / 20` && out.lastQuizCard.score === `${out.result.correct * 5}%` && out.lastQuizCard.unlock === 'None' && (out.result.verdict === 'retry' ? out.lastQuizCard.badge === 'badge yellow' && out.lastQuizCard.note === 'qnote warn' : out.lastQuizCard.badge === 'badge coral' && out.lastQuizCard.note === 'qnote bad') && out.lastQuizCard.msg.startsWith(`${out.result.correct}/20`) && out.lastQuizCard.fitsContent === true && out.lastQuizCard.even === true],
    ['Study: the question bank shows Questions / Never used / Usable now and the material chip; About opens and closes from its i button (closed at first); the list shows a count, an empty box, then one row per question; the two columns end on the same line', !!out.studyZero && out.studyZero.stats.join('|') === '0|0|0' && out.studyZero.chips.includes('No material yet') && out.studyZero.count === '0 questions' && out.studyZero.empty && out.studyZero.aboutOpen === 'false' && out.studyZero.aboutHidden === true && !!out.studyAboutOpen && out.studyAboutOpen.aboutOpen === 'true' && out.studyAboutOpen.aboutHidden === false && !!out.studyAboutClosed && out.studyAboutClosed.aboutHidden === true && !!out.studyFilled && out.studyFilled.stats[0] === '60' && out.studyFilled.count === '60 questions' && out.studyFilled.rows === 60 && !out.studyFilled.empty && out.studyFilled.edits === 120 && out.studyFilled.even === true],
    ['Study: readable in every look (Calm and Bold, Soft, Glass and Glass Blend, three palettes, light and dark), with About open', !!out.lab && out.lab.studyLooksChecked === 36 && Array.isArray(out.lab.studyLooks) && out.lab.studyLooks.length === 0],
    ['Quiz: both cards are readable in every look (Calm and Bold, Soft, Glass and Glass Blend, three palettes, light and dark), greyed out and ready', !!out.lab && out.lab.quizLooksChecked === 36 && out.lab.quizHasResult === true && Array.isArray(out.lab.quizLooks) && out.lab.quizLooks.length === 0],
    ['Challenges: the unlock card is readable in every look (Calm and Bold, Soft, Glass and Glass Blend, three palettes, light and dark), greyed out and ready', !!out.lab && out.lab.ulkLooksChecked === 36 && Array.isArray(out.lab.ulkLooks) && out.lab.ulkLooks.length === 0],
    ['Challenges: Make a variant on a done challenge (hover steps, copied prompt with the challenge and material, pasted variant in review) and Settings > Challenges (validated, saved, reminder on by default)', !!out.lab && out.lab.varBtn === true && out.lab.varTip === true && out.lab.varClip === true && out.lab.varDraft === true && Array.isArray(out.lab.axeVariant) && out.lab.axeVariant.length === 0 && out.lab.setVals === '14,7,3,1' && /after struggling/.test(out.lab.setErr) && out.lab.setSaved === 2 && out.lab.remOn === true && Array.isArray(out.lab.axeSettings) && out.lab.axeSettings.length === 0],
    ['Redo: a completed, checked challenge can be practised from the pool (not self-reported ones); it is checked, and nothing about the challenge, history or unlocks changes', !!out.lab && Array.isArray(out.lab.redoButtons) && out.lab.redoButtons.some((r: any) => /Address the interface/.test(r[0]) && r[1]) && out.lab.redoButtons.some((r: any) => /Explain the root bridge/.test(r[0]) && !r[1]) && out.lab.redoCard?.shown && /Redo: Address the interface/.test(out.lab.redoCard.title) && /expected lines were found/.test(out.lab.redoCard.fb) && out.lab.redoUnchanged && out.lab.redoEnded],
    ['Labs from your material: the prompt includes the chosen material (one big lab or a series, CCNA v2.0 with v1.1, Packet Tracer friendly) and is copied; a pasted series adds every lab with its topology and starting configuration in the notes', !!out.lab && out.lab.labsMats > 0 && /ONE BIG LAB/.test(out.lab.labsBig || '') && /Material:\n|The topic is:/.test(out.lab.labsBig || '') && /v2\.0 topics, also using v1\.1/.test(out.lab.labsBig || '') && /A SERIES OF LABS/.test(out.lab.labsClip || '') && /Add all 2/.test(out.lab.labsAddAll || '') && out.lab.labsAdded === 2 && /Topology\nDevices:/.test(out.lab.labsNotes || '') && /Starting configuration \(paste this first\)\nvlan 10/.test(out.lab.labsNotes || '')],
    ['Redo on a checked practice task: fresh inputs, checked again ("practice: not counted"), and its result and done record are unchanged', !!out.lab && out.lab.prRedoFresh && /All checks passed/.test(out.lab.prRedoResult) && /practice: not counted/.test(out.lab.prRedoResult) && out.lab.prRedoUnchanged && out.lab.prRedoEnded],
    ['generated questions can be activated', out.bankGrew === 20], ['challenges unlock only the requested site', JSON.stringify(out.lab?.unlocked) === '["youtube.com"]'],
    ['screen checks leave no image on disk', out.screen?.imageFilesOnDisk === 0], ['screen checks end with their session', out.screen?.endedWithSession === true], ['keyboard focus survives refreshes', Object.values(out.focusKept ?? {}).every(Boolean)],
  ];
  out.failedChecks = must.filter(([, ok]) => !ok).map(([n]) => n);
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 1)); quitting = true; if (out.failedChecks.length) app.exit(1); else app.quit();
});
app.on('second-instance', showMain);
app.on('before-quit', () => { stopActiveWindowWatcher(); quitting = true; phoneLink?.close(); hostLink?.close(); ocr.close().catch(() => {}); });
app.on('window-all-closed', () => { /* stay alive in the tray */ });
