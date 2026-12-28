import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import classic from '../data/themes/classic.json';
import { ALL_AUGMENT_IDS, AUGMENTS } from '../src/augments';
import { fullDeck } from '../src/engine/cards';
import { DRIFTS, DRIFT_NAMES } from '../src/ui/components/Drift';
import {
  ART, CARD_RANKS, CARD_SUITS, assetsIn, isArt, colorsIn, contrast, contrastProblems, contrastReport, difference,
  DEFAULT_THEME, EFFECTS, SLOTS, SOUND_EVENTS, STYLE_SLOTS, SoundEvent, SoundRecipe, THEMES, TOKENS, ThemeFile, buildThemes, choicesFor,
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

describe('the files a theme uses', () => {
  const files = readdirSync(join(root, 'data/themes')).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(root, 'data/themes', f), 'utf8')) as ThemeFile);

  test('every kind of moving effect a theme may name is one the game can draw', () => {
    expect([...DRIFTS, 'none'].sort()).toEqual([...EFFECTS.drift.styles].sort());
    expect(EFFECTS.drift.styles.every((style) => DRIFT_NAMES[style])).toBe(true);
  });

  test('every augment has a picture that all themes share', () => {
    const drawn = readdirSync(join(__dirname, '..', 'public/themes/augments')).map((f) => f.replace('.webp', ''));
    expect(drawn).toEqual(expect.arrayContaining(ALL_AUGMENT_IDS));
  });

  test('every image a theme names is in public/themes', () => {
    const missing = files.flatMap((theme) => assetsIn(theme).filter((path) => !existsSync(join(root, 'public', path)))
      .map((path) => `${theme.id}: ${path}`));
    expect(missing).toEqual([]);
  });

  test('the files a theme mentions are found wherever they are written', () => {
    expect(assetsIn(file({
      id: 'pack',
      table: { backdrop: 'url(themes/pack/bg.webp) center / cover, url(themes/pack/grain.png)' },
      cards: { 'card-back': 'url(themes/pack/back.webp)', 'face-K': 'themes/pack/face-K.webp', 'face-QS': 'none' },
      board: { 'board-art': 'themes/pack/board.webp' },
    })).sort()).toEqual([
      'themes/pack/back.webp', 'themes/pack/bg.webp', 'themes/pack/board.webp', 'themes/pack/face-K.webp', 'themes/pack/grain.png',
    ]);
  });
});

describe('the prompt for making a theme', () => {
  const prompt = /````text\n([\s\S]*?)````/.exec(readFileSync(join(root, 'docs/theme-prompt.md'), 'utf8'))?.[1] ?? '';

  test('names every value a theme must supply, and says how many there are', () => {
    for (const slot of STYLE_SLOTS) {
      const names = Object.keys(TOKENS[slot]);
      expect(names.filter((name) => !new RegExp(`(^|[\\s,])${name}[ ,(:]`, 'm').test(prompt)), slot).toEqual([]);
      expect(prompt).toContain(`${slot.toUpperCase()} KEYS (${names.length})`);
      expect(prompt).toContain(`all ${names.length} ${slot} keys`);
    }
  });

  test('names only pictures the game can use', () => {
    // `augment-suit-up.png` is an augment's picture, not a suit's: those are checked below.
    const files = [...prompt.matchAll(/(?<!augment-)\b((?:face|suit)-[A-Za-z0-9]+)\.png/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(15);
    expect(files.filter((name) => !(name in ART.cards))).toEqual([]);
    expect(prompt).toContain('board-art.png');
  });

  test('asks for a picture for every augment, by its id', () => {
    const asked = [...prompt.matchAll(/\baugment-([a-z0-9-]+)\.png/g)].map((m) => m[1]).sort();
    expect(asked).toEqual(Object.keys(AUGMENTS).sort());
    expect(prompt).toContain(`all ${asked.length}]`);
    expect(prompt).toContain(`${asked.length} pictures, one for`);
  });
});

describe('pictures', () => {
  const pack = (cards: Record<string, string>, board: Record<string, string> = {}) => buildThemes([
    base, file({ id: 'pack', extends: 'classic', cards, board }),
  ]);
  const art = (themes: Map<string, unknown>, id = 'pack') =>
    resolveLook(themes as never, lookOf(id), 'classic', 'https://x.test/game/').art;

  test('the cards a theme can picture are the cards the game deals', () => {
    const ids = CARD_SUITS.flatMap((suit) => CARD_RANKS.map((rank) => `${rank}${suit}`));
    expect(ids.sort()).toEqual(fullDeck().map((card) => card.id).sort());
    expect(Object.keys(ART.cards)).toHaveLength(4 + 13 + 52);
    // A picture is never also a token: a slot is whole without it.
    for (const slot of STYLE_SLOTS) expect(Object.keys(ART[slot]).filter((name) => name in TOKENS[slot])).toEqual([]);
  });

  test('the classic look has no pictures, and nothing asks it for any', () => {
    expect(art(buildThemes([base]), 'classic')).toEqual({ faces: {}, suits: {}, board: null, shape: 'racetrack', drift: 'none', augments: {} });
  });

  test('a rank\'s picture serves all four suits unless a card has its own', () => {
    const faces = art(pack({ 'face-K': 'themes/pack/k.webp', 'face-KS': 'themes/pack/ks.webp', 'face-AS': 'themes/pack/as.webp' })).faces;
    expect(faces).toEqual({
      KS: 'https://x.test/game/themes/pack/ks.webp',
      KH: 'https://x.test/game/themes/pack/k.webp',
      KD: 'https://x.test/game/themes/pack/k.webp',
      KC: 'https://x.test/game/themes/pack/k.webp',
      AS: 'https://x.test/game/themes/pack/as.webp',
    });
  });

  test('suit shapes and the board picture are passed on with their full address', () => {
    const got = art(pack({ 'suit-H': 'themes/pack/heart.svg' }, { 'board-art': 'themes/pack/board.webp' }));
    expect(got.suits).toEqual({ H: 'https://x.test/game/themes/pack/heart.svg' });
    expect(got.board).toBe('https://x.test/game/themes/pack/board.webp');
  });

  test('"none" drops a picture the extended theme has, for one card or a whole rank', () => {
    const themes = buildThemes([
      base,
      file({ id: 'pack', extends: 'classic', cards: { 'face-K': 'themes/pack/k.webp', 'face-Q': 'themes/pack/q.webp' }, board: { 'board-art': 'themes/pack/b.webp' } }),
      file({ id: 'plain', extends: 'pack', cards: { 'face-KH': 'none', 'face-Q': 'none' }, board: { 'board-art': 'none' } }),
    ]);
    const got = art(themes, 'plain');
    expect(Object.keys(got.faces).sort()).toEqual(['KC', 'KD', 'KS']);
    expect(got.board).toBeNull();
  });

  test('a picture must be an image file of a theme\'s own', () => {
    const bad = (value: string) => problemsInFile(file({ id: 'pack', cards: { 'face-K': value } }));
    for (const value of [
      'https://example.com/k.png', '//example.com/k.png', '/themes/pack/k.png', 'themes/pack/../../k.png',
      'url(themes/pack/k.png)', 'themes/pack/k.exe', 'themes/pack/k', 'themes/Pack/k.png', 'data:image/png;base64,AAAA', '',
    ]) expect(bad(value), value).toHaveLength(1);
    for (const value of ['themes/pack/k.webp', 'themes/pack/faces/k-2.png', 'themes/other/k.svg', 'none']) expect(bad(value), value).toEqual([]);
  });

  test('a picture key that does not exist is named, and pictures belong to their own slot', () => {
    expect(problemsInFile(file({ id: 'pack', cards: { 'face-1': 'themes/pack/a.webp', 'face-KX': 'themes/pack/a.webp', 'board-art': 'themes/pack/a.webp' } }))).toHaveLength(3);
    expect(problemsInFile(file({ id: 'pack', table: { 'board-art': 'themes/pack/a.webp' } }))).toHaveLength(1);
  });

  test('a slot is whole without any picture', () => {
    expect(() => pack({})).not.toThrow();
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
    // How big the board in use is, set by the page itself (Board.tsx, look.ts), and the words on
    // the drill's tags (Practice.tsx).
    for (const name of ['board-w', 'board-h', 'board-span', 'yours', 'best']) local.add(name);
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
      if (effect === 'drift') continue; // drawn by script: see the test of the files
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
    expect((look.sounds.card as SoundRecipe).wave).toBe('square');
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

describe('whether a theme can be read', () => {
  const tweak = (slot: 'table' | 'cards' | 'board', over: Record<string, string>) => {
    const theme = buildThemes([base, file({ id: 'odd', extends: 'classic', [slot]: over })]).get('odd')!;
    // A theme that changes one slot is measured for that slot alone; give it the rest to measure the pegs too.
    return contrastProblems({ ...buildThemes([base]).get('classic')!, ...theme });
  };

  test('every theme that ships can be read', () => {
    expect([...THEMES.values()].flatMap(contrastProblems)).toEqual([]);
    for (const theme of wholeThemes(THEMES)) expect(contrastReport(theme).lines.length, theme.id).toBeGreaterThan(50);
  });

  test('contrast is measured as WCAG measures it', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#fff', '#ffffff')).toBe(1);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrast('#ffffff', '#767676')).toBe(contrast('#767676', '#ffffff'));
  });

  test('the plain colours in a fill are found, and see-through ones and pictures passed over', () => {
    expect(colorsIn('#ABC')).toEqual(['#abc']);
    expect(colorsIn('linear-gradient(135deg, #4de8f4, #4b2d8f 80%)')).toEqual(['#4de8f4', '#4b2d8f']);
    expect(colorsIn('linear-gradient(#09071466, #090714aa), url(themes/x/table.webp) center / cover')).toEqual([]);
    expect(colorsIn('url(themes/x/panel.webp) center / cover, #1a1030')).toEqual(['#1a1030']);
    expect(colorsIn('linear-gradient(var(--panel), rgb(var(--accent-rgb) / 0.3))', { panel: '#10261e', accent: '#e0b85c' })).toEqual(['#10261e']);
  });

  test('dark text on the dark end of a button is caught', () => {
    // The main button of a theme as it first arrived: readable at one end only.
    const problems = tweak('table', { 'on-accent': '#080614', accent: '#4de8f4', 'primary-fill': 'linear-gradient(135deg, #4de8f4, #4b2d8f)' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^odd: on-accent on primary-fill \(#4b2d8f\) is 2\.\d to 1 and needs 4\.5/);
  });

  test('faint text, faint suits and a lost peg are caught', () => {
    expect(tweak('table', { muted: '#4a5a52' }).map((p) => p.split(' is ')[0])).toEqual([
      'odd: muted on panel', 'odd: muted on panel-fill (#10261e)', 'odd: muted on ground']);
    expect(tweak('cards', { red: '#f2a6a0' }).map((p) => p.split(' is ')[0])).toEqual([
      'odd: red on card', 'odd: red on card-face (#efe6cf)']);
    expect(tweak('table', { you: '#5a3a20' }).some((p) => p.includes('your peg on the board'))).toBe(true);
    expect(tweak('board', { 'board-hole': '#55341b' }).join('\n')).toMatch(/board-hole on board-wood-2 is 1\.0 to 1 and needs 1\.3/);
  });

  test('a fill that is only a picture has to say what colour is under it', () => {
    expect(tweak('table', { 'aug-card-fill': 'url(themes/odd/card.webp) center / cover' })).toEqual([
      'odd: aug-card-fill has no plain colour to measure text against: put a hex colour under the picture or in the gradient']);
    expect(tweak('table', { 'aug-card-fill': 'url(themes/odd/card.webp) center / cover, #22133f' })).toEqual([]);
  });

  test('the two players must look different, to colour-blind players too', () => {
    expect(difference('#000000', '#ffffff')['most people']).toBeCloseTo(100, 0);
    expect(difference('#e0b85c', '#e0b85c')['most people']).toBe(0);
    // A red and a green of the same lightness: far apart to most people, close to some.
    const apart = difference('#d8684a', '#7f9a3c');
    expect(apart['most people']).toBeGreaterThan(15);
    expect(apart['green-weak sight']).toBeLessThan(2);
    expect(tweak('table', { you: '#d8684a', opp: '#7f9a3c' }).filter((p) => p.includes('look too alike')).join()).toMatch(
      /^odd: you \(#d8684a\) and opp \(#7f9a3c\) look too alike to green-weak sight: the two players' colours are 1 apart and need 8$/);
    expect(tweak('table', { you: '#f0683c', opp: '#f06a40' }).filter((p) => p.includes('look too alike'))).toHaveLength(3);
  });
});

describe('pictures for augments', () => {
  test('an augment is pictured by its id, in the cards slot', () => {
    const themes = buildThemes([base, file({
      id: 'pack', extends: 'classic',
      cards: { 'augment-recut': 'themes/pack/augment-recut.webp', 'augment-mitosis': 'themes/pack/cell.png', 'augment-captain': 'none' },
    })]);
    const look = resolveLook(themes, { ...lookOf('classic'), cards: 'pack' }, 'classic', 'https://game.test/');
    expect(look.art.augments).toEqual({
      recut: 'https://game.test/themes/pack/augment-recut.webp', mitosis: 'https://game.test/themes/pack/cell.png',
    });
    expect(resolveLook(themes, lookOf('classic'), 'classic').art.augments).toEqual({});
    expect(isArt('cards', 'augment-double-down')).toBe(true);
    expect(isArt('cards', 'augment-')).toBe(false);
    expect(isArt('cards', 'augment-Recut')).toBe(false);
    expect(isArt('table', 'augment-recut')).toBe(false);
    expect(isArt('board', 'augment-recut')).toBe(false);
  });

  test('an augment\'s picture must be a file of the theme\'s own, in the cards slot', () => {
    expect(problemsInFile(file({ id: 'pack', cards: { 'augment-recut': 'https://elsewhere.test/a.png' } })).join()).toMatch(/must be an image file of the theme's own/);
    expect(problemsInFile(file({ id: 'pack', table: { 'augment-recut': 'themes/pack/a.png' } })).join()).toMatch(/not something the table slot has/);
  });

  test('every augment a shipped theme pictures is an augment the game has', () => {
    const unknown = [...THEMES.values()].flatMap((theme) => Object.keys(theme.cards ?? {})
      .filter((name) => name.startsWith('augment-') && !(name.slice('augment-'.length) in AUGMENTS))
      .map((name) => `${theme.id}: ${name}`));
    expect(unknown).toEqual([]);
  });
});

describe('recordings and typefaces', () => {
  const blip = base.sounds!.card!;

  test('a sound may be a recording of the theme\'s own', () => {
    const themes = buildThemes([base, file({
      id: 'loud', extends: 'classic', sounds: { win: { file: 'themes/loud/win.mp3', volume: 0.6 }, card: { file: 'themes/loud/tap.ogg' } },
    })]);
    const look = resolveLook(themes, { ...lookOf('classic'), sounds: 'loud' }, 'classic', 'https://game.test/');
    expect(look.sounds.win).toEqual({ url: 'https://game.test/themes/loud/win.mp3', volume: 0.6 });
    expect(look.sounds.card).toEqual({ url: 'https://game.test/themes/loud/tap.ogg', volume: 1 });
    // The rest are still the tones of the theme it extends.
    expect(look.sounds.deal).toEqual(base.sounds!.deal);
    expect(assetsIn(file({ id: 'loud', sounds: { win: { file: 'themes/loud/win.mp3' }, card: blip } }))).toEqual(['themes/loud/win.mp3']);
  });

  test.each([
    [{ file: 'https://elsewhere.test/win.mp3' }, /audio file of the theme's own/],
    [{ file: 'themes/loud/win.exe' }, /ending in mp3, ogg, wav, m4a/],
    [{ file: 'themes/loud/../win.mp3' }, /audio file of the theme's own/],
    [{ file: 'themes/loud/win.mp3', volume: 3 }, /volume must be between 0 and 1/],
    [{ file: 'themes/loud/win.mp3', wave: 'sine' }, /unknown settings: wave/],
  ])('a bad recording is refused: %j', (sound, message) => {
    expect(problemsInFile(file({ id: 'loud', sounds: { win: sound as never } })).join('\n')).toMatch(message);
  });

  test('a theme brings its typefaces with it, and a look takes those of its table and cards', () => {
    const orbit = { family: 'Orbit', file: 'themes/night/orbit.woff2', weight: '400 900' };
    const themes = buildThemes([
      base,
      file({ id: 'night', extends: 'classic', table: { 'font-display': "'Orbit', Georgia, serif" }, cards: {}, fonts: [orbit] }),
      file({ id: 'deck', extends: 'classic', cards: { 'font-card': "'Slab One', serif" }, fonts: [{ family: 'Slab One', file: 'themes/deck/slab.ttf', style: 'italic' }] }),
      // A theme that extends another keeps its typefaces, each file once.
      file({ id: 'dusk', extends: 'night', table: { accent: '#ff8800' }, fonts: [orbit, { family: 'Orbit', file: 'themes/dusk/orbit-thin.woff', weight: '200' }] }),
    ]);
    const fontsOf = (look: Record<string, string>) =>
      resolveLook(themes, { ...lookOf('classic'), ...look }, 'classic', 'https://game.test/').fonts;
    expect(fontsOf({})).toEqual([]);
    expect(fontsOf({ table: 'night' })).toEqual([
      { family: 'Orbit', url: 'https://game.test/themes/night/orbit.woff2', weight: '400 900', style: 'normal' }]);
    expect(fontsOf({ table: 'night', cards: 'deck' }).map((f) => [f.family, f.weight, f.style])).toEqual([
      ['Orbit', '400 900', 'normal'], ['Slab One', '400', 'italic']]);
    // The board and the sounds name no font, so their themes' typefaces are not fetched.
    expect(fontsOf({ board: 'night', sounds: 'night' })).toEqual([]);
    expect(themes.get('dusk')!.fonts.map((f) => f.file)).toEqual(['themes/night/orbit.woff2', 'themes/dusk/orbit-thin.woff']);
    expect(themes.get('classic')!.fonts).toEqual([]);
    expect(assetsIn(file({ id: 'night', fonts: [orbit] }))).toEqual(['themes/night/orbit.woff2']);
  });

  test.each([
    [{ family: 'Orbit', file: 'https://fonts.test/orbit.woff2' }, /font file of the theme's own/],
    [{ family: 'Orbit', file: 'themes/night/orbit.zip' }, /ending in woff2, woff, ttf, otf/],
    [{ family: "Orbit'; x", file: 'themes/night/orbit.woff2' }, /family must be a plain name/],
    [{ family: 'Orbit', file: 'themes/night/orbit.woff2', weight: 'bold' }, /weight must be a weight such as "700"/],
    [{ family: 'Orbit', file: 'themes/night/orbit.woff2', style: 'oblique' }, /style must be "normal" or "italic"/],
    [{ family: 'Orbit', file: 'themes/night/orbit.woff2', src: 'x' }, /unknown settings: src/],
  ])('a bad typeface is refused: %j', (font, message) => {
    expect(problemsInFile(file({ id: 'night', fonts: [font as never] })).join('\n')).toMatch(message);
  });

  test('fonts must be a short list', () => {
    expect(problemsInFile({ id: 'night', name: 'Night', fonts: {} })).toEqual(['night.fonts must be a list']);
    const many = Array.from({ length: 9 }, (_, i) => ({ family: 'Orbit', file: `themes/night/f${i}.woff2` }));
    expect(problemsInFile(file({ id: 'night', fonts: many }))).toEqual(['night.fonts may list at most 8 files']);
  });
});

describe('the classic sounds', () => {
  const sounds = resolveLook(THEMES, lookOf(DEFAULT_THEME), DEFAULT_THEME).sounds as Record<SoundEvent, SoundRecipe>;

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
