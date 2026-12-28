import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// Which top-level folders each layer may import from.
const ALLOWED: Record<string, string[]> = {
  engine: ['engine'],
  ai: ['ai', 'engine', 'augments'],
  augments: ['augments', 'engine'],
  practice: ['practice', 'engine', 'ai'],
  cloud: ['cloud'],
  stats: ['stats', 'engine', 'augments'],
  online: ['online', 'engine', 'augments', 'big'],
  theme: ['theme'],
  progress: ['progress'],
  text: ['text'],
  big: ['big', 'engine', 'augments'],
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test.each(Object.keys(ALLOWED))('src/%s only imports from the layers below it', (layer) => {
  const dir = join(__dirname, '..', 'src', layer);
  if (!existsSync(dir)) return; // a layer that has not been started yet
  let checked = 0;
  for (const file of files(dir)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      const spec = match[1];
      checked++;
      if (spec.startsWith('./')) continue;
      // Augment definitions are data, not code.
      if (['augments', 'progress', 'big'].includes(layer) && spec.startsWith('../../data/')) continue;
      const target = spec.match(/^\.\.\/(\w+)/)?.[1];
      expect(
        target && ALLOWED[layer].includes(target),
        `${file} imports "${spec}"`,
      ).toBe(true);
    }
  }
  if (layer === 'engine') expect(checked).toBeGreaterThan(0);
});
