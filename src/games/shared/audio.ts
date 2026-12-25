import { recordedSoundsPref } from "@/lib/stored";

import { LoopVoice, PA_TUNE_S, SampleBank, type SlotId } from "./samples";
import type { LocoSound, Sound, TrackHit } from "./types";

/**
 * Web Audio for the game. Recordings in public/sounds/ (see samples.ts for the slots) play where they are
 * present; every other sound is synthesised here. The station chime is embedded in the code (chime-data.ts).
 *
 * The train's own sounds (loco, wheels, track) go through one bus: muffled when heard from the cab, with an
 * echo in tunnels. Each wheelset sounds over every rail joint and set of points in turn, timed by the speed.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private chimeBuf: AudioBuffer | null = null;
  private chimeLoading = false;
  /** The background station PA: its recording, and the one playing now. */
  private paBufs = new Map<string, AudioBuffer>();
  private paLoading = false;
  /** Announcement files that could not be had (blocked or missing): not asked for again. */
  private paFailed = new Set<string>();
  /** The announcement recording chosen for the next play (one of sounds/station-pa*.mp3). */
  private paPick: string | null = null;
  private paNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private siren: { osc: OscillatorNode; gain: GainNode } | null = null;
  private bank: SampleBank | null = null;
  /** The train's own sounds: through the cab filter, with a tunnel echo send. */
  private trainBus: GainNode | null = null;
  /** The train's own sounds heard from the camera: quieter and duller with distance, panned, Doppler on the loops. */
  private trainOut: GainNode | null = null;
  private distLp: BiquadFilterNode | null = null;
  private panner: StereoPannerNode | null = null;
  private readonly trainPitch = { value: 1 };
  private cabFilter: BiquadFilterNode | null = null;
  private tunnelSend: GainNode | null = null;
  private loops = new Map<SlotId, LoopVoice>();
  /** A short burst of noise: the synthesised click of a wheel over a joint or points. */
  private clickBuf: AudioBuffer | null = null;
  private hitSeq = 0;
  /** Recorded wheels are playing: the synthesised rumble steps back. */
  private rollRecorded = false;
  /** Flange squeal through a turnout's curve, until this audio time. */
  private flangeUntil = 0;
  private passNoise: { gain: GainNode; bp: BiquadFilterNode } | null = null;
  private passClosing = 0;
  private platformLevel = 0;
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
      // A limiter before the speakers: the engine, the wheels, a horn and the announcements together never clip
      // (clipping is what made the diesel sound torn).
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -8;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      this.master.connect(limiter).connect(this.ctx.destination);
      this.buildBuses(this.ctx, this.master);
      this.bank = new SampleBank(this.ctx);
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
    if (recordedSoundsPref.get() !== 1) return;
    if (!this.paPick) {
      const list = (this.bank?.filesLike("station-pa") ?? []).filter((f) => !this.paFailed.has(f));
      if (!list.length) return;
      this.paPick = list[Math.floor(Math.random() * list.length)];
    }
    const file = this.paPick;
    const paBuf = this.paBufs.get(file);
    if (!paBuf) {
      if (this.paLoading) return;
      this.paLoading = true;
      const ctx = this.ctx;
      fetch(`sounds/${file}`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => {
          this.paBufs.set(file, buf);
          this.playPa();
        })
        .catch(() => {
          // No file, blocked, or no decoder: the station is just quieter, and this file is not asked for again.
          this.paFailed.add(file);
          this.paPick = null;
        })
        .finally(() => {
          this.paLoading = false;
        });
      return;
    }
    // The next announcement may be a different recording.
    this.paPick = null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = paBuf;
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
    gain.gain.linearRampToValueAtTime(this.paLevel(), ctx.currentTime + 0.6);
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

  /** The platform speakers: faint from out on the line, clear alongside the platform. */
  private paLevel() {
    return 0.05 + this.platformLevel * 0.3;
  }

  private buildBuses(ctx: AudioContext, master: GainNode) {
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 16000;
    lp.Q.value = 0.4;
    const out = ctx.createGain();
    const dlp = ctx.createBiquadFilter();
    dlp.type = "lowpass";
    dlp.frequency.value = 18000;
    dlp.Q.value = 0.3;
    const pan = ctx.createStereoPanner();
    out.connect(dlp).connect(pan).connect(master);
    this.trainOut = out;
    this.distLp = dlp;
    this.panner = pan;
    bus.connect(lp).connect(out);
    // Tunnel: a 1.6 s decaying echo, sent from the train bus only while inside.
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    conv.buffer = ir;
    const send = ctx.createGain();
    send.gain.value = 0;
    bus.connect(send).connect(conv).connect(master);
    this.trainBus = bus;
    this.cabFilter = lp;
    this.tunnelSend = send;
    const click = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.07), ctx.sampleRate);
    const d = click.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    this.clickBuf = click;
  }

  /** A recorded loop on the train bus (or another output). */
  private loop(id: SlotId, out?: AudioNode) {
    let v = this.loops.get(id);
    if (!v && this.ctx && this.bank) {
      v = new LoopVoice(this.ctx, this.bank, id, out ?? this.trainBus ?? this.master!, out ? null : this.trainPitch);
      this.loops.set(id, v);
    }
    return v ?? null;
  }

  /** Plays a recording once; false when it is not there (the caller synthesises instead). */
  private sample(id: SlotId, o: { vol?: number; rate?: number; at?: number; out?: AudioNode } = {}): boolean {
    if (!this.ctx || !this.master || !this.bank) return false;
    const buf = this.bank.get(id);
    if (!buf) return false;
    if (this.muted) return true;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const rate = o.rate ?? 1;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    const vol = o.vol ?? 0.5;
    g.gain.value = vol;
    src.connect(g).connect(o.out ?? this.master);
    const at = Math.max(this.ctx.currentTime, o.at ?? 0);
    const take = this.bank.cut(id);
    if (take) {
      const len = (take[1] - take[0]) / rate;
      g.gain.setValueAtTime(vol, at + Math.max(0, len - 0.18));
      g.gain.linearRampToValueAtTime(0, at + len);
      src.start(at, take[0], take[1] - take[0]);
    } else src.start(at);
    return true;
  }

  /** A horn: the recording if there is one, else the synthesised one. Other trains' horns shift with their speed. */
  private hornOf(id: SlotId, synth: (pitch: number, vol: number) => void, pitch = 1, vol = 1, out?: AudioNode) {
    if (this.sample(id, { vol: 0.7 * vol, rate: pitch, out })) return;
    // No recording for this loco's horn: the recorded diesel horn (horn-alco) stands in for the loco horns.
    if ((id === "horn-wap7" || id === "horn-emd") && this.sample("horn-alco", { vol: 0.7 * vol, rate: pitch })) return;
    synth(pitch, vol);
  }

  /** One wheelset over a joint or points, at audio time `at`. */
  private wheelHit(kind: TrackHit["kind"], at: number, vol: number, diverge: boolean, bridge: boolean) {
    if (!this.ctx || !this.trainBus || this.muted || vol < 0.004) return;
    const rate = (bridge ? 0.8 : 1) * (0.93 + Math.random() * 0.14);
    if (this.sample(kind, { vol: vol * (kind === "points" && diverge ? 1.3 : 1), rate, at, out: this.trainBus })) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.clickBuf;
    src.playbackRate.value = rate;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = kind === "points" ? 1700 : bridge ? 260 : 420;
    bp.Q.value = kind === "points" ? 2.2 : 0.9;
    const g = ctx.createGain();
    g.gain.value = vol * (kind === "points" ? 2.2 : 2.6);
    src.connect(bp).connect(g).connect(this.trainBus);
    src.start(at);
    // The wheel's weight landing: a low thump under the click.
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(bridge ? 70 : 95, at);
    o.frequency.exponentialRampToValueAtTime(45, at + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 0.7, at);
    og.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
    o.connect(og).connect(this.trainBus);
    o.start(at);
    o.stop(at + 0.12);
    if (kind === "points") {
      // Steel ringing off the switch blades and the crossing nose.
      const r = ctx.createOscillator();
      r.type = "triangle";
      r.frequency.value = 1150 + Math.random() * 300;
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(vol * 0.12, at);
      rg.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      r.connect(rg).connect(this.trainBus);
      r.start(at);
      r.stop(at + 0.2);
    }
  }

  /** The axles of the train over a joint or points the front has just reached, one after another. */
  private axleRun(h: TrackHit, axles: number[], inside: boolean, bridge: boolean) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const v = Math.max(0.5, h.v);
    const base = h.kind === "points" ? (h.diverge ? 0.5 : 0.36) : 0.24;
    const speed = Math.min(1, 0.35 + v / 25);
    for (const o of axles) {
      const dt = o / v;
      if (o > 180 || dt > 8) break;
      // Close under the cab, fading down the train (heard from outside, the train is more even).
      const fall = inside ? Math.max(0.05, Math.exp(-o / 28)) : Math.max(0.1, Math.exp(-o / 70));
      this.wheelHit(h.kind, now + dt, base * speed * fall, h.diverge, bridge);
    }
    if (h.kind === "points" && h.diverge) this.flangeUntil = now + Math.min(9, 150 / v);
  }

  /** The train's surroundings and the wheels: called from setLoco every frame. */
  private trackSounds(s: LocoSound | null) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const inside = !!s?.inside;
    this.cabFilter?.frequency.setTargetAtTime(inside ? 2400 : 16000, t, 0.3);
    // Heard from the camera: full alongside (or in the cab), fading and duller further off, from its side of the
    // screen; the recorded loops pitched up as the engine comes, down as it goes.
    const L = inside ? null : (s?.listen ?? null);
    const fall = (d: number) => Math.min(1, Math.pow(22 / Math.max(22, d), 1.15));
    const level = L ? Math.max(fall(L.dist), 0.55 * fall(L.trainDist)) : 1;
    this.trainOut?.gain.setTargetAtTime(level, t, 0.06);
    const heardAt = L ? Math.min(L.dist, L.trainDist * 1.4) : 0;
    this.distLp?.frequency.setTargetAtTime(heardAt < 30 ? 18000 : Math.max(1300, 18000 * Math.pow(30 / heardAt, 0.9)), t, 0.1);
    this.panner?.pan.setTargetAtTime(L ? L.pan : 0, t, 0.06);
    this.trainPitch.value = L ? 343 / (343 - Math.max(-80, Math.min(80, L.closing))) : 1;
    this.tunnelSend?.gain.setTargetAtTime(s?.inTunnel && !this.muted ? 0.55 : 0, t, 0.4);
    // Wheels: recorded rolling loops, the slow one fading into the fast one.
    const kmh = s?.kmh ?? 0;
    const rolling = this.muted || !s ? 0 : Math.min(1, kmh / 25) * 0.5 * (s.onBridge ? 1.5 : 1);
    const mix = Math.max(0, Math.min(1, (kmh - 30) / 70));
    const slow = this.loop("roll-slow")?.set(rolling * (1 - mix), Math.max(0.5, Math.min(1.6, kmh / 30)));
    const fast = this.loop("roll-fast")?.set(rolling * mix, Math.max(0.6, Math.min(1.5, kmh / 100)));
    this.rollRecorded = !!(slow || fast);
    // Joints and points: each new hit, once, for every axle.
    if (s?.hits && s.axles) {
      const top = s.hits.reduce((m, h) => Math.max(m, h.seq), -1);
      // A new duty counts from the start again.
      if (top < this.hitSeq) this.hitSeq = top;
      for (const h of s.hits) {
        if (h.seq <= this.hitSeq) continue;
        this.axleRun(h, s.axles, inside, !!s.onBridge);
      }
      this.hitSeq = Math.max(this.hitSeq, top);
    }
    // Flange squeal through a turnout.
    const flange = !this.muted && s && t < this.flangeUntil && kmh > 5 ? 0.12 : 0;
    this.loop("flange-squeal")?.set(flange, 1, 0.25);
    // Another train going by on the next line: louder as it nears, pitch up coming, down going.
    const p = s?.passing ?? null;
    const near = p && p.dist < 400 ? 1 / (1 + (p.dist / 18) ** 2) : 0;
    const closing = p?.closing ?? 0;
    this.passClosing = p && p.dist > 0 ? closing : 0;
    const doppler = p && p.dist > 0 ? 343 / (343 - Math.max(-120, Math.min(120, closing))) : 1;
    const passVol = this.muted ? 0 : near * Math.min(1, 0.25 + Math.abs(closing) / 20) * (inside ? 0.6 : 1);
    if (!this.loop("pass-by")?.set(passVol * 0.8, doppler, 0.1)) this.passSynth(passVol, doppler);
    else this.passSynth(0, 1);
    // The platform: crowd murmur, and the speakers' announcement louder as you draw in.
    this.platformLevel = s?.platform ?? 0;
    this.loop("station-crowd", this.master)?.set(this.muted ? 0 : this.platformLevel * (inside ? 0.18 : 0.35), 1, 0.6);
    if (this.paNode) this.paNode.gain.gain.setTargetAtTime(this.muted ? 0 : this.paLevel(), t, 0.5);
  }

  /** Synthesised pass-by: a wide band of rushing noise. */
  private passSynth(vol: number, doppler: number) {
    if (!this.ctx || !this.trainBus) return;
    const ctx = this.ctx;
    if (!this.passNoise) {
      if (vol <= 0.001) return;
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = last * 0.9 + (Math.random() * 2 - 1) * 0.1;
        d[i] = last * 3;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 0.6;
      bp.frequency.value = 500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(bp).connect(gain).connect(this.trainBus);
      src.start();
      this.passNoise = { gain, bp };
    }
    const t = ctx.currentTime;
    this.passNoise.gain.gain.setTargetAtTime(vol * 0.5, t, 0.12);
    this.passNoise.bp.frequency.setTargetAtTime(500 * doppler, t, 0.12);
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
      if (this.sample("brake-apply", { vol: 0.4 })) return;
      this.noise(0.3, 0.18, 2400);
      this.hiss(0.8, 0.05, 3200, 1600, 0.05);
    },
    radio: () => {
      this.noise(0.22, 0.08, 2200);
      this.tone("square", 1250, 1250, 0.07, 0.05, 0.24);
    },
    firework: () => {
      this.noise(0.12, 0.14, 700);
      this.noise(0.9, 0.05, 4200);
    },
    pointmachine: () => {
      this.tone("sawtooth", 70, 96, 0.9, 0.03);
      this.hiss(0.85, 0.016, 900, 1500, 0.02);
      this.tone("square", 130, 90, 0.07, 0.11, 0.95);
      this.tone("square", 96, 70, 0.06, 0.07, 1.01);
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
      // The tune from the start of a real announcement (public/sounds/pa-tune.mp3), faded as its voice would begin.
      const tune = this.bank?.get("pa-tune");
      if (tune && this.ctx && this.master && !this.muted) {
        const src = this.ctx.createBufferSource();
        const gain = this.ctx.createGain();
        src.buffer = tune;
        const t = this.ctx.currentTime;
        const end = Math.min(tune.duration, PA_TUNE_S);
        gain.gain.setValueAtTime(0.85, t);
        gain.gain.setValueAtTime(0.85, t + end - 0.3);
        gain.gain.linearRampToValueAtTime(0, t + end);
        src.connect(gain).connect(this.master);
        src.start(t);
        src.stop(t + end + 0.02);
        return;
      }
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
      if (this.sample("airbrake", { vol: 0.45, out: this.trainOut ?? undefined })) return;
      this.noise(1.3, 0.16, 3200);
      this.noise(0.5, 0.08, 6000);
    },
    // An electric bell ringing at a level crossing.
    // The driver's horn sounds for as long as it is held (hornstop lets go).
    airhorn: () => this.startHorn("horn-wap7", () => this.airHorn([311, 392], 0.95, 2.4, 0.1, true)),
    hornstop: () => this.releaseHorn(),
    // Alco: lower and rougher than the electrics' horn.
    alcohorn: () => this.startHorn("horn-alco", () => this.airHorn([262, 330], 1.0, 3.0, 0.1, true)),
    // EMD three-chime: higher, three notes, less distortion.
    airhorn3: () => this.startHorn("horn-emd", () => this.airHorn([370, 466, 554], 1.0, 1.6, 0.09, true)),
    vbhorn: () => this.hornOf("horn-vb", () => this.vbHorn(), 1, 1, this.trainOut ?? undefined),
    // EMU: one shorter, higher reed.
    emuhorn: () => this.startHorn("horn-emu", () => this.airHorn([494], 0.6, 2.0, 0.08, true)),
    // A train on the other line sounding its horn as it comes: further off, pitched up by its approach.
    passhorn: () => {
      const doppler = 343 / (343 - Math.max(-120, Math.min(120, this.passClosing)));
      this.hornOf("horn-wap7", (p, v) => this.airHorn([311 * p, 392 * p], 1.1, 2.4, 0.1 * v), doppler, 0.45);
    },
    panto: () => this.sample("panto", { vol: 0.5, out: this.trainOut ?? undefined }) || this.pantoUp(),
    vcb: () => this.sample("vcb", { vol: 0.5, out: this.trainOut ?? undefined }) || this.vcbClose(),
    crank: () => this.crank(),
    // Air rushing back into the brake pipe as the brakes come off.
    brakerelease: () => this.sample("brake-release", { vol: 0.4, out: this.trainOut ?? undefined }) || this.hiss(1.4, 0.07, 900, 2600),
    // Tap changer stepping: a relay clack and the motor whirr.
    tapchange: () => {
      this.shaped("square", 140, 120, 0, 0.06, 0.06, 800);
      this.shaped("sawtooth", 180, 240, 0.05, 0.35, 0.02, 1200);
    },
    onboard: () => this.onboardChime(),
    thunder: () => this.sample("thunder", { vol: 0.7, rate: 0.9 + Math.random() * 0.2 }) || this.thunder(),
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
  /** The game reports each joint and points (LocoSound.hits): the timed clacks below are not needed. */
  private trackDriven = false;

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
      src.connect(filter).connect(gain).connect(this.trainBus ?? this.master);
      src.start();
      const hum = ctx.createOscillator();
      hum.type = "sawtooth";
      hum.frequency.value = 90;
      const humGain = ctx.createGain();
      humGain.gain.value = 0;
      hum.connect(humGain).connect(this.trainBus ?? this.master);
      hum.start();
      this.rumbleNode = { src, gain, filter, hum, humGain };
    }
    const r = this.rumbleNode;
    if (!r) return;
    const t = ctx.currentTime;
    r.gain.gain.setTargetAtTime(this.muted ? 0 : level * (this.rollRecorded ? 0.15 : 0.55), t, 0.3);
    r.filter.frequency.setTargetAtTime(180 + level * 520, t, 0.3);
    r.hum.frequency.setTargetAtTime(70 + level * 180, t, 0.4);
    r.humGain.gain.setTargetAtTime(this.muted ? 0 : level * 0.018, t, 0.3);
    // Wheels over a rail joint: a double clack, faster at speed.
    // Two bogies of two axles each: ta-dak ... ta-dak, as each coach crosses the joint.
    if (!this.trackDriven && level > 0.25 && t - this.lastClack > 0.9 / level) {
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
    exLfo: OscillatorNode;
    exLp: BiquadFilterNode;
    exGain: GainNode;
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
    this.trackDriven = !!s?.hits;
    this.trackSounds(s);
    if (!this.locoNodes && s) {
      const out = this.trainBus ?? this.master;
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
      // The diesel's body: soft tones at the firing rate and half of it (square and sawtooth waves buzzed).
      const chug = osc("triangle", 30);
      const chugSub = osc("sine", 15);
      const chugLp = ctx.createBiquadFilter();
      chugLp.type = "lowpass";
      chugLp.frequency.value = 500;
      const chugGain = gain();
      chug.connect(chugLp);
      chugSub.connect(chugLp);
      chugLp.connect(chugGain);
      // The exhaust beat: low-passed noise pulsed at the firing rate (each cylinder's bark), the gate swinging
      // between 0.1 and 1.
      const exLfo = osc("sine", 20);
      const exLp = ctx.createBiquadFilter();
      exLp.type = "lowpass";
      exLp.frequency.value = 400;
      exLp.Q.value = 0.7;
      const exGate = ctx.createGain();
      exGate.gain.value = 0.55;
      const exDepth = ctx.createGain();
      exDepth.gain.value = 0.45;
      exLfo.connect(exDepth).connect(exGate.gain);
      const exGain = gain();
      noise.connect(exLp).connect(exGate).connect(exGain);
      const turbo = osc("sine", 2000);
      const turboGain = gain();
      turbo.connect(turboGain);
      // Brake squeal: two close, high tones that beat against each other.
      const squeal = osc("sine", 3100);
      const squeal2 = osc("sine", 3170);
      const squealGain = gain();
      squeal.connect(squealGain);
      squeal2.connect(squealGain);
      const nodes = [whine, whine2, inverter, growl, hum, noise, lfo, chug, chugSub, exLfo, turbo, squeal, squeal2];
      for (const n of nodes) n.start();
      this.locoNodes = { whine, whine2, whineBp, whineGain, inverter, inverterGain, growl, growlGain, hum, humGain, blowerGain, compGain, chug, chugSub, chugLp, chugGain, exLfo, exLp, exGain, turbo, turboGain, squeal, squeal2, squealGain, nodes };
    }
    const n = this.locoNodes;
    if (!n) return;
    const t = ctx.currentTime;
    const set = (p: AudioParam, v: number, tc = 0.15) => p.setTargetAtTime(this.muted ? 0 : v, t, tc);
    const on = !!s;
    const electric = on && s.kind !== "diesel";
    const diesel = on && s.kind === "diesel";
    const variant = s?.variant ?? "3phase";
    // Recordings, where present, take over from the synthesised parts.
    const mute = this.muted || !s;
    const speedRate = (ref: number) => Math.max(0.35, Math.min(2.2, (s?.kmh ?? 0) / ref));
    const motorId: SlotId = variant === "emu" ? "emu-motor" : "loco-motor";
    const motorOn = electric && s.powered && s.speed > 0.01 && !mute;
    const recMotor = !!this.loop(motorId)?.set(motorOn ? 0.18 + s.load * 0.4 : 0, speedRate(60));
    const recHum = !!this.loop("loco-hum")?.set(electric && s.powered && variant !== "emu" && !mute ? 0.3 : 0, 1, 0.5);
    const emd = variant === "emd";
    const idleOn = diesel && s.powered && !mute ? 0.18 + (1 - s.load) * 0.25 : 0;
    const fullOn = diesel && s.powered && !mute ? s.load * 0.55 : 0;
    const recIdle = !!this.loop(emd ? "emd-idle" : "alco-idle")?.set(idleOn, 1 + (s?.load ?? 0) * 0.5);
    const recFull = !!this.loop(emd ? "emd-full" : "alco-full")?.set(fullOn, 0.75 + (s?.load ?? 0) * 0.25);
    const recDiesel = recIdle && recFull;
    const recComp = !!this.loop("compressor")?.set(on && s.powered && s.compressor && !mute ? 0.3 : 0, 1, 0.3);
    const squealOn = on && s.brake > 0.3 && s.kmh > 1.5 && s.kmh < 25 && !mute;
    const recSqueal = !!this.loop("brake-squeal")?.set(squealOn ? 0.12 + Math.min(1, s.brake) * 0.15 : 0, 1, 0.2);
    if (electric) {
      const tap = variant === "tap";
      // Motor whine: pitch follows the wheels. The older DC motors whine lower and louder, with gear growl.
      const f = (tap ? 40 : 55) + s.speed * (tap ? 480 : 640);
      n.whine.frequency.setTargetAtTime(f, t, 0.1);
      n.whine2.frequency.setTargetAtTime(f * (tap ? 1.33 : 1.5), t, 0.1);
      n.whineBp.frequency.setTargetAtTime(f * 2.2, t, 0.1);
      const loud = variant === "emu" ? 0.6 : variant === "trainset" ? 0.7 : tap ? 1.4 : 1;
      set(n.whineGain.gain, !recMotor && s.powered && s.speed > 0.01 ? loud * (0.012 + s.load * 0.05) : 0);
      set(n.humGain.gain, !recHum && s.powered ? (tap ? 0.016 : 0.012) + s.load * 0.008 : 0);
      set(n.blowerGain.gain, !recHum && s.powered ? 0.02 + s.load * 0.03 : 0, 0.6);
      // Three-phase inverters "sing" in steps as the train gets going.
      const singing = !tap && variant !== "emu" && s.load > 0 && s.speed > 0.003 && s.speed < 0.32;
      const step = Math.floor((s.speed / 0.32) * 7);
      n.inverter.frequency.setTargetAtTime(330 * Math.pow(2, step / 6) * (1 + ((s.speed / 0.32) * 7 - step) * 0.12), t, 0.04);
      set(n.inverterGain.gain, singing && !recMotor ? 0.014 * (0.5 + s.load) : 0, 0.08);
      n.growl.frequency.setTargetAtTime(28 + s.speed * 160, t, 0.1);
      set(n.growlGain.gain, tap && s.powered && s.speed > 0.01 ? 0.02 + s.load * 0.03 : 0);
    } else {
      set(n.whineGain.gain, 0);
      set(n.inverterGain.gain, 0);
      set(n.growlGain.gain, 0);
      set(n.humGain.gain, 0);
      set(n.blowerGain.gain, diesel && s.powered ? 0.01 : 0, 0.6);
    }
    set(n.compGain.gain, !recComp && on && s.powered && s.compressor ? 0.05 : 0, 0.3);
    if (diesel && !recDiesel) {
      // Revs from idle to full with the notch; the beat is the cylinders firing. EMD two-strokes run faster.
      const rpm = s.powered ? 0.3 + s.load * 0.7 : 0;
      const f = emd ? 26 + rpm * 58 : 18 + rpm * 40;
      n.chug.frequency.setTargetAtTime(f, t, 0.4);
      n.chugSub.frequency.setTargetAtTime(f / 2, t, 0.4);
      n.chugLp.frequency.setTargetAtTime((emd ? 260 : 180) + rpm * (emd ? 520 : 380), t, 0.4);
      set(n.chugGain.gain, s.powered ? 0.05 + s.load * 0.04 : 0, 0.4);
      // The exhaust beat: the Alco's slow and deep, the EMD's quicker; it opens up and grows with the power.
      n.exLfo.frequency.setTargetAtTime(f, t, 0.4);
      n.exLp.frequency.setTargetAtTime((emd ? 320 : 240) + rpm * (emd ? 700 : 520), t, 0.4);
      set(n.exGain.gain, s.powered ? 0.16 + s.load * 0.2 : 0, 0.4);
      // The EMD turbocharger whistles loud under load; the Alco's is a quiet sigh.
      n.turbo.frequency.setTargetAtTime(emd ? 2600 + s.load * 2400 : 1500 + s.load * 1800, t, 0.8);
      set(n.turboGain.gain, s.powered ? s.load * (emd ? 0.02 : 0.008) : 0, 0.8);
    } else {
      set(n.chugGain.gain, 0);
      set(n.exGain.gain, 0);
      set(n.turboGain.gain, 0);
    }
    // Brake blocks squeal as the train slows below about 25 km/h with the brakes on.
    // Flange squeal through a turnout uses the same tones when there is no recording of it.
    const flanging = on && ctx.currentTime < this.flangeUntil && s.kmh > 5 && !this.bank?.has("flange-squeal");
    const squealing = (on && !recSqueal && s.brake > 0.3 && s.kmh > 1.5 && s.kmh < 25) || flanging;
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
    node.connect(g).connect(this.trainOut ?? this.master);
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
    src.connect(bp).connect(g).connect(this.trainOut ?? this.master);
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
  /**
   * The air horn, synthesised. With `hold`, it sounds until the returned stop(at) is called (the driver holding
   * the horn); otherwise for `dur` seconds.
   */
  private airHorn(freqs = [311, 392], dur = 0.95, drive = 2.4, vol = 0.1, hold = false): { stop: (at: number) => void } | null {
    if (!this.ctx || !this.master || this.muted) return null;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const oscs: OscillatorNode[] = [];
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
    if (!hold) {
      env.gain.setValueAtTime(vol, t + dur - 0.18);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    // Your own horn (held) is heard from the camera; another train's from its own place.
    shaper.connect(bp).connect(env).connect(hold ? (this.trainOut ?? this.master) : this.master);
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
        if (!hold) o.stop(t + dur + 0.05);
        oscs.push(o);
      }
    }
    return {
      stop: (at: number) => {
        env.gain.cancelScheduledValues(at);
        env.gain.setValueAtTime(vol, at);
        env.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
        for (const o of oscs) o.stop(at + 0.25);
      },
    };
  }

  /** The horn being held now: its stop, and when it started (a tap still sounds a short blast). */
  private hornVoice: { stop: (at: number) => void; started: number } | null = null;
  private hornSafety: ReturnType<typeof setTimeout> | null = null;

  /**
   * A recorded horn, held. It opens with one take's attack, then holds the note with long overlapping pieces of the
   * steady middles of every take in the file, each faded into the next, so a long press sounds like one long blast
   * (one short piece looped pulses, and sounds mechanical). Let go and it ends on the take's own dying-away tail.
   * Null when there is no recording for the slot.
   */
  private recordedHorn(id: SlotId): { stop: (at: number) => void } | null {
    if (!this.ctx || !this.bank) return null;
    const buf = this.bank.get(id);
    if (!buf) return null;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const takes = this.bank.takes(id);
    const all: [number, number][] = takes.length ? takes : [[0, buf.duration]];
    const first = this.bank.cut(id) ?? all[0];
    // A take's steady middle: well after its attack, well before it starts to die away (taken any closer to its ends,
    // each join dipped while the next piece was still swelling, a gap heard every second or so).
    const steady = ([a, b]: [number, number]): [number, number] => [a + 0.55, Math.max(a + 0.9, b - 0.5)];
    const vol = 0.7;
    // Long crossfades, so one piece is at full strength while the other comes in: no dip at the joins.
    const XF = 0.35;
    const FADE_IN = Float32Array.from({ length: 32 }, (_, i) => Math.sin((i / 31) * Math.PI / 2));
    const FADE_OUT = FADE_IN.slice().reverse();
    const out = ctx.createGain();
    out.gain.value = vol;
    out.connect(this.trainOut ?? this.master!);
    const srcs: AudioBufferSourceNode[] = [];
    // One piece of the recording: [offset, offset + dur) played at `at`, faded in and out over `fin` / `fout`.
    const piece = (at: number, offset: number, dur: number, fin: number, fout: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      // Equal-power fades: two pieces of the note are not in step, so straight fades would dip at each join.
      if (fin) g.gain.setValueCurveAtTime(FADE_IN, at, fin);
      else g.gain.setValueAtTime(1, at);
      g.gain.setValueCurveAtTime(FADE_OUT, at + dur - fout, fout);
      src.connect(g).connect(out);
      src.start(at, offset, dur);
      src.stop(at + dur + 0.05);
      srcs.push(src);
    };
    // The attack, from the start of the take into its steady part.
    const [, s1] = steady(first);
    piece(t0, first[0], s1 - first[0], 0, XF);
    // Then the held note, piece after piece (8 s at most: the horn lets go by itself then).
    let at = t0 + s1 - first[0] - XF;
    for (let k = 0; at < t0 + 8.5; k++) {
      const [a, b] = steady(all[(all.indexOf(first) + 1 + k) % all.length]);
      const dur = b - a;
      piece(at, a, dur, XF, XF);
      at += dur - XF;
    }
    return {
      stop: (end: number) => {
        // The held note fades as the take's own tail comes in.
        out.gain.cancelScheduledValues(end);
        out.gain.setValueAtTime(vol, end);
        out.gain.linearRampToValueAtTime(0, end + 0.12);
        for (const s of srcs) {
          try {
            s.stop(end + 0.15);
          } catch {
            // Already ended.
          }
        }
        const tail = ctx.createBufferSource();
        tail.buffer = buf;
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(0, end);
        tg.gain.linearRampToValueAtTime(vol, end + 0.08);
        tail.connect(tg).connect(this.trainOut ?? this.master!);
        const from = Math.max(first[0], first[1] - 0.45);
        tail.start(end, from, first[1] - from);
      },
    };
  }

  /**
   * The driver presses the horn: it sounds until hornstop (the horn let go). The recording if there is one (the
   * loco horns fall back on the recorded diesel horn), else the synthesised horn. At least about a second; a horn
   * held (or stuck) for 8 s lets go by itself.
   */
  private startHorn(id: SlotId, synth: () => { stop: (at: number) => void } | null) {
    if (!this.ctx || this.muted) return;
    this.releaseHorn(true);
    const voice = this.recordedHorn(id) ?? (id === "horn-wap7" || id === "horn-emd" ? this.recordedHorn("horn-alco") : null) ?? synth();
    if (!voice) return;
    this.hornVoice = { stop: voice.stop, started: this.ctx.currentTime };
    if (this.hornSafety) clearTimeout(this.hornSafety);
    this.hornSafety = setTimeout(() => this.releaseHorn(), 8000);
  }

  /** The horn let go: it dies away (not before about a second, so a tap is still a short blast). */
  private releaseHorn(now = false) {
    const v = this.hornVoice;
    if (!v || !this.ctx) return;
    this.hornVoice = null;
    if (this.hornSafety) {
      clearTimeout(this.hornSafety);
      this.hornSafety = null;
    }
    const t = this.ctx.currentTime;
    // A tap still sounds a proper short blast, about a second.
    v.stop(now ? t : Math.max(t, v.started + 0.9));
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

  /** Synthesised thunder: a sharp crack, then a low rumble that rolls and swells and dies away over seconds. */
  private thunder() {
    if (!this.ctx || !this.master || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 4 + Math.random() * 3;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Brown noise, its loudness rolling in uneven waves: the rumble bouncing off clouds and hills.
    let last = 0;
    const waves = [0.9 + Math.random() * 0.6, 2.1 + Math.random(), 4.3 + Math.random() * 2];
    for (let i = 0; i < len; i++) {
      const s = i / ctx.sampleRate;
      last = last * 0.985 + (Math.random() * 2 - 1) * 0.015;
      const roll = 0.55 + 0.25 * Math.sin(s * waves[0] * 6.28) + 0.2 * Math.sin(s * waves[1] * 6.28 + 1) * Math.sin(s * waves[2]);
      const env = Math.min(1, s * 8) * Math.pow(1 - s / dur, 1.6);
      d[i] = last * 9 * roll * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(160, t + dur);
    const g = ctx.createGain();
    g.gain.value = 0.55;
    src.connect(lp).connect(g).connect(this.master);
    src.start(t);
    // The crack at the start.
    this.hiss(0.35, 0.09, 2600, 500);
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
