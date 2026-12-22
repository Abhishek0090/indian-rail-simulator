import { storedNumber, storedText } from "@/lib/stored";

/**
 * Achievements: badges earned on this device, each unlocking once (with a message in the cab) and shown in the
 * menu (Achievements). The engine reports what happens (a perfect stop, a horn at a crossing, a finished duty);
 * this keeps the counts and the badges in local storage.
 */
export const ACHIEVEMENTS = [
  { id: "first", title: "First Duty", desc: "Finish a duty" },
  { id: "bullseye", title: "Bullseye", desc: "Stop within 2 m of the marker" },
  { id: "precision", title: "Precision Driver", desc: "25 perfect stops in all" },
  { id: "ontime", title: "Right on Time", desc: "10 on-time arrivals in all" },
  { id: "clean", title: "Clean Sheet", desc: "A duty with no bad stop and no overspeed trip" },
  { id: "night", title: "Night Owl", desc: "Finish a duty after dark" },
  { id: "monsoon", title: "Monsoon Master", desc: "Finish a duty in the rain" },
  { id: "fog", title: "Through the Fog", desc: "Finish a duty in fog" },
  { id: "ghat", title: "Ghat Climber", desc: "Finish a duty on the Bhor Ghat" },
  { id: "explorer", title: "Explorer", desc: "Finish a duty on every route" },
  { id: "collector", title: "Loco Collector", desc: "Finish duties with 6 different engines" },
  { id: "century", title: "160 Club", desc: "Reach 160 km/h" },
  { id: "survivor", title: "Keep Calm", desc: "Finish a duty that had a breakdown" },
  { id: "horn", title: "Horn Hero", desc: "Sound the horn at 50 level crossings" },
  { id: "local", title: "Mumbai Local", desc: "Finish a duty on the Mumbai local" },
] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number]["id"];

/** The badges earned (their ids, comma separated). */
export const achievedPref = storedText("indian-train-yatra:yatra-achievements");
/** Running totals for the badges that count. */
export const perfectStops = storedNumber("indian-train-yatra:yatra-ach-perfect");
export const onTimeArrivals = storedNumber("indian-train-yatra:yatra-ach-ontime");
export const hornCrossings = storedNumber("indian-train-yatra:yatra-ach-horn");
/** Routes and engines a duty has been finished on (comma separated). */
const routesDone = storedText("indian-train-yatra:yatra-ach-routes");
const locosDone = storedText("indian-train-yatra:yatra-ach-locos");

const list = (s: string) => new Set(s.split(",").filter(Boolean));

/** The ids earned so far. */
export function achieved() {
  return list(achievedPref.get());
}

/** Earns a badge: true if it is new (then the caller tells the player). */
export function unlock(id: AchievementId) {
  const have = achieved();
  if (have.has(id)) return false;
  have.add(id);
  achievedPref.set([...have].join(","));
  return true;
}

/** Adds one to a running total and returns the new total. */
export function bump(total: typeof perfectStops) {
  total.set(total.get() + 1);
  return total.get();
}

/** Notes a finished duty's route and engine; returns how many different of each there have been. */
export function noteDuty(route: string, loco: string) {
  const r = list(routesDone.get());
  r.add(route);
  routesDone.set([...r].join(","));
  const l = list(locosDone.get());
  l.add(loco);
  locosDone.set([...l].join(","));
  return { routes: r.size, locos: l.size };
}

export function achievementTitle(id: AchievementId) {
  return ACHIEVEMENTS.find((a) => a.id === id)?.title ?? id;
}
