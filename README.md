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
  (Chiplun to Madgaon), the Dudhsagar Ghat (Madgaon to Londa), the Kasara Ghat (Kalyan to Nashik Road), and Mumbai to
  Prayagraj: LTT to Sultanpur the way the 22129 Tulsi Express runs (Thal Ghat, Itarsi, Bhopal, Jhansi, Banda,
  Prayagraj, Pratapgarh), 1,613 km. Its station chainages are measured along the real track in OpenStreetMap
  (Prayagraj Jn at 1,513 km agrees with the 1,503-1,517 km the timetables give); river and ghat positions on it
  are approximate.
  Curves follow the real track (see Real curves below). Long routes are shortened so a duty takes minutes.
- **Real services** with their numbers and halts, such as the Godan, Tulsi, Saket, Deccan Queen, Gatimaan,
  Mandovi, Konkan Kanya and Vande Bharat. Timings are not the real timetable. There are no Indian Railways logos.
- **Engines:** WAP-7 (by default in the new white livery: red band, black lettering), WAG-9, WAP-5, WAP-4, WAG-7, WAG-12B, WDM-3A, WDP-4D, WDG-4, the Vande Bharat set and the
  Mumbai EMU, each with its real mass, power, tractive effort, top speed and length.
- **Menus** open full-screen with a back button. **Garage** (`src/games/local/depot.tsx`): tabs for Ready-made,
  Engine, Coaches and Route, with your train and the Drive button over the live 3D showroom on the right; ready-made trains as cards with a drawing of the train and its
  weight and speed, or build your own: every engine drawn side-on in its livery with power, top speed, weight,
  tractive effort and wheel arrangement, the selected engine's full figures and livery swatches, and every coach
  type drawn with its seats or berths and a counter. The 3D showroom beside the panel shows the train.
- **Mumbai local:** built from the same coach model as the express coaches, repainted off-white with the purple
  suburban band (green on the ladies' cars), three open doorways a side, yellow-capped driving cabs and
  pantographs on the motor cars.
- **Coaches:** LHB, ICF, double-decker and freight wagons. Ready-made trains, or build your own rake of up to 22 coaches.
- **Driving:** power and brake notches, air brakes that fill and release over seconds, 4-aspect signals,
  calling-on signals, speed boards, caution orders, level crossings with whistle boards, stopping on the marker,
  the guard's signal and a timetable.
- **Trains the other way** run to a timetable (`planTimetable` in engine.ts, `scheduleRun` in traffic.ts): on
  the Mumbai lines, slow and fast locals every few minutes; on long routes each real service of the route once
  (your own train's return working among them), with goods and all-stops passengers between. Each keeps its
  booked stops and dwells; a numbered train crossing you is named on screen.
- **Signalling** (`src/games/local/traffic.ts`): signals with their real roles: a Distant about a kilometre
  before each station's Home, the Home before the platform, the Starter off its end, and Automatic signals
  (with an "A" plate) between stations. Aspects come from block occupancy: red while a train is in the block,
  yellow and double yellow behind it. Some homes route you into the loop line: yellow with the junction route
  indicator lit and 30 km/h over the points. Occupied platforms hold the home at red until the calling-on light.
  Shunt signals stand at the platform ends. The HUD names the next signal.
- **Traffic:** real trains run ahead of you on your line: two locals in Mumbai stopping where you stop; on the long
  routes a freight that pulls into a loop between stations to let you overtake, or a passenger train stopping
  everywhere. They obey line speed and keep their distance, and you see them on the track.
- **Kavach** (Settings, on by default): the cab panel shows the speed allowed now and the target it is braking
  towards (a red signal or a lower limit). Over the braking curve it warns, then brakes the train itself (−60).
  After a calling-on light it holds you under 15 km/h.
- **Weather** (Settings: Auto, Clear, Rain, Fog): monsoon rain with falling streaks, a grey sky, wet ground, rain
  noise, raindrops on the windscreen and sweeping wipers in the cab; wet rails cut grip and braking. Dense fog
  closes visibility to about 150 m and the fog rule limits you to 75 km/h. Auto: rain on the coast and the ghats,
  morning fog up north.
- **Day and night:** the light follows the train's clock: dusk colours from 17:12, night after 19:30 with the
  headlight beam on the track, dawn before 06:00.
- **Realistic mode** (Settings): start each duty with the loco shut down. Raise the pantograph, close the VCB and
  wait for the main reservoir. Wheels slip with too much power; sand helps.
- **Stations:** boarding and alighting crowds, stalls, porters, announcements in Hindi, English and Marathi.
- **Scenery** (`src/games/local/landscape.ts`): terrain with hills and valleys built from noise as the train
  moves, flat at the tracks, stations and level crossings; rolling Konkan hills over red laterite, steep forested
  ghat slopes with rock faces, near-flat plains, flat Mumbai with Parsik hill. Rivers cut real channels at every
  bridge and wander off across the valley, with rippling water. Broadleaf trees and coconut palms sway in the wind,
  forest covers the hillsides. Ballast stone with relief, polished rail heads on rusty rails, soft shadows and a
  horizon haze matched to the painted skyline.
- **Graphics setting** (Settings): High by default on every device; Low or Medium only if a device stutters.
  Low turns off shadows and draws less forest at a lower resolution; High has tree shadows, finer terrain and
  the most forest.
- **Phones play in landscape** (`PhoneLandscape` in `src/components/pwa.tsx`): installed, the screen locks to
  landscape where the phone allows it (Android); in the browser the first tap goes fullscreen and locks. Held
  upright (and on iPhone, which cannot lock), a "Turn your phone sideways" screen covers the game. Tablets and
  laptops play either way round, so the manifest says `"orientation": "any"`. On short landscape screens the menu
  is compact and the HUD scales down evenly. Phones get the same full graphics as laptops.
- **Installable app (PWA):** Install from the menu (Chrome, Edge, Android) or Add to Home Screen (iPhone). The
  service worker (`public/sw.js`) caches the game, its code and the 3D models, so it plays offline. The
  Install button sits in the home screen's top bar until the app is installed (not on the portal builds).
- **Cab** (`src/games/local/cab-console.ts`): a 3D driving desk laid out after the WAP-7's: an instrument console
  with the analog speedometer (Kavach's allowed speed marked on it), two driver display units (traction; train
  and signals) and the MR, BP, BC and kV gauges, all live and sharp; push buttons with lamps (PANTO, VCB, HEAD LT,
  FLASHER, SANDER, HORN, VCD) and the emergency stop; the traction/braking controller and reverser key under the
  left hand and the A9 and SA9 brake handles by the right, all moving with your controls.
- **Points and track changes:** when a home signal routes you into the loop (route indicator, 30 km/h), the train
  runs through a set of points onto the loop line beside the main, stops at the loop platform and runs back onto
  the main through the points beyond the starter. Each vehicle follows the points in turn: the engine first, then
  every coach as it reaches them (moved to the track under it in the vertex shader of your train). Loop lines and
  turnouts are full track: stone ballast, concrete sleepers and rails. Big stations have crossovers between the two main lines at both
  ends: ballast, sleepers, rails, switch blades, frog and point machine.
- **Eight cameras**, plus zoom and 360° look. Text and boards are drawn at the screen's full sharpness: the HUD at
  its pixel density, the 3D view up to 2x, painted textures at twice their size.
- **Sound:** all synthesised (Web Audio), per engine class: three-phase whine, tap-changer growl, Alco and EMD
  diesels, horns, brakes, start-up sounds and station chimes.

## Loading

The page opens on a loading screen at once (it is in the HTML, `src/components/boot-loader.tsx`): a small
running train, sleepers and masts sweeping past. It fades when the 3D scene is ready and the train models are in
(the scene's `ready()`), after 12 s at most. If models are still loading in play, a small "Loading trains…"
sign shows at the bottom.

## Sound

Recordings go in `public/sounds/` under fixed slot names (horns, loco hum and motors, diesel idle and full,
rolling wheels, rail joint, points, squeals, air, pass-by, platform crowd, platform announcement). The full
list, with what to record and how to cut loops, is in `public/sounds/README.md`; the code is
`src/games/shared/samples.ts` and `audio.ts`. Any slot without a file plays the game's synthesised sound.
`npm run dev` / `npm run build` write `public/sounds/index.json` (`npm run sounds` does it by hand).
Recorded so far: the loco horn (`horn-alco`, a WDM-3D at Pune, three blasts listed in `cuts.json`; it also stands
in for the WAP-7 and EMD horns). The driver's horn is held: HORN, H or Space sound it from the start of a blast,
loop the blast's steady middle while held and fade it out on release (a tap gives half a second; 8 s at most) and two platform announcements (`station-pa`,
`station-pa-2`), one picked at random at each station. The EMU and Vande Bharat horns are still synthesised.

- **Wheels over joints and points** are timed per axle: the engine reports each rail joint (every 39 m) and each
  set of points (loop turnouts, crossovers at big stations) the front reaches, and every wheelset of the rake
  sounds in turn at the train's speed: loud under the cab, fading down the train. Through a turnout's curve the
  flanges squeal.
- **Heard from the cab** everything is muffled; outside it is full. Tunnels add an echo; bridges a hollow boom.
- **Other trains** rush past with their pitch rising as they come and falling as they go, and most sound their
  horn as they near you.
- **Stations:** the platform announcement recording plays from the platform speakers as you run in to big
  stations and about half the small ones, louder as you reach the platform; the crowd murmur rises alongside.
  The game's own announcements use the device's best voice (the "Natural" and Google voices first).

## Controls

| Keys | Action |
| --- | --- |
| ↑ / W | Power notch up, release brake |
| ↓ / S | Brake notch (press more for emergency) |
| ← → / C | Change camera |
| + - / wheel | Zoom (Free camera) |
| Enter / Space | Depart after the guard's signal |
| H (hold) | Horn: sounds for as long as you hold it (tap: a short blast) |
| U, B, N | Pantograph, VCB, sand |
| Q E / mouse drag | Look around (Free camera) |
| P / Esc | Pause |

**ENGINE START** (over the speedometer, U) does the whole start-up: the pantograph rises to the wire and the
VCB closes behind it (a diesel cranks and fires); it reads ENGINE STOP while running. Beside the controller:
WIPER, FLASHER (hazard flasher, amber, on the nose), HEAD (headlight, on from the start; a reminder if it is off
after dark) and SAND, over HORN and VIEW. Both groups collapse to an icon (phones start collapsed). Every train
carries a blinking red tail lamp. Dragging and zooming work in the Free camera only.

**Sky extras:** clouds drift overhead (gold at sunrise and sunset, grey by moonlight, a heavy deck in the
monsoon); the moon shows today's real phase; monsoon storms bring lightning (a bolt in the distance, the sky and
land flashing) and thunder a few seconds later. Scenery keeps off the tracks, loops, sidings, stations and roads.

The **controller** at the bottom right (every screen, finger or mouse) is drawn like the cab fitting: a steel plate
with the notches engraved beside a gated slot and a big T-handle that slides along it. Drag the handle through
P4 ... P1, the N gate and B1 ... B4; it clicks into each notch (a short buzz on phones). The **emergency brake** is
its own red mushroom above it: push to apply, push again to release. On phones: HORN and VIEW buttons (with
icons). Duties start in the chase view unless Settings > Starting camera says Cab. VIEW steps through the
cameras; all are fixed except the last, **Free camera**: drag to look round the train (the scene follows your
finger, like dragging a map) and pinch or use the wheel to zoom.

**Day / night and weather** are picked with the duty (Play > Depart) or in Settings (one saved choice): Day
starts the duty in daylight, Night after dark, Auto at the timetable hour; the clock, due times, lights and sky
follow. From dusk to dawn the platforms light up (lamp posts on the open platform, tube lamps under the canopy,
each with a glow and a pool of light), every coach's windows glow warm, the signal cabins at the platform ends
are lit, street lamps shine at the level crossings, and about a third of the flats in town have their lights on.

**The sky follows the clock** (`SKY_KEYS`, `bodyDir`, `paintSky` in scene3d.ts): a dome behind the far skyline
runs from night navy through a pink dawn, sunrise, blue day, golden hour, an orange sunset and purple dusk. The
sun rises in the east, crosses ahead of the line and sets in the west, and the light and shadows come from it
(warm when it is low); at night the moon crosses the sky with its glow, the stars come out and the light is
pale moonlight. The distant haze and the fog over the land take the sky's horizon colour; rain greys it all. **Pantographs** rise to the
contact wire and fold down with the PANTO switch (both of them, on every electric loco, EMU and Vande Bharat).
The HUD keeps to what a driver needs: next halt and punctuality, the clock and score, the caution order in force,
the speed, signal and brakes.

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
The game loads them in the background; trains stay hidden until every model has arrived or failed (at most
6 s), so a built-in stand-in never flashes up first. Painted copies share one material per colour, and each
train and station is merged into a few draws (`mergeStatic`), which keeps a long rake cheap to draw.

**Sharp on phones and tablets:** on High the 3D view is drawn at the screen's full density (a phone's 3x screen in
full) up to a pixel budget of about 3.8 million pixels. If frames run slow the shadows lighten first (no tree
shadows and a smaller shadow map, then shadows redrawn every other frame); only after that does the resolution
step down, never below 2x on phones and tablets. Settings > Graphics shows what the device did last time
("This device: 3x screen, drawn at 3x (full sharpness), 52 fps").

**Smooth running:** passing trains are kept in a pool and reused, parts left behind free only their own GPU
buffers (`releaseTree`; the shared texture caches stay), and if frames run slow for a while the 3D view draws
fewer pixels (never fewer than the screen's 1x) until it runs smoothly again. Check each model's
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
| `src/games/local/scene3d.ts`, `stock3d.ts`, `cab-console.ts`, `curves.ts`, `models.ts` | 3D world, rolling stock, the 3D driving desk, curves, GLB models |
| `src/games/local/menu.tsx`, `yard.tsx`, `route-map.tsx` | Main menu, garage, route map |
| `src/games/local/hud.ts` | In-game HUD |
| `src/games/shared/` | Shared engine pieces: audio, 3D world helpers, crowd, types |
| `src/platform/` | Games-portal SDKs (ads, saves) |
| `scripts/` | Smoke test, share scripts, portal builds, icons, model conversion, route geometry, station chime |
