// Builds installers. Stages only what the packaged app needs (bundled code, screens, runtime libraries), then runs electron-builder on it.
// Usage: node scripts/package.mjs [linux|win]   (default: the current system).
// The Windows installer can also be built on Linux: Windows versions of the native libraries are installed, and the icon and
// version details are written into Focus.exe by scripts/win-resources.cjs instead of by Wine.
import { execSync } from 'node:child_process'; import * as fs from 'node:fs'; import * as path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), stage = path.join(root, 'release', 'app'), out = path.join(root, 'release', 'dist');
const target = process.argv[2] ?? (process.platform === 'win32' ? 'win' : 'linux'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, '..', '..', 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const run = (cmd, cwd = root) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env } }); };
run('npm run build');
fs.rmSync(path.join(root, 'release'), { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
for (const d of ['dist', 'renderer', 'build']) fs.cpSync(path.join(root, d), path.join(stage, d), { recursive: true });
const deps = Object.fromEntries(Object.entries(pkg.dependencies).filter(([n]) => n !== '@focus/core')); // the shared core is already bundled into dist/main.js
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'focus-app', productName: 'Focus', version: pkg.version, description: 'A self-control focus timer, site gate and study quiz.', author: { name: 'Focus', email: 'focus@example.invalid' }, homepage: 'https://example.invalid/focus', license: 'UNLICENSED', /* author and homepage are placeholders: replace them before distributing */ main: 'dist/main.js', dependencies: deps }, null, 2));
const crossWin = target === 'win' && process.platform !== 'win32';
run(`npm install --omit=dev --no-audit --no-fund${crossWin ? ' --os=win32 --cpu=x64' : ''}`, stage);
// Building for Windows elsewhere: drop native libraries for the build machine's system, which npm also installs and Windows can't use.
if (crossWin) { const nr = path.join(stage, 'node_modules', '@napi-rs'); if (fs.existsSync(nr)) for (const d of fs.readdirSync(nr)) if (/^canvas-(linux|darwin|android|freebsd)/.test(d)) fs.rmSync(path.join(nr, d), { recursive: true, force: true }); }
const config = {
  appId: 'com.focusapp.desktop', publish: null, /* updates come from GitHub Releases via src/updater.ts (asset names and SHA256SUMS.txt), not electron-updater */ productName: 'Focus', electronVersion, directories: { app: stage, output: out, buildResources: path.join(stage, 'build') },
  files: ['dist/**', 'renderer/**', 'package.json', '!**/*.map', '!**/{test,tests,__tests__,docs,example,examples}/**'],
  // No app archive: the text-recognition worker, its WebAssembly and language data, and the PDF reader load files from disk in
  // background threads, so the packaged app keeps the same plain folder layout that was tested.
  asar: false,
  linux: { target: ['deb', 'AppImage'], category: 'Education', icon: path.join(stage, 'build', 'icon.png'), synopsis: 'Focus timer, site gate and study quiz', maintainer: 'Focus <focus@example.invalid>', executableName: 'focus-app' },
  deb: { depends: ['libnotify4', 'libxtst6', 'libnss3', 'x11-utils'] }, // x11-utils provides xprop, used for practice sessions on X11
  win: { target: ['dir'], /* the installer is made by makensis below, from scripts/win-installer.nsi */ icon: path.join(stage, 'build', 'icon.ico'), ...(crossWin ? { signAndEditExecutable: false } : {}) },
  ...(crossWin ? { afterPack: path.join(here, 'win-resources.cjs') } : {}), nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
  ...(target === 'linux' && process.platform === 'linux' ? { electronDist: path.join(root, '..', '..', 'node_modules', 'electron', 'dist') } : {}),
};
fs.writeFileSync(path.join(root, 'release', 'builder.json'), JSON.stringify(config, null, 2));
run(`npx --no-install electron-builder --${target} --config ${JSON.stringify(path.join(root, 'release', 'builder.json'))} --publish never`);
if (target === 'win') buildWinInstaller();
console.log(`Installers are in ${out}`);

/** Makes "Focus Setup <version>.exe" with NSIS (no Wine needed: the uninstaller is written on the user's PC at install time). */
function buildWinInstaller() {
  const cache = process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache') : path.join(process.env.XDG_CACHE_HOME ?? path.join(process.env.HOME ?? '', '.cache'), 'electron-builder');
  const tools = path.join(root, 'release', 'tools'), sevenZip = require7za();
  const get = (name, url) => { for (const base of [path.join(cache, 'nsis'), tools]) { const d = path.join(base, name); if (fs.existsSync(d)) return d; }
    fs.mkdirSync(tools, { recursive: true }); const arc = path.join(tools, name + '.7z'); run(`curl -fsSL -o ${JSON.stringify(arc)} ${url}`); run(`${JSON.stringify(sevenZip)} x -y -o${JSON.stringify(path.join(tools, name))} ${JSON.stringify(arc)}`); return path.join(tools, name); };
  const B = 'https://github.com/electron-userland/electron-builder-binaries/releases/download';
  const nsis = get('nsis-3.0.4.1', `${B}/nsis-3.0.4.1/nsis-3.0.4.1.7z`), res = get('nsis-resources-3.4.1', `${B}/nsis-resources-3.4.1/nsis-resources-3.4.1.7z`);
  const makensis = path.join(nsis, process.platform === 'win32' ? 'makensis.exe' : process.platform === 'darwin' ? 'mac/makensis' : 'linux/makensis'); if (process.platform !== 'win32') fs.chmodSync(makensis, 0o755);
  const exe = path.join(out, `Focus Setup ${pkg.version}.exe`), q = JSON.stringify; process.env.NSISDIR = nsis; // where makensis finds its headers, stubs and plugins
  run(`${q(makensis)} -V2 -DVERSION=${pkg.version} -DSRC=${q(path.join(out, 'win-unpacked'))} -DOUTFILE=${q(exe)} -DICON=${q(path.join(stage, 'build', 'icon.ico'))} -DSIDEBAR=${q(path.join(stage, 'build', 'installer-side.bmp'))} ${q('-X!addplugindir /x86-unicode ' + path.join(res, 'plugins', 'x86-unicode'))} ${q(path.join(here, 'win-installer.nsi'))}`);
  console.log(`Windows installer: ${exe}`);
}
function require7za() { const p = path.join(root, '..', '..', 'node_modules', '7zip-bin', process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux', process.arch === 'arm64' ? 'arm64' : 'x64', process.platform === 'win32' ? '7za.exe' : '7za'); if (process.platform !== 'win32' && fs.existsSync(p)) fs.chmodSync(p, 0o755); return p; }
