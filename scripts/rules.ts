// A short name for the rules this copy of the game plays by. Phones may share a
// table when it is the same on both, whatever else is different: the app from a
// store and the website, or a website from before a new theme and after it.
//
// It is made from everything that decides what a stored move leads to. Words
// and pictures are left out of the data, so changing those changes nothing here.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Folders and files that decide. tests/rules.test.ts checks that nothing they use is missing. */
export const DECIDES = ['src/engine', 'src/augments', 'src/ai', 'src/big', 'src/online', 'src/ui/table.ts', 'src/ui/bigTable.ts', 'src/ui/session.ts', 'data/augments', 'data/decks.json', 'data/big.json'];
const WORDS = new Set(['name', 'text', 'summary']);

const under = (path: string): string[] => (/\.\w+$/.test(path) ? [path] : readdirSync(ROOT + path, { recursive: true, encoding: 'utf8' })
  .map((file) => `${path}/${file.replaceAll('\\', '/')}`).filter((file) => /\.(ts|json)$/.test(file)).sort());

/** What a file says that matters to the rules. */
export const matters = (path: string, content: string): string => (path.endsWith('.json')
  ? JSON.stringify(JSON.parse(content), (key, value: unknown) => (WORDS.has(key) ? undefined : value))
  : content.replaceAll('\r\n', '\n'));

export function rulesName(): string {
  const hash = createHash('sha256');
  for (const path of DECIDES.flatMap(under)) hash.update(`${path}\n${matters(path, readFileSync(ROOT + path, 'utf8'))}\n`);
  return `r-${hash.digest('hex').slice(0, 10)}`;
}
