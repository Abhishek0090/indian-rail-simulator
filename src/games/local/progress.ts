import { storedNumber, storedText } from "@/lib/stored";

import { routeById, ROUTES, type RouteDef, type Service } from "./routes";
import { type CoachId, COACHES, type CoachLivery, LOCOS, type LocoId, orderCoaches, PRESETS, type Rake } from "./trains";

/** Indian Rail Simulator picks on the title screen, kept on the device. */

export const routePref = storedNumber("indian-train-yatra:yatra-route");
/** Mumbai: 0 fast local, 1 slow local. Other routes: index into the route's real trains, or past them for the all-stops passenger. */
export const servicePref = storedNumber("indian-train-yatra:yatra-service");
/**
 * A duty in progress, saved every few seconds while you drive (JSON, see LocalGame.saveProgress), so it can be
 * picked up again later: empty once the duty is complete.
 */
export const resumePref = storedText("indian-train-yatra:yatra-resume");
/** Set by the menu's Resume button: the duty about to start picks up the saved one. */
export const resumeNext = { on: false };

/** Which way a duty started from the menu runs: 0 up (the route as listed, the default), 1 down (back the other way). */
export const directionPref = storedNumber("indian-train-yatra:yatra-direction", 0);

/** What makes a duty the same duty: the route, the train, the service, the time of day and the direction. */
export function dutyKey() {
  const r = selectedRoute();
  return `${r.id}|${JSON.stringify(selectedRake(r))}|${servicePref.get()}|${timePref.get()}|${directionPref.get()}`;
}

/** The saved duty, when it is the one the menu would start now (else null). */
export function savedDuty(): SavedDuty | null {
  try {
    const s = JSON.parse(resumePref.get() || "null") as SavedDuty | null;
    return s && s.key === dutyKey() ? s : null;
  } catch {
    return null;
  }
}

export interface SavedDuty {
  key: string;
  duty: number;
  up: boolean;
  fast: boolean;
  t: number;
  pos: number;
  next: number;
  points: number;
  carried: number;
  passengers: number;
  /** Ticket money taken this shift, rupees, and the ride comfort, 0-100 (older saves have neither). */
  revenue?: number;
  comfort?: number;
  /** The shift's fares when this duty began (for the fares mission). */
  revenueStart?: number;
  /** The engine after an engine change on the way, and the halt it is still due at (-1: none left). */
  loco?: string;
  locoLivery?: string;
  changeAt?: number;
  dutyPoints: number;
  rating: number;
  stats: { perfect: number; onTime: number; late: number; overshoots: number; overspeed: number };
  halts: unknown[];
  traffic: unknown[];
  /** Standing at a platform when saved: the dwell left, whether the guard had rung, and the bankers on. */
  dwell?: { t: number; guardReady: boolean };
  banker?: boolean;
  /** The next halt's announcements already heard (the train's and the platform's), so they are not read again. */
  announced?: number;
  paHalt?: number;
  /** For the menu: the next halt and the clock, as saved. */
  nextHalt: string;
  clock: string;
}

/** Index into PRESETS, or PRESETS.length for the custom rake. */
export const presetPref = storedNumber("indian-train-yatra:yatra-preset");
/** Custom rake: engine, its livery, coach family and livery, and the coach counts. */
export const locoPref = storedNumber("indian-train-yatra:yatra-loco");
export const locoLiveryPref = storedNumber("indian-train-yatra:yatra-loco-livery");
export const coachLiveryPref = storedNumber("indian-train-yatra:yatra-coach-livery");
/** Coach counts, 6 bits each in COACHES order. Default: 2 power cars, 2 general, 6 sleeper, 4 AC 3-tier, a pantry. */
export const countsPref = storedNumber("indian-train-yatra:yatra-counts2", 17850498);
/** Counts of the coach types after the first eight (one number holds eight exactly: 64^8 is past 2^53). */
export const countsPref2 = storedNumber("indian-train-yatra:yatra-counts3", 0);

/** Career: coins and experience earned on completed duties, and how many duties you have done. */
export const coinsPref = storedNumber("indian-train-yatra:yatra-coins");
export const xpPref = storedNumber("indian-train-yatra:yatra-xp");
export const dutiesPref = storedNumber("indian-train-yatra:yatra-duties");
/**
 * Settings: station announcements. 0 off; 1 full (the tune, the voice reading them and the recorded platform
 * announcements); 2 the tune only, at each station. Off unless changed (a new key, so a choice saved under an older
 * default is not carried over).
 */
export const voicePref = storedNumber("indian-train-yatra:yatra-voice-4", 0);
export const ANNOUNCE_MODES = ["Off", "Tune only", "Full"] as const;
/** ANNOUNCE_MODES order on screen to the stored value. */
export const ANNOUNCE_VALUE = [0, 2, 1] as const;
/** The announcer's voice: 0 a woman's, 1 a man's. */
export const announcerPref = storedNumber("indian-train-yatra:yatra-announcer");
// Chase by default (a new key, so an older saved choice is not carried over); Settings can pick the cab.
export const startViewPref = storedNumber("indian-train-yatra:yatra-start-view-3", 1);
/** Realistic mode (1 on): the start-up routine, main reservoir pressure and wheel slip. */
export const realisticPref = storedNumber("indian-train-yatra:yatra-realistic");
/** The route map while driving (1 shown, the default). */
export const mapPref = storedNumber("indian-train-yatra:yatra-map", 1);
/**
 * Driving lessons: 2 automatic (the default: on for a player with no duty done yet), 1 on, 0 off. A guided drive;
 * they turn themselves off at the end.
 */
export const lessonsPref = storedNumber("indian-train-yatra:yatra-lessons", 2);
/** Whether the lessons run: on, or automatic for a new player. */
export const lessonsOn = (duties: number) => lessonsPref.get() === 1 || (lessonsPref.get() === 2 && duties === 0);
/** How the time of day passes during a run: 0 real time, 1 fast (20x: an hour of sky every 3 minutes). */
export const timeFlowPref = storedNumber("indian-train-yatra:yatra-time-flow");
/** Breakdowns (1 on, the default): now and then a failure on the way, at most one a duty (never in free roam). */
export const failuresPref = storedNumber("indian-train-yatra:yatra-failures", 1);
/** Situations and the control radio (1 on, the default): overtaken in a loop, the alarm chain, a platform change, running late. */
export const situationsPref = storedNumber("indian-train-yatra:yatra-situations", 1);
/** Ghost race (1 on, the default): your best run of the same duty replayed as a see-through engine. */
export const ghostRacePref = storedNumber("indian-train-yatra:yatra-ghost-race", 1);
/** Festival decorations: 0 by the date, 1 off, 2 Diwali, 3 Holi, 4 Christmas, 5 Independence Day. */
export const festivalPref = storedNumber("indian-train-yatra:yatra-festival");
/** Events on the way (1 on, the default): cattle or trespassers on the line, a fallen tree or boulders ahead. */
export const eventsPref = storedNumber("indian-train-yatra:yatra-events", 1);
/** A loco-hauled duty starts with the engine ahead of its coaches, to back on and couple up (1, the default) or coupled (0). */
export const couplingPref = storedNumber("indian-train-yatra:yatra-coupling", 1);
/** An engine change at a big station on about half the loco-hauled duties (1, the default) or never (0). */
export const engineChangePref = storedNumber("indian-train-yatra:yatra-engine-change", 1);
/** Free roam (1 on): no timetable pressure and no score lost: signals clear, halts optional. */
export const freeRoamPref = storedNumber("indian-train-yatra:yatra-free-roam");
/** Weather: 0 Auto (by the line and the hour), 1 Clear, 2 Monsoon rain, 3 Fog. */
export const weatherPref = storedNumber("indian-train-yatra:yatra-weather");
export const WEATHERS = ["Auto", "Clear", "Rain", "Fog"] as const;
/** Time of day: 0 Auto (the timetable's hour), 1 Day, 2 Night. */
export const timePref = storedNumber("indian-train-yatra:yatra-time");
export const TIMES = ["Auto", "Day", "Night"] as const;

/**
 * A duty's start (seconds of the day) for the chosen time of day: Day moves a start outside daylight to 10:00,
 * Night moves a daytime start to 21:00 (same minutes past the hour); Auto keeps the timetable's hour.
 */
export function startForTime(start: number, tod = Math.round(timePref.get())) {
  const hour = (start / 3600) % 24;
  const past = start % 3600;
  if (tod === 1 && (hour < 7 || hour >= 16.5)) return 10 * 3600 + past;
  if (tod === 2 && hour >= 5.5 && hour < 19.5) return 21 * 3600 + past;
  return start;
}
/** Kavach train protection in the cab (1 on, the default). */
export const kavachPref = storedNumber("indian-train-yatra:yatra-kavach", 1);
/**
 * Graphics: 0 Auto (the default: by the device, see autoLevel), 1 Low, 2 Medium, 3 High, 4 Ultra (High with
 * post-processing and sharper shadows; only when picked). A level picked is kept.
 */
export const graphicsPref = storedNumber("indian-train-yatra:yatra-graphics", 0);
export const GRAPHICS = ["Auto", "Low", "Medium", "High", "Ultra"] as const;
/** Sharpness (Medium graphics and up): 0 Off, 1 Low (the default), 2 High: a contrast-adaptive sharpen as the last step. */
export const sharpPref = storedNumber("indian-train-yatra:yatra-sharpness", 1);
export const SHARPNESS = ["Off", "Low", "High"] as const;
/** The graphics level in use: 1 Low, 2 Medium, 3 High, 4 Ultra. */
export function graphicsLevel(): 1 | 2 | 3 | 4 {
  const p = Math.round(graphicsPref.get());
  return p >= 1 && p <= 4 ? (p as 1 | 2 | 3 | 4) : autoLevel();
}

/**
 * Auto: High, except on a genuinely weak device (2 cores or 2 GB of memory), which starts at Medium. Either way
 * it lightens itself if frames run slow, and comes back as they recover.
 */
function autoLevel(): 2 | 3 {
  if (typeof navigator === "undefined") return 3;
  const cores = navigator.hardwareConcurrency || 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 2 || memory <= 2 ? 2 : 3;
}

/** The main menu asks the title-screen demo for a close, slowly turning look at the train (a showroom). */
export const menuCamera = { showroom: false };

/** Indian Railways driver grades, by experience earned. */
export const RANKS: { xp: number; name: string }[] = [
  { xp: 0, name: "Trainee Loco Pilot" },
  { xp: 2500, name: "Assistant Loco Pilot" },
  { xp: 8000, name: "Loco Pilot (Goods)" },
  { xp: 20000, name: "Loco Pilot (Passenger)" },
  { xp: 45000, name: "Loco Pilot (Mail/Express)" },
  { xp: 90000, name: "Senior Loco Pilot" },
];

/** Rank for an amount of experience: its level (1-based), name, and progress to the next rank (0..1). */
export function rankOf(xp: number) {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
  const next = RANKS[i + 1];
  const progress = next ? (xp - RANKS[i].xp) / (next.xp - RANKS[i].xp) : 1;
  return { level: i + 1, name: RANKS[i].name, next: next?.name ?? null, toNext: next ? next.xp - xp : 0, progress };
}

/** Engines you can put on a custom rake (the EMU is Mumbai only). */
/** Appended in order, so the engine picked on the device keeps its meaning. */
export const CUSTOM_LOCOS: LocoId[] = ["wap7", "wag9", "wdm3a", "t18", "wap5", "wap4", "wag7", "wag12", "wdp4d", "wdg4"];
export const COACH_LIVERIES: { id: CoachLivery; name: string }[] = [
  { id: "red", name: "LHB red-grey" },
  { id: "blue", name: "LHB blue-grey" },
  { id: "icf", name: "ICF blue (classic)" },
  { id: "rajdhani", name: "Rajdhani red and gold" },
];

/** Coach types counted in the first number; the rest are in the second. */
const FIRST_NUMBER = 8;

/** The coach counts from the two stored numbers. */
export function decodeCounts(n: number, n2 = 0) {
  const out: Partial<Record<CoachId, number>> = {};
  COACHES.forEach((c, i) => (out[c.id] = i < FIRST_NUMBER ? (Math.floor(n / 64 ** i) % 64) | 0 : (Math.floor(n2 / 64 ** (i - FIRST_NUMBER)) % 64) | 0));
  return out;
}

/** The coach counts as the two stored numbers. */
export function encodeCounts(counts: Partial<Record<CoachId, number>>): [number, number] {
  const part = (i: number) => Math.max(0, Math.min(63, counts[COACHES[i].id] ?? 0));
  let a = 0;
  let b = 0;
  COACHES.forEach((_, i) => {
    if (i < FIRST_NUMBER) a += part(i) * 64 ** i;
    else b += part(i) * 64 ** (i - FIRST_NUMBER);
  });
  return [a, b];
}

/** Saves the coach counts picked in the Garage. */
export function saveCounts(counts: Partial<Record<CoachId, number>>) {
  const [a, b] = encodeCounts(counts);
  countsPref.set(a);
  countsPref2.set(b);
}

export function selectedRoute(): RouteDef {
  return ROUTES[Math.round(routePref.get())] ?? ROUTES[0];
}

export function customRake(): Rake {
  const loco = CUSTOM_LOCOS[Math.round(locoPref.get())] ?? "wap7";
  const lv = LOCOS[loco].liveries;
  const livery = COACH_LIVERIES[Math.round(coachLiveryPref.get())]?.id ?? "red";
  const coaches = orderCoaches(decodeCounts(countsPref.get(), countsPref2.get()));
  return { loco, locoLivery: lv[Math.round(locoLiveryPref.get())]?.id ?? lv[0].id, family: livery === "icf" ? "icf" : "lhb", livery, coaches: coaches.length ? coaches : ["eog", "sl", "sl", "eog"] };
}

/** Index of the Vande Bharat set among the ready-made trains. */
export const VB_PRESET = PRESETS.findIndex((p) => p.rake.loco === "t18");

/**
 * What the service pick means on a route: a real train, or none (the all-stops passenger; on the Mumbai
 * suburban, the fast or slow local).
 */
export function pickService(route: RouteDef, pick = Math.round(servicePref.get())): { train: Service | null; allStops: boolean } {
  if (route.emu) return { train: null, allStops: pick === 1 };
  const i = Math.max(0, Math.min(route.trains.length, pick));
  return { train: route.trains[i] ?? null, allStops: i >= route.trains.length };
}

/** The train for a route: the EMU in Mumbai, a Vande Bharat service's set, otherwise the preset or custom rake. */
export function selectedRake(route = selectedRoute()): Rake {
  if (route.emu) return { loco: "emu", locoLivery: "cr", family: "lhb", livery: "red", coaches: [] };
  if (pickService(route).train?.vb) return PRESETS[VB_PRESET].rake;
  const i = Math.round(presetPref.get());
  return i >= 0 && i < PRESETS.length ? PRESETS[i].rake : customRake();
}

export { routeById };
