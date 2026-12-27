// Checks a theme before it is used. Themes are files in this repository, not
// something a player uploads, so this is here to catch mistakes: a missing
// token, a misspelt one, a value that would break the stylesheet.

import {
  ART_FILES, EFFECTS, FONT_FILES, FONT_LIMIT, STYLE_EFFECTS, SLOTS, SOUND_EVENTS, SOUND_FILES, SOUND_LIMITS, STYLE_SLOTS, SoundFile,
  SoundRecipe, StyleSlotId, TOKENS, ThemeFont, TokenKind, WAVES, isArt, isSoundFile,
} from './slots';
import { Theme, ThemeFile } from './types';

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const VAR = /var\(\s*--([a-z0-9-]+)\s*\)/g;
/**
 * A file belonging to a theme: an image under public/themes/<theme>/. Written
 * relative to the game's own address, and made absolute when the look is
 * applied, because browsers do not agree on what a relative address inside a
 * custom property is relative to.
 */
export const ASSET = /url\((themes\/[a-z0-9][a-z0-9-]*\/(?:[A-Za-z0-9_-]+[./])*[A-Za-z0-9_-]+\.[a-z0-9]+)\)/g;
/** A file of a given kind, written bare. */
const fileOf = (kinds: readonly string[]) =>
  new RegExp(`^themes/[a-z0-9][a-z0-9-]*/(?:[A-Za-z0-9_-]+[./])*[A-Za-z0-9_-]+\\.(?:${kinds.join('|')})$`);
const PICTURE = fileOf(ART_FILES);
const RECORDING = fileOf(SOUND_FILES);
const FONT_FILE = fileOf(FONT_FILES);
const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]{0,39}$/;
const WEIGHT = /^[1-9]00( [1-9]00)?$/;
/** In place of a picture: none, whatever the theme this one extends has there. */
export const NO_ART = 'none';

/** Every file of its own a theme file mentions, as written: `themes/<theme>/<file>`. */
export function assetsIn(file: ThemeFile): string[] {
  const found = new Set<string>();
  for (const slot of STYLE_SLOTS) {
    for (const [name, value] of Object.entries(file[slot] ?? {})) {
      if (typeof value !== 'string') continue;
      if (isArt(slot, name)) { if (value !== NO_ART) found.add(value); continue; }
      for (const match of value.matchAll(ASSET)) found.add(match[1]);
    }
  }
  for (const sound of Object.values(file.sounds ?? {})) {
    if (sound && typeof sound === 'object' && isSoundFile(sound) && typeof sound.file === 'string') found.add(sound.file);
  }
  for (const font of Array.isArray(file.fonts) ? file.fonts : []) {
    if (font && typeof font.file === 'string') found.add(font.file);
  }
  return [...found];
}

/** Every name the stylesheet can be given: each token, and `-rgb` beside each colour. */
export function knownVars(): Set<string> {
  const names = new Set<string>();
  for (const slot of STYLE_SLOTS) {
    for (const [name, spec] of Object.entries(TOKENS[slot])) {
      if (spec.kind === 'scheme' || spec.kind === 'shape') continue;
      names.add(name);
      if (spec.kind === 'color') names.add(`${name}-rgb`);
    }
  }
  for (const effect of STYLE_EFFECTS) names.add(`fx-${effect}`);
  return names;
}

function balanced(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth += 1;
    else if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

function checkValue(kind: TokenKind, value: unknown, where: string, known: Set<string>): string | null {
  if (typeof value !== 'string' || value.trim() === '') return `${where} must be text`;
  if (kind === 'color') return HEX.test(value) ? null : `${where} must be a hex colour such as #1a2b3c, not "${value}"`;
  if (kind === 'scheme') return value === 'light' || value === 'dark' ? null : `${where} must be "light" or "dark"`;
  if (kind === 'shape') return ID.test(value) ? null : `${where} must name a board in data/boards`;
  // Free text that ends up in a style rule: nothing that could close the rule or start another.
  if (/[;{}<>\\]|\/\*|@import/i.test(value) || !balanced(value)) return `${where} is not a single CSS value`;
  if (value.length > 600) return `${where} is too long`;
  if (kind === 'font') return /var\(|url\(/i.test(value) ? `${where} must be a plain list of font names` : null;
  // A file a theme uses is one of its own, shipped with the game: never an address somewhere else.
  if (/url\(/i.test(value.replace(ASSET, ''))) {
    return `${where} may only use files of its own, written url(themes/<theme>/<file>) with no quotes`;
  }
  for (const match of value.matchAll(VAR)) {
    if (!known.has(match[1])) return `${where} refers to --${match[1]}, which no theme supplies`;
  }
  if (/var\(/.test(value.replace(VAR, ''))) return `${where} has a var() this check cannot read`;
  return null;
}

function checkSound(recipe: unknown, where: string): string | null {
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe)) return `${where} must be a sound recipe or a sound file`;
  const num = (v: unknown, low: number, high: number) => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;
  if ('file' in recipe) {
    const f = recipe as Partial<SoundFile>;
    if (typeof f.file !== 'string' || !RECORDING.test(f.file)) {
      return `${where}.file must be an audio file of the theme's own, written themes/<theme>/<file> and ending in ${SOUND_FILES.join(', ')}`;
    }
    if (f.volume !== undefined && !num(f.volume, 0, 1)) return `${where}.volume must be between 0 and 1`;
    const extra = Object.keys(f).filter((k) => !['file', 'volume'].includes(k));
    return extra.length ? `${where} has unknown settings: ${extra.join(', ')}` : null;
  }
  const r = recipe as Partial<SoundRecipe>;
  if (!WAVES.includes(r.wave as never)) return `${where}.wave must be one of ${WAVES.join(', ')}`;
  if (!Array.isArray(r.notes) || r.notes.length < 1 || r.notes.length > SOUND_LIMITS.notes
    || !r.notes.every((n) => num(n, SOUND_LIMITS.hertz[0], SOUND_LIMITS.hertz[1]))) {
    return `${where}.notes must be 1 to ${SOUND_LIMITS.notes} pitches between ${SOUND_LIMITS.hertz[0]} and ${SOUND_LIMITS.hertz[1]} hertz`;
  }
  if (!num(r.gap, 0, SOUND_LIMITS.gap)) return `${where}.gap must be between 0 and ${SOUND_LIMITS.gap} seconds`;
  if (!num(r.length, SOUND_LIMITS.length[0], SOUND_LIMITS.length[1])) return `${where}.length must be between ${SOUND_LIMITS.length[0]} and ${SOUND_LIMITS.length[1]} seconds`;
  if (!num(r.volume, 0, SOUND_LIMITS.volume)) return `${where}.volume must be between 0 and ${SOUND_LIMITS.volume}`;
  if (r.every !== undefined && !(Number.isInteger(r.every) && num(r.every, 1, SOUND_LIMITS.every))) return `${where}.every must be a whole number from 1 to ${SOUND_LIMITS.every}`;
  const extra = Object.keys(r).filter((k) => !['wave', 'notes', 'gap', 'length', 'volume', 'every'].includes(k));
  return extra.length ? `${where} has unknown settings: ${extra.join(', ')}` : null;
}

function checkPicture(value: unknown, where: string): string | null {
  if (value === NO_ART) return null;
  return typeof value === 'string' && PICTURE.test(value) ? null
    : `${where} must be an image file of the theme's own, written themes/<theme>/<file> and ending in ${ART_FILES.join(', ')}, or "${NO_ART}"`;
}

function checkFonts(fonts: unknown, label: string): string[] {
  if (!Array.isArray(fonts)) return [`${label}.fonts must be a list`];
  if (fonts.length > FONT_LIMIT) return [`${label}.fonts may list at most ${FONT_LIMIT} files`];
  const problems: string[] = [];
  fonts.forEach((font: unknown, i) => {
    const where = `${label}.fonts[${i}]`;
    if (!font || typeof font !== 'object' || Array.isArray(font)) { problems.push(`${where} must be an object`); return; }
    const f = font as Partial<ThemeFont>;
    if (typeof f.family !== 'string' || !FAMILY.test(f.family)) problems.push(`${where}.family must be a plain name: letters, digits, spaces and hyphens`);
    if (typeof f.file !== 'string' || !FONT_FILE.test(f.file)) {
      problems.push(`${where}.file must be a font file of the theme's own, written themes/<theme>/<file> and ending in ${FONT_FILES.join(', ')}`);
    }
    if (f.weight !== undefined && (typeof f.weight !== 'string' || !WEIGHT.test(f.weight))) problems.push(`${where}.weight must be a weight such as "700", or a range such as "400 900"`);
    if (f.style !== undefined && f.style !== 'normal' && f.style !== 'italic') problems.push(`${where}.style must be "normal" or "italic"`);
    const extra = Object.keys(f).filter((k) => !['family', 'file', 'weight', 'style'].includes(k));
    if (extra.length) problems.push(`${where} has unknown settings: ${extra.join(', ')}`);
  });
  return problems;
}

/** What a slot must contain, by key. */
function slotKeys(slot: string): string[] {
  if (slot === 'effects') return Object.keys(EFFECTS);
  if (slot === 'sounds') return [...SOUND_EVENTS];
  return Object.keys(TOKENS[slot as StyleSlotId]);
}

/** True if a slot may also contain a picture of this name. */
const pictureOf = (slot: string, name: string) => STYLE_SLOTS.includes(slot as never) && isArt(slot as StyleSlotId, name);

/**
 * Everything wrong with a theme file as written: unknown keys and bad values.
 * Missing tokens are not looked for here, since a file that extends another
 * may leave them out; `problemsWith` checks the theme once that is worked out.
 */
export function problemsInFile(file: unknown): string[] {
  const problems: string[] = [];
  if (!file || typeof file !== 'object' || Array.isArray(file)) return ['a theme must be an object'];
  const f = file as Record<string, unknown>;
  const label = typeof f.id === 'string' ? f.id : '(no id)';
  if (typeof f.id !== 'string' || !ID.test(f.id)) problems.push(`${label}: id must be lower-case letters, digits and hyphens`);
  if (typeof f.name !== 'string' || !f.name.trim() || f.name.length > 40) problems.push(`${label}: name must be 1 to 40 characters`);
  if (f.extends !== undefined && (typeof f.extends !== 'string' || !ID.test(f.extends))) problems.push(`${label}: extends must name another theme`);
  const known = knownVars();
  for (const key of Object.keys(f)) {
    if (['id', 'name', 'extends'].includes(key)) continue;
    if (key === 'fonts') { problems.push(...checkFonts(f.fonts, label)); continue; }
    if (!SLOTS.includes(key as never)) { problems.push(`${label}: "${key}" is not a slot`); continue; }
    const slot = f[key];
    if (!slot || typeof slot !== 'object' || Array.isArray(slot)) { problems.push(`${label}.${key} must be an object`); continue; }
    const allowed = slotKeys(key);
    for (const [name, value] of Object.entries(slot)) {
      const where = `${label}.${key}.${name}`;
      if (pictureOf(key, name)) {
        const problem = checkPicture(value, where);
        if (problem) problems.push(problem);
        continue;
      }
      if (!allowed.includes(name)) { problems.push(`${where} is not something the ${key} slot has`); continue; }
      let problem: string | null;
      if (key === 'sounds') problem = checkSound(value, where);
      else if (key === 'effects') {
        problem = EFFECTS[name].styles.includes(value as string) ? null
          : `${where} must be one of: ${EFFECTS[name].styles.join(', ')}`;
      } else problem = checkValue(TOKENS[key as StyleSlotId][name].kind, value, where, known);
      if (problem) problems.push(problem);
    }
  }
  return problems;
}

/** What is wrong with a worked-out theme: a slot it has must have everything that slot needs. */
export function problemsWith(theme: Theme): string[] {
  const problems: string[] = [];
  for (const slot of SLOTS) {
    const given = theme[slot] as Record<string, unknown> | undefined;
    if (!given) continue;
    const missing = slotKeys(slot).filter((key) => !(key in given));
    if (missing.length) problems.push(`${theme.id}.${slot} is missing: ${missing.join(', ')}`);
  }
  if (SLOTS.every((slot) => !theme[slot])) problems.push(`${theme.id} fills no slot`);
  return problems;
}

/**
 * Works out `extends` for a set of theme files and checks the lot. Throws one
 * error listing every problem, so a bad theme is found when the tests run and
 * not on a player's phone.
 */
export function buildThemes(files: readonly unknown[]): Map<string, Theme> {
  const problems = files.flatMap(problemsInFile);
  const byId = new Map<string, ThemeFile>();
  for (const file of files as ThemeFile[]) {
    if (typeof file?.id !== 'string') continue;
    if (byId.has(file.id)) problems.push(`two themes are called ${file.id}`);
    byId.set(file.id, file);
  }
  const done = new Map<string, Theme>();
  const build = (id: string, trail: string[]): Theme | null => {
    const ready = done.get(id);
    if (ready) return ready;
    const file = byId.get(id);
    if (!file) return null;
    if (trail.includes(id)) { problems.push(`themes extend each other in a circle: ${[...trail, id].join(' → ')}`); return null; }
    let base: Theme | null = null;
    if (file.extends !== undefined) {
      base = build(file.extends, [...trail, id]);
      if (!base && !trail.includes(file.extends) && !byId.has(file.extends)) problems.push(`${id} extends ${file.extends}, which does not exist`);
    }
    // Its own typefaces after those of the theme it extends, each file once.
    const fonts = [...(base?.fonts ?? []), ...(Array.isArray(file.fonts) ? file.fonts : [])]
      .filter((font, i, all) => font && all.findIndex((other) => other && other.file === font.file) === i);
    const theme: Theme = { id: file.id, name: file.name, fonts };
    for (const slot of SLOTS) {
      const own = file[slot] as Record<string, unknown> | undefined;
      const from = base?.[slot] as Record<string, unknown> | undefined;
      // A slot is inherited only by a theme that changes something in it: a card pack that
      // extends the classic look for its missing card colours does not also become a table.
      if (own) (theme as unknown as Record<string, unknown>)[slot] = { ...from, ...own };
    }
    done.set(id, theme);
    return theme;
  };
  for (const id of byId.keys()) {
    const theme = build(id, []);
    if (theme) problems.push(...problemsWith(theme));
  }
  if (problems.length) throw new Error(`Theme problems:\n- ${[...new Set(problems)].join('\n- ')}`);
  return done;
}
