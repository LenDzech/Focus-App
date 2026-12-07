// Builds the extension and zips it for "Load unpacked", the Chrome Web Store or Edge Add-ons. The same package works in Chrome, Brave and Edge.
import { execSync } from 'node:child_process'; import * as fs from 'node:fs'; import * as path from 'node:path';
execSync('node build.mjs', { stdio: 'inherit' });
const { version } = JSON.parse(fs.readFileSync('dist/manifest.json', 'utf8')), out = path.resolve('release', `focus-extension-${version}.zip`);
fs.rmSync('release', { recursive: true, force: true }); fs.mkdirSync('release');
if (process.platform === 'win32') execSync(`powershell -NoProfile -Command "Compress-Archive -Path dist\\* -DestinationPath '${out}'"`, { stdio: 'inherit' });
else execSync(`zip -qr ${JSON.stringify(out)} .`, { cwd: 'dist', stdio: 'inherit' });
console.log(`Extension package: ${out}`);
