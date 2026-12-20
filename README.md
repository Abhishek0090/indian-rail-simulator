# Indian Rail Simulator

An Indian train simulator that runs in the browser, on laptops and phones, and works offline once installed.
By Abhishek Pal. Built with Next.js (static export), React and Three.js.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Node.js 20.9 or newer.

## What's in the game

- **Routes:** Mumbai Local (Kalyan to CSMT), Mumbai to Pune over the Bhor Ghat, Delhi to Agra, the Konkan Railway
  (Chiplun to Madgaon), the Dudhsagar Ghat (Madgaon to Londa) and the Kasara Ghat (Kalyan to Nashik Road).
  Curves follow the real track (see Real curves below). Long routes are shortened so a duty takes minutes.
- **Real services** with their numbers and halts, such as the Godan, Tulsi, Saket, Deccan Queen, Gatimaan,
  Mandovi, Konkan Kanya and Vande Bharat. Timings are not the real timetable. There are no Indian Railways logos.
- **Engines:** WAP-7, WAG-9, WAP-5, WAP-4, WAG-7, WAG-12B, WDM-3A, WDP-4D, WDG-4, the Vande Bharat set and the
  Mumbai EMU, each with its real mass, power, tractive effort, top speed and length.
- **Coaches:** LHB, ICF, double-decker and freight wagons. Ready-made trains, or build your own rake of up to 22 coaches.
- **Driving:** power and brake notches, air brakes that fill and release over seconds, 4-aspect signals,
  calling-on signals, speed boards, caution orders, level crossings with whistle boards, stopping on the marker,
  the guard's signal and a timetable.
- **Realistic mode** (Settings): start each duty with the loco shut down. Raise the pantograph, close the VCB and
  wait for the main reservoir. Wheels slip with too much power; sand helps.
- **Stations:** boarding and alighting crowds, stalls, porters, announcements in Hindi, English and Marathi.
- **Scenery** (`src/games/local/landscape.ts`): terrain with hills and valleys built from noise as the train
  moves, flat at the tracks, stations and level crossings; rolling Konkan hills over red laterite, steep forested
  ghat slopes with rock faces, near-flat plains, flat Mumbai with Parsik hill. Rivers cut real channels at every
  bridge and wander off across the valley, with rippling water. Broadleaf trees and coconut palms sway in the wind,
  forest covers the hillsides. Ballast stone with relief, polished rail heads on rusty rails, soft shadows and a
  horizon haze matched to the painted skyline.
- **Installable app (PWA):** Install from the menu (Chrome, Edge, Android) or Add to Home Screen (iPhone). The
  service worker (`public/sw.js`) caches the game, its code and the 3D models, so it plays offline.
- **Eight cameras** including a live cab desk with gauges, plus zoom and 360° look.
- **Sound:** all synthesised (Web Audio), per engine class: three-phase whine, tap-changer growl, Alco and EMD
  diesels, horns, brakes, start-up sounds and station chimes.

## Controls

| Keys | Action |
| --- | --- |
| ↑ / W | Power notch up, release brake |
| ↓ / S | Brake notch (press more for emergency) |
| ← → / C | Change camera |
| + - / wheel | Zoom |
| Enter / Space | Depart after the guard's signal |
| H | Horn |
| U, B, N | Pantograph, VCB, sand |
| Q E / mouse drag | Look around |
| P / Esc | Pause |

On phones: POWER and BRAKE buttons, swipe to change view, drag the right side to look, pinch to zoom.

## Checks and release

```bash
npm run lint
npm run typecheck
npm test           # plays the game's rules for a few simulated minutes (scripts/smoke-test.mjs)
npm run build      # static site in out/
npm run check      # all of the above
```

- **Site address:** set `NEXT_PUBLIC_SITE_URL` at build time (see `.env.example`) for share previews, the
  sitemap and robots.txt.
- **Hosting:** `out/` is a plain static site. `public/_headers` sets security and cache headers on Netlify and
  Cloudflare Pages; on other hosts copy them into the host's settings.
- **Offline cache:** bump `CACHE` in `public/sw.js` with every release so players get the new version.
- **Games portals:** `npm run portals` builds bundles for YouTube Playables, CrazyGames, Poki and
  GameDistribution (`scripts/build-playables.mjs`). Ads and saves go through `src/platform/host.ts`.

## Share with another laptop

`npm run share` writes three scripts to `indian-train-yatra-share/`. Each one holds the whole project
(code, models, `package-lock.json`) and checks every file after writing:

| Script | Use it for |
| --- | --- |
| `setup-indian-train-yatra.mjs` | New laptop: creates the `indian-train-yatra` folder |
| `update-indian-train-yatra.mjs` | Existing copy: writes changed and new files, keeps your other files |
| `sync-indian-train-yatra.mjs` | Existing copy, any older version: makes it identical (extra files go to `.sync-backup/`) |

Full steps are in `indian-train-yatra-share/HOW-TO-SETUP.md`.

## 3D models

`npm run models` (`scripts/convert-models.mjs`) turns the FBX files in `3models/` into small GLB files in
`public/models/`. It runs three.js's FBX loader and GLB exporter in a headless Edge or Chrome (`BROWSER=`
to pick one), colours materials by name, simplifies heavy parts and scales each model to its real length.
The game loads them in the background and uses its built-in models until they arrive. Check each model's
licence before publishing.

**Menu photo:** put a WAP-7 photo you may use at `public/menu-wap7.jpg` (about 1920 px wide). For a Creative
Commons photo, set its credit in `MENU_PHOTO` in `src/games/local/menu.tsx`.

## Real curves

`npm run routes` (`scripts/fetch-route-geometry.mjs`) downloads each route's running lines from the
OpenStreetMap Overpass API and writes the compass bearing every 100 m to `src/games/local/geometry.ts`.
`src/games/local/curves.ts` bends the world ahead of the train along those bearings in the vertex shader.
Track geometry © OpenStreetMap contributors, ODbL 1.0 (credited in the game's Settings).

## Code map

| Path | What it is |
| --- | --- |
| `src/app/page.tsx` | The game page |
| `src/components/game-shell.tsx` | Game loop, input, pause, results, touch controls |
| `src/components/menu-parts.tsx`, `arcade-menu.tsx` | Menu building blocks |
| `src/games/local/def.ts` | The game's description: controls, texts, HUD, scene |
| `src/games/local/engine.ts` | Rules: traction, brakes, gradients, signals, halts, timetable, sounds |
| `src/games/local/routes.ts`, `geometry.ts` | Stations, limits, grades, tunnels, scenery; real curve bearings |
| `src/games/local/trains.ts` | Engines, coaches and ready-made trains |
| `src/games/local/scene3d.ts`, `stock3d.ts`, `cab-desk.ts`, `curves.ts`, `models.ts` | 3D world, rolling stock, cab desk, curves, GLB models |
| `src/games/local/menu.tsx`, `yard.tsx`, `route-map.tsx` | Main menu, garage, route map |
| `src/games/local/hud.ts` | In-game HUD |
| `src/games/shared/` | Shared engine pieces: audio, 3D world helpers, crowd, types |
| `src/platform/` | Games-portal SDKs (ads, saves) |
| `scripts/` | Smoke test, share scripts, portal builds, icons, model conversion, route geometry, station chime |
