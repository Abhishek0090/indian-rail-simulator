import { storedNumber } from "@/lib/stored";

import { routeById, ROUTES, type RouteDef, type Service } from "./routes";
import { type CoachId, COACHES, type CoachLivery, LOCOS, type LocoId, orderCoaches, PRESETS, type Rake } from "./trains";

/** Indian Rail Simulator picks on the title screen, kept on the device. */

export const routePref = storedNumber("indian-train-yatra:yatra-route");
/** Mumbai: 0 fast local, 1 slow local. Other routes: index into the route's real trains, or past them for the all-stops passenger. */
export const servicePref = storedNumber("indian-train-yatra:yatra-service");
/** Index into PRESETS, or PRESETS.length for the custom rake. */
export const presetPref = storedNumber("indian-train-yatra:yatra-preset");
/** Custom rake: engine, its livery, coach family and livery, and the coach counts. */
export const locoPref = storedNumber("indian-train-yatra:yatra-loco");
export const locoLiveryPref = storedNumber("indian-train-yatra:yatra-loco-livery");
export const coachLiveryPref = storedNumber("indian-train-yatra:yatra-coach-livery");
/** Coach counts, 6 bits each in COACHES order. Default: 2 power cars, 2 general, 6 sleeper, 4 AC 3-tier, a pantry. */
export const countsPref = storedNumber("indian-train-yatra:yatra-counts2", 17850498);

/** Career: coins and experience earned on completed duties, and how many duties you have done. */
export const coinsPref = storedNumber("indian-train-yatra:yatra-coins");
export const xpPref = storedNumber("indian-train-yatra:yatra-xp");
export const dutiesPref = storedNumber("indian-train-yatra:yatra-duties");
/** Settings: station announcements read aloud (1 on), and the camera a duty starts in (0 cab, 1 chase). */
export const voicePref = storedNumber("indian-train-yatra:yatra-voice", 1);
// Chase by default (a new key, so an older saved choice is not carried over); Settings can pick the cab.
export const startViewPref = storedNumber("indian-train-yatra:yatra-start-view-3", 1);
/** Realistic mode (1 on): the start-up routine, main reservoir pressure and wheel slip. */
export const realisticPref = storedNumber("indian-train-yatra:yatra-realistic");
/** Graphics: 0 Auto (High), 1 Low, 2 Medium, 3 High (the default). Phones get full quality too. */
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
export const graphicsPref = storedNumber("indian-train-yatra:yatra-graphics", 3);
export const GRAPHICS = ["Auto", "Low", "Medium", "High"] as const;
/** The graphics level in use: 1 Low, 2 Medium, 3 High. */
export function graphicsLevel(): 1 | 2 | 3 {
  const p = Math.round(graphicsPref.get());
  return p >= 1 && p <= 3 ? (p as 1 | 2 | 3) : 3;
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
];

export function decodeCounts(n: number) {
  const out: Partial<Record<CoachId, number>> = {};
  COACHES.forEach((c, i) => (out[c.id] = (Math.floor(n / 64 ** i) % 64) | 0));
  return out;
}

export function encodeCounts(counts: Partial<Record<CoachId, number>>) {
  return COACHES.reduce((sum, c, i) => sum + Math.max(0, Math.min(63, counts[c.id] ?? 0)) * 64 ** i, 0);
}

export function selectedRoute(): RouteDef {
  return ROUTES[Math.round(routePref.get())] ?? ROUTES[0];
}

export function customRake(): Rake {
  const loco = CUSTOM_LOCOS[Math.round(locoPref.get())] ?? "wap7";
  const lv = LOCOS[loco].liveries;
  const livery = COACH_LIVERIES[Math.round(coachLiveryPref.get())]?.id ?? "red";
  const coaches = orderCoaches(decodeCounts(countsPref.get()));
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
