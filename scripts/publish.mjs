// Copies the Vite output (.site/) to the repo root, where GitHub Pages serves it
// from the main branch. Only index.html, assets/, themes/ and the files from public/
// are replaced; nothing else at the root is touched.
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, '.site');

if (!existsSync(join(site, 'index.html'))) {
  console.error('publish: .site/index.html not found. Run "vite build" first.');
  process.exit(1);
}

// The service worker is told which build this is and which files it is made of, so that an
// installed copy of the game can fetch them all and run with no connection. The build's name is
// the one the page gives itself (src/ui/build.ts): the hash in the main script's file name.
const files = [];
const walk = (dir, prefix) => {
  for (const name of readdirSync(dir).sort()) {
    if (statSync(join(dir, name)).isDirectory()) walk(join(dir, name), `${prefix}${name}/`);
    else if (`${prefix}${name}` !== 'sw.js') files.push(`${prefix}${name}`);
  }
};
walk(site, '');
const build = /assets\/index-([\w-]+)\.js/.exec(readFileSync(join(site, 'index.html'), 'utf8'))?.[1];
const worker = join(site, 'sw.js');
if (!build || !existsSync(worker)) {
  console.error('publish: could not find the main script in .site/index.html, or .site/sw.js');
  process.exit(1);
}
const filled = readFileSync(worker, 'utf8')
  .replace("'__BUILD__'", JSON.stringify(build))
  .replace("['__FILES__']", JSON.stringify(files.filter((file) => !file.startsWith('themes/'))))
  .replace("['__THEMES__']", JSON.stringify(files.filter((file) => file.startsWith('themes/'))));
if (['__BUILD__', '__FILES__', '__THEMES__'].some((mark) => filled.includes(mark))) {
  console.error('publish: public/sw.js no longer has the three lines to fill in');
  process.exit(1);
}
writeFileSync(worker, filled);

// Both folders are wholly generated: assets/ by the build, themes/ from public/themes
// (a theme's image and sound files). Clearing them first means a removed file does not linger.
for (const generated of ['assets', 'themes']) rmSync(join(root, generated), { recursive: true, force: true });
for (const name of readdirSync(site)) {
  cpSync(join(site, name), join(root, name), { recursive: true });
}
console.log(`publish: build ${build}, ${files.length} files for the service worker`);
console.log(`publish: copied ${readdirSync(site).join(', ')} to the repo root`);
