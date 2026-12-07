// electron-builder afterPack hook, used when the Windows app is built on Linux or macOS (where electron-builder would need Wine).
// It writes the Focus icon and version details into Focus.exe with a pure-JavaScript resource editor, so the
// executable, its taskbar entry and the shortcuts the installer creates show Focus instead of the default Electron icon.
const fs = require('node:fs'), path = require('node:path');
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const ResEdit = require('resedit'), PE = require('pe-library');
  const exe = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`), ico = path.join(context.packager.info.buildResourcesDir, 'icon.ico');
  const version = context.packager.appInfo.version, [a, b, c] = version.split('.').map(n => parseInt(n, 10) || 0);
  const pe = PE.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true }), res = PE.NtExecutableResource.from(pe);
  const icons = ResEdit.Data.IconFile.from(fs.readFileSync(ico)).icons.map(i => i.data), groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  if (!groups.length) throw new Error('Focus.exe has no icon group to replace');
  for (const g of groups) ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
  const lang = { lang: 1033, codepage: 1200 };
  vi.setStringValues(lang, { ProductName: 'Focus', FileDescription: 'Focus', CompanyName: 'Focus', InternalName: 'Focus', OriginalFilename: 'Focus.exe', LegalCopyright: '', ProductVersion: version, FileVersion: version });
  vi.setFileVersion(a, b, c, 0, 1033); vi.setProductVersion(a, b, c, 0, 1033); vi.outputToResourceEntries(res.entries);
  res.outputResource(pe); fs.writeFileSync(exe, Buffer.from(pe.generate()));
  console.log(`  • Focus icon and version ${version} written into ${path.basename(exe)}`);
  // electron-builder's native-dependency step also installs the build machine's builds of the image library; Windows can't use them.
  let win = 0; const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (!e.isDirectory()) continue; const p = path.join(dir, e.name);
    if (path.basename(dir) === '@napi-rs' && /^canvas-(linux|darwin|android|freebsd)/.test(e.name)) fs.rmSync(p, { recursive: true, force: true });
    else { if (path.basename(dir) === '@napi-rs' && e.name === 'canvas-win32-x64-msvc') win++; walk(p); } } };
  walk(path.join(context.appOutDir, 'resources', 'app', 'node_modules'));
  if (!win) throw new Error('The Windows build of @napi-rs/canvas is missing');
};
