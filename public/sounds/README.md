# Train sounds

Put recordings in this folder under the names below (`.mp3`, `.ogg`, `.m4a` or `.wav`). Every slot is
optional: if a file is missing, the game uses its own synthesised sound for it.

`npm run dev` and `npm run build` list the files in `index.json` automatically. After adding a file, run
`npm run sounds` (or restart `npm run dev`) to update the list.

## How to prepare a file

- Mono, 44.1 kHz, MP3 at 128-192 kbps. Keep one-shots under 3 s and loops under 10 s.
- One-shots: trim the silence at the start, so the sound plays exactly when the game triggers it. End in silence.
- Loops: one steady stretch with no fade in or out, cut so the end runs straight into the start without a click.
  A loop that is "at about 60 km/h" is sped up and slowed down from that speed.
- Record close and clean: no voices, music or wind noise over the sound you want.
- Check the licence of every recording before you publish the game (CC0 or your own recordings are simplest;
  credit CC BY authors in the README).

## Slots

| File name | One-shot or loop | What to record |
| --- | --- | --- |
| `horn-wap7` | one-shot | WAP-7 / WAG-9 / WAP-5 / WAG-12B air horn, one blast (also used for trains passing you) |
| `horn-alco` | one-shot | WDM-3A (Alco) diesel horn, one blast. **Present:** a WDM-3D recorded at Pune, three blasts (see cuts.json); it also stands in for the WAP-7 and EMD horns until they have their own |
| `horn-emd` | one-shot | WDP-4D / WDG-4 (EMD) three-chime horn, one blast |
| `horn-emu` | one-shot | Mumbai local (EMU) horn, one blast |
| `horn-vb` | one-shot | Vande Bharat electronic horn, one blast |
| `loco-hum` | loop | Electric loco standing with the breaker closed: transformer hum and blowers |
| `loco-motor` | loop | Three-phase electric (WAP-7) under power at about 60 km/h: traction motors and inverters |
| `alco-idle` | loop | WDM-3A idling |
| `alco-full` | loop | WDM-3A in notch 8 (full power) |
| `emd-idle` | loop | WDP-4D idling |
| `emd-full` | loop | WDP-4D at full power, turbo whistling |
| `emu-motor` | loop | Mumbai local under power at about 60 km/h, from inside the motor coach |
| `compressor` | loop | Loco compressor thumping while it fills the reservoir |
| `roll-slow` | loop | Wheels on welded rail at about 30 km/h, heard from the cab |
| `roll-fast` | loop | Wheels on welded rail at about 100 km/h, heard from the cab |
| `joint` | one-shot | One wheel over one rail joint: a single sharp "dak" (played once per axle) |
| `points` | one-shot | One wheel over a set of points or a crossing: a metallic clatter (once per axle) |
| `flange-squeal` | loop | Wheel flanges squealing through a turnout or a tight curve |
| `brake-squeal` | loop | Brake blocks squealing as the train slows to a stand |
| `brake-apply` | one-shot | Driver's brake valve: air exhausting as the brakes go on |
| `brake-release` | one-shot | Air rushing back into the brake pipe as the brakes come off |
| `airbrake` | one-shot | The long air hiss when the train comes to a stand |
| `panto` | one-shot | Pantograph rising and touching the wire |
| `vcb` | one-shot | Vacuum circuit breaker closing: a heavy clunk |
| `pass-by` | loop | Another train passing close on the next line (a steady middle part, no fade) |
| `thunder` | one-shot | Monsoon thunder: a crack and a long rolling rumble, 4-8 s |
| `station-crowd` | loop | Platform crowd murmur with vendors (chai, samosa), no announcements |
| `station-pa` | one-shot | A platform announcement as heard on the platform (present: the arriving-train announcement by arunangshubanerjee that was in the project root) |
| `station-pa-2`, `station-pa-3` ... | one-shot | More platform announcements: each station plays one of them at random. **Present:** `station-pa-2`, a 19.5 s announcement |

**Several takes in one file:** list them in `cuts.json` as `{ "slot": [[from, to], ...] }` (seconds), and each
play uses one take at random, faded out at its end. The driver's horn holds a take: it loops the take's middle
(0.45 s after its start to 0.5 s before its end) while HORN is held. The horn recording has three blasts listed there.

`joint` and `points` are single wheel hits on purpose: the game plays one for every axle of the train, one
after another at the train's speed, so a 24-coach rake sounds like a 24-coach rake.

The slot list lives in `src/games/shared/samples.ts`.
