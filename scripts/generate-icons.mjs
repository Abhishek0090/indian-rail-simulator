#!/usr/bin/env node
// Draws the app icons (the front of an Indian electric locomotive on the track at dusk) and writes them as PNG.
// Run: npm run icons
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Colour at (u, v) in 0..1. `pad` shrinks the artwork towards the centre (maskable safe zone). */
function shade(u, v, pad) {
  // Dusk sky: deep blue at the top, saffron at the horizon.
  let c = mix([11, 18, 32], [255, 153, 51], Math.min(1, Math.max(0, v / 0.72)) ** 2.2);

  const x = 0.5 + (u - 0.5) / (1 - pad * 2);
  const y = 0.5 + (v - 0.5) / (1 - pad * 2);
  const horizon = 0.72;

  // Ballast and two rails running to the horizon.
  if (y > horizon) {
    const t = (y - horizon) / (1 - horizon);
    c = mix([58, 50, 46], [92, 82, 74], t);
    const half = 0.05 + t * 0.42;
    for (const side of [-1, 1]) {
      if (Math.abs(x - 0.5 - side * half * 0.62) < 0.008 + t * 0.012) c = [200, 205, 212];
    }
    if (Math.floor(t * 9) % 2 === 0 && Math.abs(x - 0.5) < half * 0.8 && (t * 9) % 1 < 0.35) c = mix(c, [150, 150, 150], 0.5);
  }

  // Locomotive front: red body, cream band, raked windscreen, roof, headlight.
  const bodyTop = 0.24, bodyBot = 0.78, halfW = 0.27;
  if (Math.abs(x - 0.5) < halfW && y > bodyTop && y < bodyBot) {
    c = [196, 30, 36];
    if (y > 0.56 && y < 0.62) c = [240, 226, 190];
    if (y > 0.64 && y < 0.66) c = [255, 196, 0];
    // Windscreen: two panes.
    if (y > 0.31 && y < 0.46 && Math.abs(x - 0.5) < halfW - 0.04 && Math.abs(x - 0.5) > 0.012) c = mix([30, 46, 70], [120, 160, 200], (0.46 - y) / 0.15 * 0.5);
    // Buffers and coupler under the band.
    if (y > 0.7 && y < 0.76 && (Math.abs(x - 0.32) < 0.035 || Math.abs(x - 0.68) < 0.035)) c = [30, 30, 34];
    if (y > 0.69 && y < 0.78 && Math.abs(x - 0.5) < 0.03) c = [44, 44, 48];
  }
  // Roof and pantograph.
  if (Math.abs(x - 0.5) < halfW - 0.03 && y > bodyTop - 0.03 && y <= bodyTop) c = [120, 124, 130];
  if (y > 0.1 && y < bodyTop - 0.03 && Math.abs(Math.abs(x - 0.5) - (bodyTop - 0.03 - y) * 0.9) < 0.008) c = [60, 64, 70];
  if (y > 0.095 && y < 0.11 && Math.abs(x - 0.5) < 0.14) c = [60, 64, 70];
  // Headlight: a warm glow above the windscreen.
  const d = Math.hypot(x - 0.5, y - 0.275);
  if (d < 0.14) c = mix(c, [255, 244, 200], Math.max(0, 1 - d / 0.14) ** 2 * 0.8);
  if (d < 0.025) c = [255, 252, 235];
  return c;
}

function draw(size, pad = 0) {
  const out = Buffer.alloc(size * size * 3);
  const ss = 3;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let acc = [0, 0, 0];
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = shade((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size, pad);
          acc = acc.map((v, i) => v + c[i]);
        }
      }
      const o = (py * size + px) * 3;
      for (let i = 0; i < 3; i++) out[o + i] = Math.round(acc[i] / (ss * ss));
    }
  }
  return png(size, out);
}

const targets = [
  ["public/icon-192.png", 192, 0],
  ["public/icon-512.png", 512, 0],
  ["public/icon-maskable-512.png", 512, 0.1],
  ["src/app/icon.png", 64, 0],
  ["src/app/apple-icon.png", 180, 0.06],
];
for (const [path, size, pad] of targets) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, draw(size, pad));
  console.log("wrote", path);
}
