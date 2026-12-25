#!/usr/bin/env node
// Builds the app icons from a render of the game's own WAP-7 (scripts/icon-source/wap7-front.png: the engine from
// the front three-quarters, cut out on a transparent background) set on a dusk sky.
// Run: npm run icons
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let sharp;
try {
  sharp = require("sharp");
} catch {
  console.error("generate-icons needs the sharp package (installed with Next.js). Run npm install first.");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(root, "scripts/icon-source/wap7-front.png");

/** The sky: navy above, a saffron glow on the horizon, and the ground below it, seen from a little above. */
function backdrop(size) {
  const horizon = Math.round(size * 0.4);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b1220"/>
      <stop offset="0.22" stop-color="#1c2a4a"/>
      <stop offset="0.34" stop-color="#8a4f55"/>
      <stop offset="0.4" stop-color="#ffa443"/>
      <stop offset="0.4" stop-color="#5a4a3c"/>
      <stop offset="0.62" stop-color="#3a322b"/>
      <stop offset="1" stop-color="#16130f"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.62" cy="1" r="0.75">
      <stop offset="0" stop-color="#ffcf70" stop-opacity="0.9"/>
      <stop offset="0.35" stop-color="#ff9933" stop-opacity="0.45"/>
      <stop offset="1" stop-color="#ff9933" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#sky)"/>
  <rect width="${size}" height="${horizon}" fill="url(#sun)"/>
</svg>`);
}

/**
 * One icon: the engine scaled to `fill` of the width and centred, with a soft shadow along it on the ground. A
 * smaller fill keeps it inside the maskable safe zone (the middle 80%) and clear of rounded corners.
 */
async function icon(size, fill) {
  const eng = sharp(SOURCE);
  const meta = await eng.metadata();
  const w = Math.round(size * fill);
  const hgt = Math.round((meta.height * w) / meta.width);
  const engine = await eng.resize(w, hgt, { kernel: "lanczos3" }).sharpen({ sigma: size < 128 ? 0.5 : 0.8 }).toBuffer();
  const top = Math.round(size * 0.53 - hgt / 2);
  // The shadow lies along the engine, which runs from the upper left down to the lower right.
  const sx = size * 0.47, sy = top + hgt * 0.72;
  const shadow = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><ellipse cx="${sx}" cy="${sy}" rx="${w * 0.52}" ry="${size * 0.07}" transform="rotate(24 ${sx} ${sy})" fill="#000" opacity="0.5"/></svg>`);
  return sharp(backdrop(size))
    .composite([
      { input: shadow, left: 0, top: 0 },
      { input: engine, left: Math.round((size - w) / 2), top },
    ])
    .flatten({ background: "#0b1220" })
    .png({ compressionLevel: 9 });
}

const out = [
  ["public/icon-192.png", 192, 0.84],
  ["public/icon-512.png", 512, 0.84],
  // Maskable: the launcher crops to a circle or squircle, so the engine stays inside the middle 80%.
  ["public/icon-maskable-512.png", 512, 0.66],
  ["src/app/icon.png", 64, 0.96],
  ["src/app/apple-icon.png", 180, 0.82],
];
for (const [file, size, fill] of out) {
  await (await icon(size, fill)).toFile(join(root, file));
  console.log(`${file} ${size}x${size}`);
}
