// Builds one self-contained bundle per game for a games platform:
//   npm run playables   -> playables/<id>/ and playables/<id>.zip   (YouTube Playables)
//   npm run crazygames  -> crazygames/<id>/ and crazygames/<id>.zip (CrazyGames HTML5 SDK v3)
//   npm run poki        -> poki/<id>/ and poki/<id>.zip             (Poki SDK v2)
//   npm run gamedistribution -> gamedistribution/<id>/ and .zip     (GameDistribution HTML5 SDK)
//   npm run portals     -> all four
//
// GameDistribution gives every game its own id (developer.gamedistribution.com). Pass them as
// GD_GAME_ID_<ID> environment variables, e.g. GD_GAME_ID_LOCAL=abc123; without one the build writes a
// placeholder into that game's index.html (edit it there before uploading).
//
// Ads in every platform build (src/platform/host.ts): an ad break when the player presses Play (Poki,
// GameDistribution), at natural breaks the player moves on from (a Indian Rail Simulator duty, a Chaiwala day) and
// now and then at game over; a rewarded ad for an extra lifeline, only when the player asks for it.
// Each folder holds index.html, game.js and game.css. Add game ids to build only some: ... -- local dangal
//
// CrazyGames: SDK <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"> before the game; the
// platform layer (src/platform/host.ts) calls init, loading, gameplay, data and ad APIs.
//
// Playables rules this follows (developers.google.com/youtube/gaming/playables/certification):
// - SDK <script src="https://www.youtube.com/game_api/v1"> in index.html before any game code;
// - one single-page app with relative paths only and no other external requests
//   (no service worker, no web fonts, no analytics);
// - minified but not obfuscated; no eval;
// - initial bundle under 30 MiB and each file under 30 MiB.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { listSounds } from "./sound-list.mjs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const pi = args.indexOf("--platform");
const PLATFORM = pi >= 0 ? args[pi + 1] : "playables";
if (pi >= 0) args.splice(pi, 2);
const TARGETS = {
  playables: { flag: "./src/platform/playables-flag", sdk: "https://www.youtube.com/game_api/v1" },
  crazygames: { flag: "./src/platform/crazygames-flag", sdk: "https://sdk.crazygames.com/crazygames-sdk-v3.js" },
  poki: { flag: "./src/platform/poki-flag", sdk: "https://game-cdn.poki.com/scripts/v2/poki-sdk.js" },
  gamedistribution: { flag: "./src/platform/gamedistribution-flag", sdk: null },
};

/** GameDistribution: options and the loader from its wiki, before any game code; events go to host.ts. */
function gdHead(id) {
  const gameId = process.env[`GD_GAME_ID_${id.toUpperCase()}`] ?? "REPLACE_WITH_GAMEDISTRIBUTION_GAME_ID";
  if (!/^[\w-]+$/.test(gameId)) throw new Error(`GD_GAME_ID_${id.toUpperCase()} has unexpected characters`);
  if (gameId.startsWith("REPLACE")) console.warn(`  ! ${id}: no GD_GAME_ID_${id.toUpperCase()}, placeholder written into gamedistribution/${id}/index.html`);
  return `<script>
window.GD_OPTIONS = { gameId: "${gameId}", onEvent: function (event) { if (window.__gdEvent) window.__gdEvent(event.name); } };
(function (d, s, id) { var js, fjs = d.getElementsByTagName(s)[0]; if (d.getElementById(id)) return; js = d.createElement(s); js.id = id; js.src = "https://html5.api.gamedistribution.com/main.min.js"; fjs.parentNode.insertBefore(js, fjs); })(document, "script", "gamedistribution-jssdk");
</script>`;
}
const target = TARGETS[PLATFORM];
if (!target) throw new Error(`Unknown platform "${PLATFORM}": use ${Object.keys(TARGETS).join(", ")}`);
const out = join(root, PLATFORM);

const GAMES = [
  // assets: files the game fetches by relative path, copied beside index.html. The menu photo is optional.
  { id: "local", def: "localDef", file: "local", title: "Indian Rail Simulator", assets: ["public/menu-wap7.jpg?", ...(existsSync("public/textures") ? readdirSync("public/textures").filter((f) => f.endsWith(".webp")).map((f) => `public/textures/${f}`) : []), "public/loader-train-side.webp?", ...(existsSync("public/stock-hd") ? readdirSync("public/stock-hd").map((f) => `public/stock-hd/${f}`) : []), ...["wag9", "lhb", "dd", "building1", "building2", "building3", "building4", "person", "wdg4g", "alco", "gevo", "platform"].map((m) => `public/models/${m}.glb?`), "public/sounds/index.json", "public/sounds/cuts.json?", ...listSounds().map((f) => `public/sounds/${f}`)] },
];
const only = args;

const off = new Set();

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const MiB = 1024 * 1024;
for (const g of GAMES.filter((x) => !off.has(x.id) && (only.length === 0 || only.includes(x.id)))) {
  const dir = join(out, g.id);
  mkdirSync(dir, { recursive: true });
  // The flag import comes first so the platform build flag is set before the shell module runs.
  const entry = `
import "${target.flag}";
import "./src/app/globals.css";
import { createRoot } from "react-dom/client";
import { GameShell } from "./src/components/game-shell";
import { ${g.def} } from "./src/games/${g.file}/def";
createRoot(document.getElementById("root")).render(<GameShell def={${g.def}} />);
`;
  await build({
    stdin: { contents: entry, loader: "tsx", resolveDir: root, sourcefile: `${PLATFORM}-${g.id}.tsx` },
    bundle: true,
    // One file: the 3D scene's dynamic import is inlined instead of being a separate chunk.
    splitting: false,
    format: "iife",
    target: ["es2020"],
    jsx: "automatic",
    minify: true,
    legalComments: "none",
    outfile: join(dir, "game.js"),
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_GAME_MODE": JSON.stringify(process.env.NEXT_PUBLIC_GAME_MODE ?? "locked"),
    },
    alias: { "next/link": join(root, "src/platform/link-shim.tsx") },
    loader: { ".png": "dataurl", ".jpg": "dataurl" },
    logLevel: "warning",
  });
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${g.title}</title>
${target.sdk ? `<script src="${target.sdk}"></script>` : gdHead(g.id)}
<link rel="stylesheet" href="game.css">
<style>html,body,#root{margin:0;height:100%;overflow:hidden;background:#0b0618}</style>
</head>
<body>
<div id="root"></div>
<script src="game.js"></script>
</body>
</html>
`,
  );
  // A path ending in ? is optional: skipped when the file is missing.
  const assets = (g.assets ?? []).flatMap((entry) => {
    const optional = entry.endsWith("?");
    const a = optional ? entry.slice(0, -1) : entry;
    if (optional && !existsSync(join(root, a))) return [];
    // Kept in the same place relative to the game page as on the website (public/models/x.glb -> models/x.glb).
    const rel = a.startsWith("public/") ? a.slice("public/".length) : basename(a);
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    copyFileSync(join(root, a), join(dir, rel));
    return [rel];
  });
  // Sizes against the Playables limits.
  let total = 0;
  for (const f of ["index.html", "game.js", "game.css", ...assets]) {
    const p = join(dir, f);
    if (!existsSync(p)) continue;
    const size = statSync(p).size;
    total += size;
    if (size > 30 * MiB) throw new Error(`${g.id}/${f} is over the 30 MiB per-file limit`);
  }
  // Zip for upload (Windows 10+ and macOS ship bsdtar, which writes zip with -a).
  const zip = join(out, `${g.id}.zip`);
  try {
    const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
    execFileSync(tar, ["-a", "-c", "-f", zip, "-C", dir, "index.html", "game.js", "game.css", ...assets], { stdio: "ignore" });
  } catch {
    // No zip-capable tar: upload the folder's files instead.
  }
  console.log(`${g.id.padEnd(7)} ${(total / 1024).toFixed(0).padStart(6)} KiB  ->  ${PLATFORM}/${g.id}/${existsSync(zip) ? `  (zip: ${PLATFORM}/${g.id}.zip)` : ""}`);
}
