// Draws the home-screen icons from public/favicon.svg. Run by hand after changing the favicon:
//   node scripts/icons.mjs
// A phone wants PNG files: Android two sizes and one it may crop to any shape
// ("maskable", so the drawing is kept well inside the edges), iOS one with no see-through corners.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const svg = readFileSync(join(pub, 'favicon.svg'));
// The favicon's own background, to fill the square behind it.
const ground = /<rect[^>]*fill="(#[0-9a-fA-F]{6})"/.exec(svg.toString())[1];

const plain = (size) => sharp(svg, { density: 72 * (size / 64) * 2 }).resize(size, size).png();
/** The drawing at `scale` of a square filled edge to edge with its background colour. */
async function padded(size, scale) {
  const inner = Math.round(size * scale);
  const drawing = await sharp(svg, { density: 72 * (inner / 64) * 2 }).resize(inner, inner).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: ground } })
    .composite([{ input: drawing, gravity: 'centre' }]).flatten({ background: ground }).png();
}

await plain(192).toFile(join(pub, 'icon-192.png'));
await plain(512).toFile(join(pub, 'icon-512.png'));
await (await padded(512, 0.72)).toFile(join(pub, 'icon-maskable-512.png'));
await (await padded(180, 0.9)).toFile(join(pub, 'apple-touch-icon.png'));
console.log('icons: wrote icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png');
