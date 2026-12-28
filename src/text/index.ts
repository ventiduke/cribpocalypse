// The words on the screen, in the player's language.
//
// The code holds the English, and that is also the key: tr('Next round') finds
// 'Next round' in the language's file, data/text/<code>.json. A gap in the
// words is written {name}. Words in data files (augments, lessons, feats) are
// looked up the same way, by the English. If a translation is missing the
// English is shown, and a test fails: see scripts/text.ts.

export type Params = Record<string, string | number>;
/** Words that change with a number have one entry for each form the language has. */
export type Forms = Partial<Record<Intl.LDMLPluralRule, string>>;
export type Catalogue = Record<string, string | Forms>;

/** English first, then the rest by their own names. */
export const LANGUAGES = [
  { code: 'en', name: 'English' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'it', name: 'Italiano' },
  { code: 'pl', name: 'Polski' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'ru', name: 'Русский' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'zh-Hans', name: '简体中文' },
] as const;
export type LanguageCode = (typeof LANGUAGES)[number]['code'];

/** The best match for what the phone asks for, in its order of liking. */
export function pickLanguage(wanted: readonly string[]): LanguageCode {
  for (const want of wanted) {
    const base = want.toLowerCase().split('-')[0];
    const found = LANGUAGES.find(({ code }) => code.toLowerCase().split('-')[0] === base);
    if (found) return found.code;
  }
  return 'en';
}

let code: LanguageCode = 'en';
let words: Catalogue = {};
let plural = new Intl.PluralRules('en');

export function setWords(language: LanguageCode, catalogue: Catalogue): void {
  code = language;
  words = catalogue;
  plural = new Intl.PluralRules(language);
}
export const language = (): LanguageCode => code;

export const fill = (text: string, params?: Params): string => (params ? text.replace(/\{(\w+)\}/g, (gap, name: string) => String(params[name] ?? gap)) : text);

/** The text with its gaps still open. Where one English word has two meanings, a note after a bar tells them apart: 'Deck|of cards'. */
export function wordsFor(english: string): string {
  const found = words[english];
  return typeof found === 'string' ? found : found?.other ?? english.split('|')[0];
}

/** The game's name, for now. The same in every language. The phone's own name for the app is still Cribpocalypse (public/manifest.webmanifest, capacitor.config.json). */
export const GAME_NAME = 'Ultimate Cribbage';

/** Text in the player's language. The first argument must be written out in full, so that it can be found. */
export const tr = (english: string, params?: Params): string => fill(wordsFor(english), params);

/** Text that depends on a number, which it can show as {n}: trn(n, '{n} card', '{n} cards'). */
export function trn(n: number, one: string, other: string, params?: Params): string {
  const found = words[other];
  const text = typeof found === 'string' ? found : found?.[plural.select(n)] ?? found?.other ?? (n === 1 ? one : other);
  return fill(text, { n, ...params });
}

/** Marks text written where it cannot be translated yet, such as a constant. Show it with trData. */
export const msg = <T extends string>(english: T): T => english;

/** Text from a data file, or marked with msg. */
export const trData = (english: string): string => tr(english);

/** What the rules engine and the track call things. They know no languages, and what they say must be the same on every phone, so it is matched here. */
export const LABELS = [
  msg('Fifteen'), msg('Ace-high fifteen'), msg('Thirty-one'), msg('Flush'), msg('All reds'), msg('Go'), msg('Last card'), msg('His heels'), msg('His nobs'), msg('Her ears'),
  msg('Double run'), msg('Triple run'), msg('Quadruple run'), msg('Double double run'), msg('Double triple run'), msg('Double double double run'), msg('Double double run of {n}'), msg('Run of {n}'), msg('Double run of {n}'), msg('Triple run of {n}'), msg('Flush of {n}'),
  msg('Pair of aces'), msg('Pair of twos'), msg('Pair of threes'), msg('Pair of fours'), msg('Pair of fives'), msg('Pair of sixes'), msg('Pair of sevens'),
  msg('Pair of eights'), msg('Pair of nines'), msg('Pair of tens'), msg('Pair of jacks'), msg('Pair of queens'), msg('Pair of kings'), msg('Three of a kind'), msg('Four of a kind'),
  msg('{name}: flush of {n}'), msg('{name} missed: the hand scores nothing'), msg('{name}: a hand of {n} pays'), msg('{name}: {rank} matches the starter'), msg('{name}: all four suits'),
  msg('Game finished'), msg('You won'), msg('Ahead of {n}'),
  msg('ace'), msg('two'), msg('three'), msg('four'), msg('five'), msg('six'), msg('seven'), msg('eight'), msg('nine'), msg('ten'), msg('jack'), msg('queen'), msg('king'),
  msg('spades'), msg('hearts'), msg('diamonds'), msg('clubs'),
] as const;
const PATTERNS = LABELS.filter((english) => english.includes('{'))
  .map((english) => ({ english, names: [...english.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), test: new RegExp(`^${english.replace(/\{\w+\}/g, '(.+)')}$`) }));

/** A label from the rules engine, such as 'Fifteen' or 'Run of 4'. */
export function trLabel(label: string): string {
  if (words[label] !== undefined) return tr(label);
  for (const { english, names, test } of PATTERNS) {
    const found = test.exec(label);
    if (found) return tr(english, Object.fromEntries(names.map((name, i) => [name, trLabel(found[i + 1])])));
  }
  return label;
}
