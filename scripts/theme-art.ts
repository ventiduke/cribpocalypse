// Takes a folder of pictures made for a theme and gets them ready for the game.
//
//   npm run theme:art -- <theme-id> <folder>
//
// The folder holds image files named for what they are (the list is PICTURES
// below, and in the README), and may hold the theme itself as theme.json.
// An augment's picture is named augment-<its id>, such as augment-recut.
// Each picture is cut to the shape the game shows it at, shrunk to the size it
// is needed at, and written to public/themes/<theme-id>/. Card faces, suit
// shapes and the board picture are then entered in data/themes/<theme-id>.json.
// The fills (table, home, card-back, panel) are named by that file itself, as
// url(themes/<theme-id>/table.png) and so on; where it names a picture by the
// kind of file it was handed in as, that is put right. Nothing in the folder
// is changed.
//
// A recording named for the moment it is heard (sound-win.mp3, sound-card.ogg:
// the moments are SOUND_EVENTS in src/theme/slots.ts) is copied as it is and
// entered in the theme file in place of that sound's tones. A font file is
// copied as it is too; the theme file names it itself, under "fonts".
//
// The folder may also hold adjust.json, to make a picture read better at the
// size it is shown without drawing it again: by picture name, any of
//   "keep": [left, top, width, height]   the part to use, as fractions of the picture
//   "deepen": 1.5                        darkens everything but white (1 leaves it alone)
//   "saturation": 1.3                    strengthens the colours (1 leaves them alone)
//   "brightness": 1.2                    lightens the whole picture (1 leaves it alone)
//
// It may hold style.txt as well: the theme's style paragraph, kept beside the
// pictures so that a later one can be drawn to match. It is left where it is.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { contrastReport } from '../src/theme/contrast';
import { ART, FONT_FILES, SOUND_EVENTS, SOUND_FILES, SoundEvent, isSoundFile } from '../src/theme/slots';
import { ThemeFile } from '../src/theme/types';
import { assetsIn, buildThemes } from '../src/theme/validate';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Shape {
  /** The slot whose picture list this belongs in, if the script enters it in the theme file. */
  slot?: 'cards' | 'board';
  /** Cut to exactly this size, keeping the middle. */
  cut?: [number, number];
  /** How much of the picture may be cut away before it is worth mentioning. A fifth, unless given. */
  spare?: number;
  /** Or shrunk to fit inside this size, keeping its own proportions. */
  within?: [number, number];
  /** A stencil: only the shape is kept. */
  stencil?: boolean;
  quality?: number;
}

// A card is 5 wide to 7 tall, and at most 92 points wide on screen: 360 pixels covers a sharp phone.
const CARD: [number, number] = [360, 504];
// The board is drawn 489 by 119; three times that covers a wide, sharp screen.
const BOARD: [number, number] = [1467, 357];

const PICTURES: Record<string, Shape> = {
  // The table during a game and the title screen: shown filling the window, whatever its shape.
  table: { within: [1920, 1920], quality: 74 },
  home: { within: [1920, 1920], quality: 74 },
  panel: { within: [768, 768], quality: 74 },
  'card-back': { cut: CARD, quality: 84 },
  // No picture is made as long and narrow as the board: about half of one is expected to go.
  'board-art': { slot: 'board', cut: BOARD, spare: 0.6, quality: 80 },
  ...Object.fromEntries(Object.keys(ART.cards).map((name): [string, Shape] => [
    name, name.startsWith('suit-') ? { slot: 'cards', stencil: true } : { slot: 'cards', cut: CARD, quality: 84 },
  ])),
  // An augment's picture, by its id: square, at most 132 points wide on its card.
  ...Object.fromEntries(readdirSync(join(root, 'data/augments')).filter((f) => f.endsWith('.json')).map((f): [string, Shape] => [
    `augment-${basename(f, '.json')}`, { slot: 'cards', cut: [384, 384], spare: 0.35, quality: 82 },
  ])),
};

interface Adjust { keep?: [number, number, number, number]; deepen?: number; saturation?: number; brightness?: number }

const RASTER = ['.png', '.jpg', '.jpeg', '.webp', '.avif'];
const AUDIO = SOUND_FILES.map((kind) => `.${kind}`);
const FONTS = FONT_FILES.map((kind) => `.${kind}`);

/** `face-ks.PNG` is `face-KS`: the card's name is upper case, whatever the file was saved as. */
function pictureName(file: string): string {
  const stem = basename(file, extname(file)).toLowerCase();
  const card = /^(face|suit)-([a-z0-9]+)$/.exec(stem);
  return card ? `${card[1]}-${card[2].toUpperCase()}` : stem;
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A suit shape from a drawing: where the drawing is dark, the stencil is solid. A see-through drawing keeps its own outline. */
async function stencil(from: string, to: string): Promise<string> {
  const size = 256;
  const source = sharp(from);
  const { hasAlpha } = await source.metadata();
  const opaque = !hasAlpha || (await source.stats()).isOpaque;
  const grey = opaque
    ? sharp(from).flatten({ background: '#ffffff' }).greyscale().negate()
    : sharp(from).ensureAlpha().extractChannel('alpha');
  const { data, info } = await grey
    .trim({ background: '#000000', threshold: 40 })
    .resize(size, size, { fit: 'contain', background: '#000000' })
    .normalise()
    .raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) pixels[i * 4 + 3] = data[i * info.channels];
  await sharp(pixels, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 9 }).toFile(to);
  const solid = pixels.filter((_v, i) => i % 4 === 3 && _v > 128).length / (size * size);
  return solid < 0.08 || solid > 0.9 ? `only ${Math.round(solid * 100)}% of it is solid: is it a dark shape on a plain light ground?` : '';
}

async function main() {
  const [id, folder] = process.argv.slice(2);
  if (!id || !folder || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) {
    console.error('usage: npm run theme:art -- <theme-id> <folder>\n  <theme-id> is lower-case letters, digits and hyphens');
    process.exit(1);
  }
  if (!existsSync(folder) || !statSync(folder).isDirectory()) { console.error(`${folder} is not a folder`); process.exit(1); }

  const themePath = join(root, 'data/themes', `${id}.json`);
  const given = join(folder, 'theme.json');
  if (existsSync(given)) {
    const theme = JSON.parse(readFileSync(given, 'utf8')) as ThemeFile;
    if (theme.id !== id) { console.error(`theme.json says its id is "${theme.id}", not "${id}"`); process.exit(1); }
    writeFileSync(themePath, `${JSON.stringify(theme, null, 2)}\n`);
    console.log(`theme.json → data/themes/${id}.json`);
  }
  if (!existsSync(themePath)) { console.error(`there is no data/themes/${id}.json, and no theme.json in ${folder}`); process.exit(1); }
  const theme = JSON.parse(readFileSync(themePath, 'utf8')) as ThemeFile;

  const adjustPath = join(folder, 'adjust.json');
  const adjust: Record<string, Adjust> = existsSync(adjustPath) ? JSON.parse(readFileSync(adjustPath, 'utf8')) : {};

  const out = join(root, 'public/themes', id);
  mkdirSync(out, { recursive: true });
  const notes: string[] = [];
  const unused: string[] = [];
  /** What each picture was written as, by name: `table` → `table.webp`. */
  const made = new Map<string, string>();
  let entered = 0;

  for (const file of readdirSync(folder).sort()) {
    const from = join(folder, file);
    const ext = extname(file).toLowerCase();
    if (file === 'theme.json' || file === 'adjust.json' || file === 'style.txt' || statSync(from).isDirectory()) continue;
    if (AUDIO.includes(ext) || FONTS.includes(ext)) {
      // A recording or a typeface goes in as it is.
      const stem = basename(file, extname(file));
      const event = /^sound-([a-z]+)$/.exec(stem.toLowerCase())?.[1] as SoundEvent | undefined;
      const sound = AUDIO.includes(ext);
      if (!/^[A-Za-z0-9_-]+$/.test(stem) || (sound && !(event && SOUND_EVENTS.includes(event)))) { unused.push(file); continue; }
      const written = `${sound ? stem.toLowerCase() : stem}${ext}`;
      copyFileSync(from, join(out, written));
      made.set(written, written);
      const size = statSync(from).size;
      console.log(`${file} → ${written} (${kb(size)})`);
      if (sound && event) {
        const was = theme.sounds?.[event];
        const next = { file: `themes/${id}/${written}`, ...(was && isSoundFile(was) && was.volume !== undefined ? { volume: was.volume } : {}) };
        if (JSON.stringify(was) !== JSON.stringify(next)) { theme.sounds = { ...theme.sounds, [event]: next }; entered += 1; }
        if (size > 300 * 1024) notes.push(`${file}: ${kb(size)} is a lot for a sound effect. A second or two of mp3 or ogg is plenty.`);
      } else if (size > 400 * 1024) {
        notes.push(`${file}: ${kb(size)} is a lot for a font. A woff2 file with only the letters needed is usually under 60 KB.`);
      }
      continue;
    }
    const name = pictureName(file);
    const shape = PICTURES[name];
    if (!shape || !(RASTER.includes(ext) || (ext === '.svg' && shape.stencil))) { unused.push(file); continue; }

    let written: string;
    if (ext === '.svg') {
      const text = readFileSync(from, 'utf8');
      if (text.length > 20000 || /<script|<foreignObject|<image|href\s*=|url\(|<!ENTITY/i.test(text)) {
        notes.push(`${file}: left out. A suit shape must be a small plain drawing, with nothing fetched from elsewhere.`);
        continue;
      }
      written = `${name}.svg`;
      copyFileSync(from, join(out, written));
      console.log(`${file} → ${written} (${kb(text.length)})`);
    } else if (shape.stencil) {
      written = `${name}.png`;
      const doubt = await stencil(from, join(out, written));
      if (doubt) notes.push(`${file}: ${doubt}`);
      console.log(`${file} → ${written} (${kb(statSync(join(out, written)).size)})`);
    } else {
      written = `${name}.webp`;
      let { width = 0, height = 0 } = await sharp(from).metadata();
      const image = sharp(from).rotate();
      const tweak = adjust[name] ?? {};
      if (tweak.keep) {
        const [x, y, w, h] = tweak.keep;
        const part = {
          left: Math.round(x * width), top: Math.round(y * height),
          width: Math.min(width - Math.round(x * width), Math.round(w * width)),
          height: Math.min(height - Math.round(y * height), Math.round(h * height)),
        };
        image.extract(part);
        ({ width, height } = part);
      }
      if (tweak.saturation || tweak.brightness) image.modulate({ saturation: tweak.saturation ?? 1, brightness: tweak.brightness ?? 1 });
      // Steeper tones, turned about white: paper stays paper and what is drawn on it gets stronger.
      if (tweak.deepen) image.linear(tweak.deepen, 255 * (1 - tweak.deepen));
      if (shape.cut) {
        const [w, h] = shape.cut;
        image.resize(w, h, { fit: 'cover', position: 'centre' });
        // How much of the picture the cut throws away, and whether it had to be blown up.
        const kept = Math.min((width / height) / (w / h), (w / h) / (width / height));
        if (kept < 1 - (shape.spare ?? 0.2)) notes.push(`${file}: ${Math.round((1 - kept) * 100)}% of it is cut away to fit ${w}:${h}. Only the middle is kept.`);
        if (width < w * 0.8 || height < h * 0.8) notes.push(`${file}: it is ${width}×${height}, smaller than the ${w}×${h} it is shown at, so it will look soft.`);
      } else if (shape.within) {
        image.resize(shape.within[0], shape.within[1], { fit: 'inside', withoutEnlargement: true });
      }
      const info = await image.webp({ quality: shape.quality ?? 80 }).toFile(join(out, written));
      console.log(`${file} (${width}×${height}${Object.keys(tweak).length ? ', adjusted' : ''}) → ${written} (${info.width}×${info.height}, ${kb(info.size)})`);
    }

    made.set(name, written);
    if (shape.slot) {
      const slot = (theme[shape.slot] ??= {});
      slot[name] = `themes/${id}/${written}`;
      entered += 1;
    }
  }

  // A fill that names table.png is pointed at the table.webp that was made from it.
  let renamed = 0;
  for (const slot of ['table', 'cards', 'board'] as const) {
    const values = theme[slot];
    for (const [key, value] of Object.entries(values ?? {})) {
      const fixed = value.replace(new RegExp(`themes/${id}/([A-Za-z0-9_-]+)\\.[a-z0-9]+`, 'g'), (all, stem: string) => {
        const file = made.get(pictureName(stem));
        return file ? `themes/${id}/${file}` : all;
      });
      if (fixed !== value) { values![key] = fixed; renamed += 1; }
    }
  }
  if (entered || renamed) {
    writeFileSync(themePath, `${JSON.stringify(theme, null, 2)}\n`);
    console.log(`data/themes/${id}.json: ${entered} file${entered === 1 ? '' : 's'} entered, ${renamed} file name${renamed === 1 ? '' : 's'} put right`);
  }
  const named = new Set(assetsIn(theme));
  const idle = [...made].filter(([, file]) => !named.has(`themes/${id}/${file}`)).map(([, file]) => file);
  if (idle.length) notes.push(`made but not used by the theme file: ${idle.join(', ')}. A fill has to name a picture, as url(themes/${id}/<file>), and "fonts" a font file, as themes/${id}/<file>.`);
  // A typeface nothing asks for by name is never fetched.
  const tokens = [theme.table?.['font-body'], theme.table?.['font-display'], theme.cards?.['font-card']].join(' ');
  for (const font of theme.fonts ?? []) {
    if (font?.family && !tokens.includes(font.family)) notes.push(`the typeface ${font.family} is listed under fonts, but none of font-body, font-display or font-card names it.`);
  }
  if (unused.length) notes.push(`not used, because the name is not one the game knows: ${unused.join(', ')}`);

  // The same checks the tests make: every theme file sound, and every file a theme names present.
  const all = readdirSync(join(root, 'data/themes')).filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(root, 'data/themes', f), 'utf8')) as ThemeFile);
  let failed = false;
  try {
    // Whether the theme can be read: the pairs of colours the game puts together, measured.
    const built = buildThemes(all).get(theme.id);
    const { lines, problems } = built ? contrastReport(built) : { lines: [], problems: [] };
    if (problems.length) {
      failed = true;
      console.error(`\nHard to read:\n- ${problems.join('\n- ')}`);
    } else if (lines.length) {
      const tightest = [...lines].sort((a, b) => a.got / a.needs - b.got / b.needs)[0];
      console.log(`contrast: ${lines.length} pairs of colours measured, all readable. The closest call is ${tightest.pair}, ${tightest.got.toFixed(1)} to 1 where ${tightest.needs} is needed.`);
    }
  } catch (error) { failed = true; console.error(`\n${(error as Error).message}`); }
  const missing = assetsIn(theme).filter((path) => !existsSync(join(root, 'public', path)));
  if (missing.length) { failed = true; console.error(`\ndata/themes/${id}.json names files that are not there:\n- ${missing.join('\n- ')}`); }
  if (notes.length) console.log(`\nWorth a look:\n- ${notes.join('\n- ')}`);
  console.log(failed ? '\nNot ready: see above.' : `\nReady. Run "npm run dev" and choose the theme on the title screen.`);
  process.exit(failed ? 1 : 0);
}

main();
