/**
 * Traffic, signalling and train protection for a duty.
 *
 * Signals have their Indian Railways roles: at each station a Distant (warning of the Home), the Home (before the
 * platform) and the Starter (off the platform end); between stations Automatic signals, marked with an "A" plate.
 * Aspects come from block occupancy: a signal is red while a train is in the block it protects, yellow when the
 * next block is occupied, double yellow the one after. The trains ahead are real: they run to line speed, stop at
 * their halts, and a freight pulls into a loop to let you pass.
 *
 * Kavach (train protection) watches the braking curve to the next red signal and the next lower limit, warns,
 * and brakes the train itself if the driver does not.
 */

export type SignalKind = "distant" | "home" | "starter" | "auto";
export type Weather = "clear" | "rain" | "fog";

export interface TrafficTrain {
  id: number;
  kind: "emu" | "express" | "freight";
  /** Line position of its front. */
  front: number;
  len: number;
  /** m/s. */
  v: number;
  vmax: number;
  acc: number;
  dec: number;
  /** Where its front stops, in order. */
  stops: number[];
  stopIdx: number;
  dwellT: number;
  /** A loop it pulls into to let you pass: the points at `from`, standing with its front at `to`. */
  loop: { from: number; to: number } | null;
  /** Wholly in the loop, off your line. */
  inLoop: boolean;
  /** Arrived at the terminus and gone to the sidings. */
  gone: boolean;
  /** Standing at the terminus: goes to the sidings when its dwell ends. */
  ends?: boolean;
  dest: string;
}

/** What Kavach shows in the cab. */
export interface KavachInfo {
  on: boolean;
  /** Speed allowed now, km/h. */
  permitted: number;
  /** The target it is braking towards: a speed at a distance. */
  target: { kmh: number; dist: number; what: "signal" | "limit" } | null;
  state: "normal" | "warn" | "brake";
}

/** How fast a train may run now to brake to vT (m/s) within d metres at a m/s². */
export const brakeCurve = (vT: number, d: number, a: number) => Math.sqrt(vT * vT + 2 * a * Math.max(0, d));

/** The span of your line a traffic train occupies, or null when it is off it (in a loop, gone). */
export function mainSpan(t: TrafficTrain): [number, number] | null {
  if (t.gone || t.inLoop) return null;
  const rear = t.front - t.len;
  if (t.loop && t.front > t.loop.from) {
    // Running into the loop: only the part still behind the points is on your line.
    return rear < t.loop.from ? [rear, t.loop.from] : null;
  }
  return [rear, t.front];
}

/** Moves a traffic train for dt seconds. leaderRear: the rear of the next train ahead of it on your line. */
export function stepTrain(t: TrafficTrain, dt: number, limitKmh: (p: number) => number, leaderRear: number | null, lineEnd: number) {
  if (t.gone) return;
  if (t.dwellT > 0) {
    t.dwellT -= dt;
    t.v = 0;
    if (t.dwellT <= 0 && t.ends) t.gone = true;
    return;
  }
  // Where it has to be stopped by: its next stop, the end of its loop, or well short of the train ahead.
  let stopAt = Infinity;
  if (t.stopIdx < t.stops.length) stopAt = t.stops[t.stopIdx];
  if (t.loop) stopAt = Math.min(stopAt, t.loop.to);
  if (leaderRear !== null) stopAt = Math.min(stopAt, leaderRear - 450);
  const allowed = Math.min(t.vmax, limitKmh(t.front) / 3.6, brakeCurve(0.3, stopAt - t.front, t.dec * 0.85));
  if (t.v < allowed) t.v = Math.min(allowed, t.v + t.acc * dt);
  else t.v = Math.max(allowed, t.v - t.dec * dt);
  t.front += t.v * dt;
  if (t.loop && !t.inLoop && t.front - t.len > t.loop.from) t.inLoop = true;
  if (t.stopIdx < t.stops.length && t.front >= t.stops[t.stopIdx] - 4 && t.v < 0.8) {
    t.v = 0;
    const last = t.stops[t.stopIdx] >= lineEnd - 50;
    t.dwellT = last ? 45 : t.kind === "emu" ? 18 : 30;
    t.stopIdx++;
    // At the terminus it clears off to the sidings after the passengers are out.
    if (last) t.ends = true;
  }
}

// ---- Timetabled trains on the other lines --------------------------------------------------------

/** A timetabled train on another line: where it is, when, from its schedule. */
export interface OtherTrain {
  id: number;
  /** Train number, or "" for a local. */
  no: string;
  name: string;
  kind: "emu" | "express" | "passenger" | "freight" | "vb";
  /** +1 runs the way you run (towards higher line positions), -1 comes the other way. */
  dir: 1 | -1;
  /** Which line: the other main line, or (Mumbai) a fast line. */
  lane: "down" | "fast-same" | "fast-other";
  /** Destination for the boards. */
  dest: string;
  len: number;
  /** Its run as legs: moving from p0 to p1 between t0 and t1 (duty seconds), or standing (p0 = p1). */
  legs: { t0: number; t1: number; p0: number; p1: number }[];
  /** Crossed you already (for the note on passing). */
  told?: boolean;
  /** Has sounded its horn coming past you. */
  horned?: boolean;
}

/** Where a timetabled train is at duty time t: its front, and whether it is moving; null when not on the line. */
export function otherAt(tr: OtherTrain, t: number): { p: number; moving: boolean } | null {
  const legs = tr.legs;
  if (!legs.length || t < legs[0].t0 || t > legs[legs.length - 1].t1) return null;
  for (const l of legs) {
    if (t > l.t1) continue;
    if (l.p0 === l.p1) return { p: l.p0, moving: false };
    // Gathering speed out of a stop and braking into the next one.
    const u = (t - l.t0) / Math.max(1, l.t1 - l.t0);
    const e = u * u * (3 - 2 * u);
    return { p: l.p0 + (l.p1 - l.p0) * e, moving: true };
  }
  return null;
}

/**
 * Builds a train's run from one end of the line to the other: departing at dep (duty seconds), running at the
 * line's speed (speedAt, m/s, by line position) capped at vmax, standing dwell seconds at each stop.
 */
export function scheduleRun(o: {
  dir: 1 | -1;
  dep: number;
  from: number;
  to: number;
  stops: number[];
  vmax: number;
  dwell: number;
  speedAt: (p: number) => number;
}): OtherTrain["legs"] {
  const legs: OtherTrain["legs"] = [];
  let t = o.dep;
  let p = o.from;
  const runTo = (q: number) => {
    let time = 0;
    const step = 50;
    const a = Math.min(p, q);
    const b = Math.max(p, q);
    for (let x = a; x < b; x += step) time += Math.min(step, b - x) / Math.max(4, Math.min(o.vmax, o.speedAt(x)));
    // Time lost getting up to speed and braking again (the eased run covers it).
    time *= 1.25;
    legs.push({ t0: t, t1: t + time, p0: p, p1: q });
    t += time;
    p = q;
  };
  const ordered = [...o.stops].filter((s) => (s - o.from) * o.dir > 0 && (o.to - s) * o.dir > 0).sort((x, y) => (x - y) * o.dir);
  for (const s of ordered) {
    runTo(s);
    legs.push({ t0: t, t1: t + o.dwell, p0: s, p1: s });
    t += o.dwell;
  }
  runTo(o.to);
  return legs;
}
