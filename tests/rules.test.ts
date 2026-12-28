// Which copies of the game may share a table: those that play by the same rules.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';
import { DECIDES, matters, rulesName } from '../scripts/rules';

const ROOT = join(__dirname, '..');
/** Used by the files that decide, but only for words, for types, or for counting up afterwards. */
const HARMLESS = ['src/text', 'src/stats', 'src/cloud', 'src/ui/big'];

test('everything that decides a move is counted in the rules', () => {
  const files = DECIDES.filter((path) => path.startsWith('src')).flatMap((path) => (path.endsWith('.ts') ? [path]
    : readdirSync(join(ROOT, path), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => `${path}/${f.replaceAll('\\', '/')}`)));
  expect(files.length).toBeGreaterThan(20);
  for (const file of files) {
    for (const [, spec] of readFileSync(join(ROOT, file), 'utf8').matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const used = join(dirname(file), spec).replaceAll('\\', '/');
      const counted = DECIDES.some((path) => used === path || `${used}.ts` === path || used.startsWith(`${path}/`));
      expect(counted || HARMLESS.some((path) => used === path || used.startsWith(`${path}/`)), `${file} uses ${used}`).toBe(true);
    }
  }
  for (const path of DECIDES) expect(existsSync(join(ROOT, path)), path).toBe(true);
});

test('a number changes the rules, and words do not', () => {
  const card = (text: string, points: number) => matters('data/augments/x.json', JSON.stringify({ id: 'x', name: 'X', text, effect: { points } }));
  expect(card('Pays 2.', 2)).toBe(card('Two points for you.', 2));
  expect(card('Pays 2.', 2)).not.toBe(card('Pays 2.', 3));
  expect(matters('a.ts', 'one\r\ntwo')).toBe('one\ntwo');
  expect(rulesName()).toMatch(/^r-[0-9a-f]{10}$/);
  expect(rulesName()).toBe(rulesName());
});

test('a table is opened and joined by its rules, not by its build', () => {
  const lobby = readFileSync(join(ROOT, 'src/ui/components/Lobby.tsx'), 'utf8');
  expect(lobby.match(/build: RULES/g)).toHaveLength(2);
  expect(lobby.match(/build !== RULES/g)).toHaveLength(2);
  expect(lobby).not.toMatch(/\bBUILD\b/);
});
