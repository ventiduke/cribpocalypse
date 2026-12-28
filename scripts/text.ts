// Every word a player reads: finds them all, and keeps the translations whole.
//
//   npm run text                     what each language still needs
//   npm run -s text -- todo fr       the missing ones, one to a line: a tag, where it is used, the English
//   npm run text -- add fr new.txt   puts translations in, from lines of a tag and the text, and drops those no longer used
//
// Between the parts of a line is a tab. How to translate: docs/translating.md.
//
// tests/text.test.ts fails while anything is missing, or written past tr().

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSync } from 'vite';
import { Catalogue, Forms, LANGUAGES, LanguageCode } from '../src/text';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const json = (path: string) => JSON.parse(read(path));
const list = (folder: string, ending: RegExp) => readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' }).filter((f) => ending.test(f)).map((f) => `${folder}/${f.replaceAll('\\', '/')}`);

/** One piece of text. `one` is the English for a single thing, where the text changes with a number. */
export interface Entry { one?: string; where: string }

interface Node { type: string; start: number; end: number; [key: string]: unknown }
const isNode = (x: unknown): x is Node => typeof x === 'object' && x !== null && typeof (x as Node).type === 'string';

/** Attributes that hold no words for a player. */
const NOT_WORDS = /^(className|d|points|viewBox|style|type|role|transform|key|id|stroke\w*|fill\w*|clip\w*|data-.*|show|htmlFor|auto\w*|inputMode|scope|aria-live|aria-hidden|aria-labelledby|where|drill|preserveAspectRatio|x\w?|y\w?|href|src|rel|to|kind)$/;
/** Files that show nothing to a player: the look of things, storage, and what is for the owner and testers only (playtest notes, testing tools, the testers' guide). */
const NOT_SHOWN = /\/(Notes\.tsx|Guide\.tsx|survey\.ts|[Tt]esting\.tsx?|look\.ts|flip\.ts|sound\.ts|storage\.ts|build\.ts|native\.ts|update\.ts|report\.ts|profile\.ts|vite-env\.d\.ts)$/;
/** Said as it is in every language, or never shown. */
const AS_IT_IS = new Set(['Cribpocalypse', 'Enter', 'Escape', 'Backspace', 'Home', 'End', 'MacIntel', 'no free code']);
const wordy = (text: string) => !AS_IT_IS.has(text) && (/^[^\w]*[A-Z][^A-Z]*[a-z]/.test(text) || /[a-z] [a-z]/.test(text));
const CALLS = new Set(['tr', 'trn', 'trx', 'msg', 'trData', 'trLabel']);

/** Reads one source file: the text it hands to tr and the rest, and any words it shows without. */
export function scan(file: string, source: string): { found: Map<string, Entry>; loose: string[] } {
  const found = new Map<string, Entry>();
  const loose: string[] = [];
  const line = (node: Node) => `${file}:${source.slice(0, node.start).split('\n').length}`;
  /** `drawn`: what this gives goes straight on the screen. */
  const visit = (node: unknown, parent: Node | null, drawn = false): void => {
    if (Array.isArray(node)) { for (const each of node) visit(each, parent, drawn); return; }
    if (!isNode(node)) return;
    if (node.type === 'ImportDeclaration' || (node.type.startsWith('TS') && !['TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression'].includes(node.type))) return;
    if (node.type === 'CallExpression') {
      const callee = node.callee as Node & { name?: string };
      const args = node.arguments as (Node & { value?: unknown })[];
      if (callee.name && CALLS.has(callee.name)) {
        const texts = callee.name === 'trn' ? args.slice(1, 3) : args.slice(0, 1);
        const words = texts.map((arg) => (arg.type === 'Literal' ? String(arg.value) : null));
        if (words.every((w) => w !== null)) {
          if (callee.name === 'trn') found.set(words[1]!, { one: words[0]!, where: line(node) });
          else if (!found.has(words[0]!)) found.set(words[0]!, { where: line(node) });
          for (const arg of args) if (!texts.includes(arg)) visit(arg, node);
          return;
        }
        if (!['trData', 'trLabel'].includes(callee.name)) loose.push(`${line(node)} ${callee.name}() needs its text written out in full`);
      }
      if (callee.name === 'invoke') return;
    }
    if (node.type === 'NewExpression' || node.type === 'ThrowStatement') return;
    if (node.type === 'BinaryExpression' && node.operator !== '+') return;
    if (node.type === 'JSXAttribute' && NOT_WORDS.test(String((node.name as { name: unknown }).name))) return;
    if (node.type === 'JSXText' && /[A-Za-z]{2}/.test(String(node.value).replace(/&\w+;/g, '')) && !AS_IT_IS.has(String(node.value).trim())) loose.push(`${line(node)} ${String(node.value).trim()}`);
    if (node.type === 'Literal' && typeof node.value === 'string' && wordy(node.value) && !(parent?.type === 'Property' && parent.key === node)) loose.push(`${line(node)} ${node.value}`);
    // One lower-case word is only words for a player where it is drawn, or joins others: {here ? 'here' : 'away'}, .join(' and ').
    else if (node.type === 'Literal' && typeof node.value === 'string' && /[a-z]{2}/.test(node.value) && !AS_IT_IS.has(node.value) && (drawn || /^ [a-z]+ $/.test(node.value))) loose.push(`${line(node)} ${node.value}`);
    if (node.type === 'TemplateLiteral') {
      const text = (node.quasis as { value: { cooked: string } }[]).map((q) => q.value.cooked).join('0');
      if (/(^|[ .,:])[A-Za-z]{2,}[ .,:!?…]|[ .,:!?…][A-Za-z]{3,}($|[ .,:!?…])/.test(text) && / /.test(text.trim()) && !/oklch|url\(|matrix/.test(text) && parent?.type !== 'TaggedTemplateExpression') loose.push(`${line(node)} \`${text}\``);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'type') continue;
      visit(value, node, ((node.type === 'JSXElement' || node.type === 'JSXFragment') && key === 'children') || (drawn && (node.type === 'JSXExpressionContainer'
        || (node.type === 'ConditionalExpression' && key !== 'test') || (node.type === 'LogicalExpression' && key === 'right'))));
    }
  };
  visit(parseSync(file, source).program as unknown, null);
  return { found, loose };
}

/** All the text in the game, by its English, and whatever is shown untranslated. */
export function collect(): { all: Map<string, Entry>; loose: string[] } {
  const all = new Map<string, Entry>();
  const loose: string[] = [];
  const add = (english: string | undefined, where: string) => { if (english && !all.has(english)) all.set(english, { where }); };
  for (const file of [...list('src/text', /\.ts$/), ...list('src/ui', /\.tsx?$/)]) {
    if (NOT_SHOWN.test(file)) continue;
    const { found, loose: more } = scan(file, read(file));
    for (const [english, entry] of found) if (!all.has(english) || entry.one) all.set(english, entry);
    if (file.startsWith('src/ui')) loose.push(...more);
  }
  for (const [, text] of read('src/ui/styles.css').matchAll(/content:\s*'([^']*[A-Za-z]{2}[^']*)'/g)) loose.push(`src/ui/styles.css ${text}`);
  for (const file of list('data/augments', /\.json$/)) {
    const def = json(file);
    add(def.name, `an augment card's name. It does this: ${def.text}`);
    add(def.text, `rules text on the augment card "${def.name}"`);
    add(def.summary, `said when "${def.name}" is played`);
  }
  for (const lesson of json('data/lessons.json')) {
    const where = `lesson "${lesson.name}"`;
    for (const text of [lesson.name, lesson.blurb, lesson.done]) add(text, where);
    for (const scene of lesson.scenes) for (const step of scene.steps) {
      for (const text of [step.say, step.no, ...Object.values((step.tips ?? {}) as Record<string, string>)]) add(text, where);
      add(step.next, `${where}, a short button`);
    }
  }
  for (const feat of json('data/progress.json').feats) { add(feat.name, `a feat's name, for: ${feat.text}`); add(feat.text, `how to do the feat "${feat.name}"`); }
  for (const file of list('data/themes', /\.json$/)) add(json(file).name, 'the name of a theme: cards, board and table in one style');
  for (const file of list('data/boards', /\.json$/)) add(json(file).name, 'the name of a cribbage board, after what it looks like');
  return { all, loose };
}

export const OTHERS = LANGUAGES.map((l) => l.code).filter((code): code is Exclude<LanguageCode, 'en'> => code !== 'en');
const fileOf = (code: string) => `data/text/${code}.json`;
export function catalogue(code: string): Catalogue {
  try { return json(fileOf(code)) as Catalogue; } catch { return {}; }
}

const gaps = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join();
/** The forms a language's numbers need, for the whole numbers a game shows. */
export const formsOf = (code: string): string[] => {
  const rules = new Intl.PluralRules(code);
  return [...new Set([...Array.from({ length: 200 }, (_, n) => rules.select(n)), 'other'])].sort();
};

/** What is wrong with one translation, or null. */
export function fault(code: string, english: string, entry: Entry, given: string | Forms | undefined): string | null {
  if (given === undefined) return 'missing';
  if (entry.one === undefined) {
    if (typeof given !== 'string' || !given.trim()) return 'must be text';
    return gaps(given) === gaps(english) ? null : `must have the gaps {${gaps(english)}}`;
  }
  if (typeof given === 'string') return 'needs a form for each kind of number';
  for (const form of formsOf(code)) {
    const text = given[form as keyof Forms];
    if (!text) return `needs the form "${form}"`;
    // "one" may say it without the number, as the English does.
    const [has, wants] = [gaps(text), gaps(english)];
    if (has !== wants && !(form !== 'other' && has === gaps(english.replaceAll('{n}', '')))) return `"${form}" must have the gaps {${wants}}`;
  }
  return null;
}

/** A short tag for a piece of text. It changes when the English does. */
const tagOf = (english: string) => createHash('sha1').update(english).digest('hex').slice(0, 6);

function main([command, code, file]: string[]): void {
  const { all, loose } = collect();
  if (command === 'todo') {
    const has = catalogue(code);
    const forms = formsOf(code);
    for (const [english, entry] of all) {
      if (fault(code, english, entry, has[english]) === null) continue;
      const tag = tagOf(english);
      if (entry.one === undefined) console.log([tag, entry.where, english].join('\t'));
      else for (const form of forms) console.log([`${tag}.${form}`, entry.where, form === 'one' ? entry.one : english].join('\t'));
    }
    return;
  }
  if (command === 'add') {
    const next: Catalogue = { ...catalogue(code) };
    const byTag = new Map([...all.keys()].map((english) => [tagOf(english), english]));
    if (byTag.size !== all.size) throw new Error('two pieces of text have the same tag');
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const [tag, form] = line.split('\t')[0].trim().split('.');
      const text = line.slice(line.indexOf('\t') + 1).trim();
      const english = byTag.get(tag);
      if (!english || !line.includes('\t')) console.log(`  not understood: ${line}`);
      else if (form) next[english] = { ...(typeof next[english] === 'object' ? next[english] : {}), [form]: text };
      else next[english] = text;
    }
    const kept = [...all.keys()].filter((english) => next[english] !== undefined).sort((a, b) => (a < b ? -1 : 1));
    writeFileSync(join(ROOT, fileOf(code)), `${JSON.stringify(Object.fromEntries(kept.map((english) => [english, next[english]])), null, 1)}\n`);
  }
  console.log(`${all.size} pieces of text.`);
  for (const each of loose) console.log(`  not translated: ${each}`);
  for (const each of command === 'add' ? [code] : OTHERS) {
    const has = catalogue(each);
    const faults = [...all].map(([english, entry]) => [english, fault(each, english, entry, has[english])] as const).filter(([, f]) => f);
    console.log(`${each}: ${faults.length === 0 ? 'whole' : `${faults.length} to do`}`);
    for (const [english, what] of faults.filter(([, f]) => f !== 'missing').slice(0, 20)) console.log(`  ${tagOf(english)} ${what}: ${english}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
