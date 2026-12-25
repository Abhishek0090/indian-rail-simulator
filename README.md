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
  are approximate. And Chennai Central to Katpadi in Tamil Nadu (Shatabdi, Brindavan, Lalbagh and Vande Bharat;
  chainage approximate), with Tamil station boards (Tamil, Hindi, English) and announcements read in Tamil, English
  and Hindi (Edge's Pallavi and Valluvar voices read the Tamil). Routes added later go at the end of the list, so a
  route picked on the device keeps its meaning.
  Curves follow the real track (see Real curves below). Long routes are shortened so a duty takes minutes.
- **Real services** with their numbers and halts, such as the Godan, Tulsi, Saket, Deccan Queen, Gatimaan,
  Mandovi, Konkan Kanya, Rajdhani (22221/22222 on the Kasara Ghat and Delhi - Agra), Pushpak (12534), Tejas
  (22119), Shatabdi and Vande Bharat. Timings are not the real timetable. There are no Indian Railways logos.
- **Engines:** WAP-7 (by default in the new white livery: red band, black lettering), WAG-9, WAP-5, WAP-4, WAG-7, WAG-12B, WDM-3A, WDP-4D, WDG-4, the Vande Bharat set and the
  Mumbai EMU, each with its real mass, power, tractive effort, top speed and length.
- **Menus** open full-screen with a back button. **Garage** (`src/games/local/depot.tsx`): tabs for Ready-made,
  Engine, Coaches and Route, with your train and the Drive button over the live 3D showroom on the right; ready-made trains as cards with a drawing of the train and its
  weight and speed, or build your own: every engine drawn side-on in its livery with power, top speed, weight,
  tractive effort and wheel arrangement, the selected engine's full figures and livery swatches, and every coach
  type drawn with its seats or berths and a counter. The 3D showroom beside the panel shows the train.
- **Mumbai local:** built in code: off-white cars with the purple suburban band (green on the ladies' cars, gold
  on first class) and the maroon line, three open doorways a side, barred open windows, passengers seated and
  standing, yellow-fronted driving cabs with the destination board, and pantographs on the motor cars.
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
- **Sound:** synthesised (Web Audio) except the recordings in `public/sounds/` (see Sound below), per engine class: three-phase whine, tap-changer growl, Alco and EMD
  diesels, horns, brakes, start-up sounds and station chimes.

**Route map** (Play > Route): a map of India (the official boundary, from DataMeet's `india-composite.geojson`, CC-0,
simplified to about 400 points) with every line in its own colour, and the Mumbai - Goa corner, where
five lines run close together, drawn larger in a box over the Bay of Bengal. The route list beside it uses the same
colours, two columns of them beside the map so the step fits on one screen; past eight routes the list gets pages.
Tap a line or a name to pick it (`src/games/local/route-map.tsx`).

**Mumbai local:** built in code (`buildEmuSet` in `stock3d.ts`) from the suburban car's section (`EMU_SECTION`:
the underframe edge, the maroon line, the band under the windows, the window band, the shoulder, the roof), swept
along each 20 m car and painted in its vertices, the way the Vande Bharat is. Three open doorways a side with their
frames, step and grab pole; barred open windows; the passengers seated and standing (in the aisle and the
doorways) under a ceiling; roof ventilators; a pantograph on each motor car; bogies and underframe boxes. The
driving cars at both ends ease into a flat cab front like today's Mumbai locals: two big windscreens in a black
glazing surround running up to the LED destination board ("CSMT F"), the cab behind (crewed at the front), the
single headlight in its pod on the roof edge, white and red marker lamps at the corners, the yellow lower front
crossed by the car's band and the maroon line, grab rails and footsteps, the anti-climber and the centre coupler
(no side buffers). The bodies are drawn from both sides (`EMU_PAINT`), so looking up through an open doorway shows
the inside of the walls and roof. The inside is open from side to side at each doorway (`coachInside`'s gaps: no
walls, seats or people there), so looking in at one door you see out of the door opposite; the floor, the step and
the walls are in the coach's own light, out of the body's shadow. A solid floor runs the whole length, wall to
wall (the end doorways stand over the bogies: without it the wheels showed black through the floor). Its picture in the menus (`public/stock-hd/loco-emu-local.webp`) is rendered from it. The
Garage's route cards use the same colours as the route map.

**Coaches:** besides general, sleeper, AC 3-tier, pantry, chair car, double-decker and power cars there are AC
2-tier (A) and AC First Class (H), and a Rajdhani livery (deep red with red doors and the gold line), used by the
ready-made Rajdhani (WAP-5, First Class, four 2-tier, pantry, ten 3-tier). The Garage keeps coach counts
in two stored numbers: one holds eight coach types exactly.

**Resume a duty:** while you drive, the duty is saved every 4 s (position, clock, next halt, score, the trains
ahead). If you leave part-way, Home shows **Resume duty** (next halt and the time) for as long as the route, train,
service and time of day are the ones picked; it puts you back where you were: on the line, stopped and ready to go, or at the platform with the stop
carrying on (the time it had left, doors open, the guard's bell as it was). A completed duty clears it.

**Cabs and crew in every engine:** the engines built in code (WAP-5, WAP-4, WAG-7, WAG-12B, WDM-3A, WDP-4D, WDG-4)
have see-through tinted windscreens with a cab room behind (`cabRoom` in `stock3d.ts`: walls, desk, seats, and the
crew seated in the leading cab; on the WAG-12B only the leading section's). The EMD diesels have their own cab eye
and headlight positions, with the diesel cab set moved to their cab at the front. The Vande Bharat's wraparound windscreen
has tinted glass and the cab room behind, crewed in the leading driving car only. **Cabs and crew:** the WAG-9 body (WAP-7 and WAG-9) has its cabs fitted inside,
so the windscreens no longer show straight through: walls, floor and ceiling, the control desk with its lamps, two
seats, and in the leading cab the loco pilot (left) and assistant sitting at the controls (`cabInterior` in
`stock3d.ts`; the seated figures are built from simple parts, as the person model only stands). The station master
stands beside the engine's cab at the front of the platform, by the STOP board, in white with a black cap and a
green flag.

**Diesel models:** the WDM-3A is the ALCO model (`public/models/alco.glb`) in orange with a black stripe, short
hood first, its four wheelsets turning; the WDP-4D is the GE Evolution model (`public/models/gevo.glb`) in its
livery, its cab at the front. Both carry the crew in the leading cab, the class plate, and their own smoke stack
position. The WDG-4 is the WDG-4G model (`public/models/wdg4g.glb`, made from a detailed
Blender export by `node scripts/convert-wdg4g.mjs "path/to/WDG 4G.glb"`: the parts not seen from outside left out,
the heavy ones simplified with meshoptimizer, 256,000 triangles down to about 56,000, every part coloured by name).
In the game its body is painted in each class's livery with the band along the sides and the class plate, scaled
to the class length, the cab glass see-through with the crew seated in the leading cab. The WDM-3A has one livery
on it: orange with a black stripe. An exhaust stack on the roof behind the cab is where the smoke comes out, and the
headlight lenses are lit.

**Electric model and coaches:** the WAP-5 is the WAP-7 body shortened to its length. ICF coaches are the LHB model
in the ICF blue. Engine and coach pictures carry `?v=PIC_VERSION` (`src/games/local/art.tsx`): bump it when they are
re-rendered, so browsers fetch the new ones.

**Night lamps:** the headlight glow sprites are sized to the lamps (0.85 m, 0.6 m for the lower ones). The
electric model's own red tail lamps are unlit, so the leading cab shows white only; the train's tail lamp is on its
last vehicle.

**Wheels turn:** the twelve wheelsets of the diesel model, and the six-axle bogies of the engines built in code
(each wheelset its own part with a counterweight on the wheel face), turn with the distance run. Coach wheels stay
merged (a hundred more parts on a long train).

**Diesels:** every diesel duty opens with the engine being started (the starter grinding, then it catches; in
realistic mode with ENGINE START), and the stack puffs exhaust: thin and pale at idle, thick and dark under power, a
burst as the engine catches, left behind as the train runs.

**Passengers in the coaches:** the coach windows are see-through tinted glass with the inside lit (by day too) and
passengers seated by the windows, fuller in general class, quieter in AC; on the Mumbai local they stand in the
aisle as well. The seats and people of a coach are merged into one mesh out of the shadows. The LHB model's own
dark interior (its berths, 1.8-2.6 m up) is taken out when a coach is built: on one side it filled the windows
black.

**Vande Bharat:** built in code from a carbody section (`VB_SECTION` in `stock3d.ts`: the skirt, the flat side,
the curved shoulder and the roof), swept along each car and painted strip by strip in its vertices: white with blue
lines or orange with black lines, a black window band with the windows cut in (tinted glass, passengers seated
inside), plug doors at the ends, the roof's air-conditioning fairings, sealed gangways. The nose is lofted through
28 sections from a rounded tip to the full section (its top, width and underside following smooth curves): the
livery colour sweeps down over the lower nose, a black surround wraps the windscreen over its top, LED headlights
sit on the tip. Every car of every set shares one material, so the 16 cars merge into a few draws (`mergeStatic`
keeps a mesh's own vertex colours).

**WAG-12B:** built in code from its own section (`W12_SECTION` in `stock3d.ts`: the dark frame, the low line, the
body colour, the cream band, the upper side, the chamfered roof edge), swept and painted in its vertices like the
Vande Bharat: two 17.5 m sections back to back with the bellows between. Each has a raked cab front lofted over a
short nose (the livery lines sweep down to it), the windscreen in a black frame with the cab behind (crewed in the
leading section), the yellow front panel (cream on the red livery) with a lamp pair low on the nose and one high on
the cab, red markers, buffers, coupler and cowcatcher; the cab side window and door with handrails; three louvred
cooling grilles a side; the class and number plate; the pantograph (raised on the leading section), roof hatches,
insulators and the busbar; two Bo-Bo bogies whose wheels turn, and the transformer tank between them. Its cab eye
and lamps are its own (`EYE.wag12`); the cab set moves to it.

**WAP-4, WAG-7, power car and BCN wagon:** built in code the same way, each from its own section swept along it
and painted in its vertices (`sectionRing`/`sectionClass` in `stock3d.ts`). The WAP-4 and WAG-7 (`buildBoxCab`): the
box body rounded into a flat cab face at each end, with the cream band and line carried across it, two windscreens
and the centre pillar, sun visor and wipers, the twin headlight pod on the roof edge, white and red markers, the
number, handrails and footsteps, the cab behind (crewed at the front); cab side windows, four louvred grilles a side,
the class plate, two pantographs with the circuit breaker, insulators and busbar, Co-Co bogies whose wheels turn,
the transformer tank, buffer beams and cattle guards. Their own cab eye and lamps (`EYE.boxcab`). The power car
(`buildPowerCar`, any coach livery): the guard and luggage compartment with its double sliding door and solid
tinted windows, three big louvred grilles over the generator room, the vestibule door, exhaust stacks and radiator
fans on the roof, the fuel tank underneath. The BCN wagon (`buildWagon`): the box body with its curved roof,
vertical ribs, two sliding doors a side on their rails with lock bars, ribbed ends, the hand brake wheel, the
lettering, the centre sill, centre buffer couplers and freight bogies.

**Platform shelters:** beyond each end of a platform's canopy stands a shelter from the station model
(`public/models/platform.glb`): an umbrella canopy on columns, benches, hanging boards, lamps and clocks.

**Diesel smoke:** dense and dark, a puff every 0.06-0.16 s from the stack, dark grey at idle and black under power,
spreading to about 3.5 m: a plume from the stack, not a cloud over the train.

**Diesel sound:** with no recordings of the engine, it is made in the game: soft tones at the cylinders' firing rate
and half of it, and the exhaust beat (low-passed noise pulsed at the firing rate), slow and deep on the ALCO, quicker
on the EMD/GE diesels, opening up with the power. The square and sawtooth waves it used before sounded torn. A
limiter before the speakers keeps everything together (engine, wheels, horn, announcements) from ever clipping.

**Achievements** (menu > Achievements; `achievements.ts`): 15 badges, saved on the device, each unlocking once with
a message and a chime in the cab: First Duty, Bullseye (a stop within 2 m), Precision Driver (25 perfect stops),
Right on Time (10 on-time arrivals), Clean Sheet, Night Owl, Monsoon Master, Through the Fog, Ghat Climber, Explorer
(every route), Loco Collector (6 engines), 160 Club, Keep Calm (a breakdown survived), Horn Hero (50 crossings) and
Mumbai Local. The duty report lists the ones earned on that duty.

**Passengers and fares** (passenger trains): each passenger pays by the kilometre at their coach's fare (general
₹0.3, sleeper 0.6, chair car 1.3, AC 3-tier 1.6, 2-tier 2.4, first 4; the local ₹0.2, Vande Bharat 1.8), averaged
over the rake's seats. The HUD chips show who is on board and the load against the seats (orange when people are
standing), the fares taken this shift, and the ride comfort once it drops under 90%. The emergency brake on the move
costs comfort (3% a second, half again with people standing); smooth running brings it back slowly. Passengers
complain at 70% and again at 40%. The duty report adds the fares and the comfort; both are kept in a saved duty.

**Missions** (menu > Missions; `missions.ts`): three a day, picked from the date (the same for everyone that day)
out of 13: fares on one duty, ride comfort, perfect stops, on time everywhere, a clean sheet, grade A, after dark,
in the rain, the day's route, a goods train, the Mumbai local, a diesel, the Vande Bharat. A finished duty that meets
one pays its coins (50 to 80) once, and the report lists it. What is done is kept with the date, so each day starts fresh.

**Keyboard remapping** (Settings > Keyboard; `src/lib/keymap.ts`, `keys.ts`): 17 cab keys (W, S, horn, camera, engine,
the brakes, sand, lights, wipers, reverser, map, photo, look, pause), each a button: click it and press the new key.
A key another action has swaps with it; the arrows, Enter, Space, Esc, A / D / V (camera) and zoom stay fixed. One
capture listener ahead of the game turns a real press of the player's key into the game's key (a synthetic event,
as the gamepad sends) and swallows the game's key once moved, so no game code knows about it. Synthetic events (the
gamepad's) pass through untouched. Reset keys puts them all back. The Controls list (Settings) and the cab buttons'
tooltips show the player's keys (`shownKey`, `shownCode`).

**Harsh handling**: the controller swung five notches or more within about a second on the move (full power straight
to full brake) costs ride comfort, 3% for each notch past four, with a message; notch by notch never counts.

**Coupling up at the start** (Settings > Couple up at the start, on by default; loco-hauled trains, not the Mumbai
local or Vande Bharat, and not during the lessons): the duty starts with the engine 110-170 m ahead of its coaches at
the platform. Reverser back (X), power gently, and buffer up: under 5 km/h is +100, up to 8 km/h a hard coupling
(−100, comfort −15), faster a rough one (−300, comfort −40). Then the brake test: full brake (B4) until the pressure
holds, release, reverser forward, and the guard's countdown carries on. While backing on the engine runs alone (its
own mass) with the doors open, the HUD shows the gap (GAP chip and the centre card), and boarding waits. `buildRake`
now merges the engine and the coaches as two groups (the same models, merged apart), so the scene slides the coaches
back by the gap; their wheels stay still. A duty saved while coupling resumes coupled at the platform.

**Engine change** (Settings > Engine change on the way, on by default): on about half the loco-hauled duties, one of
the big stations between the ends is where the engine changes (a chip shows which: ENGINE CHANGE AT ...). After the
stop the old engine is uncoupled for the shed (5 s), and you are in the relief engine 115-150 m ahead. The old engine
then leaves by itself (`oldLoco` in engine.ts, drawn by `updateShed` in scene3d.ts): a toot, it pulls away from the
head of the coaches (0.8 m/s² up to 43 km/h), over facing points 5 m ahead onto the shed line on the left (a 60 m
turnout, the line running on 900 m; the land level and the scenery kept off it), past your new engine and away out
of sight. You are held (WAIT: OLD ENGINE TO THE SHED) until it is off your line, about 15 s; then you back on and
do the brake test as at the start. No engine change at a halt you are routed into the loop for. The relief is the same kind, so it suits the line (WAP-7 ↔ WAP-5, WAP-4 → WAP-7,
WAG-9 ↔ WAG-12, WAG-7 → WAG-9, WDM-3A ↔ WDP-4D, WDG-4 → WDM-3A), in another of its liveries where it has one, drawn
with the same models as in the garage. Later halts are due 150 s later to allow for it. A saved duty keeps the
engine that took over.

**Photo mode** (PHOTO or K): every control, panel and the HUD hidden (the shell's `photo-mode` class keeps
only the canvases), the free camera on to frame the shot (drag to look, pinch or wheel to zoom). K again, the faint
✕ at the top right, or Esc (which then pauses, with its screen showing) brings it all back.

**Route map** (MAP or M, on by default): a panel under the next-halt card with the line's real shape, north up,
walked from the OpenStreetMap bearings (`geometry.ts`; a straight line on the Chennai route, which has none), the
part already run in teal, the stations (halts yellow, the next halt ringed and named) and the train.

**Vibration** (Settings, on by default; phones that have it, Android browsers: iPhones ignore it): a tick on each
notch of the lever, a short buzz with every warning (wheel slip, Kavach, overspeed, a breakdown) and a strong pattern
on a crash (`buzz` in `src/lib/stored.ts`).

**Driving lessons** (Settings; automatic by default: on for a player with no duty done yet): the duty becomes a
guided drive, one step at a time, each instruction shown until it is done: wait for the guard, release the brakes
(controller to N), power up, limits and signals, the horn at the W/L boards, braking for the halt. At the halt they
end ("LESSONS COMPLETE") and turn themselves off; Settings turns them on again.

**Time and weather on the way:** Settings > Fast time of day runs the sky's day 20 times as fast (an hour every
3 minutes, `skyClock`), so evening turns to night on one run; the timetable, due times and lateness keep real
seconds, and the clocks on the HUD and the cab display show timetable time. With the weather on Auto, about half
the duties see it change once, 2.5 to 10 minutes in: rain coming on (fog instead on a northern line early in the
morning), rain stopping, or fog lifting, each with its message; grip, braking and the fog rule follow at once.

**Gamepad:** any controller the browser sees (Xbox, PlayStation and most others, standard mapping) drives the game
(`src/lib/gamepad.ts`, started by the shell for every game): its buttons and sticks press the keys the game already
knows. A starts and departs (Enter), B sounds the horn while held, the right and left triggers (or the d-pad
up/down, or the left stick) step power and brake, repeating while held, the bumpers change camera, Y the view, X the
reverser, the d-pad left/right the dynamic and loco brakes, the right stick looks around, Back the headlight, Start
pauses, the stick clicks sand and engine start.

**Breakdowns** (Settings, on by default; never in free roam): most duties (6 in 10) have one failure, struck a
quarter to two thirds of the way along. The overhead power is lost: the VCB trips, the train coasts, ENGINE START
is refused ("NO LINE VOLTAGE") until the line is back 10-18 s later, then it closes the VCB again (electrics and
multiple units). The diesel is shut down by its low lube oil protection: ENGINE START cranks it again. A hot axle:
the hot box detector flags a coach, 60 km/h for the rest of the run. A signal fails at red: Kavach brings the train
to it, and the calling-on lights after you stand there; pass at 15 km/h. A coach's brakes bind: a steady drag until
the train stands 6 s and the guard releases them.

**Free roam** (Settings): drive as you like. Every signal shows clear, a halt counts if you stop there (the
passengers board as usual) and is passed without a word against you if you don't, and no points or rating are ever
lost: a penalty taken is put back the next frame, and its figure is left out of the message. Kavach and the
overspeed brake still look after the train. A "FREE ROAM" note shows at the first stop.

**Brakes:** three, as in a real cab. The train brake (A9) is the controller lever's brake side (B1-B4, and the
emergency button), as before. The loco brake (SA9, LOCO BRAKE or J) steps off, half, full: about 1 m/s² on the
engine's own wheels, shared over the whole train (strong on a light engine, little on a long rake), it holds the
train at a stand, fills the brake cylinder gauge to 3.5, turns the SA9 handle in the cab, and warns if you power
against it; the multiple units (EMU, Vande Bharat) have none. The dynamic brake (DYN BRAKE or G) steps off, 1, 2, 3:
the traction motors as generators, their braking effort limited like their pull (by power at speed), fading below
10 km/h; regenerative on the three-phase electrics and the multiple units, rheostatic on the diesels and the older
electrics; it needs the engine running, cuts out when power is applied, and loads the motors (or runs the diesel
up) in the sound. A WAP-7 with seven coaches coasting slows 0.02 m/s²; on DYN 3, 0.46 m/s²; on the full loco brake,
0.32 m/s². A switch's button shows its level ("DYN BRK 2", "LOCO BRK ½"): the shell asks the game's `dashLabel`.

**Reverser:** REVERSE (X) in the cab panel puts the train in reverse, only at a stand with the power off ("STOP
FIRST", "POWER OFF FIRST" otherwise). In reverse the train backs at shunting speed, 15 km/h at most, no further than
400 m behind the furthest point it reached; signals, crossings and points only count going forward. Stopped more
than 3 m past a halt's mark, the halt waits 5 s before it counts, time to throw the reverser and back up to the mark;
backed up, it counts once the train has stood 1.5 s, and the reverser goes back to forward.

**Curves:** long station pieces (platform canopies, the train shed at CSMT, the loop rails and their bed) are built
in sections a few metres long, so they bend with the track; as single long boxes they cut straight across a curve.

## Engine and coach pictures

The Garage and the ready-made train cards show pictures rendered from the game's own 3D models
(`public/stock-hd/`, a straight side view 1,440 px wide with a transparent background, 15-55 KB each, sharp on the
Garage's big card at 2x): every engine in each of its
liveries (`loco-<id>-<livery>.webp`) and every coach in each coach livery (`coach-<id>-<livery>.webp`, the wagon
`coach-bcn.webp`). All show the same 6.1 m of height, so engines and coaches line up at one scale. The "Your train" strip
(yard.tsx RakeStrip) shows the coupled train in the same pictures. The Mumbai local's picture is its driving car (`loco-emu-local.webp`). After changing a model or livery, render them again (the game in `#showroom` mode,
only the train visible, side on, in a 2560 x 1440 window at 2x so the vehicle covers about 2,400 real pixels; each
shot taken on black and on white, the transparency worked out from the difference so dark liveries keep their
colour and edges stay clean), and bump `PIC_VERSION` in `src/games/local/art.tsx`.

## Loading

The page opens on a loading screen at once (it is in the HTML, `src/components/boot-loader.tsx`): a small
running train (the game's WAP-7 and coaches rendered side on, `public/loader-train-side.webp`) over rails
sweeping past. It fades when the 3D scene is ready and the train models are in
(the scene's `ready()`), after 12 s at most. If models are still loading in play, a small "Loading trains…"
sign shows at the bottom.

## Draw calls

Most of a frame's time is three.js work per object drawn, so the scene keeps the count down:

- Coach code plates and destination boards share one material per picture (`plateMat`), so a coach's plates merge
  into one draw and a train's boards into one.
- The coaches' insides (walls, seats and passengers) merge once for the whole train (`mergeInteriors`), not per coach.
- `mergeStatic(root, true)` also bakes the colour of any untextured, opaque material that never changes while running
  (not a window, not `userData.live`) into the vertices: the cab interiors seen through the windscreen and the
  stations (platform model included) merge into a few draws. `lampHeadMat` is marked live: it changes at dusk.
- Anything wholly inside the fog along the view direction is not drawn that frame (stations, passing trains and
  signals kilometres off; `fogBounds` in scene3d.ts). Small groups with lamps that shine through the fog (signals) stay.

Mumbai-Pune cab view: about 704 draws a frame before, 616 after; Delhi-Agra 429 to 354.

## Photo textures

`public/textures/` holds photographed surfaces from ambientCG (CC0, see its CREDITS.md), as WebP (about 1 MB in all):
ballast (1.2 m of stones a repeat, scrolling with the train), a greyscale ground detail with its relief (multiplied
over each area's own colours, so the Konkan stays red and the ghats green), platform concrete and the canopy's
corrugated roof (both sized in metres, one shared material for every station). `photo-tex.ts` loads them in the
background (`whenPhoto`); until one arrives, or if it cannot be had, the drawn texture stays. The service worker
caches them at install; the platform bundles carry them.

The ground photo repeats every 7 m, and from high up its tiles lined up into a grid and rings round the camera.
The land's shader (`unTile` in landscape.ts) reads it, and its relief, twice: at its own size and 2.7 times larger
turned 37 degrees, blended in patches by slow noise, so no repeat lines up; past about 60 m the fine detail fades to
its average and the relief flattens, leaving the land's own colours to carry the distance.

The platform canopy covers the middle of the platform only: up to 220 m at a big station, 90 m at a wayside halt
(over the whole 600 m platform it read as one long grey slab).

## Light and sky

The light follows the sun's height every frame (`lightBySun` in scene3d.ts), not a day and an evening preset:
full sun from about 20 degrees up, dimmer and orange as it sinks, the blue hour after sunset, and moonlight by the
moon's real phase at night. The sun's shadows go down to about 13 degrees, so they are long at sunrise and sunset.
The fill light takes the sky's colours, and the exposure opens a little in the dark. Rain and fog scale it.

Reflections and the light in the shade come from the sky itself (`skyLight`): the sky dome's shader, with the
area's ground colour below the horizon, is blurred into the scene's environment map (PMREM, 128 px). It is redrawn
when the sky's clock moves about 5 minutes, or the weather or the area changes; not every frame. The sky shader
adds a little noise so its gradient does not band on 8-bit screens.

The far skyline (hills or a city) has a day and an evening painting with the same outlines; its material holds both
and blends them by the sun's height (`skyEve`), from about 5:30 pm to dusk at about 6:20, and back at dawn. The
evening switch (platform lamps, lit windows, the headlight's default) follows the sun too: on when it is below
about 6 degrees, from about 5:50 pm to 6:30 am, not at a fixed 5 pm.

## Graphics levels

Settings > Graphics: Auto (the default), Low, Medium, High, Ultra (`QUALITY` in scene3d.ts). Auto picks High, or
Medium on a weak device, and never Ultra. Ultra is High with a 4096 px shadow map and post-processing: the scene is
drawn into a 4x multisampled HDR picture, then bloom (faint by day, stronger at night and in tunnels), the tone
mapping (OutputPass) and a grade (a soft vignette, 8% more colour). It is built only when Ultra is first used. If
frames run slow, the post-processing is the first thing turned off, and the last to come back. Screen-space ambient
occlusion (GTAOPass from depth) was tried: in this open scenery it was faint and noisy for 4-5 ms, so it is not used.
On a phone the Graphics row stacks, the five buttons in one line under its text.

## Inside the coach, names and numbers

The Inside view (after Window seat; `inside` in engine.ts) stands you in a passenger coach, 4 m in from its front
end (past the LHB model's vestibule partition), looking down the aisle at the passengers; drag to look round, and
the Engine-Last coach slider picks the coach (`seatedCoaches`: every coach with seats, general, sleeper and all the
AC classes, the Vande Bharat's cars, a local's middle cars). It is skipped on a freight. For that coach a room is
built round you (`insideRoom` in stock3d.ts): light walls with a row of windows each side, the ceiling and its light
strips, upper berths in the sleeper (red) and AC sleeper (blue) coaches, luggage racks in the rest, and the coach's
code and class on the far end wall; the see-through-the-window shells of the coaches are hidden meanwhile. The
Mumbai local keeps its own inside.

Coach codes (H1 first AC, A1 second AC, B1 third AC, S1 sleeper, C1 chair car, GN general, PC pantry, EOG power
car) are used in the Inside view and the passenger counts; there are no code plates on the coach sides (taken off at
your request), and no class plates on the engines. The power car carries the train's name along its side, in Hindi
and English (for example 12123 Deccan Queen). The engine from the WAG-9 model has a number painted on its sides
(32008 in the model, whatever the class): it is painted over with the engine's own (`renumber` in stock3d.ts: WAP-7
30285, WAG-9 31123, WAP-5 30012...), found in the model's lettering and covered in the body colour. The garage pictures of the WAP-7, WAG-9 and WAP-5
(public/stock-hd, rendered from the same model) were rendered again with the numbers painted (`PIC_VERSION` 15), their
colour matched to the other pictures.

## Career

Menu > Career (`career.ts`): a driver's way up through five grades, Assistant Loco Pilot (Mumbai locals and an
all-stops passenger), Loco Pilot (Goods) (freight on the plains, the Konkan and the Bhor Ghat), Loco Pilot
(Passenger) (the Godan and Goa Expresses, a night mail), Loco Pilot (Mail/Express) (Deccan Queen, Tulsi Express, the
monsoon Konkan) and Senior Loco Pilot (Rajdhani, Gatimaan, Vande Bharat); then Chief Loco Inspector. Each grade has
three named duties; a duty passes when it ends with grade B or better, and passing all three promotes you (+200
coins) and opens the next grade. A career duty sets the route, the train and the rake like a famous run, and its own
weather or hour where it has one (over Settings, for that duty only). The logbook counts every duty driven: duties,
kilometres, perfect stops and incidents (lifelines used). Saved on the device (`yatra-career`). Start career afresh, at the foot of
the Career panel, asks once more in the panel and then clears every grade passed and the logbook (coins, XP and
badges stay).

## Direction

Play > Depart > Direction (`directionPref`): up (the route as listed, the default) or down (back the other way, for
example Agra Cantt → H. Nizamuddin). Quick play, the home card and the duty card follow it: a named train shows its
return number (12279 for the 12280 Taj Express), the duty card the stretch you drive, and down duties leave at the
evening hour of the timetable (or the Day / Night pick). Famous runs and career duties always start up. After a duty
the next one still runs back the other way.

The menus say less: each setting has a few words under it, the route list has no paragraph under it, and the home
card shows only the train, its ends and its make-up. Routes cards give the line, the name, stations, km and tunnels and a Drive
button (no paragraph); the Garage drops its captions (the service note, the freight note, the route name beside the
ends); a locked career duty shows its name only.

## Performance pass

Measured with a frame profiler in the test pages (`window.__prof` on #showroom: each part of the frame, draw calls,
triangles, and what changed on a frame over 40 ms), then fixed where the time went:

- The land was rebuilt every 40 m in 40-48 ms (a hitch every second or two at speed). Its rows lie on world-fixed
  grids, so each row's heights and colours and the raw row settings are now kept between rebuilds; only the new rows
  are worked out (about 15 ms, and the triangles' index is made once per grid size).
- Passing trains are merged hard when first built (`mergeTrain`: the cab end and rooms too, plain colours into one
  mesh per finish): a 12-car local went from about 400 draw calls to about 50. Your own local's front car is merged
  inside its group (about 200 calls to 60).
- New stations and passing trains compile their shaders off stage (`stage`: `compileAsync` in the background) before
  they join the world; compiled on first sight they stalled a frame for 100 ms or more.

On the test machine (High graphics, chase view, at speed): Mumbai 1,200-1,500 draw calls and 48-51 fps with frames
of 100-400 ms to about 530 calls and 59 fps; Delhi-Agra and the Bhor Ghat 59-60 fps. A passing train type seen for
the first time in a session can still cost one frame (its geometry going to the graphics card and its shadow shaders).

Then, simpler distant copies and leaner stations:

- Simpler copies of the train models (models.ts, made once in the browser with meshoptimizer as each model loads; the
  files are untouched): passing trains come in two versions (`lodTrain`), the far one shown when all of the train is
  more than 300 m from the camera. Far copies are simplified again after merging (`simplifyFar`: welded, to about a
  tenth, within 25 cm) and cast no shadow: a three-coach block went from 62,000 triangles to about 5,000.
- Your own train is merged in blocks of three coaches (buildRake), each with its far copy, so the blocks out of view
  are left out and the far ones drawn simple; before, the whole 18-coach train (about 420,000 triangles) was one mesh.
- Stations: materials that look alike merge as one (`lookAlike`, in the flattening merge only), and the small parts
  left with materials of their own (boards, markers, signs) and the crowd are in a group shown only within 600 m.

Delhi-Agra on High went from about 1.12 million triangles to 0.8 million; on Ultra from 52 to 59 fps, Mumbai on
Ultra 53 to 55.

Signals return to danger behind your train, as on the railway (`shownAspect` in engine.ts): red as soon as the
engine passes, while any of the train is in the section beyond; yellow once it has cleared the next signal, then
double yellow, then green. Only what the signal shows changes: whether a signal was passed at danger is judged as it
stood ahead of you (`aspect`).

The power car (EOG, the one coach built in code: buildPowerCar) matches the LHB model coaches beside it: a cream panel
along the bottom (red, blue and Rajdhani liveries), the generator grilles in light steel louvres in raised frames
(they read as dark windows), and the train's name painted along the side in Hindi and English (`col.letters`) instead of
a white board.

Coach wheels that turn: the LHB and double-decker models lose their own wheelsets (models.ts `makeBare`: the round
pieces standing on the rail across the track, found by splitting each part into its connected pieces) and get the
ALCO model's wheelset on each axle instead (`coachWheelset`), sized to the coach's own wheels (0.92 m on the LHB) and
the track, one instanced mesh a block of three coaches (`coachWheels` in stock3d.ts), turned axle by axle with the
distance run (they stand while the coaches wait for the engine). Far copies keep the model's own wheels.

Big stations on two-track lines have more platforms (`extraPlatforms`): two island platforms beyond the other main
line with their own tracks (platforms 3 to 6), canopies on pillars, yellow edges, lamps, platform numbers, benches, a
crowd on each, and at most of them a train of ICF coaches standing at the outer one; the footbridge spans them all
with stairs down to each, the station building stands behind platform 1, and two more buildings stand beyond. On
four-track lines (the fast lines are there) the stations stay as they were.

Town buildings stand only on dry land: the whole footprint and 10 m round it (towers stood in the Ganga).

The horn held is one continuous note again (the steady middles of the recording joined with crossfades), as it was
before, now with the middles taken well inside each blast and longer crossfades (0.35 s), so no dip is heard at the
joins.

## Sharpness

Settings > Sharpness (`sharpPref`: Off, Low the default, High; Medium graphics and up): a contrast-adaptive sharpen
(`SHARPEN_SHADER` in scene3d.ts, after AMD's FidelityFX CAS) as the very last step. Each pixel is pushed away from its
four neighbours, less where the contrast is already high, so rails, sleepers, ballast, lettering, windows and leaves
come out crisp without halos or grain in the sky. On Ultra it follows the grading; on Medium and High a light chain
draws the scene into the same multisampled HDR picture, tone maps it and sharpens (no bloom or grading). When frames
run slow it is the first thing turned off, as Ultra's post-processing is, and it comes back last. The photo
textures (ground, ballast, platforms, canopy roofs: `photo-tex.ts`) use 16x anisotropic filtering (capped at what the
device supports), so the track and the ground stay sharp far ahead instead of blurring where they slope away.

## Windows inside the local

The Mumbai local's room (`coachInside` in stock3d.ts, with the car's window openings) has its side walls cut at every
window of the body (`EMU_WIN_LO` to `EMU_WIN_HI`), with a sill, head and jambs out to the skin. From the Inside view
you see out through the open, barred windows as well as the doorways.

## Ghost race

Settings > Ghost race (on by default; `bestrun.ts`): the best run of each duty (the route, the direction, the service
and the engine) is kept on the device with the train's position every two seconds (`yatra-best|<duty>`). Drive that
duty again and a see-through, shimmering copy of your engine (the whole set for an EMU or a Vande Bharat) replays the
best run on your line, thinner when it is just ahead of the cab. The HUD shows `GHOST n m AHEAD` or `BEHIND`.
At the end of the duty a higher score than the ghost's becomes the new ghost (`GHOST BEATEN`), otherwise the report
compares the two runs' score and time. A resumed duty is never saved as a best (only part of it was driven).

## Festivals

Settings > Festival (`festival.ts`): Auto (by today's date), Off, or one festival to see now. The stations dress
for it (`festivalDecor` in scene3d.ts): strings of coloured bulbs along every canopy edge (lit at night, with the
bloom on Ultra), and

- Diwali (three days before to two after; dates to 2028): lanterns under the canopy, clay diyas along the back of the
  platform, rangoli on the floor, and fireworks after dark, thick over a station ahead and now and then over the line.
- Holi (the day and the day before): pennant bunting, colour powder on the platforms and puffs of colour thrown up
  over the crowd by day.
- Christmas (20 December to 1 January): star lanterns, a tree on the platform, and New Year's fireworks on 31 December
  and 1 January (always, when Christmas is picked in Settings).
- 15 August and 26 January (three days around each): tricolour bunting and the national flag on a pole.

## Side collisions at crossovers

A situation (Settings > Situations, not on the Mumbai local): at a big station the home signal is held at danger
while a light engine (a WDG-4) crosses over in front of you, from your line to the other main line by the
crossover past the signal (`crossMove` in engine.ts, drawn by `updateCrossing` in scene3d.ts). The station master
radios as you come within 3 km. It stands foul of your line until you stand at the home signal; then it runs
across at 11 km/h and, once its rear is clear of your line, the signal clears ("Light engine is clear"). Pass the
signal at danger (only possible with Kavach off) and you hit it side-on: above 8 km/h a collision (the same
dust, debris, jolt and shake; the incident `crossing`), slower a buffer touch (−200).

Station loops always show their track: the loop, siding and shed tracks move their pieces about each frame, and
the fog check had kept the bounds where a loop was first seen (2 km ahead), so a loop near the start of a duty
could be left undrawn under the train. They are left out of that check, there are four loop sets (nearest
first), and the land beside each loop is level. Routed into a loop, a big station is drawn with only the loop's own platform
(`inLoop` in buildStation): the other one stood over the main line's track once the station shifted across. The
loop's turnouts lie wholly clear of the platform (`loopSpan` in engine.ts: the points 15 m past the home signal and 15 m
past the platform's far end), so the train runs straight all along the platform and never swings across its edge.

The crossovers lie beyond the loop turnouts (`XOVER_OFF` in engine.ts: their middles 225 m past each platform end,
the loop points ending at 165 m), so a crossover's diagonal never cuts across a loop's curve or shares its stretch
of main line. The home signal stands 50 m short of the outer crossover's points (`HOME_OFF`, 320 m from the
platform end), so it still protects the crossing light engine. The extra platform lines at big stations are stub
lines with a buffer stop at each end.

The rear view (from the last coach) keeps what you have passed: the land, buildings, villages, trees, masts,
boards and stations reach back the train's length and 800 m more (`backReach`), not the few hundred metres behind the
engine as in the other views. The overhead wires (2-3 cm thick, thinner than a pixel from the chase or drone
camera) also get a hairline each, always a pixel wide.

## Collisions and stop markings

With Kavach on, passing a red signal is an incident at once (as before). With Kavach off (Settings), nothing stops the
train but the driver: passing red costs 500 and control radios you to stop, and the block ahead may hold a train. Run
into the back of a train on your line (`checkCollision` in engine.ts) above 8 km/h and it is a collision: the camera
shakes, your train jolts, the train ahead is shoved a little and rocks, a cloud of dust and smoke billows up and
debris flies (`updateCollision` in scene3d.ts); after about 3 s the incident screen (a lifeline puts you back with
the line ahead cleared). Slower, you only buffer up against it (−200).

Every platform has the driver's stop markings beside the STOP board: the distance painted on the platform edge at 50,
25, 10 and 5 m (black on yellow), a white STOP bar at the mark, and the stop lamp on a post: off far out, amber from
60 m, green within 2.5 m of the mark (and while you stand there), red past it.

## Living stations

Platforms are busy all the time (`Walker` and `walkerAt` in scene3d.ts, drawn with the crowd's instanced `People`):
porters in red with trunks on their heads, a vendor with a fruit basket, the chaiwala with his kettle (walking 11 s of
every 15, then standing turned to the train), and passengers walking up and down, each pacing a stretch of the
platform. Within about 700 m of the camera they move every frame; further off the platform stands still. In the
last 7 s before your train leaves a late passenger sprints along the platform for a door, and stray dogs sleep by
the back wall. After running into cattle or people the train makes an emergency stop (the brakes as for the alarm
chain) and the guard inspects it for about 18 s before you go on (`stepInspection` in engine.ts).

## Menus kept short

The menus show what matters: no long subtitles under the page titles, the engine as its name, its power, top speed
and weight (no tractive effort, length or wheel arrangement), the engine cards as power and top speed, the coach
page without its explanations. On phones (on their side or upright) the headings, tabs and map are smaller, and the
long descriptions (settings, routes, notes) are left out; the Garage's engine picture is kept short.

## Cab switches on screen

The switches are always out (no more folding them away), each a picture with its name under it (`DashSwitch.icon`,
drawn by `DashIconSvg` in game-shell.tsx): ENGINE START/STOP, DYN BRAKE and LOCO BRAKE in a row over the HUD's
console, bottom left; SAND, HEAD, FLASHER, WIPER, PHOTO and MAP in a 3 x 2 grid beside the controller, over HORN and
VIEW. The reverser is a key on the controller's left at the top (`group: "lever"`, passed into `Lever` as its
child): F above, R below, the knob at the one selected, green forward and amber in reverse (X still works).

## Situations and the control radio

Settings > Situations and control radio (on by default). The cab radio (`radio` in engine.ts, a panel over the stop
marker bar with a crackle and a beep) carries messages from CONTROL, the GUARD and the STATION MASTER. Planned per
duty (`planSituations`), never in the title-screen demo:

- **Overtaken in a loop** (about half the loco-hauled duties): about 2.5 km before an intermediate halt control tells
  you to take the loop there; the Rajdhani Express is close behind. At the halt your starter is held at danger, and
  the Rajdhani (`overtaker`, drawn on the main line beside you) comes up from a kilometre back at 110 km/h and runs
  past with its horn; once its tail is past the starter, the starter clears and the station master gives you right
  away. Later halts are due 150 s later.
- **Platform change** (about a third): about 2 km before a halt's home signal you are switched to platform 3, the
  loop line (not when the points are already near, nor at the engine-change halt).
- **Alarm chain pulled** (about 40%, not on a freight): between stations the brakes come on through the train
  (about 0.55 m/s² more, the power cut); standing, the guard walks to the coach and resets it in about 22 s.
- **Running late**: leaving a halt more than 2 minutes late on the forecast, control asks you to make up time; reach
  the next halt on time (within 20 s) for +150.

## Events on the way

Settings > Events on the way (on by default): one or two a duty (`events` in engine.ts, drawn by `updateEvents` in
scene3d.ts), well clear of stations, tunnels, bridges, level crossings, track work and the goods siding, and never in
the lessons or the title-screen demo. A red chip shows what is ahead and how far once you are warned.

- **Cattle on the line** (or, on the Mumbai suburban section, **people crossing the tracks**): warned 650 m ahead.
  The horn within 550 m sends them off the line (+40 if it was in good time, over 150 m out); stopped short of them,
  they wander off after about 8 s. Running into them above 5 km/h costs 250 and comfort.
- **A fallen tree, or boulders** in the ghats and the Konkan: a trackman with a red flag 1 km before it, 30 km/h from
  him until the train is past it. Stop short (within 220 m) and a gang in orange clears it in about 18 s (+100); the
  flag turns green. Reaching it at walking pace costs 100 and the gang clears it; above 12 km/h it is an incident
  (a lifeline puts you back with the line cleared).

The quick fixes with it: the point machine is heard (a whirr and a clunk) when points move within about 350 m of the
camera; after dark the passengers are lit by the coach lights; dusk is less red (less of the sky's colour in the fill
and the sky light); on Ultra the lamps' pools of light on the platforms are fainter (in HDR they added up larger and
orange).

## Points and the goods siding

Every set of points has switch blades that move (`pointsSet` and `throwPoints` in scene3d.ts): lying for the
straight road, thrown about 12 cm across for the diverging one, at the point machine's pace (about 2.5 s). Points
on your route are set from 300 m before the train reaches them until its rear has cleared them: the loop
lines' facing and trailing points and the goods siding's. Crossovers at big stations lie for the straight road.

A freight duty ends in a goods siding before the last station (`siding` in engine.ts) where there is room: the
nearest stretch, up to 1.5 km back from 250 m short of the last platform, clear of every station on the way
(stopping or not), tunnels and bridges, and long enough for the whole train clear of the points (its length, the
150 m turnout and 80 m). Its own home signal (HOME GOODS) shows yellow with the route indicator; 30 km/h over the
points, 15 km/h in the siding. The berth is judged by the gap to the buffer stop: the target is 4 m short
(`BERTH`), and within 2 m of it scores +300; the stop counts only within 16 m of the mark, so a stop well short is
a pause to creep up. Touching the buffers gently costs 100; above about 5 km/h it is a crash. The yard: the siding
off facing points on the left, a buffer stop with its red lamp and a STOP board, and a second road off its own
points with a rake of covered wagons stabled on it; the land is level there and the scenery kept off. Other
duties, and a freight with no room for a siding, end at the platform.

Where the roomy rule finds nothing, two closer ones are tried: 120 m short of the platform, 80 m from stations,
tunnels and bridges, up to 6 km back; then 60 m, 60 m and only 30 m spare beyond the train. A freight also runs
through (does not halt at) any station under 2.5 km before the last (Shivajinagar before Pune, Pratapgarh before
Sultanpur). Going up, every freight route now has its siding: Agra, Konkan, Dudhsagar, Nashik, Prayagraj and
Chennai, the long freight too. Going down, every freight has one too: a through station at the end (Madgaon Jn, Kalyan, Chiplun, in
`YARD_PAST`) has its yard just past it, as Pune does; Chennai Central, a terminus with stations close all the way in,
has its yard beside a small station the freight runs through, on the side away from that station's platform (the left;
the other main line is on the right). A goods train never runs into a passenger terminal (CSMT, LTT:
`PASSENGER_TERMINI`): bound for one, its duty ends at Kalyan's goods yard instead (Pune → Kalyan over the ghat,
Sultanpur → Kalyan), and going up it starts there (Kalyan → Pune, Kalyan → Sultanpur): `freightStations` in routes.ts,
used by the duty and by the menu's train card, which also names a freight a goods train whatever service is picked. In the game too a freight has no
passenger train number (`identity` in engine.ts: "Goods train", मालगाड़ी); the cab display reads GOODS TRAIN.

The Bhor Ghat has five stations in its last 4.3 km before Pune, so its goods yard lies just past Pune instead
(`YARD_PAST` in engine.ts): the freight runs through the Pune platform on the main line (Pune is drawn as a
through station then, with no buffer stops across the line, `yardPast`), and 250 m past the platform end the HOME
GOODS signal and the points take it into the yard, to berth at the buffers as anywhere else.

A freight's duty report names it a goods train with its wagons (`Goods train, WAG-9 + 40 wagons`, not the route's
passenger service) and gives the load hauled in tonnes in place of passengers carried.

## Long parts bend in pieces

The curves are a vertex shader (curves.ts): it moves each vertex sideways by the bend at its distance. A part
with vertices only at its two ends stays a straight chord across a curve. Every long part is built in lengths of
a few metres (track, platforms, canopies, wires, loops), and so are the crossovers at big stations (bed and rails
every 3 m): built in one 90 m piece, their rails cut straight across the curve and their sleepers, which did
follow it, were left off over the grass.

On the Mumbai local the door steps and the door frames stop a few centimetres inside the body's skin: flush with
it (the maroon strip under each doorway), the two surfaces fought over the same pixels and flickered in stripes.

On a phone on its side the message banner is the width of its words (up to 380 px, smaller type) and the
boarding card sits close under it, so together they cover less of the line ahead.

## Embankments, cuttings and grass

The land beside the line rises and falls with the country (`bankL`/`bankR` per row in landscape.ts): across the
plains the line runs on an earth bank 1-3.5 m high; in the Konkan it goes from banks to cuttings through the
laterite; in the ghats it is cut into the hill on the left (up to 5 m) and built out over the valley on the right.
The side slope starts 5 m outside the outer rails (clear of the masts at 3.3 m) and runs about 1 in 1.7; bank
slopes are coloured as earth, cuttings as rock. It is level with the land at stations (their loops and points),
level crossings and tunnel mouths. `Land.wet` says where a river is (the lower land beside a bank is not a river).
The old rock "cuttings" beside the ghat and Konkan lines are now boulders half sunk in the slopes.

Grass grows in tufts (eight two-piece blades, swaying in the wind) on a world-fixed grid out to about 60 m and 260 m
ahead, thickest near the line and in the Konkan and the ghats, dry and straw-coloured on the plains, sparse in town,
with weeds between two-track lines and none on platforms, station yards, roads or rivers. How much grows follows
the graphics level (`grass` in QUALITY: Low 0.2 to Ultra 1); about 2,000-4,000 tufts at High, one draw call, no
shadows cast. The chase, side and drone cameras come in when the ground is between them and the train (ten height
samples along the line of sight), and no outside camera sinks into the land.

## Scenery by area

Station surroundings follow the line's area (`themes` in routes.ts): suburban stations keep their blocks of town
buildings (3models/buildings), town stations have fewer, and in the plains, ghats and Konkan only a big station
has a couple (a wayside halt none). The tall lineside towers (45-115 m) are for the big cities only.

## Sound

**Heard from the camera** (every train: electrics, the diesels in any livery, the local, Vande Bharat): your train's
own sounds (engine, wheels, horn, air) run through one stage, `trainOut` in audio.ts, before the speakers. Each frame
the scene measures the camera's distance to the engine and to the nearest part of the train, the engine's side on
screen and how fast it closes (`g.listen`). Full volume within about 22 m (the cab, the chase view), then quieter
and duller with distance (the drone view about a quarter); the coaches' wheels keep up to half while they roll by.
From the trackside camera the train comes in rising, sweeps across from one side, and the recorded loops drop in
pitch as it goes away (Doppler). Other trains' horns are not part of it.

**Recorded sounds** (Settings, on by default; `recordedSoundsPref`): off, the game never asks for `sounds/*.mp3` and
plays its built-in sounds, for a network whose filter blocks audio files. With it on, each file is asked for once:
the service worker no longer fetches the recordings at install (it keeps each as the game loads it), and an
announcement that could not be had is not asked for again at the next station.

Recordings go in `public/sounds/` under fixed slot names (horns, loco hum and motors, diesel idle and full,
rolling wheels, rail joint, points, squeals, air, pass-by, platform crowd, platform announcement). The full
list, with what to record and how to cut loops, is in `public/sounds/README.md`; the code is
`src/games/shared/samples.ts` and `audio.ts`. Any slot without a file plays the game's synthesised sound.
`npm run dev` / `npm run build` write `public/sounds/index.json` (`npm run sounds` does it by hand).
Recorded so far: the loco horn (`horn-alco`, a WDM-3D at Pune, three blasts listed in `cuts.json`; it also stands
in for the WAP-7 and EMD horns), and two platform announcements (`station-pa`, `station-pa-2`), one picked at
random at each station. The EMU and Vande Bharat horns are still synthesised.

The driver's horn is held: HORN, H or Space sound it from the start of a blast, then hold the note with long
overlapping pieces of the steady middles of all three blasts, each faded into the next (equal-power fades), so a
long press is one even blast with no pulsing. Let go and it ends on the recording's own dying-away tail. A tap
gives about a second; 8 s at most.

The tune before the game's spoken announcements is cut from the start of `station-pa-2` into
`public/sounds/pa-tune.mp3` by `node scripts/cut-pa-tune.mjs` (whole MP3 frames, no re-encoding; its tune ends
at about 2.5 s). The voice follows 2.9 s after the tune starts (`PA_TUNE_S` in `samples.ts`).

- **Wheels over joints and points** are timed per axle: the engine reports each rail joint (every 39 m) and each
  set of points (loop turnouts, crossovers at big stations) the front reaches, and every wheelset of the rake
  sounds in turn at the train's speed: loud under the cab, fading down the train. Through a turnout's curve the
  flanges squeal.
- **Heard from the cab** everything is muffled; outside it is full. Tunnels add an echo; bridges a hollow boom.
- **Other trains** rush past with their pitch rising as they come and falling as they go, and most sound their
  horn as they near you.
- **Stations:** the platform announcement recording plays from the platform speakers as you run in to big
  stations and about half the small ones, louder as you reach the platform; the crowd murmur rises alongside.
  **Station announcements** (Settings): **Off** (the default) is silent; **Tune only** plays just the station tune
  at each stop, as the train starts and as it runs in; **Full** adds the recorded platform announcements and the
  voice.
  The game's own announcements open with the station tune, then are read by the device's best voice (the
  "Natural" and Google voices first). Settings > Announcer picks a woman's or a man's voice (Edge on Windows:
  Swara, Neerja, Heera, Aarohi or Madhur, Prabhat, Ravi, Manohar), with a button to hear it; with no voice of
  that kind for a language, the nearest one reads it (`src/lib/speech.ts`).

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
carries a blinking red tail lamp. Dragging turns the camera in every view (changing the view sets it straight again); zoom and the slider along the train are the Free camera's.

**Sky extras:** clouds drift overhead (gold at sunrise and sunset, grey by moonlight, a heavy deck in the
monsoon); the moon shows today's real phase; monsoon storms bring lightning (a bolt in the distance, the sky and
land flashing) and thunder a few seconds later. Scenery keeps off the tracks, loops, sidings, stations and roads.

The **controller** at the bottom right (every screen, finger or mouse) is drawn like the cab fitting: a steel plate
with the notches engraved beside a gated slot and a big T-handle that slides along it. Drag the handle through
P4 ... P1, the N gate and B1 ... B4; it clicks into each notch (a short buzz on phones). The **emergency brake** is
its own red mushroom above it: push to apply, push again to release. On phones: HORN and VIEW buttons (with
icons). Duties start in the chase view unless Settings > Starting camera says Cab. VIEW steps through the
cameras; drag turns any of them, and the last, **Free camera**, goes round the train: drag to look round the train (the scene follows your
finger, like dragging a map) and pinch or use the wheel to zoom. Its slider (Engine ... Last coach) carries it
along the train, so you can look at any coach from the engine to the last; zoom right out to see the whole train. Buildings
between it and the train fade to see-through, each on its own (town blocks through a see-through copy with an
opacity per block; station buildings by their own materials), so
the whole train stays in view. It never goes into the ground: with an embankment or hill in the way it comes in to
just this side and eases back out once the way is clear; it stops short of a tree rather than inside one, and a
tunnel's hill is hidden while it is in it.

At a station loop's points the turnout has no sleepers of its own where it still runs over the main line (they
would sit on top of the main line's): the main line's sleepers carry both, as on real points.

**Time of day while driving:** the sun / moon button under the pause button (top right) lists Daybreak 06:00,
Morning 09:00, Afternoon 13:00, Evening 17:30, Night 20:30 and Late night 01:00; picking one moves the clock there
at once and the sky, sun, lamps and windows follow. The timetable runs on the time since departure, so due times
move with the clock and lateness is unchanged. **The sky follows the train's clock** all through a duty: a soft warm morning, a white midday, a warming afternoon,
the golden evening from 5 pm (platform lamps on), sunset about 6, dusk, and night from about 7:45 pm; the sun rises
about 6:05 and sets about 6:10 pm, so the shadows move with it. **Day / night and weather** are picked with the duty (Play > Depart) or in Settings (one saved choice): Day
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

## Coin shop and rewarded ads

Four premium engines cost coins: WDP-4D 400, WAG-12 500, WAP-5 700 and Vande Bharat 900. Every other engine is free.

- Starting a duty with a locked engine opens a prompt: **Buy** with coins, **Watch an ad** to drive it for one duty, or **Pick another** (opens the Garage).
- The Garage shows a lock and price on locked engines and ready-made trains, and a Buy button in the engine detail.
- Career duties run whatever engine they call for, locked or not.
- After a duty that earned coins, a **Watch an ad: double your coins** button appears once.
- Ad buttons only show on hosts that serve rewarded ads (CrazyGames, Poki, GameDistribution, YouTube Playables). For a local test, open `/#showroom&fakeads`: every ad then succeeds after 0.4 s.

The shop is switched at build time with `NEXT_PUBLIC_GAME_MODE` (see `.env.example`):

| Value | Effect |
| --- | --- |
| `locked` (default) | The coin shop and ad offers as above. |
| `unlocked` | Every engine free to drive, no coin offers. |

On Vercel, set it under Project settings, Environment Variables, then redeploy. For the platform zips: `NEXT_PUBLIC_GAME_MODE=unlocked node scripts/build-playables.mjs --platform poki`.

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
to pick one), colours materials by name, simplifies heavy parts (meshoptimizer) and scales each model to its real
length. Per model: `budget` (about that many triangles in all), `wheels` (meshes kept apart as turning wheelsets),
`byMesh` (a mesh under a material of its own, to paint it apart), `keepInside` (only the parts inside a box), `flip`
(turn it end for end), `partFloor` (the fewest triangles a part keeps under a budget) and `removeMaterials`. The
ALCO uses them to come down to about 50,000 triangles (from 1.48 million). `--inspect 3models/x/y.fbx` lists a
model's meshes, materials and sizes; `--preview id` renders a converted model to PNGs in
`node_modules/.cache/model-tools/`. The source FBX files are not in the share scripts: copy them into `3models/`
(`station-platform/railway.fbx`, `wdm3a-alco/ALCO_RS3.fbx`, `wdp4-gevo/Gevo.fbx`, and the others listed in the
script) before converting again.

**Shrunk models:** every model without textures is stored at about half its size
(`scripts/model-tools/quantize.mjs`): positions as 16-bit integers in each part's own box (kept on the part as
`extras.q`), normals as 8-bit, indices as 16-bit where they fit (KHR_mesh_quantization). The game turns them back
into ordinary floats as each model loads (`dequantize` in `src/games/local/models.ts`), so nothing else changes;
the detail lost is under a millimetre on a locomotive. Both converters shrink what they write, and
`npm run models:shrink` (`scripts/quantize-models.mjs`) shrinks the files in `public/models/` in place, leaving ones
already shrunk. All the models together went from 13 MB to 8.2 MB (the WAG-9/WAP-7 2.8 to 1.7 MB, the WDG-4G 2.1 to
1.2 MB, the double-decker 1.7 to 1.0 MB, the Gevo 1.3 to 0.7 MB); the person model is textured and stays as it is.

The game loads them in the background; trains stay hidden until every model has arrived or failed (at most
6 s), so a built-in stand-in never flashes up first. Painted copies share one material per colour, and each
train and station is merged into a few draws (`mergeStatic`), which keeps a long rake cheap to draw. Plain colours
(`mat()`) of the same finish merge into one mesh with the colour per vertex, so a station of fifty colours is a
handful of draws; the parts of a station that never move have their matrices worked out once.

**Sharp on phones and tablets:** on High the 3D view is drawn at the screen's full density (a phone's 3x screen in
full) up to a pixel budget of about 3.8 million pixels. If frames run slow the shadows lighten first (no tree
shadows and a smaller shadow map, then shadows redrawn every other frame); only after that does the resolution
step down, to 2x on phones and tablets. Every level has a pixel budget, so a phone stays sharp on any of them: High
3.8 million pixels (a 3x phone screen in full), Medium 2.4 million (2x on a phone), Low 1.3 million (1.5x); on a
big monitor the budget leaves each level's own ratio. On Auto, a device still under about 25 fps goes to the lightest level: no shadows at all,
stations only within a kilometre ahead, and the resolution allowed down to 1.25x on phones; everything comes back
in reverse as frames recover. **Graphics: Auto** (the default) is High, except Medium on a genuinely weak device
(2 cores or 2 GB of memory); a level picked in Settings is kept and never goes to the lightest level. Settings > Graphics shows what the device did last time
("This device: 3x screen, drawn at 3x (full sharpness), 52 fps").

**FPS meter:** while you drive, the frames per second show at the top right (green 50 and up, yellow 30-49, red
below), counted afresh when a duty starts; Settings > FPS meter hides it.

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
| `scripts/icon-source/` | The app icon's source: the game's WAP-7 rendered from the front three-quarters, cut out (`npm run icons` sets it on a dusk sky at every size) |
