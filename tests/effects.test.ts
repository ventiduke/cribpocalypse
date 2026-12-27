import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test('no effect hands back what a page element returns', () => {
  // Newer browsers return a promise from scrolling. React takes whatever an effect returns for its clean-up, and the screen goes blank.
  const folder = join(__dirname, '..', 'src', 'ui');
  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(20);
  const found = files.flatMap((f) => [...readFileSync(join(folder, f), 'utf8').matchAll(/Effect\(\(\) => [^{(][^;]*(?:\.current|document|window|\.(?:scroll|play|focus)\w*\()[^;]*;/g)].map((m) => `${f}: ${m[0]}`));
  expect(found).toEqual([]);
});
