import type { Sound, LocoSound } from "./types";

/**
 * Tiny Web Audio synth for game sounds. The one recording is the railway station chime, embedded in the code
 * (chime-data.ts) and decoded the first time audio is unlocked.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chimeBuf: AudioBuffer | null = null;
  private chimeLoading = false;
  /** The background station PA: its recording, and the one playing now. */
  private paBuf: AudioBuffer | null = null;
  private paLoading = false;
  private paNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private siren: { osc: OscillatorNode; gain: GainNode } | null = null;
  private sirenOn = false;
  muted = false;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.loadChime();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  /**
   * The full station announcement recording, quiet and far off, as if from a platform speaker down the line.
   * The file sits beside the game's page (public/chai/ on the website, the bundle folder on games platforms),
   * so it is fetched by a relative path the first time it is wanted and played once it has loaded.
   */
  private playPa() {
    if (!this.ctx || !this.master || this.muted || this.paNode) return;
    if (!this.paBuf) {
      if (this.paLoading) return;
      this.paLoading = true;
      const ctx = this.ctx;
      fetch("station-pa.mp3")
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => {
          this.paBuf = buf;
          this.playPa();
        })
        .catch(() => {
          // No file (or no decoder): the station is just quieter.
        })
        .finally(() => {
          this.paLoading = false;
        });
      return;
    }
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.paBuf;
    // A small, distant horn speaker: no deep bass or crisp treble, a short echo off the platform roof.
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 280;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    const echo = ctx.createDelay(1);
    echo.delayTime.value = 0.14;
    const back = ctx.createGain();
    back.gain.value = 0.28;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.2, ctx.currentTime + 0.6);
    src.connect(hp).connect(lp).connect(gain);
    lp.connect(echo).connect(back).connect(echo);
    back.connect(gain);
    gain.connect(this.master);
    src.start();
    const node = { src, gain };
    this.paNode = node;
    src.onended = () => {
      if (this.paNode === node) this.paNode = null;
    };
  }

  /** Fades the background PA out (the game's own announcement, a pause, leaving the game). */
  stopAmbient() {
    const n = this.paNode;
    if (!n || !this.ctx) return;
    this.paNode = null;
    const t = this.ctx.currentTime;
    n.gain.gain.cancelScheduledValues(t);
    n.gain.gain.setValueAtTime(n.gain.gain.value, t);
    n.gain.gain.linearRampToValueAtTime(0, t + 0.4);
    n.src.stop(t + 0.45);
  }

  /** Decodes the station chime recording (a small separate chunk on the website). */
  private loadChime() {
    if (this.chimeBuf || this.chimeLoading || !this.ctx) return;
    this.chimeLoading = true;
    const ctx = this.ctx;
    import("./chime-data")
      .then(({ CHIME_MP3 }) => {
        const bin = Uint8Array.from(atob(CHIME_MP3), (c) => c.charCodeAt(0));
        return ctx.decodeAudioData(bin.buffer);
      })
      .then((buf) => {
        this.chimeBuf = buf;
      })
      .catch(() => {
        // Could not decode: the synth bells stand in.
      });
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  /** Stops all output while the host has paused the game; resume() picks up again. */
  suspend() {
    if (this.ctx && this.ctx.state === "running") void this.ctx.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume();
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, volume = 0.3, delay = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private noise(duration: number, volume = 0.4, filter?: number) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * duration), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.buffer = buffer;
    if (filter) {
      const bq = this.ctx.createBiquadFilter();
      bq.type = "bandpass";
      bq.frequency.setValueAtTime(filter, t);
      bq.frequency.exponentialRampToValueAtTime(filter * 4, t + duration);
      src.connect(bq).connect(gain).connect(this.master);
    } else {
      src.connect(gain).connect(this.master);
    }
    src.start(t);
  }

  private sounds: Record<Sound, () => void> = {
    coin: () => this.tone("square", 988, 1976, 0.09, 0.12),
    jump: () => this.tone("triangle", 300, 700, 0.18, 0.25),
    crouch: () => this.tone("sawtooth", 400, 150, 0.15, 0.12),
    lane: () => this.tone("sine", 500, 650, 0.06, 0.12),
    stumble: () => {
      this.noise(0.15, 0.3);
      this.tone("square", 220, 110, 0.2, 0.2);
    },
    crash: () => {
      this.noise(0.5, 0.5);
      this.tone("sawtooth", 200, 40, 0.6, 0.3);
    },
    lifeline: () => {
      this.tone("triangle", 523, 1046, 0.25, 0.25);
      this.tone("triangle", 784, 1568, 0.3, 0.2, 0.12);
    },
    nitro: () => {
      this.noise(0.7, 0.35, 300);
      this.tone("sawtooth", 120, 520, 0.6, 0.12);
    },
    smash: () => {
      this.noise(0.25, 0.45, 900);
      this.tone("square", 600, 200, 0.18, 0.12);
    },
    // Brake application: air exhausting from the brake pipe.
    brake: () => {
      this.noise(0.3, 0.18, 2400);
      this.hiss(0.8, 0.05, 3200, 1600, 0.05);
    },
    clank: () => {
      this.tone("square", 180, 160, 0.08, 0.18);
      this.tone("square", 140, 120, 0.08, 0.14, 0.07);
    },
    bell: () => {
      this.tone("sine", 1568, 1560, 0.5, 0.18);
      this.tone("sine", 2093, 2080, 0.4, 0.1, 0.02);
      this.tone("sine", 1568, 1560, 0.4, 0.14, 0.18);
    },
    // Station announcement chime before the voice: the recording, or four soft bell notes until it has loaded.
    chime: () => {
      // The game's own announcement: the background PA gives way.
      this.stopAmbient();
      if (this.chimeBuf && this.ctx && this.master && !this.muted) {
        const src = this.ctx.createBufferSource();
        const gain = this.ctx.createGain();
        src.buffer = this.chimeBuf;
        // Faded out just before the recording's voice begins.
        const t = this.ctx.currentTime;
        const end = Math.min(this.chimeBuf.duration, 1.3);
        gain.gain.setValueAtTime(0.8, t);
        gain.gain.setValueAtTime(0.8, t + end - 0.2);
        gain.gain.linearRampToValueAtTime(0, t + end);
        src.connect(gain).connect(this.master);
        src.start(t);
        src.stop(t + end + 0.02);
        return;
      }
      [784, 659, 523, 659].forEach((f, i) => {
        this.tone("sine", f, f, 0.55, 0.16, i * 0.32);
        this.tone("sine", f * 2, f * 2, 0.35, 0.035, i * 0.32);
      });
    },
    pa: () => this.playPa(),
    whistle: () => {
      this.tone("sine", 2200, 2400, 0.12, 0.12);
      this.tone("sine", 2200, 2600, 0.25, 0.12, 0.15);
    },
    level: () => {
      this.tone("triangle", 523, 523, 0.12, 0.2);
      this.tone("triangle", 659, 659, 0.12, 0.2, 0.1);
      this.tone("triangle", 784, 1046, 0.3, 0.2, 0.2);
    },
    hit: () => {
      this.noise(0.08, 0.35, 180);
      this.tone("sine", 140, 60, 0.12, 0.3);
    },
    cheer: () => {
      this.noise(1.2, 0.12, 900);
      this.noise(0.9, 0.08, 1600);
    },
    horn: () => {
      this.tone("sawtooth", 415, 410, 0.35, 0.09);
      this.tone("sawtooth", 523, 518, 0.35, 0.07);
    },
    shot: () => {
      this.noise(0.12, 0.5, 700);
      this.tone("square", 160, 45, 0.09, 0.22);
    },
    reload: () => {
      this.tone("square", 900, 700, 0.04, 0.1);
      this.tone("square", 500, 380, 0.05, 0.12, 0.35);
      this.tone("square", 1200, 900, 0.04, 0.1, 0.9);
    },
    empty: () => this.tone("square", 1400, 1300, 0.03, 0.08),
    hurt: () => {
      this.noise(0.12, 0.3, 250);
      this.tone("sawtooth", 260, 120, 0.18, 0.15);
    },
    go: () => this.tone("square", 880, 880, 0.45, 0.16),
    tick: () => this.tone("square", 1900, 1700, 0.018, 0.05),
    // A long falling hiss of air.
    airbrake: () => {
      this.noise(1.3, 0.16, 3200);
      this.noise(0.5, 0.08, 6000);
    },
    // An electric bell ringing at a level crossing.
    airhorn: () => this.airHorn(),
    // EMD three-chime: higher, three notes, less distortion.
    airhorn3: () => this.airHorn([370, 466, 554], 1.0, 1.6, 0.09),
    vbhorn: () => this.vbHorn(),
    // EMU: one shorter, higher reed.
    emuhorn: () => this.airHorn([494], 0.6, 2.0, 0.08),
    panto: () => this.pantoUp(),
    vcb: () => this.vcbClose(),
    crank: () => this.crank(),
    // Air rushing back into the brake pipe as the brakes come off.
    brakerelease: () => this.hiss(1.4, 0.07, 900, 2600),
    // Tap changer stepping: a relay clack and the motor whirr.
    tapchange: () => {
      this.shaped("square", 140, 120, 0, 0.06, 0.06, 800);
      this.shaped("sawtooth", 180, 240, 0.05, 0.35, 0.02, 1200);
    },
    onboard: () => this.onboardChime(),
    lcbell: () => {
      for (let i = 0; i < 4; i++) this.tone("triangle", 1250, 1240, 0.06, 0.07, i * 0.07);
    },
  };

  private engineNode: { osc: OscillatorNode; sub: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

  /** Car engine drone: pitch follows rpm, loudness follows throttle. Call every frame; 0 load and rpm stops it. */
  setEngine(load: number, rpm: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    if (!this.engineNode && rpm > 0.01) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      const sub = ctx.createOscillator();
      sub.type = "square";
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 600;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(this.master);
      osc.start();
      sub.start();
      this.engineNode = { osc, sub, gain, filter };
    }
    const e = this.engineNode;
    if (!e) return;
    const t = ctx.currentTime;
    const f = 55 + rpm * 190;
    e.osc.frequency.setTargetAtTime(f, t, 0.05);
    e.sub.frequency.setTargetAtTime(f / 2, t, 0.05);
    e.filter.frequency.setTargetAtTime(350 + rpm * 1400 + load * 400, t, 0.08);
    e.gain.gain.setTargetAtTime(this.muted || rpm <= 0.01 ? 0 : 0.035 + load * 0.045, t, 0.08);
  }

  play = (sound: Sound) => this.sounds[sound]();

  private rumbleNode: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; hum: OscillatorNode; humGain: GainNode } | null = null;
  private lastClack = 0;

  /** Electric local train: motor hum and wheel rumble that rise with speed, plus clacks over rail joints. Call every frame. */
  setRumble(level: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    if (!this.rumbleNode && level > 0.01) {
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
        data[i] = last * 6;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 300;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start();
      const hum = ctx.createOscillator();
      hum.type = "sawtooth";
      hum.frequency.value = 90;
      const humGain = ctx.createGain();
      humGain.gain.value = 0;
      hum.connect(humGain).connect(this.master);
      hum.start();
      this.rumbleNode = { src, gain, filter, hum, humGain };
    }
    const r = this.rumbleNode;
    if (!r) return;
    const t = ctx.currentTime;
    r.gain.gain.setTargetAtTime(this.muted ? 0 : level * 0.55, t, 0.3);
    r.filter.frequency.setTargetAtTime(180 + level * 520, t, 0.3);
    r.hum.frequency.setTargetAtTime(70 + level * 180, t, 0.4);
    r.humGain.gain.setTargetAtTime(this.muted ? 0 : level * 0.018, t, 0.3);
    // Wheels over a rail joint: a double clack, faster at speed.
    // Two bogies of two axles each: ta-dak ... ta-dak, as each coach crosses the joint.
    if (level > 0.25 && t - this.lastClack > 0.9 / level) {
      this.lastClack = t;
      const gap = 0.16 / Math.max(0.4, level);
      this.tone("square", 120, 70, 0.05, 0.12 * level);
      this.tone("square", 110, 60, 0.05, 0.1 * level, gap * 0.35);
      this.tone("square", 118, 66, 0.05, 0.1 * level, gap * 1.6);
      this.tone("square", 108, 58, 0.05, 0.09 * level, gap * 1.95);
    }
  }

  private locoNodes: {
    whine: OscillatorNode;
    whine2: OscillatorNode;
    whineBp: BiquadFilterNode;
    whineGain: GainNode;
    inverter: OscillatorNode;
    inverterGain: GainNode;
    growl: OscillatorNode;
    growlGain: GainNode;
    hum: OscillatorNode;
    humGain: GainNode;
    blowerGain: GainNode;
    compGain: GainNode;
    chug: OscillatorNode;
    chugSub: OscillatorNode;
    chugLp: BiquadFilterNode;
    chugGain: GainNode;
    turbo: OscillatorNode;
    turboGain: GainNode;
    squeal: OscillatorNode;
    squeal2: OscillatorNode;
    squealGain: GainNode;
    nodes: AudioScheduledSourceNode[];
  } | null = null;

  /**
   * Locomotive sound, every frame (null: silent), by family:
   * - three-phase electrics (WAP-7, WAG-9, WAP-5, WAG-12B, Vande Bharat): a smooth motor whine rising with speed,
   *   and at low speed under power the inverters' stepped "singing";
   * - tap-changer electrics (WAP-4, WAG-7): a louder, lower whine with gear growl;
   * - Alco diesel (WDM-3A): a slow, uneven beat; EMD diesels (WDP-4D, WDG-4): a faster two-stroke drone and
   *   the turbocharger's whistle;
   * - every electric: transformer hum and blowers once the breaker is closed, the compressor thumping while it
   *   fills the reservoir; every train: the brake blocks squealing as it slows to a stand.
   */
  private rainNode: { gain: GainNode } | null = null;

  /** Rain: a hiss of drops on the roof and the glass, 0..1. Call every frame. */
  setRain(level: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    if (!this.rainNode && level > 0.01) {
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        // White noise with sparse louder ticks: drops landing.
        data[i] = (Math.random() * 2 - 1) * 0.5 + (Math.random() < 0.0015 ? (Math.random() * 2 - 1) * 2.5 : 0);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 2600;
      band.Q.value = 0.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(band).connect(gain).connect(this.master);
      src.start();
      this.rainNode = { gain };
    }
    if (this.rainNode) this.rainNode.gain.gain.setTargetAtTime(this.muted ? 0 : level * 0.22, ctx.currentTime, 0.5);
  }

  setLoco(s: LocoSound | null) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    if (!this.locoNodes && s) {
      const out = this.master;
      const gain = () => {
        const g = ctx.createGain();
        g.gain.value = 0;
        g.connect(out);
        return g;
      };
      const osc = (type: OscillatorType, f: number) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        return o;
      };
      const whine = osc("sawtooth", 100);
      const whine2 = osc("sawtooth", 150);
      const whineBp = ctx.createBiquadFilter();
      whineBp.type = "bandpass";
      whineBp.Q.value = 2.5;
      const whineGain = gain();
      whine.connect(whineBp);
      whine2.connect(whineBp);
      whineBp.connect(whineGain);
      const inverter = osc("triangle", 400);
      const inverterGain = gain();
      inverter.connect(inverterGain);
      const growl = osc("square", 40);
      const growlLp = ctx.createBiquadFilter();
      growlLp.type = "lowpass";
      growlLp.frequency.value = 220;
      const growlGain = gain();
      growl.connect(growlLp).connect(growlGain);
      const hum = osc("sine", 100);
      const humGain = gain();
      hum.connect(humGain);
      // One loop of noise feeds the blowers (band-passed hiss) and the compressor (low thumps gated at 5 Hz).
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const blowBp = ctx.createBiquadFilter();
      blowBp.type = "bandpass";
      blowBp.frequency.value = 1100;
      blowBp.Q.value = 0.7;
      const blowerGain = gain();
      noise.connect(blowBp).connect(blowerGain);
      const compLp = ctx.createBiquadFilter();
      compLp.type = "lowpass";
      compLp.frequency.value = 260;
      const compGate = ctx.createGain();
      compGate.gain.value = 0;
      const lfo = osc("square", 5);
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.5;
      lfo.connect(lfoDepth).connect(compGate.gain);
      const compGain = gain();
      noise.connect(compLp).connect(compGate).connect(compGain);
      const chug = osc("square", 30);
      const chugSub = osc("sawtooth", 15);
      const chugLp = ctx.createBiquadFilter();
      chugLp.type = "lowpass";
      chugLp.frequency.value = 500;
      const chugGain = gain();
      chug.connect(chugLp);
      chugSub.connect(chugLp);
      chugLp.connect(chugGain);
      const turbo = osc("sine", 2000);
      const turboGain = gain();
      turbo.connect(turboGain);
      // Brake squeal: two close, high tones that beat against each other.
      const squeal = osc("sine", 3100);
      const squeal2 = osc("sine", 3170);
      const squealGain = gain();
      squeal.connect(squealGain);
      squeal2.connect(squealGain);
      const nodes = [whine, whine2, inverter, growl, hum, noise, lfo, chug, chugSub, turbo, squeal, squeal2];
      for (const n of nodes) n.start();
      this.locoNodes = { whine, whine2, whineBp, whineGain, inverter, inverterGain, growl, growlGain, hum, humGain, blowerGain, compGain, chug, chugSub, chugLp, chugGain, turbo, turboGain, squeal, squeal2, squealGain, nodes };
    }
    const n = this.locoNodes;
    if (!n) return;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, tc = 0.15) => p.setTargetAtTime(this.muted ? 0 : v, t, tc);
    const on = !!s;
    const electric = on && s.kind !== "diesel";
    const diesel = on && s.kind === "diesel";
    const variant = s?.variant ?? "3phase";
    if (electric) {
      const tap = variant === "tap";
      // Motor whine: pitch follows the wheels. The older DC motors whine lower and louder, with gear growl.
      const f = (tap ? 40 : 55) + s.speed * (tap ? 480 : 640);
      n.whine.frequency.setTargetAtTime(f, t, 0.1);
      n.whine2.frequency.setTargetAtTime(f * (tap ? 1.33 : 1.5), t, 0.1);
      n.whineBp.frequency.setTargetAtTime(f * 2.2, t, 0.1);
      const loud = variant === "emu" ? 0.6 : variant === "trainset" ? 0.7 : tap ? 1.4 : 1;
      set(n.whineGain.gain, s.powered && s.speed > 0.01 ? loud * (0.012 + s.load * 0.05) : 0);
      set(n.humGain.gain, s.powered ? (tap ? 0.016 : 0.012) + s.load * 0.008 : 0);
      set(n.blowerGain.gain, s.powered ? 0.02 + s.load * 0.03 : 0, 0.6);
      // Three-phase inverters "sing" in steps as the train gets going.
      const singing = !tap && variant !== "emu" && s.load > 0 && s.speed > 0.003 && s.speed < 0.32;
      const step = Math.floor((s.speed / 0.32) * 7);
      n.inverter.frequency.setTargetAtTime(330 * Math.pow(2, step / 6) * (1 + ((s.speed / 0.32) * 7 - step) * 0.12), t, 0.04);
      set(n.inverterGain.gain, singing ? 0.014 * (0.5 + s.load) : 0, 0.08);
      n.growl.frequency.setTargetAtTime(28 + s.speed * 160, t, 0.1);
      set(n.growlGain.gain, tap && s.powered && s.speed > 0.01 ? 0.02 + s.load * 0.03 : 0);
    } else {
      set(n.whineGain.gain, 0);
      set(n.inverterGain.gain, 0);
      set(n.growlGain.gain, 0);
      set(n.humGain.gain, 0);
      set(n.blowerGain.gain, diesel && s.powered ? 0.01 : 0, 0.6);
    }
    set(n.compGain.gain, on && s.powered && s.compressor ? 0.05 : 0, 0.3);
    if (diesel) {
      const emd = variant === "emd";
      // Revs from idle to full with the notch; the beat is the cylinders firing. EMD two-strokes run faster.
      const rpm = s.powered ? 0.3 + s.load * 0.7 : 0;
      const f = emd ? 26 + rpm * 58 : 18 + rpm * 40;
      n.chug.type = emd ? "sawtooth" : "square";
      n.chug.frequency.setTargetAtTime(f, t, 0.4);
      n.chugSub.frequency.setTargetAtTime(f / 2, t, 0.4);
      n.chugLp.frequency.setTargetAtTime((emd ? 500 : 300) + rpm * (emd ? 1500 : 900), t, 0.4);
      set(n.chugGain.gain, s.powered ? 0.03 + s.load * 0.05 : 0, 0.4);
      // The EMD turbocharger whistles loud under load; the Alco's is a quiet sigh.
      n.turbo.frequency.setTargetAtTime(emd ? 2600 + s.load * 2400 : 1500 + s.load * 1800, t, 0.8);
      set(n.turboGain.gain, s.powered ? s.load * (emd ? 0.02 : 0.008) : 0, 0.8);
    } else {
      set(n.chugGain.gain, 0);
      set(n.turboGain.gain, 0);
    }
    // Brake blocks squeal as the train slows below about 25 km/h with the brakes on.
    const squealing = on && s.brake > 0.3 && s.kmh > 1.5 && s.kmh < 25;
    const sq = 2900 + Math.sin(t * 7) * 120;
    n.squeal.frequency.setTargetAtTime(sq, t, 0.05);
    n.squeal2.frequency.setTargetAtTime(sq * 1.023, t, 0.05);
    set(n.squealGain.gain, squealing ? 0.006 + Math.min(1, s.brake) * 0.01 : 0, 0.2);
  }

  /** A tone with an attack and a release, for the one-shot sounds below. */
  private shaped(type: OscillatorType, from: number, to: number, start: number, dur: number, peak: number, filter?: number) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.06, dur / 4));
    g.gain.setValueAtTime(peak, t + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = filter;
      node = o.connect(f);
    }
    node.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Band-passed noise with a sweep: air hisses and rushes. */
  private hiss(dur: number, vol: number, from: number, to: number, start = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + start;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
  }

  /** Pantograph rising: the air cylinder's hiss, then the pan hitting the contact wire. */
  private pantoUp() {
    if (this.muted) return;
    this.hiss(0.7, 0.08, 3000, 1200);
    this.shaped("square", 220, 150, 0.6, 0.12, 0.06, 900);
    this.shaped("sine", 1800, 1700, 0.62, 0.5, 0.025);
  }

  /** VCB closing: a heavy clunk, then the transformer humming up (the hum itself comes from setLoco). */
  private vcbClose() {
    if (this.muted) return;
    this.shaped("square", 90, 50, 0, 0.18, 0.12, 300);
    this.hiss(0.15, 0.05, 600, 300);
    this.shaped("sine", 50, 100, 0.15, 1.2, 0.03);
  }

  /** Diesel cranking: the starter grinding the engine over faster and faster, then it catches. */
  private crank() {
    if (this.muted) return;
    this.shaped("sawtooth", 7, 26, 0, 3.0, 0.06, 400);
    this.shaped("square", 3.5, 13, 0, 3.0, 0.04, 200);
    this.hiss(0.6, 0.05, 300, 150, 3.0);
    this.shaped("square", 30, 22, 3.0, 1.0, 0.07, 500);
  }

  /** Two-tone locomotive air horn: the air hits, the pitch settles, a harsh reedy sound, then it dies away. */
  private airHorn(freqs = [311, 392], dur = 0.95, drive = 2.4, vol = 0.1) {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * drive);
    }
    shaper.curve = curve;
    const bp = ctx.createBiquadFilter();
    bp.type = "peaking";
    bp.frequency.value = 1400;
    bp.gain.value = 6;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(vol, t + 0.06);
    env.gain.setValueAtTime(vol, t + dur - 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    shaper.connect(bp).connect(env).connect(this.master);
    for (const f of freqs) {
      for (const [type, detune] of [
        ["sawtooth", -6],
        ["square", 5],
      ] as [OscillatorType, number][]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.detune.value = detune;
        o.frequency.setValueAtTime(f * 0.9, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
        const g = ctx.createGain();
        g.gain.value = 0.35 / Math.sqrt(freqs.length / 2);
        o.connect(g).connect(shaper);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  /** Vande Bharat: an electronic two-note horn, cleaner than an air horn. */
  private vbHorn() {
    if (this.muted) return;
    for (const [f, start] of [
      [587, 0],
      [784, 0.32],
    ] as [number, number][]) {
      this.shaped("square", f, f, start, 0.34, 0.05, 2500);
      this.shaped("sine", f * 2, f * 2, start, 0.34, 0.03);
    }
  }

  /** On-board chime before an announcement: two soft notes, high then low. */
  private onboardChime() {
    if (this.muted) return;
    this.shaped("sine", 1319, 1319, 0, 0.6, 0.08);
    this.shaped("sine", 1047, 1047, 0.32, 0.8, 0.08);
  }

  /** Two-tone police siren while the chase is on. Safe to call every frame. */
  setSiren(on: boolean) {
    if (on === this.sirenOn || !this.ctx || !this.master) return;
    this.sirenOn = on;
    const t = this.ctx.currentTime;
    if (on) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      for (let i = 0; i < 40; i++) osc.frequency.setValueAtTime(i % 2 ? 960 : 720, t + i * 0.4);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.06, t + 0.2);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      this.siren = { osc, gain };
    } else if (this.siren) {
      const { osc, gain } = this.siren;
      gain.gain.setTargetAtTime(0, t, 0.1);
      osc.stop(t + 0.5);
      this.siren = null;
    }
  }
}
