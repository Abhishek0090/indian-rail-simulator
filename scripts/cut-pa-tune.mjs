// Cuts the tune off the start of a station announcement recording into public/sounds/pa-tune.mp3, which the game
// plays before its own spoken announcements. Whole MP3 frames are copied (no re-encoding), so it needs no tools.
//
//   node scripts/cut-pa-tune.mjs [source.mp3] [seconds]
//
// Defaults: public/sounds/station-pa-2.mp3 and 2.7 s (its tune ends at about 2.5 s; the game fades the last part).
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const src = process.argv[2] ?? join("public", "sounds", "station-pa-2.mp3");
const seconds = Number(process.argv[3] ?? 2.7);
const b = readFileSync(src);

// Skip an ID3v2 tag: 10-byte header, size in four 7-bit bytes.
let p = 0;
if (b.toString("latin1", 0, 3) === "ID3") p = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);

const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const KBPS = {
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};

const frames = [];
let time = 0;
while (p + 4 <= b.length && time < seconds) {
  if (b[p] !== 0xff || (b[p + 1] & 0xe0) !== 0xe0) {
    p++;
    continue;
  }
  const version = (b[p + 1] >> 3) & 3; // 3 MPEG-1, 2 MPEG-2, 0 MPEG-2.5
  const layer = (b[p + 1] >> 1) & 3; // 1 is Layer III
  const rateIdx = (b[p + 2] >> 4) & 15;
  const srIdx = (b[p + 2] >> 2) & 3;
  if (version === 1 || layer !== 1 || rateIdx === 0 || rateIdx === 15 || srIdx === 3) {
    p++;
    continue;
  }
  const sr = RATES[version][srIdx];
  const kbps = KBPS[version === 3 ? 1 : 2][rateIdx];
  const samples = version === 3 ? 1152 : 576;
  const len = Math.floor(((samples / 8) * kbps * 1000) / sr) + ((b[p + 2] >> 1) & 1);
  const frame = b.subarray(p, p + len);
  // The Xing / Info header frame describes the whole file's length: leave it out of the cut.
  const tag = frame.toString("latin1", 0, Math.min(64, len));
  if (!tag.includes("Xing") && !tag.includes("Info")) {
    frames.push(frame);
    time += samples / sr;
  }
  p += len;
}

const out = join("public", "sounds", "pa-tune.mp3");
writeFileSync(out, Buffer.concat(frames));
console.log(`${out}: ${frames.length} frames, ${time.toFixed(2)} s, ${Buffer.concat(frames).length} bytes`);
