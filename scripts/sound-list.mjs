// Lists the recordings in public/sounds/ in public/sounds/index.json, so the game knows which to load
// (any it does not find, it synthesises). Runs before `npm run dev` and `npm run build`, and in the portal builds.
import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const AUDIO = /\.(mp3|ogg|m4a|wav)$/i;

export function listSounds(root = process.cwd()) {
  const dir = join(root, "public", "sounds");
  const files = readdirSync(dir).filter((f) => AUDIO.test(f)).sort();
  writeFileSync(join(dir, "index.json"), JSON.stringify(files, null, 2) + "\n");
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = listSounds();
  console.log(`public/sounds/index.json: ${files.length} recording${files.length === 1 ? "" : "s"} (${files.join(", ") || "none"})`);
}
