/**
 * Indian Rail Simulator rolling stock: locomotives, coaches and ready-made rakes. Dimensions, masses, power and top speeds
 * are the real ones for the classes they are modelled on (Wikipedia, read Dec 2026); the 3D models are original.
 */

export type LocoId = "emu" | "wap7" | "wag9" | "wdm3a" | "t18" | "wap5" | "wap4" | "wag7" | "wag12" | "wdp4d" | "wdg4";

export interface LocoSpec {
  id: LocoId;
  /** Class name as painted on the loco. */
  cls: string;
  name: string;
  desc: string;
  kind: "emu" | "electric" | "diesel" | "trainset";
  /** Tonnes. */
  mass: number;
  /** Power at the rail, kW. */
  power: number;
  /** Starting tractive effort, kN. */
  te: number;
  maxKmh: number;
  /** Length over couplers, metres. */
  len: number;
  liveries: { id: string; name: string }[];
  /** How it sounds: three-phase electric, tap-changer electric, Alco or EMD diesel, EMU, trainset. */
  sound: "3phase" | "tap" | "alco" | "emd" | "emu" | "trainset";
  /** Its horn: two-tone air horn, the Alco's lower one, EMD three-chime, Vande Bharat electronic, EMU. */
  horn: "air" | "alco" | "emd" | "vb" | "emu";
}

export const LOCOS: Record<LocoId, LocoSpec> = {
  emu: {
    id: "emu",
    cls: "EMU",
    name: "Mumbai EMU",
    desc: "12-car suburban electric multiple unit. Motors under the coaches, cabs at both ends.",
    kind: "emu",
    mass: 0,
    power: 0,
    te: 0,
    maxKmh: 100,
    len: 240,
    liveries: [{ id: "cr", name: "Central line white & magenta" }],
    sound: "emu",
    horn: "emu",
  },
  wap7: {
    id: "wap7",
    cls: "WAP-7",
    name: "WAP-7 electric",
    desc: "25 kV AC passenger loco, 6,120 hp, Co-Co. The workhorse of India's express trains.",
    kind: "electric",
    mass: 123,
    power: 4560,
    te: 322,
    maxKmh: 140,
    len: 20.6,
    liveries: [
      { id: "white", name: "White (new livery)" },
      { id: "red", name: "Red & cream" },
      { id: "blue", name: "Blue & white" },
    ],
    sound: "3phase",
    horn: "air",
  },
  wag9: {
    id: "wag9",
    cls: "WAG-9",
    name: "WAG-9 electric (freight)",
    desc: "25 kV AC freight loco, 6,120 hp, Co-Co: the same body as the WAP-7, geared for pulling power. Tops out at 100 km/h.",
    kind: "electric",
    mass: 123,
    power: 4500,
    te: 460,
    maxKmh: 100,
    len: 20.6,
    liveries: [
      { id: "blue", name: "Blue & cream" },
      { id: "red", name: "Red & cream" },
    ],
    sound: "3phase",
    horn: "air",
  },
  t18: {
    id: "t18",
    cls: "VANDE BHARAT",
    name: "Vande Bharat (Train 18)",
    desc: "16-car self-propelled semi-high-speed set (Train 18) with an aerodynamic nose at both ends, motors spread under the cars, 160 km/h. Built in Chennai (ICF).",
    kind: "trainset",
    mass: 430,
    power: 6400,
    te: 300,
    maxKmh: 160,
    len: 16 * 24,
    liveries: [
      { id: "white", name: "White & blue" },
      { id: "saffron", name: "Saffron & grey" },
    ],
    sound: "trainset",
    horn: "vb",
  },
  wdm3a: {
    id: "wdm3a",
    cls: "WDM-3A",
    name: "WDM-3A diesel",
    desc: "Alco 16-cylinder diesel-electric, 3,100 hp, Co-Co. Long hood, short hood, walkways and handrails.",
    kind: "diesel",
    mass: 112.8,
    power: 2000,
    te: 270,
    maxKmh: 120,
    len: 17.1,
    // One livery on the diesel model: orange with a black stripe (older saved red/blue rakes show it too).
    liveries: [{ id: "orange", name: "Orange & black" }],
    sound: "alco",
    horn: "alco",
  },
  wap5: {
    id: "wap5",
    cls: "WAP-5",
    name: "WAP-5 electric (Rajdhani)",
    desc: "25 kV AC three-phase passenger loco, 5,440 hp, Bo-Bo, aerodynamic nose. 160 km/h: hauls the Rajdhanis and Shatabdis.",
    kind: "electric",
    mass: 78,
    power: 4000,
    te: 258,
    maxKmh: 160,
    len: 18.16,
    liveries: [
      { id: "white", name: "White, blue & red" },
      { id: "red", name: "Red & cream" },
    ],
    sound: "3phase",
    horn: "air",
  },
  wap4: {
    id: "wap4",
    cls: "WAP-4",
    name: "WAP-4 electric (classic)",
    desc: "25 kV AC passenger loco with DC traction motors and a tap changer, 5,350 hp, Co-Co. The mail-train workhorse before the WAP-7.",
    kind: "electric",
    mass: 112.8,
    power: 3700,
    te: 300,
    maxKmh: 140,
    len: 18.8,
    liveries: [
      { id: "red", name: "Red & cream" },
      { id: "blue", name: "Blue & cream" },
    ],
    sound: "tap",
    horn: "air",
  },
  wag7: {
    id: "wag7",
    cls: "WAG-7",
    name: "WAG-7 electric (freight)",
    desc: "25 kV AC freight loco with DC traction motors and a tap changer, 5,000 hp, Co-Co. The freight workhorse of the 1990s and 2000s.",
    kind: "electric",
    mass: 123,
    power: 3600,
    te: 445,
    maxKmh: 100,
    len: 20.4,
    liveries: [
      { id: "blue", name: "Blue & cream" },
      { id: "red", name: "Red & cream" },
    ],
    sound: "tap",
    horn: "air",
  },
  wag12: {
    id: "wag12",
    cls: "WAG-12B",
    name: "WAG-12B electric (twin section)",
    desc: "25 kV AC three-phase freight loco in two coupled sections, 12,000 hp, Bo-Bo + Bo-Bo. The most powerful in India: heavy coal and container trains.",
    kind: "electric",
    mass: 180,
    power: 9000,
    te: 706,
    maxKmh: 100,
    len: 35,
    liveries: [
      { id: "prima", name: "Grey-blue, cream & yellow" },
      { id: "red", name: "Red & cream" },
    ],
    sound: "3phase",
    horn: "air",
  },
  wdp4d: {
    id: "wdp4d",
    cls: "WDP-4D",
    name: "WDP-4D diesel (EMD, two cabs)",
    desc: "EMD two-stroke diesel-electric, 4,500 hp, cabs at both ends. Passenger trains on lines without wires.",
    kind: "diesel",
    mass: 120,
    power: 3000,
    te: 270,
    maxKmh: 130,
    len: 19.96,
    liveries: [
      { id: "blue", name: "Blue & yellow" },
      { id: "red", name: "Red & cream" },
    ],
    sound: "emd",
    horn: "emd",
  },
  wdg4: {
    id: "wdg4",
    cls: "WDG-4",
    name: "WDG-4 diesel (EMD freight)",
    desc: "EMD two-stroke diesel-electric, 4,500 hp, Co-Co, one cab. The diesel freight workhorse.",
    kind: "diesel",
    mass: 126,
    power: 3000,
    te: 540,
    maxKmh: 100,
    len: 19.96,
    liveries: [
      { id: "blue", name: "Blue & yellow" },
      { id: "brown", name: "Maroon & cream" },
    ],
    sound: "emd",
    horn: "emd",
  },
};

export type CoachId = "eog" | "gs" | "sl" | "3a" | "pc" | "cc" | "bcn" | "dd" | "2a" | "1a";

export interface CoachSpec {
  id: CoachId;
  /** Code on the coach side: S5, B2, C1... */
  code: string;
  name: string;
  ac: boolean;
  /** Seats or berths. */
  seats: number;
}

/** Coach types, in the order they are coupled behind the engine. */
export const COACHES: CoachSpec[] = [
  { id: "eog", code: "EOG", name: "Power car (generator + brake van)", ac: false, seats: 0 },
  { id: "gs", code: "GS", name: "General second class", ac: false, seats: 100 },
  { id: "sl", code: "S", name: "Sleeper", ac: false, seats: 80 },
  { id: "3a", code: "B", name: "AC 3-tier", ac: true, seats: 72 },
  { id: "pc", code: "PC", name: "Pantry car", ac: true, seats: 0 },
  { id: "cc", code: "C", name: "AC chair car", ac: true, seats: 78 },
  { id: "bcn", code: "BCN", name: "Covered wagon (freight)", ac: false, seats: 0 },
  // Last, so the coach counts saved on the device keep their meaning.
  { id: "dd", code: "C", name: "AC double-decker chair car", ac: true, seats: 120 },
  // Added later, after the rest for the same reason.
  { id: "2a", code: "A", name: "AC 2-tier", ac: true, seats: 54 },
  { id: "1a", code: "H", name: "AC First Class", ac: true, seats: 24 },
];

/** Covered freight wagon (BCNA type): 10.7 m over couplers, about 81 t loaded, 75 km/h. */
export const WAGON = { len: 10.7, mass: 81, maxKmh: 75 };

/** AC double-decker chair car: about 24.5 m body, 26 m over the couplers, about 58 t. */
export const DOUBLE_DECKER = { len: 26, mass: 58 };

export const coachLen = (id: CoachId, family: CoachFamily) => (id === "bcn" ? WAGON.len : id === "dd" ? DOUBLE_DECKER.len : FAMILY[family].len);
export const coachMass = (id: CoachId, family: CoachFamily) => (id === "bcn" ? WAGON.mass : id === "dd" ? DOUBLE_DECKER.mass : FAMILY[family].mass);

export const coachById = (id: CoachId) => COACHES.find((c) => c.id === id)!;

export type CoachFamily = "lhb" | "icf";

/** LHB (stainless steel, 23.54 m body, 24 m over couplers) and the older ICF (22.3 m over buffers). */
export const FAMILY = {
  lhb: { name: "LHB stainless steel", len: 24, mass: 40, maxKmh: 130 },
  icf: { name: "ICF classic", len: 22.3, mass: 47, maxKmh: 110 },
} as const;

/** Coach liveries: LHB red-grey (standard), blue-grey (chair-car expresses) and Rajdhani red with gold; ICF blue. */
export type CoachLivery = "red" | "blue" | "icf" | "rajdhani";

export interface Rake {
  loco: LocoId;
  locoLivery: string;
  family: CoachFamily;
  livery: CoachLivery;
  coaches: CoachId[];
}

export interface RakePreset {
  id: string;
  name: string;
  desc: string;
  rake: Rake;
}

const many = (id: CoachId, n: number) => Array.from({ length: n }, () => id);

export const PRESETS: RakePreset[] = [
  {
    id: "superfast",
    name: "Superfast express",
    desc: "WAP-7 in the new white livery with 18 LHB coaches: general, sleeper, AC 3-tier and a pantry.",
    rake: { loco: "wap7", locoLivery: "white", family: "lhb", livery: "red", coaches: ["eog", ...many("gs", 2), ...many("sl", 7), "pc", ...many("3a", 6), "eog"] },
  },
  {
    id: "chair",
    name: "Chair car intercity",
    desc: "WAP-7 in blue with 12 blue-grey AC chair cars: a fast day train.",
    rake: { loco: "wap7", locoLivery: "blue", family: "lhb", livery: "blue", coaches: ["eog", ...many("cc", 10), "eog"] },
  },
  {
    id: "t18",
    name: "Vande Bharat",
    desc: "The 16-car semi-high-speed set (Train 18): white and blue, 160 km/h, no engine at all.",
    rake: { loco: "t18", locoLivery: "white", family: "lhb", livery: "red", coaches: [] },
  },
  {
    id: "freight",
    name: "Freight (WAG-9)",
    desc: "WAG-9 with 40 loaded covered wagons, about 3,400 tonnes. Slow, heavy, and hard to stop.",
    rake: { loco: "wag9", locoLivery: "blue", family: "lhb", livery: "red", coaches: Array.from({ length: 40 }, () => "bcn" as const) },
  },
  {
    id: "mail",
    name: "Classic mail (diesel)",
    desc: "WDM-3A diesel with 16 blue ICF coaches, as on the mail trains of the 2000s.",
    rake: { loco: "wdm3a", locoLivery: "orange", family: "icf", livery: "icf", coaches: ["eog", ...many("gs", 3), ...many("sl", 9), ...many("3a", 2), "eog"] },
  },
  // Last, so a preset picked on the device keeps its meaning.
  {
    id: "double-decker",
    name: "Double-decker AC",
    desc: "WAP-7 in blue with 8 AC double-decker chair cars: 120 seats a coach, for busy day routes.",
    rake: { loco: "wap7", locoLivery: "blue", family: "lhb", livery: "blue", coaches: ["eog", ...many("dd", 8), "eog"] },
  },
  {
    id: "rajdhani",
    name: "Rajdhani (WAP-5)",
    desc: "WAP-5 at 160 km/h with 18 LHB coaches in Rajdhani red and gold: First Class, AC 2-tier, AC 3-tier and a pantry, all AC.",
    rake: { loco: "wap5", locoLivery: "white", family: "lhb", livery: "rajdhani", coaches: ["eog", "1a", ...many("2a", 4), "pc", ...many("3a", 10), "eog"] },
  },
  {
    id: "diesel-express",
    name: "Diesel express (WDP-4D)",
    desc: "EMD WDP-4D with 16 blue LHB coaches: an express on a line without wires.",
    rake: { loco: "wdp4d", locoLivery: "blue", family: "lhb", livery: "blue", coaches: ["eog", ...many("gs", 2), ...many("sl", 8), ...many("3a", 4), "eog"] },
  },
  {
    id: "heavy-freight",
    name: "Heavy freight (WAG-12B)",
    desc: "The twin-section WAG-12B with 50 loaded box wagons, about 4,200 t: 12,000 hp to get it moving.",
    rake: { loco: "wag12", locoLivery: "prima", family: "lhb", livery: "red", coaches: Array.from({ length: 50 }, () => "bcn" as const) },
  },
];

/** Longest rake a platform takes: a 24-coach train is about 600 m. */
export const MAX_COACHES = 22;
/** Freight: up to 50 wagons (about 550 m, the length of a loop line). */
export const MAX_WAGONS = 50;

/** The EMU and the train set carry no separate coaches. */
export const fixedSet = (r: Rake) => r.loco === "emu" || r.loco === "t18";

export const rakeMass = (r: Rake) => (r.loco === "emu" ? 0 : LOCOS[r.loco].mass + (fixedSet(r) ? 0 : r.coaches.reduce((m, id) => m + coachMass(id, r.family), 0)));

export const rakeLen = (r: Rake) => LOCOS[r.loco].len + (fixedSet(r) ? 0 : r.coaches.reduce((m, id) => m + coachLen(id, r.family), 0));

export const isFreight = (r: Rake) => !fixedSet(r) && r.coaches.length > 0 && r.coaches.every((c) => c === "bcn");

/** Top speed of the train: the slowest of the engine, the coaches and the wagons. */
export const rakeMaxKmh = (r: Rake) => {
  if (fixedSet(r)) return LOCOS[r.loco].maxKmh;
  let v = LOCOS[r.loco].maxKmh;
  for (const c of r.coaches) v = Math.min(v, c === "bcn" ? WAGON.maxKmh : FAMILY[r.family].maxKmh);
  return v;
};

/** Coach labels as painted on the sides, numbered per class: S1 S2 ... B1 B2 ... */
export function coachLabels(coaches: CoachId[]) {
  const n = new Map<string, number>();
  return coaches.map((id) => {
    const c = coachById(id);
    if (id === "eog" || id === "pc" || id === "gs" || id === "bcn") return c.code;
    const k = (n.get(c.code) ?? 0) + 1;
    n.set(c.code, k);
    return `${c.code}${k}`;
  });
}

/**
 * Sorts coaches into the usual order behind the engine: power car, general, sleeper, pantry, AC, power car.
 * Any wagons make it a freight train: wagons only.
 */
export function orderCoaches(counts: Partial<Record<CoachId, number>>): CoachId[] {
  if ((counts.bcn ?? 0) > 0) return many("bcn", Math.min(MAX_WAGONS, counts.bcn ?? 0));
  const eog = Math.min(2, counts.eog ?? 0);
  const out: CoachId[] = [];
  if (eog > 0) out.push("eog");
  out.push(...many("gs", counts.gs ?? 0), ...many("sl", counts.sl ?? 0));
  if ((counts.pc ?? 0) > 0) out.push("pc");
  out.push(...many("1a", counts["1a"] ?? 0), ...many("2a", counts["2a"] ?? 0), ...many("3a", counts["3a"] ?? 0), ...many("cc", counts.cc ?? 0), ...many("dd", counts.dd ?? 0));
  if (eog > 1) out.push("eog");
  return out.slice(0, MAX_COACHES);
}
