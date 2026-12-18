// Copies the Vite output (.site/) to the repo root, where GitHub Pages serves it
// from the main branch. Only index.html, assets/ and the files from public/ are
// replaced; nothing else at the root is touched.
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, '.site');

if (!existsSync(join(site, 'index.html'))) {
  console.error('publish: .site/index.html not found. Run "vite build" first.');
  process.exit(1);
}

rmSync(join(root, 'assets'), { recursive: true, force: true });
for (const name of readdirSync(site)) {
  cpSync(join(site, name), join(root, name), { recursive: true });
}
console.log(`publish: copied ${readdirSync(site).join(', ')} to the repo root`);
