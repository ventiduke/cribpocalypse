// Makes the Android app's icons and opening pictures from public/icon-maskable-512.png.
//   node scripts/app-icons.mjs
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const art = join(root, 'public', 'icon-maskable-512.png');
const res = join(root, 'android', 'app', 'src', 'main', 'res');
const GROUND = '#0d3b2e'; // the picture's own green, so its edges do not show

const size = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const round = (px) => Buffer.from(`<svg width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}"/></svg>`);
for (const [name, k] of Object.entries(size)) {
  const folder = join(res, `mipmap-${name}`);
  const plain = Math.round(48 * k);
  // Android trims the wide picture to its own shape; the older icon is trimmed here.
  const close = await sharp(art).extract({ left: 76, top: 76, width: 360, height: 360 }).toBuffer();
  await sharp(close).resize(plain).png().toFile(join(folder, 'ic_launcher.png'));
  await sharp(close).resize(plain).composite([{ input: round(plain), blend: 'dest-in' }]).png().toFile(join(folder, 'ic_launcher_round.png'));
  await sharp(art).resize(Math.round(108 * k)).png().toFile(join(folder, 'ic_launcher_foreground.png'));
}
for (const folder of readdirSync(res).filter((f) => f.startsWith('drawable'))) {
  const splash = join(res, folder, 'splash.png');
  if (!existsSync(splash)) continue;
  const { width, height } = await sharp(splash).metadata();
  const side = Math.round(Math.min(width, height) * 0.6);
  const middle = await sharp(art).resize(side).toBuffer();
  const made = await sharp({ create: { width, height, channels: 3, background: GROUND } }).composite([{ input: middle }]).png().toBuffer();
  await sharp(made).toFile(splash);
}
console.log('icons and opening pictures made');
