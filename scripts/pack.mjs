// Builds the release ZIP shipped in GitHub Releases: the files OpenChamber needs
// to install the extension, without sources, tests or node_modules.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const zipName = `${pkg.name}-${pkg.version}.zip`;
const files = ['package.json', 'README.md', 'LICENSE', 'service/main.js'];
for (const file of files) {
  if (!existsSync(path.join(root, file))) {
    console.error(`${file} is missing; run npm run build first.`);
    process.exit(1);
  }
}
const zipPath = path.join(root, zipName);
rmSync(zipPath, { force: true });

const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: 'pipe' });
try {
  run('zip', ['-q', zipPath, ...files]);
} catch {
  // Windows and macOS ship bsdtar, which writes zip archives with -a.
  run('tar', ['-a', '-c', '-f', zipPath, ...files]);
}
console.log(`Wrote ${zipName}`);
