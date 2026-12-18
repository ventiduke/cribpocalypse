import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import classic from '../data/themes/classic.json';
import {
  DEFAULT_THEME, EFFECTS, SLOTS, SOUND_EVENTS, STYLE_SLOTS, THEMES, TOKENS, ThemeFile, buildThemes, choicesFor,
  cleanLook, knownVars, lookOf, problemsInFile, resolveLook, rgbOf, tonesOf, wholeOf, wholeThemes,
} from '../src/theme';

const root = join(__dirname, '..');
const css = readFileSync(join(root, 'src/ui/styles.css'), 'utf8');
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
const components = readdirSync(join(root, 'src/ui/components')).filter((f) => f.endsWith('.tsx'))
  .map((f) => [f, readFileSync(join(root, 'src/ui/components', f), 'utf8')] as const);

const file = (over: Partial<ThemeFile> & { id: string }): ThemeFile => ({ name: over.id, ...over });
const base = classic as unknown as ThemeFile;

describe('the themes that ship', () => {
  test('every theme in data/themes is sound, and the default fills every slot', () => {
    expect(THEMES.has(DEFAULT_THEME)).toBe(true);
    expect(wholeThemes(THEMES).map((t) => t.id)).toContain(DEFAULT_THEME);
    expect([...THEMES.keys()][0]).toBe(DEFAULT_THEME);
  });

  test('a token belongs to one slot only', () => {
    const names = STYLE_SLOTS.flatMap((slot) => Object.keys(TOKENS[slot]));
    expect(new Set(names).size).toBe(names.length);
    // No token may be mistaken for another one's opacity form.
    expect(names.filter((n) => n.endsWith('-rgb') || n.startsWith('fx-'))).toEqual([]);
  });
});

describe('the stylesheet and the components take everything from the theme', () => {
  test('no colour is written into the stylesheet', () => {
    expect(withoutComments.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    // rgb() only ever wraps a token.
    expect((withoutComments.match(/rgba?\([^)]*\)?/g) ?? []).filter((v) => !/^rgb\(var\(--[a-z0-9-]+-rgb\)/.test(v))).toEqual([]);
    // No colour by name either. (`.red` is a class and `--red` a token: neither is a value.)
    expect(withoutComments.match(/(?<![-.\w])(white|black|red|green|blue|gold|gray|grey|silver|purple|orange|yellow|brown|pink)(?![-\w(])/g) ?? []).toEqual([]);
  });

  test('no font is written into the stylesheet', () => {
    const fonts = [...withoutComments.matchAll(/font-family:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(fonts.length).toBeGreaterThan(20);
    expect(fonts.filter((f) => !/^var\(--font-(body|display|card)\)$/.test(f) && f !== 'inherit')).toEqual([]);
    // The shorthand could smuggle one in: it is only ever `inherit`.
    expect([...withoutComments.matchAll(/[^-]font:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((f) => f !== 'inherit')).toEqual([]);
  });

  test('every variable the stylesheet reads is one a theme supplies, or one it sets itself', () => {
    const known = knownVars();
    const local = new Set([...withoutComments.matchAll(/(?<![a-z0-9-])--([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    const read = new Set([...withoutComments.matchAll(/var\(\s*--([a-z0-9-]+)/g)].map((m) => m[1]));
    expect([...read].filter((name) => !known.has(name) && !local.has(name))).toEqual([]);
    // The sheet never sets a token itself: that is the theme's job.
    expect([...local].filter((name) => known.has(name))).toEqual([]);
  });

  test('every token is used somewhere, so a theme is never asked for a value that does nothing', () => {
    const everything = `${withoutComments}\n${components.map(([, source]) => source).join('\n')}\n${JSON.stringify(classic)}`;
    const unused = [...knownVars()].filter((name) => !everything.includes(`var(--${name})`));
    // A colour needs only one of its two forms to be in use. Two table tokens are applied by script.
    const idle = unused.filter((name) => {
      const other = name.endsWith('-rgb') ? name.slice(0, -4) : `${name}-rgb`;
      return unused.includes(other) || !knownVars().has(other);
    }).map((name) => name.replace(/-rgb$/, ''));
    expect([...new Set(idle)]).toEqual(['browser-bar']);
  });

  test('every effect style is a set of keyframes in the stylesheet, and the sheet picks them by token', () => {
    for (const [effect, { styles }] of Object.entries(EFFECTS)) {
      for (const style of styles) expect(css).toMatch(new RegExp(`@keyframes ${style}\\b`));
      expect(css).toContain(`var(--fx-${effect})`);
      for (const style of styles) expect(withoutComments).not.toMatch(new RegExp(`animation:[^;]*[ ,]${style} `));
    }
  });

  test('no colour is written into a component', () => {
    for (const [name, source] of components) {
      expect(source.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?=['"])|rgba?\(/g) ?? [], name).toEqual([]);
    }
  });
});

describe('checking a theme', () => {
  const problems = (over: Partial<ThemeFile>) => problemsInFile(file({ id: 'x', ...over }));

  test('the classic theme has nothing wrong with it', () => {
    expect(problemsInFile(classic)).toEqual([]);
  });

  test('unknown slots and tokens are named', () => {
    expect(problems({ ['tabel' as 'table']: {} })).toEqual(['x: "tabel" is not a slot']);
    expect(problems({ table: { acent: '#fff' } })).toEqual(['x.table.acent is not something the table slot has']);
    expect(problems({ cards: { accent: '#fff' } })[0]).toMatch(/not something the cards slot has/);
  });

  test('a colour must be a plain hex colour', () => {
    for (const bad of ['red', 'rgb(1 2 3)', '#12345', '#1234567', 'var(--text)', '']) {
      expect(problems({ table: { accent: bad } }), bad).toHaveLength(1);
    }
    expect(problems({ table: { accent: '#AbC', text: '#a1b2c3' } })).toEqual([]);
  });

  test('a paint may be any single CSS value, and may only refer to tokens that exist', () => {
    expect(problems({ table: { backdrop: 'url(themes/x/felt.jpg) center / cover, linear-gradient(var(--ground), #000)' } })).toEqual([]);
    expect(problems({ table: { backdrop: 'rgb(var(--accent-rgb) / 0.5)' } })).toEqual([]);
    expect(problems({ table: { backdrop: 'var(--felt)' } })[0]).toMatch(/--felt, which no theme supplies/);
    for (const bad of ['red; } body { display: none', 'linear-gradient(#000', 'red } .x { color: blue', '</style>', 'red /* x */', 'x'.repeat(601)]) {
      expect(problems({ table: { backdrop: bad } }), bad).toHaveLength(1);
    }
    // Files: a theme's own only.
    for (const bad of ['url(https://example.com/x.png)', 'url("themes/x/felt.jpg")', 'url(//example.com/x.png)', 'url(themes/x/../../secret.png)',
      'url(data:image/png;base64,AAAA)', 'url(/themes/x/felt.jpg)', 'url(themes/felt.jpg)', 'URL(themes/x/felt.jpg) , url(http://a.b/c.png)']) {
      expect(problems({ table: { backdrop: bad } }), bad).toHaveLength(1);
    }
    expect(problems({ table: { backdrop: 'url(themes/x/img/felt-2.webp)' } })).toEqual([]);
    expect(problems({ table: { 'font-body': 'Inter, sans-serif' } })).toEqual([]);
    expect(problems({ table: { 'font-body': 'var(--font-display)' } })).toHaveLength(1);
    expect(problems({ table: { scheme: 'dim' } })).toHaveLength(1);
  });

  test('an effect must be a style that exists, and a sound must be playable', () => {
    expect(problems({ effects: { hint: 'wiggle' } })).toEqual([]);
    expect(problems({ effects: { hint: 'shake' } })[0]).toMatch(/must be one of: wiggle/);
    expect(problems({ effects: { explode: 'wiggle' } })).toHaveLength(1);
    const card = base.sounds!.card!;
    expect(problems({ sounds: { card } })).toEqual([]);
    for (const bad of [{ ...card, wave: 'noise' }, { ...card, notes: [] }, { ...card, notes: [20] }, { ...card, volume: 1 },
      { ...card, length: 9 }, { ...card, gap: -1 }, { ...card, every: 1.5 }, { ...card, file: 'x.mp3' }, 'beep']) {
      expect(problems({ sounds: { card: bad as never } }), JSON.stringify(bad)).toHaveLength(1);
    }
  });

  test('a slot must be whole once what it extends is worked out', () => {
    expect(() => buildThemes([base, file({ id: 'pack', cards: { ink: '#000000' } })])).toThrow(/pack\.cards is missing: card, card-face/);
    const themes = buildThemes([base, file({ id: 'pack', extends: 'classic', cards: { ink: '#222222' } })]);
    expect(themes.get('pack')!.cards).toEqual({ ...base.cards, ink: '#222222' });
    // It changed the cards and nothing else, so it offers the cards and nothing else.
    expect(SLOTS.filter((slot) => themes.get('pack')![slot])).toEqual(['cards']);
  });

  test('a whole theme can say "as the one I extend" for a slot by leaving it empty', () => {
    const themes = buildThemes([base, file({ id: 'night', extends: 'classic', table: { accent: '#00ffcc' }, cards: {}, board: {}, effects: {}, sounds: {} })]);
    expect(wholeThemes(themes).map((t) => t.id)).toEqual(['classic', 'night']);
    expect(themes.get('night')!.board).toEqual(base.board);
    expect(themes.get('night')!.table!.accent).toBe('#00ffcc');
  });

  test('extending is followed through a chain, and refused in a circle or to nowhere', () => {
    const chain = buildThemes([file({ id: 'c', extends: 'b', cards: { red: '#ff0000' } }), file({ id: 'b', extends: 'classic', cards: { ink: '#111111' } }), base]);
    expect(chain.get('c')!.cards).toMatchObject({ ink: '#111111', red: '#ff0000', card: base.cards!.card });
    expect(() => buildThemes([base, file({ id: 'a', extends: 'b', cards: {} }), file({ id: 'b', extends: 'a', cards: {} })])).toThrow(/circle/);
    expect(() => buildThemes([base, file({ id: 'a', extends: 'gone', cards: {} })])).toThrow(/extends gone, which does not exist/);
    expect(() => buildThemes([base, base])).toThrow(/two themes are called classic/);
    expect(() => buildThemes([base, file({ id: 'empty' })])).toThrow(/empty fills no slot/);
  });

  test('every problem is reported at once', () => {
    let message = '';
    try { buildThemes([base, file({ id: 'bad', table: { accent: 'gold', nope: '#fff' }, effects: { hint: 'shake' } })]); } catch (e) { message = String(e); }
    expect(message).toMatch(/bad\.table\.accent must be a hex colour/);
    expect(message).toMatch(/bad\.table\.nope is not something/);
    expect(message).toMatch(/bad\.effects\.hint must be one of/);
    expect(message).toMatch(/bad\.table is missing/);
  });
});

describe('working out a look', () => {
  const themes = buildThemes([
    base,
    file({ id: 'night', extends: 'classic', table: { accent: '#00ffcc', scheme: 'light', 'browser-bar': '#101010' }, cards: {}, board: {}, effects: {}, sounds: {} }),
    file({ id: 'pack', extends: 'classic', cards: { ink: '#222222', 'card-back': 'url(themes/pack/back.png) center / cover' } }),
    file({ id: 'blips', extends: 'classic', sounds: { card: { wave: 'square', notes: [440, 880], gap: 0.05, length: 0.05, volume: 0.05 } } }),
  ]);

  test('the classic look gives the stylesheet every value it reads', () => {
    const look = resolveLook(themes, lookOf('classic'), 'classic');
    expect(Object.keys(look.vars).map((v) => v.slice(2)).sort()).toEqual([...knownVars()].sort());
    expect(look.vars['--accent']).toBe('#e0b85c');
    expect(look.vars['--accent-rgb']).toBe('224 184 92');
    expect(look.vars['--fx-hint']).toBe('wiggle');
    expect(look).toMatchObject({ scheme: 'dark', browserBar: '#0b2a21', from: lookOf('classic') });
    expect(Object.keys(look.sounds)).toEqual([...SOUND_EVENTS]);
  });

  test('slots can come from different themes', () => {
    const look = resolveLook(themes, { table: 'night', cards: 'pack', board: 'classic', effects: 'classic', sounds: 'blips' }, 'classic');
    expect(look.vars['--accent']).toBe('#00ffcc');
    expect(look.vars['--accent-rgb']).toBe('0 255 204');
    expect(look.vars['--ink']).toBe('#222222');
    // With no address given the file is left relative; the page gives its own.
    expect(look.vars['--card-back']).toBe('url("themes/pack/back.png") center / cover');
    const served = resolveLook(themes, { ...lookOf('classic'), cards: 'pack' }, 'classic', 'https://example.org/game/');
    expect(served.vars['--card-back']).toBe('url("https://example.org/game/themes/pack/back.png") center / cover');
    expect(look.vars['--board-hole']).toBe(base.board!['board-hole']);
    expect(look).toMatchObject({ scheme: 'light', browserBar: '#101010' });
    expect(look.sounds.card.wave).toBe('square');
    expect(look.sounds.deal).toEqual(base.sounds!.deal);
    expect(wholeOf(look.from)).toBeNull();
  });

  test('a choice that cannot be met falls back to the default, slot by slot', () => {
    const look = resolveLook(themes, { table: 'pack', cards: 'pack', board: 'deleted-theme', effects: 'night', sounds: 'night' }, 'classic');
    expect(look.from).toEqual({ table: 'classic', cards: 'pack', board: 'classic', effects: 'night', sounds: 'night' });
    expect(look.vars['--accent']).toBe('#e0b85c');
    expect(() => resolveLook(themes, lookOf('classic'), 'pack')).toThrow(/must fill every slot/);
  });

  test('what can be chosen: whole themes, and the themes that fill each slot', () => {
    expect(wholeThemes(themes).map((t) => t.id)).toEqual(['classic', 'night']);
    expect(choicesFor(themes, 'cards').map((t) => t.id)).toEqual(['classic', 'night', 'pack']);
    expect(choicesFor(themes, 'sounds').map((t) => t.id)).toEqual(['classic', 'night', 'blips']);
    expect(choicesFor(themes, 'board').map((t) => t.id)).toEqual(['classic', 'night']);
  });

  test('a saved look is read whatever state it is in', () => {
    expect(cleanLook(undefined, 'classic')).toEqual(lookOf('classic'));
    expect(cleanLook('night', 'classic')).toEqual(lookOf('classic'));
    expect(cleanLook({ table: 'night', cards: 7, extra: 'x' }, 'classic')).toEqual({ ...lookOf('classic'), table: 'night' });
    expect(wholeOf(lookOf('night'))).toBe('night');
  });

  test('hex colours become the three numbers the stylesheet uses for opacity', () => {
    expect(rgbOf('#000000')).toBe('0 0 0');
    expect(rgbOf('#fff')).toBe('255 255 255');
    expect(rgbOf('#1a2B3c')).toBe('26 43 60');
  });
});

describe('the classic sounds', () => {
  const sounds = resolveLook(THEMES, lookOf(DEFAULT_THEME), DEFAULT_THEME).sounds;

  test('a sound is its notes one after another', () => {
    expect(tonesOf(sounds.card)).toEqual([{ wave: 'triangle', hertz: 190, start: 0, length: 0.07, volume: 0.12 }]);
    expect(tonesOf(sounds.deal).map((t) => [t.hertz, Number(t.start.toFixed(2))])).toEqual(
      [[240, 0], [252, 0.06], [264, 0.12], [276, 0.18], [288, 0.24], [300, 0.3]]);
    expect(tonesOf(sounds.win)).toHaveLength(6);
  });

  test('the score plays one more note for every three points, up to five', () => {
    expect([0, 2, 3, 6, 11, 12, 29].map((points) => tonesOf(sounds.score, points).length)).toEqual([1, 1, 2, 3, 4, 5, 5]);
  });
});
