import { recordedSoundsPref } from "@/lib/stored";

/**
 * Recorded sounds for the train: files in public/sounds/, listed in public/sounds/index.json by
 * scripts/sound-list.mjs (run by `npm run dev`, `npm run build` and the portal builds). Each slot below is
 * optional: until its file is there, the game plays its own synthesised sound instead.
 *
 * Paths are relative to the game page, so they also work beside index.html in the games-platform bundles.
 *
 * A recording with several takes in one file (a horn sounded three times) can list them in public/sounds/cuts.json
 * ({ "horn-alco": [[from, to], ...] } in seconds): each play then uses one take at random.
 */

export type SlotId = keyof typeof SLOTS;

/** How long the announcement tune (pa-tune) plays before it fades: the game's voice follows it. */
export const PA_TUNE_S = 2.55;

/**
 * The slots: file name (any of .mp3, .ogg, .m4a, .wav), what to record, and whether it loops.
 * `ref` is the speed in km/h a running loop was recorded at: it is sped up or slowed down from there.
 */
export const SLOTS = {
  // Horns: one blast each, about a second, starting at once and ending in silence.
  "horn-wap7": { loop: false, what: "WAP-7 / WAG-9 / WAP-5 / WAG-12B air horn, one blast" },
  "horn-alco": { loop: false, what: "WDM-3A (Alco) diesel horn, one blast" },
  "horn-emd": { loop: false, what: "WDP-4D / WDG-4 (EMD) three-chime horn, one blast" },
  "horn-emu": { loop: false, what: "Mumbai local (EMU) horn, one blast" },
  "horn-vb": { loop: false, what: "Vande Bharat electronic horn, one blast" },
  // Locomotive: seamless loops of 4-10 s.
  "loco-hum": { loop: true, what: "Electric loco standing with the breaker closed: transformer hum and blowers" },
  "loco-motor": { loop: true, ref: 60, what: "Three-phase electric (WAP-7) under power at about 60 km/h: traction motors and inverters" },
  "alco-idle": { loop: true, what: "WDM-3A idling" },
  "alco-full": { loop: true, what: "WDM-3A in notch 8 (full power)" },
  "emd-idle": { loop: true, what: "WDP-4D idling" },
  "emd-full": { loop: true, what: "WDP-4D at full power, turbo whistling" },
  "emu-motor": { loop: true, ref: 60, what: "Mumbai local under power at about 60 km/h, from inside the motor coach" },
  compressor: { loop: true, what: "Loco compressor thumping while it fills the reservoir" },
  // Wheels and track.
  "roll-slow": { loop: true, ref: 30, what: "Wheels on welded rail at about 30 km/h, heard from the cab" },
  "roll-fast": { loop: true, ref: 100, what: "Wheels on welded rail at about 100 km/h, heard from the cab" },
  joint: { loop: false, what: "One wheel over one rail joint: a single sharp 'dak' (it is played once per axle)" },
  points: { loop: false, what: "One wheel over a set of points or a crossing: a metallic clatter (once per axle)" },
  "flange-squeal": { loop: true, what: "Wheel flanges squealing through a turnout or a tight curve" },
  "brake-squeal": { loop: true, what: "Brake blocks squealing as the train slows to a stand" },
  "brake-apply": { loop: false, what: "Driver's brake valve: air exhausting as the brakes go on" },
  "brake-release": { loop: false, what: "Air rushing back into the brake pipe as the brakes come off" },
  airbrake: { loop: false, what: "The long air hiss when the train comes to a stand" },
  panto: { loop: false, what: "Pantograph rising and touching the wire" },
  vcb: { loop: false, what: "Vacuum circuit breaker closing: a heavy clunk" },
  "pass-by": { loop: true, what: "Another train passing close on the next line (a steady middle part, no fade)" },
  thunder: { loop: false, what: "Monsoon thunder: a crack and a long rolling rumble, 4-8 s" },
  // Station.
  "station-crowd": { loop: true, what: "Platform crowd murmur with vendors (chai, samosa), no announcements" },
  "pa-tune": { loop: false, what: "The tune before a station announcement (the game reads its own announcement after it)" },
  "station-pa": { loop: false, what: "A platform announcement as heard on the platform (yatri kripya dhyan dein ...)" },
} as const satisfies Record<string, { loop: boolean; what: string; ref?: number }>;

/** Loads the recordings that are present, each the first time it is asked for. */
export class SampleBank {
  private files: Map<string, string> | null = null;
  private listing: Promise<void> | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Set<string>();
  private cuts: Record<string, [number, number][]> = {};

  constructor(private ctx: AudioContext) {
    this.list();
    fetch("sounds/cuts.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((c: unknown) => {
        if (c && typeof c === "object") this.cuts = c as Record<string, [number, number][]>;
      })
      .catch(() => {
        // No cuts: whole files.
      });
  }

  /** One take of a slot's recording, [from, to] seconds, at random; null to play the whole file. */
  cut(id: string): [number, number] | null {
    const list = this.cuts[id];
    return Array.isArray(list) && list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }

  /** Every take listed for a recording (empty when it has none). */
  takes(id: string): [number, number][] {
    const list = this.cuts[id];
    return Array.isArray(list) ? list : [];
  }

  /** The files whose slot name starts with `prefix` (all the station announcements, say). */
  filesLike(prefix: string) {
    return [...(this.files ?? new Map<string, string>()).entries()].filter(([id]) => id.startsWith(prefix)).map(([, f]) => f);
  }

  private list() {
    if (this.listing) return;
    // Recorded sounds off (Settings): no file is asked for; the built-in sounds play.
    if (recordedSoundsPref.get() !== 1) {
      this.files = new Map();
      this.listing = Promise.resolve();
      return;
    }
    this.listing = fetch("sounds/index.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((names: unknown) => {
        const map = new Map<string, string>();
        if (Array.isArray(names)) for (const f of names) if (typeof f === "string") map.set(f.replace(/\.[a-z0-9]+$/i, ""), f);
        this.files = map;
        // The loops and the short track sounds are wanted at once: fetch them now (not the long announcements).
        for (const [id] of map) if (!id.startsWith("station-pa")) this.load(id);
      })
      .catch(() => {
        this.files = new Map();
      });
  }

  private load(id: string) {
    const file = this.files?.get(id);
    if (!file || this.buffers.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    fetch(`sounds/${file}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => this.ctx.decodeAudioData(b))
      .then((buf) => {
        this.buffers.set(id, buf);
      })
      .catch(() => {
        // Missing or undecodable: the synthesised sound stays.
        this.files?.delete(id);
      })
      .finally(() => this.loading.delete(id));
  }

  /** The recording for a slot, or null (not there, or still loading: it starts loading now). */
  get(id: SlotId): AudioBuffer | null {
    const b = this.buffers.get(id);
    if (b) return b;
    this.load(id);
    return null;
  }

  /** Whether the slot has a file (loaded or on its way). */
  has(id: SlotId) {
    return !!this.files?.has(id);
  }
}

/** One looping recording whose loudness and speed are set every frame. */
export class LoopVoice {
  private src: AudioBufferSourceNode | null = null;
  readonly gain: GainNode;

  constructor(
    private ctx: AudioContext,
    private bank: SampleBank,
    private id: SlotId,
    out: AudioNode,
    /** A pitch shared by the train's loops (the Doppler shift as the train comes and goes), or none. */
    private pitch: { value: number } | null = null,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(out);
  }

  /** True when the recording is playing (false: use the synthesised sound). */
  set(volume: number, rate = 1, tc = 0.15): boolean {
    if (!this.src) {
      const buf = this.bank.get(this.id);
      if (!buf) return false;
      if (volume <= 0.0005) return true;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.gain);
      // From a random point, so two loops of the same file never phase together.
      src.start(0, Math.random() * buf.duration);
      this.src = src;
    }
    const t = this.ctx.currentTime;
    this.src.playbackRate.setTargetAtTime(Math.max(0.25, Math.min(3, rate * (this.pitch?.value ?? 1))), t, 0.1);
    this.gain.gain.setTargetAtTime(Math.max(0, volume), t, tc);
    return true;
  }
}
