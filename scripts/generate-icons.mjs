// Renders the app icon to every PNG size the web app and the Android project need.
// Run with `npm run icons` after changing the artwork below (and public/icon.svg).

import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BACKGROUND = '#151515';

/** The three bars, drawn in a 64×64 box and scaled around its centre. */
function bars(scale) {
  return `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">
    <rect x="14" y="16" width="36" height="8" rx="4" fill="#338ced"/>
    <rect x="14" y="28" width="26" height="8" rx="4" fill="#e76624"/>
    <rect x="14" y="40" width="18" height="8" rx="4" fill="#00a888"/>
  </g>`;
}

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`;

const ART = {
  // Rounded square with transparent corners.
  rounded: svg(`<rect width="64" height="64" rx="15" fill="${BACKGROUND}"/>${bars(1)}`),
  // Full bleed; the launcher applies its own mask, so the bars stay inside the safe zone.
  maskable: svg(`<rect width="64" height="64" fill="${BACKGROUND}"/>${bars(0.8)}`),
  round: svg(`<circle cx="32" cy="32" r="32" fill="${BACKGROUND}"/>${bars(0.78)}`),
  // Android adaptive icon foreground: only the middle 61% is guaranteed to be visible.
  foreground: svg(bars(0.66)),
};

async function render(art, size, file) {
  mkdirSync(dirname(file), { recursive: true });
  await sharp(Buffer.from(ART[art]), { density: Math.ceil((72 * size) / 64) })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(file);
}

const jobs = [
  render('rounded', 192, join(root, 'public/icons/icon-192.png')),
  render('rounded', 512, join(root, 'public/icons/icon-512.png')),
  render('maskable', 512, join(root, 'public/icons/maskable-512.png')),
];

const androidRes = join(root, 'android/app/src/main/res');
if (existsSync(androidRes)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, factor] of Object.entries(densities)) {
    const dir = join(androidRes, `mipmap-${name}`);
    jobs.push(
      render('rounded', 48 * factor, join(dir, 'ic_launcher.png')),
      render('round', 48 * factor, join(dir, 'ic_launcher_round.png')),
      render('foreground', 108 * factor, join(dir, 'ic_launcher_foreground.png')),
    );
  }
} else {
  console.log('[icons] android/ not found, skipping Android launcher icons');
}

await Promise.all(jobs);
console.log(`[icons] ${jobs.length} files written`);
