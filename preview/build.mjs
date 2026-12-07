// Builds the browser preview: node preview/build.mjs <outDir>
// The desktop screens and extension pages are copied unchanged; a shim script stands in for Electron / chrome.* underneath them.
import { build } from 'esbuild'; import * as fs from 'node:fs'; import * as path from 'node:path'; import { execSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), out = path.resolve(process.argv[2] ?? path.join(here, 'out'));
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'app'), { recursive: true });
const stub = n => path.join(here, 'stubs', n);
const common = { bundle: true, format: 'iife', platform: 'browser', target: 'chrome110', logLevel: 'error',
  alias: { 'node:fs': stub('fs.ts'), fs: stub('fs.ts'), 'node:path': stub('path.ts'), path: stub('path.ts'), 'node:module': stub('node.ts'), 'node:child_process': stub('node.ts') },
  define: { __dirname: '"/"', 'process.platform': '"linux"', 'process.env': '{}', 'process.execPath': '"node"' } };
await build({ ...common, entryPoints: [path.join(here, 'desktopShim.ts')], outfile: path.join(out, 'app', 'preview-shim.js') });
const inject = (html, ctx) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '')
  .replace(/<script src=/, '<script src="preview-shim.js"></script><script src=').replace('</body>', `<script src="../bar.js" data-ctx="${ctx}"></script></body>`);
const R = path.join(root, 'packages', 'desktop', 'renderer');
for (const f of fs.readdirSync(R)) { const src = path.join(R, f), dst = path.join(out, 'app', f);
  if (f === 'main.html' || f === 'widget.html') fs.writeFileSync(dst, inject(fs.readFileSync(src, 'utf8'), f === 'main.html' ? 'desktop' : 'widget'));
  else if (!f.endsWith('.html')) fs.cpSync(src, dst, { recursive: true }); }
fs.copyFileSync(path.join(root, 'packages', 'desktop', 'build', 'icon.png'), path.join(out, 'app', 'icon.png'));
const E = path.join(root, 'packages', 'extension'); execSync('node build.mjs', { cwd: E, stdio: 'inherit' });
fs.cpSync(path.join(E, 'dist'), path.join(out, 'ext'), { recursive: true }); for (const f of ['background.js', 'manifest.json']) fs.rmSync(path.join(out, 'ext', f));
await build({ ...common, entryPoints: [path.join(here, 'extShim.ts')], outfile: path.join(out, 'ext', 'preview-shim.js') });
for (const [f, ctx] of [['app.html', 'ext-app'], ['popup.html', 'ext-popup'], ['blocked.html', 'ext-blocked']]) { const p = path.join(out, 'ext', f); fs.writeFileSync(p, inject(fs.readFileSync(p, 'utf8'), ctx)); }
fs.copyFileSync(path.join(here, 'bar.js'), path.join(out, 'bar.js'));
console.log('Preview built in', out);
