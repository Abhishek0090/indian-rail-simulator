import { storedText } from "@/lib/stored";
import type { RouteId } from "./routes";

/**
 * Career mode: a driver's way up from Assistant Loco Pilot to Senior Loco Pilot. Each grade has three named duties
 * (a route, the service and the rake, now and then the weather or the hour); pass all three (grade B or better at
 * the end of the duty) and you are promoted, and the next grade's duties open. A logbook counts every duty driven.
 */

export interface CareerDuty {
  id: string;
  title: string;
  sub: string;
  route: RouteId;
  /** The real train (its number on the route), or a service index (99: the all-stops passenger or a freight). */
  no?: number;
  service?: number;
  preset?: string;
  /** 1 clear, 2 monsoon rain, 3 fog (as weatherPref). */
  weather?: 1 | 2 | 3;
  /** 1 day, 2 night (as timePref). */
  time?: 1 | 2;
}

export interface CareerGrade {
  title: string;
  /** What the grade drives. */
  drives: string;
  duties: CareerDuty[];
}

export const GRADES: CareerGrade[] = [
  {
    title: "Assistant Loco Pilot",
    drives: "Mumbai locals and passenger trains",
    duties: [
      { id: "alp-local", title: "Your first local", sub: "Slow local, Kalyan → CSMT", route: "mumbai", service: 1 },
      { id: "alp-plains", title: "Passenger on the plains", sub: "All-stops passenger, Delhi → Agra", route: "agra", service: 99, preset: "mail" },
      { id: "alp-rush", title: "Rush-hour fast local", sub: "Fast local, Kalyan → CSMT", route: "mumbai", service: 0 },
    ],
  },
  {
    title: "Loco Pilot (Goods)",
    drives: "Freight trains",
    duties: [
      { id: "goods-agra", title: "Goods to Agra", sub: "WAG-9 + 40 wagons on the plains", route: "agra", service: 99, preset: "freight" },
      { id: "goods-konkan", title: "Goods on the Konkan", sub: "Wagons through the tunnels to Goa", route: "konkan", service: 99, preset: "freight" },
      { id: "goods-ghat", title: "Heavy freight over the Bhor Ghat", sub: "WAG-12B + 50 wagons, bankers behind", route: "ghat", service: 99, preset: "heavy-freight" },
    ],
  },
  {
    title: "Loco Pilot (Passenger)",
    drives: "Mail and express trains",
    duties: [
      { id: "pass-godan", title: "11055 Godan Express", sub: "Kalyan → Nashik Road over the Thal Ghat", route: "nashik", no: 11055, preset: "mail" },
      { id: "pass-goa", title: "12779 Goa Express", sub: "Past the Dudhsagar falls", route: "dudhsagar", no: 12779, preset: "mail" },
      { id: "pass-night", title: "Night mail on the Konkan", sub: "10103 Mandovi Express after dark", route: "konkan", no: 10103, preset: "mail", time: 2 },
    ],
  },
  {
    title: "Loco Pilot (Mail/Express)",
    drives: "Superfast expresses",
    duties: [
      { id: "sf-deccan", title: "12123 Deccan Queen", sub: "Mumbai → Pune up the Bhor Ghat", route: "ghat", no: 12123, preset: "superfast" },
      { id: "sf-tulsi", title: "22129 Tulsi Express", sub: "The longest run, to Prayagraj", route: "prayagraj", no: 22129, preset: "superfast" },
      { id: "sf-monsoon", title: "Monsoon on the Konkan", sub: "10103 Mandovi Express in the rain", route: "konkan", no: 10103, preset: "superfast", weather: 2 },
    ],
  },
  {
    title: "Senior Loco Pilot",
    drives: "Rajdhani, Gatimaan and Vande Bharat",
    duties: [
      { id: "sr-rajdhani", title: "22221 Rajdhani Express", sub: "CSMT Rajdhani up the Kasara Ghat", route: "nashik", no: 22221, preset: "rajdhani" },
      { id: "sr-gatimaan", title: "12050 Gatimaan Express", sub: "Delhi → Agra at 160 km/h", route: "agra", no: 12050, preset: "chair" },
      { id: "sr-vande", title: "22223 Vande Bharat", sub: "Semi-high-speed up the Kasara Ghat", route: "nashik", no: 22223, preset: "t18" },
    ],
  },
];

/** The title after every grade is done. */
export const TOP_TITLE = "Chief Loco Inspector";

interface Log {
  duties: number;
  km: number;
  perfect: number;
  incidents: number;
}
interface CareerState {
  /** Best grade (A+ … D) on each career duty driven. */
  done: Record<string, string>;
  /** The career duty just started from the Career page (matched at the end by its route and train). */
  active: { id: string; route: string; no: number | null } | null;
  log: Log;
}

export const careerPref = storedText("indian-train-yatra:yatra-career");

export function careerState(raw = careerPref.get()): CareerState {
  try {
    const s = JSON.parse(raw) as Partial<CareerState>;
    return { done: s.done ?? {}, active: s.active ?? null, log: { duties: 0, km: 0, perfect: 0, incidents: 0, ...s.log } };
  } catch {
    return { done: {}, active: null, log: { duties: 0, km: 0, perfect: 0, incidents: 0 } };
  }
}

const save = (s: CareerState) => careerPref.set(JSON.stringify(s));
const RANK = ["A+", "A", "B", "C", "D"];
/** A duty counts when it was finished with B or better. */
export const passed = (grade?: string) => !!grade && RANK.indexOf(grade) >= 0 && RANK.indexOf(grade) <= 2;

/** Your grade now: the number of grades whose duties are all passed (GRADES.length: the career is complete). */
export function gradeIndex(s = careerState()) {
  let g = 0;
  while (g < GRADES.length && GRADES[g].duties.every((d) => passed(s.done[d.id]))) g++;
  return g;
}

export const titleOf = (g: number) => (g >= GRADES.length ? TOP_TITLE : GRADES[g].title);

/** Marks a career duty as the one being started (the menu then sets the route and the train, and starts). */
export function beginCareerDuty(d: CareerDuty, no: number | null) {
  const s = careerState();
  s.active = { id: d.id, route: d.route, no };
  save(s);
}

/** The career duty under way for this route and train, if any: its weather and hour override Settings. */
export function careerDutyFor(route: string, no: number | null): CareerDuty | null {
  const a = careerState().active;
  if (!a || a.route !== route || (a.no !== null && a.no !== no)) return null;
  for (const g of GRADES) for (const d of g.duties) if (d.id === a.id) return d;
  return null;
}

/**
 * At the end of a duty: the logbook, and the career duty under way (if this was it). Returns what to report: the
 * duty's title and whether it passed, and the new title on a promotion.
 */
export function recordDuty(route: string, no: number | null, grade: string, km: number, perfect: number, incidents: number) {
  const s = careerState();
  s.log.duties++;
  s.log.km += Math.round(km);
  s.log.perfect += perfect;
  s.log.incidents += incidents;
  const duty = careerDutyFor(route, no);
  let out: { title: string; passed: boolean; promoted: string | null } | null = null;
  if (duty) {
    const before = gradeIndex(s);
    const prev = s.done[duty.id];
    if (!prev || RANK.indexOf(grade) < RANK.indexOf(prev)) s.done[duty.id] = grade;
    const after = gradeIndex(s);
    out = { title: duty.title, passed: passed(grade), promoted: after > before ? titleOf(after) : null };
    s.active = null;
  }
  save(s);
  return out;
}

/** Starts the career afresh (the button at the foot of the Career panel): every duty and the logbook cleared. */
export function careerReset() {
  save({ done: {}, active: null, log: { duties: 0, km: 0, perfect: 0, incidents: 0 } });
}
