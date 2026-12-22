import { storedText } from "@/lib/stored";

import { ROUTES } from "./routes";

/**
 * Missions: three a day, the same for everyone on that date (picked from the date), each paying coins once when
 * a duty that meets it is finished. The engine hands over a summary of the finished duty; this checks it against
 * today's missions and keeps the ones done (in local storage, with the date, so a new day starts fresh).
 */
export interface DutySummary {
  route: string;
  kind: "emu" | "electric" | "diesel" | "trainset";
  freight: boolean;
  grade: string;
  stops: number;
  perfect: number;
  onTime: number;
  overshoots: number;
  overspeed: number;
  /** Fares taken on this duty, rupees. */
  fares: number;
  comfort: number;
  weather: string;
  night: boolean;
}

interface MissionDef {
  id: string;
  title: (day: number) => string;
  reward: number;
  check: (s: DutySummary, day: number) => boolean;
}

/** The route a day's route mission names (Mumbai local aside: it has its own). */
const dayRoute = (day: number) => {
  const r = ROUTES.filter((x) => !x.emu);
  return r[day % r.length];
};

const POOL: MissionDef[] = [
  { id: "fares", title: () => "Take ₹8,000 in fares on one duty", reward: 60, check: (s) => !s.freight && s.fares >= 8000 },
  { id: "smooth", title: () => "Finish a passenger duty with ride comfort 95% or more", reward: 60, check: (s) => !s.freight && s.comfort >= 95 },
  { id: "perfect", title: () => "Make 2 perfect stops on one duty (1 on a one-halt run)", reward: 50, check: (s) => s.stops > 0 && s.perfect >= Math.min(2, s.stops) },
  { id: "ontime", title: () => "Arrive on time at every halt of a duty", reward: 80, check: (s) => s.stops > 0 && s.onTime >= s.stops },
  { id: "clean", title: () => "Finish a duty with no bad stop and no overspeed trip", reward: 60, check: (s) => s.overshoots === 0 && s.overspeed === 0 },
  { id: "grade", title: () => "Get grade A or better on a duty", reward: 70, check: (s) => s.grade === "A" || s.grade === "A+" },
  { id: "night", title: () => "Finish a duty after dark", reward: 50, check: (s) => s.night },
  { id: "rain", title: () => "Finish a duty in the monsoon rain", reward: 50, check: (s) => s.weather === "rain" },
  { id: "route", title: (d) => `Finish a duty on ${dayRoute(d).name}`, reward: 70, check: (s, d) => s.route === dayRoute(d).id },
  { id: "freight", title: () => "Finish a duty with a goods train", reward: 60, check: (s) => s.freight },
  { id: "local", title: () => "Finish a duty on the Mumbai local", reward: 50, check: (s) => s.kind === "emu" },
  { id: "diesel", title: () => "Finish a duty with a diesel engine", reward: 50, check: (s) => s.kind === "diesel" },
  { id: "vb", title: () => "Finish a duty on the Vande Bharat", reward: 50, check: (s) => s.kind === "trainset" },
];

/** Missions done today: "YYYY-MM-DD|id,id". */
export const missionsPref = storedText("indian-train-yatra:yatra-missions");

/** Today's date on this device, and a day number for picking. */
function today() {
  const d = new Date();
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return { key, day };
}

/** Three different missions for the day, from a small random generator seeded with the day number. */
function pick(day: number) {
  let s = (day * 2654435761) >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const left = [...POOL];
  const out: MissionDef[] = [];
  while (out.length < 3) out.push(left.splice(Math.floor(rnd() * left.length), 1)[0]);
  return out;
}

function doneToday(key: string) {
  const [k, ids = ""] = missionsPref.get().split("|");
  return new Set(k === key ? ids.split(",").filter(Boolean) : []);
}

/** Today's missions, for the menu. */
export function todaysMissions() {
  const { key, day } = today();
  const done = doneToday(key);
  return pick(day).map((m) => ({ id: m.id, title: m.title(day), reward: m.reward, done: done.has(m.id) }));
}

/** Checks a finished duty against today's missions: the ones it completes now (each pays once a day). */
export function checkMissions(s: DutySummary) {
  const { key, day } = today();
  const done = doneToday(key);
  const now: { title: string; reward: number }[] = [];
  for (const m of pick(day)) {
    if (done.has(m.id) || !m.check(s, day)) continue;
    done.add(m.id);
    now.push({ title: m.title(day), reward: m.reward });
  }
  if (now.length) missionsPref.set(`${key}|${[...done].join(",")}`);
  return now;
}
