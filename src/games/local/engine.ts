import { buzz } from "@/lib/stored";
import { FREE_LIFELINES } from "../shared/constants";
import { hash, pick, rand } from "../shared/random";
import { PA_TUNE_S } from "../shared/samples";
import type { Action, ArcadeEvents, ArcadeGame, Speech, TrackHit } from "../shared/types";

import { announcerPref, coinsPref, directionPref, couplingPref, dutyKey, engineChangePref, eventsPref, failuresPref, ghostRacePref, situationsPref, mapPref, freeRoamPref, lessonsOn, lessonsPref, timeFlowPref, resumeNext, resumePref, savedDuty, type SavedDuty, dutiesPref, kavachPref, pickService, realisticPref, selectedRake, selectedRoute, servicePref, startForTime, startViewPref, voicePref, weatherPref, xpPref } from "./progress";
import { type AchievementId, ACHIEVEMENTS, bump, hornCrossings, noteDuty, onTimeArrivals, perfectStops, unlock } from "./achievements";
import { checkMissions } from "./missions";
import { type End, freightStations, LineMap, rangeAt, routeById, type RouteDef, ROUTES, type Service, type Station, YARD_PAST } from "./routes";
import { brakeCurve, type KavachInfo, mainSpan, otherAt, type OtherTrain, scheduleRun, type SignalKind, stepTrain, type TrafficTrain, type Weather } from "./traffic";
import { careerDutyFor, recordDuty } from "./career";
import { ghostAt, loadBest, saveBest, TRACE_STEP, type BestRun } from "./bestrun";
import { SHOP_ON, shopRake } from "./shop";
import { coachById, coachLabels, coachLen, fixedSet, isFreight, type LocoId, LOCOS, PRESETS, type Rake, rakeLen, rakeMass, rakeMaxKmh } from "./trains";

/** Seconds from a station announcement's tune to its voice: the tune, then a breath. */
const PA_SPEAK_AFTER = PA_TUNE_S + 0.35;

export type { Station } from "./routes";

/**
 * Indian Rail Simulator: drive a train over a real Indian route. The Mumbai EMU (12-car local, Kalyan-CSMT) keeps its own
 * simple traction; locomotive-hauled trains are pulled by the engine's real power and tractive effort against the
 * train's mass, the gradient (the ghat) and rolling resistance. Stop at every halt's marker, obey 4-aspect
 * signals and speed boards, keep to the timetable. Real distances are shortened per route (see routes.ts).
 */

/** Mumbai suburban numbers (the EMU). */
export const PLATFORM_LEN = 260;
export const CAR_LEN = 20;
export const CARS = 12;
export const SIGNAL_GAP = 600;
/** Length of a turnout into or out of a loop line, metres. */
export const LOOP_TURN = 150;
/** Rail joints, for their sound: short-welded rail, three 13 m rails welded to a length. */
const JOINT = 39;
/** The buffer stops at the terminus, past the marker. */
export const BUFFER = 14;
/** A freight berths in the goods siding this far short of the buffer stop (the target; nearer is fine, touching is not). */
export const BERTH = 4;
/** The goods siding ends this far before the last platform; it is as long as the train, the turnout and 80 m. */
export const SIDING_GAP = 250;
/**
 * The old engine's way to the shed at an engine change: points this far ahead of where it stood, a turnout of this
 * length out to the shed line OLD_X across (on the left), and how far it runs before it is out of the picture.
 */
export const OLD_POINTS = 5;
export const OLD_TURN = 60;
export const OLD_X = -7.5;
export const OLD_RUN = 900;

/**
 * Something on the line ahead (Settings: Events on the way). Cattle, or on the Mumbai suburban section people
 * crossing the tracks: they stand on your line until the horn sends them off (or, the train stopped short, they
 * wander off). A fallen tree, or boulders in the ghats and the Konkan: a trackman shows a red flag FLAG_BACK metres
 * before it, 30 km/h from him, and once the train stops short a gang clears it.
 */
export interface LineEvent {
  kind: "cattle" | "people" | "tree" | "rocks";
  pos: number;
  /** waiting on the line; leaving it (t: seconds since); gone; an obstruction being cleared (t), cleared. */
  state: "waiting" | "leaving" | "gone" | "clearing" | "cleared";
  t: number;
  /** The side the animals or people go off to: +1 right, -1 left. */
  side: 1 | -1;
  warned: boolean;
  /** Seconds the train has stood short of it. */
  wait: number;
}
/** Who is on the cab radio. */
export type RadioWho = "CONTROL" | "GUARD" | "STATION MASTER";
/**
 * Situations on a duty (Settings: Situations and control radio), told over the radio. state: 0 planned, 1 told (or
 * under way), 2 waiting, 3 done.
 * - overtake: you are looped at a halt (halt) and your starter is held at danger while a Rajdhani overtakes on the main.
 * - platform: the halt's platform changed to the loop line, told about 2 km before its home signal (at).
 * - acp: the alarm chain pulled in a coach (coach) at line position at: the brakes come on, the guard resets it.
 * - crossing: at a big station's home signal (at), held red while a light engine crosses over in front of you
 *   from your line to the other main line (crossMove).
 */
export interface Situation {
  kind: "overtake" | "platform" | "acp" | "crossing";
  halt: number;
  at: number;
  state: 0 | 1 | 2 | 3;
  t: number;
  coach: string;
}
/** The Rajdhani that overtakes you in a loop: its preset, and its length. */
const OVERTAKER = PRESETS.find((p) => p.id === "rajdhani") ?? PRESETS[0];

/** A big station's crossovers: 90 m long, from your line across to the other main line this far over (right). */
export const XOVER_LEN = 90;
export const XOVER_X = 14;
const XOVER_DIAG = Math.hypot(XOVER_LEN, XOVER_X);
/**
 * The crossovers' middles, this far from the platform's end: clear of the loop lines' turnouts (which run out to
 * LOOP_TURN + 15 m), so the diagonal never cuts across a loop's curve. The home signal stands beyond them.
 */
export const XOVER_OFF = LOOP_TURN + 30 + XOVER_LEN / 2;
/** The home signal, this far from the platform's end: 50 m short of the crossover's outer points. */
const HOME_OFF = XOVER_OFF + XOVER_LEN / 2 + 50;
/** The light engine crossing over stands this far before the crossover's points on your line, and runs at 11 km/h. */
const XOVER_LEAD = 40;
const XOVER_V = 3;
/** Its body fouls your line while closer than this across (half its width and half yours, with a little room). */
const FOUL_X = 3.4;

/** The trackman with the red flag stands this far before an obstruction. */
export const FLAG_BACK = 1000;
const onTheLine = (e: LineEvent) => e.state === "waiting" || (e.state === "leaving" && e.t < (e.kind === "cattle" ? 3 : 1.5));

/** One vehicle of your train, front first: the engine, a coach, or an EMU car. */
export interface Vehicle {
  kind: "emu" | "loco" | "coach";
  len: number;
  /** Coach type id or loco id. */
  id: string;
  /** Painted code (S3, B1...). */
  label: string;
}

export type Notch = -5 | -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4;
export type Aspect = "G" | "YY" | "Y" | "R";
export type Phase = "select" | "dwell" | "run" | "done";
/** The dynamic brake's share of its effort at speed v (m/s): fading below 10 km/h. */
const dbLoad = (v: number) => Math.min(1, v / 2.8);

/** Reverse moves: top speed (km/h) and how far back (m) behind the furthest point reached. */
const REVERSE_KMH = 15;
const REVERSE_LIMIT = 400;

export type View = "cab" | "chase" | "side" | "top" | "front" | "track" | "window" | "inside" | "rear" | "free";
/** The cameras, in the order VIEW steps through them. Only "free" can be dragged and zoomed; the rest are fixed. */
export const VIEWS: View[] = ["cab", "chase", "side", "top", "front", "track", "window", "inside", "rear", "free"];
export const VIEW_NAMES: Record<View, string> = {
  cab: "CAB",
  chase: "CHASE",
  side: "SIDE",
  top: "DRONE",
  front: "FRONT",
  track: "TRACKSIDE",
  window: "WINDOW SEAT",
  inside: "INSIDE THE COACH • THE SLIDER PICKS THE COACH",
  rear: "LAST COACH",
  free: "FREE CAMERA • DRAG TO LOOK, PINCH TO ZOOM",
};

/** A coach with seats and passengers, for the Inside view: where it starts (from the front of the train), its length and floor. */
export interface SeatedCoach {
  z: number;
  len: number;
  id: string;
  label: string;
  /** Floor height above the rail (the Vande Bharat's is higher). */
  floor: number;
}

/** Metres before a level crossing where the W/L (whistle) board stands. */
export const WHISTLE = 480;

/** A level crossing on the line: gates, road traffic, and a W/L board before it where the driver sounds the horn. */
export interface Crossing {
  pos: number;
  /** Horn sounded since the whistle board. */
  horn: boolean;
  warned: boolean;
  passed: boolean;
}

export interface Signal {
  pos: number;
  /** Distant, Home, Starter or Automatic. */
  kind: SignalKind;
  /** As shown in the cab: "HOME KUDAL", "AUTO 12"... */
  name: string;
  /** A home signal routing you into the loop line: never better than yellow, with the route indicator lit. */
  loop?: boolean;
  /** Seconds this signal stays red once you are near it (0 = clear). */
  hold: number;
  passed: boolean;
  /** A home signal with a calling-on arm: after you stop at it, a small white light lets you pass at 15 km/h. */
  callOn?: boolean;
  callOnLit?: boolean;
  /** Seconds stood at the red signal, waiting for calling-on. */
  waitT?: number;
  /** Passed on calling-on: 15 km/h for the next 400 m. */
  callOnUsed?: boolean;
}

/** A caution order: a temporary speed restriction for track work, read out to the driver before the duty. */
export interface Caution {
  from: number;
  to: number;
  lim: number;
  why: string;
  /** Kilometre posts, as on the written order. */
  kmFrom: number;
  kmTo: number;
}

export interface Halt {
  idx: number;
  /** Position of the platform centre along the line. */
  pos: number;
  /** Scheduled arrival, seconds from the start of the duty. */
  due: number;
  /** Platform side, for the announcement. */
  left: boolean;
  /** Platform number, for the announcements. */
  platform: number;
  arrived?: number;
  error?: number;
}

export interface Report {
  title: string;
  grade: string;
  lines: string[];
}

export interface Banner {
  text: string;
  sub: string;
  t: number;
  tone: "info" | "good" | "bad";
}

const GOOD = ["Smooth stop!", "Bilkul sahi!", "Perfect halt!", "Ekdum barobar!"];

/** Rough running time for a hop on the EMU, used by the timetable. */
const hopTime = (m: number) => m / Math.min(19, 5 + m / 90);
const G = 9.81;

export class LocalGame implements ArcadeGame {
  status: "running" | "crashed" = "running";
  /**
   * A collision under way: seconds since the impact, your speed then, the train you ran into (a traffic train's id)
   * and where. It plays out for a few seconds (the scene shows it) before the incident screen.
   */
  collision: { t: number; kmh: number; id: number; at: number } | null = null;
  /** Incidents this duty (each lifeline used), for the career logbook. */
  private incidents = 0;
  /** The engine picked was locked (coin shop): the duty runs a free one, and says so at the start. */
  private shopSwapped = false;
  /** The end-of-duty coins were doubled by a rewarded ad (once a duty). */
  coinsDoubled = false;
  /** Ghost race: this run's trace (null after a resume: a part-run never becomes the best), and the best run replayed. */
  private trace: number[] | null = null;
  private traceT = 0;
  rival: BestRun | null = null;
  /** Where the ghost's front is, and how far ahead of yours (negative: behind). */
  rivalPos = 0;
  rivalGap = 0;
  lifelines = FREE_LIFELINES;
  readonly chaseT = 0;
  phase: Phase = "dwell";
  phaseT = 0;
  fast = true;
  routeDef: RouteDef;
  rake: Rake;
  line: LineMap;
  /** Your train, front first. */
  vehicles: Vehicle[] = [];
  /** Banker engines pushing at the rear (ghat climb). */
  banker = false;
  private configKey = "";
  duty = 0;
  /** Direction of this duty: towards CSMT (up) or back to Kalyan. */
  up = true;
  /** Seconds since the duty started (the timetable runs on this). */
  t = 0;
  /** Clock at the start of the duty, seconds since midnight. */
  start = 8 * 3600 + 12 * 60;
  /** Front of the train, metres along the line. */
  pos = 0;
  /** Speed, m/s. */
  v = 0;
  notch: Notch = -4;
  passengers = 0;
  carried = 0;
  /** Where the camera hears the train from (set by the scene each frame; null in the cab). */
  listen: { dist: number; trainDist: number; pan: number; closing: number } | null = null;
  /** Coupling at the start: 0 coupled, 1 the engine backing onto its coaches, 2 brake test (apply), 3 brake test (release). */
  couple = 0;
  /** Where the engine's nose stands once coupled: the train's place at the platform. */
  private coupleHome = 0;
  /** Where the engine stood when told to couple up: it may not run on forwards past here (to the starter). */
  private coupleStart = 0;
  /** The controller's recent positions (seconds into the duty, notch): a big swing in a moment is a harsh ride. */
  private notchTrail: [number, number][] = [];
  /** Seconds before another harsh swing can count. */
  private harshT = 0;
  /** The halt (index into halts) where the engine is changed on this duty, or -1. */
  changeAt = -1;
  /**
   * The engine taken off at an engine change, on its way to the shed by itself: which engine, where its front
   * stood at the head of the coaches, and the seconds since it was uncoupled. Null when there is none.
   */
  oldLoco: { id: LocoId; livery: string; from: number; t: number } | null = null;
  /** The shed line's points at this duty's engine change, once it has happened (planned, see shedSpur). */
  private shedAt: number | null = null;

  /** The points of the shed line at the engine-change halt, planned or done: the line is there either way. */
  get shedSpur(): number | null {
    if (this.changeAt >= 0 && this.halts[this.changeAt]) return this.stopAt(this.halts[this.changeAt]) + OLD_POINTS;
    return this.shedAt;
  }
  /** Seconds left of the old engine being uncoupled (stage 4). */
  private changeT = 0;
  /** Ticket money taken this shift, rupees: each passenger pays by the kilometre, at their coach's fare. */
  revenue = 0;
  /** The shift's fares when this duty began. */
  private revenueStart = 0;
  /** Ride comfort, 0-100: the emergency brake on the move takes it down, smooth running brings it back. */
  comfort = 100;
  /** Complaints already made this duty (at 70 and at 40). */
  private complained = 0;
  points = 0;
  halts: Halt[] = [];
  /** Index into halts of the next stop. */
  next = 1;
  signals: Signal[] = [];
  /**
   * Loop lines your train is routed into: [points at the home signal, points back to the main after the station],
   * as line positions. The train runs across the turnout over LOOP_TURN metres at each end.
   */
  loopsP: [number, number][] = [];
  /**
   * A freight duty ends in the goods siding before the last station: the points off your line (facing, to the
   * left, like a loop) and the buffer stop at the end. Null for every other duty.
   */
  siding: { from: number; end: number } | null = null;
  /** The front has touched the siding's buffer stop (once a duty: the penalty is not repeated). */
  private bufferTouched = false;
  private sidingSaid = false;
  /** Points on your line, for their sound: the loop turnouts (through the curve) and the big stations' crossovers. */
  turnoutsP: { pos: number; diverge: boolean }[] = [];
  /** Rail joints and points the front has just run over, newest last (LocoSound.hits). */
  private hits: TrackHit[] = [];
  private hitSeq = 0;
  private axleCache: { of: Vehicle[]; list: number[] } | null = null;
  /** The halt whose platform announcement has been heard on the way in. */
  private paHalt = -1;
  /** Trains ahead of you on your line. */
  traffic: TrafficTrain[] = [];
  /** Timetabled trains on the other lines: coming the other way, and (Mumbai) fast locals overtaking. */
  timetable: OtherTrain[] = [];
  /** Signals whose block a train is in (red), recomputed every step. */
  private occ = new Set<number>();
  weather: Weather = "clear";
  private weatherTold = false;
  /** Cab switches: the headlight (on from the start, as Indian Railways runs them), the hazard flasher, the wipers. */
  headlight = true;
  /**
   * The reverser: forward, or reverse to back the train up (say after running past the platform mark). Thrown only at
   * a stand with the power off; in reverse the train moves at shunting speed (15 km/h at most), and no further back
   * than 400 m (REVERSE_LIMIT) behind the furthest point it reached.
   */
  reverse = false;
  /**
   * The loco brake (SA9, the independent brake): 0 off, 0.5 half, 1 full, as set; locoBc is how far it has applied
   * (its cylinders fill over a second or so). It brakes the engine's own wheels only: strong on a light train, little
   * on a long heavy one; at a stand it holds the train. Not on the multiple units (EMU, Vande Bharat).
   */
  locoBrake = 0;
  private locoBc = 0;
  /**
   * The dynamic brake: 0 off, 1-3. The traction motors work as generators and slow the train (rheostatic on the
   * diesels and the older electrics, regenerative, back to the wire, on the three-phase ones and the multiple
   * units). Strong at speed, fading below about 10 km/h; cut out when power is applied.
   */
  dynBrake = 0;
  /** The furthest point reached (for the reverse limit) and how long the train has stood still. */
  private furthest = 0;
  private stillT = 0;
  flasher = false;
  wipers = false;
  private headWarned = false;
  /** Seconds since the duty began, for the sky (lightning and its thunder). */
  skyT = 0;
  /** Monsoon lightning: the last strike (skyT), where (radians round from ahead) and how far away (metres). */
  lightning = { at: -99, az: 0, dist: 800 };
  private nextStrike = 12;
  private thunderAt = -1;
  /** Kavach (train protection), when switched on in Settings. */
  kavach: KavachInfo = { on: false, permitted: 0, target: null, state: "normal" };
  private kavachBeep = 0;
  crossings: Crossing[] = [];
  cautions: Caution[] = [];
  private cautionTold = false;
  private bellT = 0;
  /** Brake cylinder fill: 0 released, 1 full service, 1.7 emergency. */
  brakeFrac = 0;
  private rolled = false;
  dwellT = 0;
  guardReady = false;
  emergency = 0;
  view: View = "cab";
  /** Realistic mode (Settings): the crew raises the pantograph, closes the VCB and waits for air; wheels can slip. */
  readonly realistic: boolean;
  /**
   * Free roam (Settings): drive as you like. Every signal shows clear, a halt counts if you stop there and is passed
   * by without a word against you if you don't, and no points or rating are ever lost (Kavach and the overspeed
   * brake still look after the train).
   */
  freeRoam = false;
  /**
   * A breakdown on the way (Settings: Breakdowns), at most one a duty, planned as the train first moves off and
   * struck somewhere along the line: the overhead power lost (the VCB trips; electrics and multiple units), the diesel
   * shut down by its protection, a hot axle (60 km/h for the rest of the run), a signal failed at red (wait for the
   * calling-on), or a coach's brakes binding (until the train stops and the guard releases them).
   */
  failure: { kind: "ohe" | "engine" | "hotaxle" | "signal" | "brakes"; at: number; fired: boolean } | null = null;
  failPlanned = false;
  /** The cab radio's message on show, and seconds left. */
  radio: { who: RadioWho; text: string; t: number } | null = null;
  /** This duty's situations (Situation). */
  situations: Situation[] = [];
  /** The train overtaking you on the main line while you stand in the loop: its front, speed and length. */
  overtaker: { front: number; v: number; len: number; preset: string; horned: boolean } | null = null;
  /**
   * A light engine crossing over at a big station (Situation "crossing"): xc the crossover's middle (line position),
   * s how far its front has gone along its way (on your line, over the crossover, then on the other line).
   */
  crossMove: { xc: number; s: number; moving: boolean; loco: LocoId; livery: string; len: number; told: boolean } | null = null;

  /** A point of the crossing engine's way, s metres along it: line position and how far across (right) of your line. */
  crossAt(s: number) {
    const m = this.crossMove;
    if (!m) return { p: 0, x: 0 };
    const a = m.xc - XOVER_LEN / 2;
    if (s < XOVER_LEAD) return { p: a - XOVER_LEAD + s, x: 0 };
    if (s < XOVER_LEAD + XOVER_DIAG) {
      const u = (s - XOVER_LEAD) / XOVER_DIAG;
      return { p: a + XOVER_LEN * u, x: XOVER_X * u };
    }
    return { p: a + XOVER_LEN + (s - XOVER_LEAD - XOVER_DIAG), x: XOVER_X };
  }
  /** The alarm chain: 1 the brakes coming on, 2 standing while the guard resets it. */
  private acp = 0;
  /**
   * After running into cattle or people: -1 none; 0 braking to a stand (the brakes as for the alarm chain); then
   * seconds standing while the guard inspects the train.
   */
  private inspectT = -1;
  /** The halt (index) control asked you to make up time to, or -1. */
  private catchUp = -1;
  /** Events on the way this duty (LineEvent). */
  events: LineEvent[] = [];
  /** When the horn was last sounded (the duty's clock, t). */
  private lastHorn = -99;
  /**
   * How fast the sky's time runs against the timetable's (Settings, Time of day passes): 1 real time, 20 fast. The
   * timetable, due times and lateness keep real seconds; the sky, the sun, the lamps and the light follow skyClock.
   */
  private skyRate = 1;
  /**
   * Driving lessons (Settings; on for a new player): a guided drive, one step at a time, each instruction shown until
   * it is done. -1: no lessons this duty.
   */
  lesson = -1;
  private lessonHalt = -1;
  /** A change of weather on the way (weather Auto only): when (seconds into the duty) and to what. */
  private weatherShift: { at: number; to: Weather } | null = null;
  /** Seconds left without line voltage after an overhead power trip. */
  private lineDead = 0;
  private hotAxle = false;
  private binding = false;
  /** The points and rating a free roam keeps (any loss is put back). */
  private roamFloor = { points: 0, rating: 0 };
  private roamTold = false;
  /** Pantograph up (the diesel: engine running). */
  panto = true;
  /** Main circuit breaker (VCB) closed. */
  vcb = true;
  /** Main reservoir pressure, kg/cm²: the brakes need 6 to release. */
  mr = 9;
  /** Seconds of sand left on the rails. */
  sanding = 0;
  slipping = false;
  /** Seconds until the diesel engine has started. */
  private cranking = 0;
  private warnT = 0;
  private startupTip = false;
  camYaw = 0;
  camPitch = 0;
  /** Where along the train the free camera looks: 0 the engine, 1 the last coach. */
  camAlong = 0;
  /** Camera zoom: above 1 is closer (narrower lens in the cab). */
  zoom = 1;
  /** Seconds the view name stays on screen after switching. */
  viewT = 0;
  banner: Banner | null = null;
  report: Report | null = null;
  /** Points when the duty began, for the coins and experience it earns. */
  private dutyPoints = 0;
  /** Coins earned on the last completed duty. */
  earned = 0;
  /** Doors open (dwell after a stop). */
  doors = false;
  stats = { perfect: 0, onTime: 0, late: 0, overshoots: 0, overspeed: 0 };
  /** Running total for the duty grade: up to 2 per halt (stop accuracy + timing). */
  private rating = 0;
  private warnedLimit = -1;
  private overspeedT = 0;
  private lastLimit = 100;
  private announcedApproach = -1;

  constructor(
    private ev: ArcadeEvents = {},
    readonly ghost = false,
    setup: Record<string, string> = {},
  ) {
    this.routeDef = setup.route ? routeById(setup.route) : selectedRoute();
    this.rake = setup.rake ? (JSON.parse(setup.rake) as Rake) : selectedRake(this.routeDef);
    // The coin shop (shop.ts): a locked engine runs only bought, on trial (an ad watched) or for a career duty.
    if (!ghost && !setup.rake) {
      const s = shopRake(this.routeDef, this.rake, resumeNext.on);
      this.rake = s.rake;
      this.shopSwapped = s.swapped;
    }
    this.line = new LineMap(this.routeDef, this.routeDef.stations);
    this.setTrain();
    const fast = this.choose(setup.service ? Number(setup.service) : servicePref.get());
    this.configKey = this.pickKey();
    this.realistic = !ghost && realisticPref.get() === 1;
    this.freeRoam = !ghost && freeRoamPref.get() === 1;
    this.badgesNow = [];
    this.skyRate = !ghost && timeFlowPref.get() === 1 ? 20 : 1;
    this.lesson = !ghost && lessonsOn(dutiesPref.get()) ? 0 : -1;
    this.lessonHalt = -1;
    this.failure = null;
    this.failPlanned = false;
    this.lineDead = 0;
    this.hotAxle = false;
    this.binding = false;
    this.roamTold = false;
    // The camera picked in Settings for the start of a run.
    if (!ghost && startViewPref.get() === 1) this.view = "chase";
    // Up or down, as picked in Play.
    this.begin(fast, directionPref.get() !== 1);
    // Coupling up: the engine stands ahead of its coaches and backs on (loco-hauled trains, not during the lessons).
    this.couple = 0;
    if (!ghost && this.lesson < 0 && couplingPref.get() === 1 && !fixedSet(this.rake)) {
      const gap = Math.round(rand(110, 170));
      this.coupleHome = this.pos;
      this.pos += gap;
      this.furthest = this.pos;
      this.coupleStart = this.pos;
      this.couple = 1;
      this.say("COUPLE UP", `Your engine is ${gap} m ahead of its coaches. Reverser back (X), power gently, buffer up under 5 km/h. SIDE view (C) shows the gap`, "info");
    }
    // The menu's Resume: pick up the saved duty where it was left.
    if (!ghost && resumeNext.on) {
      resumeNext.on = false;
      const s = savedDuty();
      if (s) this.restore(s);
    }
  }

  /** Seconds until the duty in progress is saved again. */
  private saveT = 4;

  /** Saves the duty in progress, so the menu can offer to carry on with it later. */
  private saveProgress() {
    const h = this.halts[this.next];
    if (!h) return;
    const s: SavedDuty = {
      key: this.configKey,
      duty: this.duty,
      up: this.up,
      fast: this.fast,
      t: this.t,
      // Saved while coupling up: resumed coupled, at the platform.
      pos: this.couple === 1 || this.couple === 5 ? this.coupleHome : this.pos,
      next: this.next,
      points: this.points,
      carried: this.carried,
      passengers: this.passengers,
      revenue: this.revenue,
      revenueStart: this.revenueStart,
      loco: this.rake.loco,
      locoLivery: this.rake.locoLivery,
      changeAt: this.changeAt,
      comfort: this.comfort,
      dutyPoints: this.dutyPoints,
      rating: this.rating,
      stats: { ...this.stats },
      halts: this.halts,
      traffic: this.traffic,
      nextHalt: this.route[h.idx].en,
      clock: fmtClock(this.start + this.t).slice(0, 5),
      dwell: this.phase === "dwell" ? { t: this.dwellT, guardReady: this.guardReady } : undefined,
      banker: this.banker,
      announced: this.announcedApproach,
      paHalt: this.paHalt,
    };
    resumePref.set(JSON.stringify(s));
  }

  /** Picks up a saved duty: the same duty laid out again, then the train, the clock and the trains ahead as saved. */
  private restore(s: SavedDuty) {
    if (s.duty !== this.duty || s.up !== this.up || s.fast !== this.fast) {
      this.duty = s.duty;
      this.begin(s.fast, s.up);
    }
    // After an engine change: the engine that took over.
    if (s.loco && s.loco in LOCOS && s.loco !== this.rake.loco && !fixedSet(this.rake)) {
      this.rake = { ...this.rake, loco: s.loco as LocoId, locoLivery: s.locoLivery ?? LOCOS[s.loco as LocoId].liveries[0].id };
      this.setTrain();
    }
    this.changeAt = s.changeAt ?? -1;
    this.trace = null;
    this.t = s.t;
    this.pos = s.pos;
    this.furthest = s.pos;
    this.v = 0;
    this.reverse = false;
    this.locoBrake = 0;
    this.locoBc = 0;
    this.dynBrake = 0;
    this.notch = -4;
    this.next = s.next;
    this.points = s.points;
    this.carried = s.carried;
    this.passengers = s.passengers;
    this.revenue = s.revenue ?? 0;
    this.revenueStart = s.revenueStart ?? this.revenue;
    this.comfort = s.comfort ?? 100;
    this.complained = this.comfort < 40 ? 2 : this.comfort < 70 ? 1 : 0;
    this.dutyPoints = s.dutyPoints;
    this.rating = s.rating;
    this.stats = { ...s.stats };
    this.halts = s.halts as Halt[];
    this.traffic = s.traffic as TrafficTrain[];
    this.banker = !!s.banker;
    this.announcedApproach = s.announced ?? -1;
    this.paHalt = s.paHalt ?? -1;
    this.pending = null;
    this.phaseT = 0;
    this.couple = 0;
    if (s.dwell) {
      // Saved at a platform: the stop carries on, doors open, with the time it had left.
      this.phase = "dwell";
      this.dwellT = s.dwell.t;
      this.guardReady = s.dwell.guardReady;
      this.doors = true;
      this.say("DUTY RESUMED", `At the platform • then on to ${s.nextHalt}`, "good");
      return;
    }
    // Saved on the move: standing on the line, ready to go.
    this.phase = "run";
    this.doors = false;
    this.say("DUTY RESUMED", `Next halt ${s.nextHalt} • power up when the signal allows`, "good");
  }

  /** The real train you are driving, or null for the all-stops passenger, a freight or a Mumbai local. */
  service: Service | null = null;

  /** The duty a best run belongs to: the route, the direction, the service and the engine. */
  private runKey() {
    const what = this.emu ? (this.fast ? "fast" : "slow") : this.service ? String(this.service.no) : this.freight ? "freight" : "pass";
    return `${this.routeDef.id}|${this.up ? 1 : 0}|${what}|${this.emu ? "emu" : this.rake.loco}`;
  }

  /** Takes the service pick; returns true unless it is an all-stops run. */
  private choose(pick: number) {
    const { train, allStops } = pickService(this.routeDef, Math.round(pick));
    let t = train;
    // A Vande Bharat set runs as the route's Vande Bharat service; a train with an engine never does.
    if (this.trainset && !t?.vb) t = this.routeDef.trains.find((x) => x.vb) ?? null;
    if (!this.trainset && t?.vb) t = null;
    this.service = this.freight ? null : t;
    return !allStops;
  }

  /** Whether this duty halts at station i of the route (the ends always). */
  private haltsAt(st: Station, i: number, n: number) {
    if (i === 0 || i === n - 1) return true;
    // Trains needing bankers stop where they are attached and dropped.
    const b = this.routeDef.banker;
    if (b && this.up && !this.emu && !this.trainset && (st.en === b.from || st.en === b.to)) return true;
    // A freight runs through a station just short of the end (on these shortened lines, under 2.5 km): there is no
    // reason for a goods train to stop there, and its goods siding needs the room.
    if (this.freight && this.stationPos(n - 1) - this.stationPos(i) < 2500) return false;
    if (this.service) return this.service.stops.includes(st.en);
    return !this.fast || st.fast;
  }

  /** Where the train really starts and ends, this way round (beyond the stretch you drive for a through train). */
  get ends(): { from: End; to: End } {
    const t = this.service;
    if (t) return this.up ? { from: t.from, to: t.to } : { from: t.to, to: t.from };
    const r = this.route;
    const end = (st: Station): End => ({ en: spoken(st), hi: st.mr, ta: st.ta });
    return { from: end(r[0]), to: end(r[r.length - 1]) };
  }

  /** The train ends its run at the last station of the stretch. */
  get terminates() {
    const last = this.route[this.route.length - 1];
    return [last.en, spoken(last), last.en.replace(/ Jn$/, "")].includes(this.ends.to.en);
  }

  /** The title-screen picks, so the demo behind the menu follows them. */
  private pickKey() {
    return dutyKey();
  }

  private setTrain() {
    const r = this.rake;
    if (r.loco === "emu") {
      this.vehicles = Array.from({ length: CARS }, (_, i) => ({ kind: "emu" as const, len: CAR_LEN, id: "emu", label: String(i + 1) }));
      return;
    }
    if (r.loco === "t18") {
      this.vehicles = Array.from({ length: 16 }, (_, i) => ({ kind: i === 0 ? ("loco" as const) : ("coach" as const), len: 24, id: i === 0 || i === 15 ? "t18" : "cc", label: i === 0 ? "TRAIN 18" : i === 15 ? "DTC" : `C${i}` }));
      return;
    }
    const labels = coachLabels(r.coaches);
    this.vehicles = [
      { kind: "loco", len: LOCOS[r.loco].len, id: r.loco, label: LOCOS[r.loco].cls },
      ...r.coaches.map((id, i) => ({ kind: "coach" as const, len: coachLen(id, r.family), id, label: labels[i] })),
    ];
  }

  get emu() {
    return this.rake.loco === "emu";
  }

  /** The Train 18 set: motors under the cars, no engine and no bankers. */
  get trainset() {
    return this.rake.loco === "t18";
  }

  get freight() {
    return isFreight(this.rake);
  }

  get trainLen() {
    return rakeLen(this.rake);
  }

  get mass() {
    // Backing on: the engine alone.
    return this.couple === 1 || this.couple === 5 ? LOCOS[this.rake.loco].mass : rakeMass(this.rake);
  }

  /** Metres between the engine and its coaches while it backs on (0 once coupled). */
  get coupleGap() {
    return this.couple === 1 || this.couple === 5 ? Math.max(0, this.pos - this.coupleHome) : 0;
  }

  get maxKmh() {
    return rakeMaxKmh(this.rake);
  }

  get platformLen() {
    return this.routeDef.platform;
  }

  /** Where the front of the train stops, from the platform centre: the car-stop marker near the far end. */
  get marker() {
    return this.platformLen / 2 - 8;
  }

  /** Brake pipe and brake cylinder pressures for the cab gauges, kg/cm²: 5 and 0 when released. */
  get brakeGauges() {
    // The loco brake fills the engine's cylinders to 3.5 at full.
    const bc = Math.max(Math.min(1.7, this.brakeFrac) * 2.2, this.locoBc * 3.5);
    const charged = Math.min(5, Math.max(0, this.mr - 1));
    return { bp: Math.max(0, charged - Math.min(1, this.brakeFrac) * 1.6 - Math.max(0, this.brakeFrac - 1) * 4.8), bc, mr: this.mr };
  }

  /** Gradient under the train, rise per metre in the direction of travel (+ uphill). */
  gradeAt(p: number) {
    return rangeAt(this.routeDef.grades, this.kmAt(p), 0) * this.line.dir;
  }

  get grade() {
    return this.gradeAt(this.pos - this.trainLen / 2);
  }

  /** Tunnels and river bridges of this duty as line positions, kept clear of the platforms. */
  tunnelsP: [number, number][] = [];
  bridgesP: [number, number][] = [];

  /** In a tunnel (by the cab). */
  inTunnel(p = this.pos) {
    return this.tunnelsP.some(([a, b]) => p >= a && p <= b);
  }

  // ---- route ------------------------------------------------------------------------

  /** Stations in the order of this duty. */
  get route(): Station[] {
    return this.line.stations;
  }

  /** Line position of a station's platform centre. */
  stationPos(i: number) {
    return this.line.posOfKm(this.route[i].km);
  }

  get lineEnd() {
    return this.stationPos(this.route.length - 1);
  }

  /** A freight's goods yard lies past the last station (it runs through the platform into it). */
  get yardPast() {
    return !!this.siding && this.siding.from > this.lineEnd;
  }

  /** Where the front of the train should stop at a halt. */
  stopAt(h: Halt) {
    if (this.siding && h === this.halts[this.halts.length - 1]) return this.siding.end - BERTH;
    return h.pos + this.marker;
  }

  get nextHalt(): Halt | null {
    return this.halts[this.next] ?? null;
  }

  /** The halt the train is standing at (during a dwell). */
  get atHalt(): Halt | null {
    return this.phase === "dwell" ? (this.halts[this.next - 1] ?? null) : null;
  }

  get kmh() {
    return this.v * 3.6;
  }

  /** Real kilometre post (chainage) at a line position. */
  kmAt(p: number) {
    return this.line.kmAt(p);
  }

  /** Speed limit in km/h: the approach to the terminus, the route's restrictions, line speed, and the train's top speed. */
  limitAt(p: number) {
    // The goods siding: 30 km/h from its home signal over the points, 15 km/h in the siding.
    if (this.siding && p >= this.siding.from - 40) return p >= this.siding.from + LOOP_TURN ? 15 : 30;
    const toEnd = (this.siding ? this.siding.end : this.lineEnd + this.marker) - p;
    if (toEnd < 330) return 25;
    if (toEnd < 1100) return 50;
    let lim = Math.min(rangeAt(this.routeDef.limits, this.kmAt(p), this.routeDef.lineKmh), Math.floor(this.maxKmh / 5) * 5);
    // Caution orders hold until the whole train is past the work.
    for (const c of this.cautions) if (p >= c.from && p <= c.to + this.trainLen) lim = Math.min(lim, c.lim);
    // After passing a red signal on calling-on: 15 km/h, ready to stop short of anything.
    for (const s of this.signals) if (s.callOnUsed && p >= s.pos && p <= s.pos + 400) lim = Math.min(lim, 15);
    // Into the loop line: 30 km/h over the points until the whole train is through.
    for (const s of this.signals) if (s.loop && p >= s.pos && p <= s.pos + 120 + this.trainLen) lim = Math.min(lim, 30);
    // A trackman showing red: 30 km/h from him until the whole train is past the obstruction.
    for (const e of this.events) if ((e.kind === "tree" || e.kind === "rocks") && e.state !== "cleared" && p >= e.pos - FLAG_BACK && p <= e.pos + this.trainLen) lim = Math.min(lim, 30);
    // Dense fog: the fog rule, 75 km/h.
    if (this.weather === "fog") lim = Math.min(lim, 75);
    // A hot axle: 60 km/h for the rest of the run.
    if (this.hotAxle) lim = Math.min(lim, 60);
    return lim;
  }

  get limit() {
    return this.limitAt(this.pos);
  }

  /**
   * 4-aspect signalling: red while a train is in the block the signal protects (or the platform beyond is held),
   * yellow when the next block is, double yellow the one after. A home routing you into the loop and the last
   * signal before the terminus clear only to yellow.
   */
  aspect(i: number): Aspect {
    const s = this.signals[i];
    if (!s) return "G";
    // Free roam: every signal clear.
    if (this.freeRoam) return "G";
    const red = (j: number) => (this.signals[j]?.hold ?? 0) > 0 || this.occ.has(j);
    if (red(i)) return "R";
    const a: Aspect = red(i + 1) ? "Y" : red(i + 2) ? "YY" : "G";
    if (a !== "Y" && (s.loop || this.lineEnd - s.pos < SIGNAL_GAP)) return "Y";
    return a;
  }

  /**
   * What a signal shows beside the line. A signal your train has passed goes back to danger at once (your train is in
   * the section beyond it), then steps back up as the train moves on: red while any of the train is in its section,
   * yellow one section further back, double yellow two, then green. (Only what is shown: whether a signal was passed
   * at danger is judged by aspect(), as it stood ahead of you.)
   */
  shownAspect(i: number): Aspect {
    const s = this.signals[i];
    if (!s || this.ghost || this.freeRoam || s.pos > this.pos) return this.aspect(i);
    const rear = this.pos - this.trainLen;
    const mine = (j: number) => {
      const a = this.signals[j]?.pos;
      if (a === undefined) return false;
      const b = this.signals[j + 1]?.pos ?? this.lineEnd + 2000;
      return a < this.pos && b > rear;
    };
    if (mine(i)) return "R";
    const own: Aspect = mine(i + 1) ? "Y" : mine(i + 2) ? "YY" : "G";
    const other = this.aspect(i);
    const rank: Record<Aspect, number> = { R: 0, Y: 1, YY: 2, G: 3 };
    return rank[own] < rank[other] ? own : other;
  }

  /** Which blocks the trains ahead are in. */
  private updateOccupancy() {
    this.occ.clear();
    const sig = this.signals;
    for (const t of this.traffic) {
      const span = mainSpan(t);
      if (!span) continue;
      for (let i = 0; i < sig.length; i++) {
        const end = sig[i + 1]?.pos ?? this.lineEnd + 2000;
        if (span[0] < end && span[1] > sig[i].pos) this.occ.add(i);
      }
    }
  }

  get nextSignal() {
    const i = this.signals.findIndex((s) => s.pos > this.pos);
    return i < 0 ? null : { i, s: this.signals[i], aspect: this.aspect(i), dist: this.signals[i].pos - this.pos };
  }

  // ---- what the shell reads -----------------------------------------------------------

  get score() {
    return Math.max(0, Math.round(this.points));
  }

  /** "Duties" on the result screen. */
  get distance() {
    return this.duty + (this.phase === "done" ? 1 : 0);
  }

  /** "Passengers" on the result screen. */
  get coins() {
    return this.carried;
  }

  get rumble() {
    if (this.status !== "running" || (this.phase !== "run" && this.phase !== "dwell")) return 0;
    return Math.min(1, 0.1 + this.kmh / 90) * (this.inTunnel() ? 1.3 : 1);
  }

  /** The locomotive's own sound: traction motors, transformer and blowers, or the diesel's engine. */
  get locoSound() {
    if (this.status !== "running" || this.phase === "done") return undefined;
    return {
      kind: this.emu ? ("emu" as const) : this.diesel ? ("diesel" as const) : ("electric" as const),
      variant: this.emu ? ("emu" as const) : LOCOS[this.rake.loco].sound,
      kmh: this.kmh,
      brake: Math.max(this.brakeFrac, this.locoBc),
      speed: Math.min(1, this.kmh / 140),
      // Dynamic braking loads the motors (and the diesel runs up to feed the blowers).
      load: this.tractionReady ? Math.max(Math.max(0, this.notch) / 4, this.dynBrake && this.v > 0.5 ? (this.dynBrake / 3) * 0.6 * dbLoad(this.v) : 0) : 0,
      powered: this.tractionReady,
      compressor: this.tractionReady && this.mr < 9.4,
      inside: this.view === "cab",
      inTunnel: this.inTunnel(),
      onBridge: this.bridgesP.some(([a, b]) => this.pos >= a && this.pos <= b),
      axles: this.axleOffsets,
      hits: this.hits,
      passing: this.passingNow(),
      platform: this.platformNear(),
      listen: this.listen,
    };
  }

  get clock() {
    return this.start + this.t;
  }

  /**
   * The time-of-day picker: moves the clock to this hour now. The timetable runs on the seconds since the duty
   * began (t), so due times and lateness keep their meaning; the sky, the lamps and the light follow the clock.
   */
  setHour(hour: number, label: string) {
    // The sky shows this hour now (its clock may run fast: see skyRate).
    let start = hour * 3600 - this.t * this.skyRate;
    while (start < 0) start += 86400;
    this.start = start;
    this.say(label.toUpperCase(), `The clock moves to ${fmtClock(this.clock).slice(0, 5)}`, "info");
  }

  /** The sky's clock (seconds of the day): the timetable clock, or faster with Time of day passes: Fast. */
  get skyClock() {
    return this.start + this.t * this.skyRate;
  }

  /** Projected seconds late (+) or early (-) at the next halt. */
  /**
   * Seconds behind the timetable at the next halt, predicted: the clock now, the rest of the stop, and the run there
   * by the same estimate the timetable was made with (so a train that leaves on time and drives to the limits shows
   * on time, from the start). Moving already, it saves the time a standing start would lose gathering speed.
   */
  get lateness() {
    const h = this.nextHalt;
    if (!h) return 0;
    const stop = this.stopAt(h);
    const dist = Math.max(0, stop - this.pos);
    let eta: number;
    if (this.emu) eta = this.v > 8 ? dist / Math.max(this.v * 0.8, 1) : hopTime(dist) + 10;
    else {
      // The run estimate walks the line in 25 m steps: worked out once per step, not every frame.
      const key = `${h.idx}|${Math.round(this.pos / 25)}`;
      if (this.etaCache.key !== key) this.etaCache = { key, run: dist > 1 ? this.runTime(this.pos, stop) : 0 };
      // Never faster than the whole way at line speed.
      eta = Math.max(dist / Math.max(this.routeDef.lineKmh / 3.6, 1), this.etaCache.run - this.v / 0.6);
      // The last halt has recovery time in its timetable.
      if (h.idx === this.route.length - 1) eta += 45;
    }
    return this.t + (this.phase === "dwell" ? Math.max(0, this.dwellT) : 0) + eta - h.due;
  }
  private etaCache = { key: "", run: 0 };

  // ---- input ------------------------------------------------------------------------

  input(action: Action) {
    if (this.status !== "running") return;
    if (this.phase === "done") {
      if (this.phaseT > 1.5) {
        this.ev.onBreak?.();
        this.nextDuty();
      }
      return;
    }
    if (action === "up") this.setNotch(this.notch + 1);
    else if (action === "down") this.setNotch(this.notch - 1);
    // Space: depart once the guard has rung the bell, otherwise the horn.
    else if (action === "punch") {
      if (this.phase === "dwell" && this.guardReady && this.notch <= 0) this.setNotch(2);
      else this.horn();
    }
    else if (action === "kick") this.horn();
    else if (action === "special") this.setNotch(-5);
    else if (action === "grab" || action === "left" || action === "right") {
      const n = VIEWS.length;
      this.view = VIEWS[(VIEWS.indexOf(this.view) + (action === "left" ? n - 1 : 1)) % n];
      // No seats to sit among on a freight: past the Inside view.
      if (this.view === "inside" && !this.seatedCoaches.length) this.view = VIEWS[(VIEWS.indexOf(this.view) + (action === "left" ? n - 1 : 1)) % n];
      this.camYaw = 0;
      this.camPitch = 0;
      this.camAlong = 0;
      this.zoom = 1;
      this.viewT = 1.6;
    }
  }

  /** Ready to take power: pantograph up and VCB closed (diesel: engine running). */
  get tractionReady() {
    return this.panto && (this.vcb || this.diesel) && this.cranking <= 0;
  }

  /** The diesel's starter is turning the engine over (for the scene: a burst of smoke as it catches). */
  get crankingNow() {
    return this.cranking > 0;
  }

  get diesel() {
    return LOCOS[this.rake.loco].kind === "diesel";
  }

  /** Cab switches: pantograph (diesel: engine start), VCB, sander. */
  /**
   * ENGINE START / STOP: one button for the whole start-up. Electric: the pantograph rises to the wire, then (once
   * it is up, about 2.6 s) the VCB closes. Diesel: the engine cranks and fires. Pressed again: shut down (VCB open,
   * pantograph down; or the diesel stopped).
   */
  private engineSwitch() {
    if (this.tractionReady || this.startT >= 0 || this.cranking > 0) {
      this.startT = -1;
      if (this.diesel) {
        this.panto = false;
        this.cranking = 0;
      } else {
        this.vcb = false;
        this.panto = false;
        this.ev.onSound?.("vcb");
      }
      this.say("ENGINE SHUT DOWN", "ENGINE START to start it again", "info");
      return;
    }
    if (this.diesel) {
      this.panto = true;
      this.cranking = 4;
      this.ev.onSound?.("crank");
      this.say("ENGINE CRANKING", "The diesel fires up in a few seconds", "info");
      return;
    }
    if (this.lineDead > 0) {
      this.say("NO LINE VOLTAGE", "Wait for the overhead power to come back", "bad");
      return;
    }
    this.panto = true;
    this.startT = 0;
    this.ev.onSound?.("panto");
    this.say("STARTING UP", "Pantograph up, then the VCB closes", "info");
  }

  /**
   * Events on the way: one or two a duty, well clear of the stations (an obstruction's trackman too), tunnels,
   * bridges, level crossings, track work and the goods siding, and a few kilometres apart.
   */
  private planEvents(zones: number[][], free: (a: number, b: number) => boolean) {
    this.events = [];
    if (this.ghost || eventsPref.get() !== 1) return;
    const n = 1 + (Math.random() < 0.45 ? 1 : 0);
    const mumbai = this.routeDef.id === "mumbai";
    for (let tries = 0; tries < 60 && this.events.length < n; tries++) {
      const blocked = !mumbai && Math.random() >= 0.6;
      const back = blocked ? FLAG_BACK + 150 : 400;
      const pos = rand(this.pos + 1800 + back, this.lineEnd - 1500);
      // Boulders in the hills (half the time), a fallen tree elsewhere.
      const hills = ["ghat", "konkan"].includes(rangeAt(this.routeDef.themes, this.kmAt(pos), "plains"));
      const kind: LineEvent["kind"] = mumbai ? "people" : !blocked ? "cattle" : hills && Math.random() < 0.5 ? "rocks" : "tree";
      const a = pos - back;
      const b = pos + 300;
      if (!free(a, b) || zones.some(([z0, z1]) => b > z0 - 500 && a < z1 + 500)) continue;
      if ([...this.tunnelsP, ...this.bridgesP].some(([x, y]) => b > x - 300 && a < y + 300)) continue;
      if (this.cautions.some((c) => b > c.from - 300 && a < c.to + 300)) continue;
      if (this.siding && b > this.siding.from - 400) continue;
      if (this.events.some((e) => Math.abs(e.pos - pos) < 3000)) continue;
      this.events.push({ kind, pos, state: "waiting", t: 0, side: Math.random() < 0.5 ? 1 : -1, warned: false, wait: 0 });
    }
    this.events.sort((x, y) => x.pos - y.pos);
  }

  /** A message on the cab radio (a crackle first). */
  private call(who: RadioWho, text: string) {
    if (this.ghost) return;
    this.radio = { who, text, t: 9 };
    this.ev.onSound?.("radio");
  }

  /**
   * This duty's situations: now and then being overtaken in a loop by a Rajdhani (not on a local), a late platform
   * change to the loop line, and the alarm chain pulled (not on a freight).
   */
  private planSituations(free: (a: number, b: number) => boolean) {
    this.situations = [];
    this.overtaker = null;
    this.crossMove = null;
    this.acp = 0;
    this.catchUp = -1;
    this.inspectT = -1;
    this.radio = null;
    if (this.ghost || situationsPref.get() !== 1) return;
    const mids = this.halts.map((_, k) => k).filter((k) => k > 0 && k < this.halts.length - 1);
    const homeOf = (k: number) => this.signals.find((s) => s.kind === "home" && s.pos < this.halts[k].pos && this.halts[k].pos - s.pos < 1000);
    const starterOf = (k: number) => this.signals.find((s) => s.kind === "starter" && s.pos > this.halts[k].pos);
    if (!this.emu && mids.length && Math.random() < 0.55) {
      const k = pick(mids);
      const home = homeOf(k);
      const starter = starterOf(k);
      if (home && starter && !home.callOn) {
        if (!home.loop) {
          home.loop = true;
          this.loopsP.push(this.loopSpan(this.halts[k]));
          this.loopsP.sort((a, b) => a[0] - b[0]);
          this.halts[k].left = true;
        }
        this.situations.push({ kind: "overtake", halt: k, at: home.pos, state: 0, t: 0, coach: "" });
      }
    }
    const others = mids.filter((k) => !this.situations.some((s) => s.halt === k));
    if (!this.emu && others.length && Math.random() < 0.35) {
      const k = pick(others);
      const home = homeOf(k);
      if (home && starterOf(k) && !home.loop && !home.callOn) this.situations.push({ kind: "platform", halt: k, at: home.pos - 2000, state: 0, t: 0, coach: "" });
    }
    // A light engine crossing over at a big station: its home signal held at danger while it does.
    const bigs = mids.filter((k) => this.route[this.halts[k].idx].big && !this.situations.some((s) => s.halt === k));
    if (!this.emu && bigs.length && Math.random() < 0.4) {
      const k = pick(bigs);
      const home = homeOf(k);
      if (home && !home.loop && !home.callOn) this.situations.push({ kind: "crossing", halt: k, at: home.pos, state: 0, t: 0, coach: "" });
    }
    if (!this.freight && Math.random() < 0.4) {
      const labels = this.emu ? Array.from({ length: 10 }, (_, i) => `car ${i + 2}`) : this.trainset ? Array.from({ length: 14 }, (_, i) => `C${i + 1}`) : coachLabels(this.rake.coaches).filter((l) => !["EOG", "PC"].includes(l));
      for (let tries = 0; tries < 30 && labels.length; tries++) {
        const a = rand(this.pos + 2500, this.lineEnd - 2000);
        if (!free(a - 200, a + 700) || this.halts.some((h) => Math.abs(h.pos - a) < 900)) continue;
        this.situations.push({ kind: "acp", halt: -1, at: a, state: 0, t: 0, coach: pick(labels) });
        break;
      }
    }
    this.planTurnouts();
  }

  /** The situations as the duty runs (see Situation), and the radio's message timing out. */
  private stepSituations(dt: number) {
    if (this.radio) {
      this.radio.t -= dt;
      if (this.radio.t <= 0) this.radio = null;
    }
    const o = this.overtaker;
    if (o) {
      o.front += o.v * dt;
      if (!o.horned && o.front > this.pos - this.trainLen - 150) {
        o.horned = true;
        this.ev.onSound?.("passhorn");
      }
      if (o.front - o.len > this.pos + 2500) this.overtaker = null;
    }
    if (this.ghost) return;
    for (const s of this.situations) {
      if (s.state === 3) continue;
      const h = this.halts[s.halt];
      const name = h ? this.route[h.idx].en : "";
      if (s.kind === "overtake" && h) {
        const starter = this.signals.find((x) => x.kind === "starter" && x.pos > h.pos);
        if (s.state === 0 && this.next <= s.halt && this.pos > s.at - 2500) {
          s.state = 1;
          this.call("CONTROL", `Take the loop at ${name}. The Rajdhani Express is close behind and will overtake you there: your starter stays at danger until it has passed.`);
          // The timetable allows for the wait.
          for (let i = s.halt; i < this.halts.length; i++) this.halts[i].due += 150;
        }
        if (s.state === 1 && this.phase === "dwell" && this.next - 1 === s.halt && starter) {
          s.state = 2;
          starter.hold = 1e6;
          this.overtaker = { front: h.pos - 1000, v: 31, len: rakeLen(OVERTAKER.rake), preset: OVERTAKER.id, horned: false };
          this.call("STATION MASTER", `You are in the loop at ${name}. The Rajdhani is a kilometre out: stand by, the starter clears once it has passed.`);
        }
        if (s.state === 2 && starter && (!this.overtaker || this.overtaker.front - this.overtaker.len > starter.pos + 60)) {
          s.state = 3;
          starter.hold = 0;
          this.call("STATION MASTER", "Rajdhani has passed. Your starter is off: right away when you are ready.");
        }
        continue;
      }
      if (s.kind === "platform" && h) {
        if (this.next > s.halt) s.state = 3;
        else if (this.pos > s.at) {
          s.state = 3;
          const home = this.signals.find((x) => x.kind === "home" && x.pos < h.pos && h.pos - x.pos < 1000);
          const starter = this.signals.find((x) => x.kind === "starter" && x.pos > h.pos);
          // Too close to the points by now, or the engine change is here: no change after all.
          if (!home || !starter || home.loop || home.pos - this.pos < 800 || s.halt === this.changeAt) continue;
          home.loop = true;
          this.loopsP.push(this.loopSpan(h));
          this.loopsP.sort((a, b) => a[0] - b[0]);
          h.left = true;
          h.platform = 3;
          this.planTurnouts();
          this.call("STATION MASTER", `Platform change at ${name}: you will be received on platform 3, the loop line. The home signal shows the route: 30 km/h over the points.`);
        }
        continue;
      }
      if (s.kind === "crossing" && h) {
        const home = this.signals.find((x) => x.kind === "home" && Math.abs(x.pos - s.at) < 1);
        if (!home) {
          s.state = 3;
          continue;
        }
        if (s.state === 0 && this.next <= s.halt && this.pos > s.at - 3000) {
          s.state = 1;
          home.hold = 1e6;
          const xc = h.pos - this.platformLen / 2 - XOVER_OFF;
          // Already on its way: its front out on the crossover, its rear still on your line, across your path.
          const len = LOCOS.wdg4.len;
          this.crossMove = { xc, s: XOVER_LEAD + len, moving: true, loco: "wdg4", livery: LOCOS.wdg4.liveries[0].id, len, told: false };
          this.call("STATION MASTER", `Home signal at ${name} is on: a light engine is crossing over to the down line in front of you. Stop at the home signal.`);
        }
        const m = this.crossMove;
        if (s.state === 1 && m) s.state = 2;
        if (s.state === 2 && m) {
          // It stands foul of your line, waiting for its road on the other main; once you stand at the home signal
          // it gets it and runs across (11 km/h), clear of your line in about 7 s.
          const standing = this.v < 0.3 && s.at - this.pos < 400 && s.at - this.pos > -5;
          if (standing) s.t += dt;
          if (m.moving && !this.collision && s.t > 3) m.s += XOVER_V * dt;
          if (!m.told && this.crossAt(m.s - m.len).x >= FOUL_X) {
            m.told = true;
            home.hold = 0;
            if (this.status === "running") this.call("STATION MASTER", `Light engine is clear of your line. Home signal at ${name} is off.`);
          }
          if (m.s - m.len > XOVER_LEAD + XOVER_DIAG + 250) {
            this.crossMove = null;
            s.state = 3;
          }
        }
        continue;
      }
      if (s.kind === "acp") {
        if (s.state === 0 && this.phase === "run" && this.pos >= s.at && this.v > 4) {
          s.state = 1;
          this.acp = 1;
          this.ev.onSound?.("brake");
          this.call("GUARD", `Alarm chain pulled in ${s.coach}! The brakes are coming on: bring the train to a stand.`);
        } else if (s.state === 1 && this.v < 0.05) {
          s.state = 2;
          s.t = 0;
          this.acp = 2;
          this.call("GUARD", `Standing. I am walking to ${s.coach} to see what happened and reset the chain.`);
        } else if (s.state === 2) {
          s.t += dt;
          if (s.t > 22) {
            s.state = 3;
            this.acp = 0;
            this.call("GUARD", `${s.coach}: a passenger pulled it to get down at a village. Chain reset, the brake pipe is charging. Right away.`);
          }
        }
      }
    }
  }

  /** After running into cattle or people: the stop, then the guard's inspection (see inspectT). */
  private stepInspection(dt: number) {
    if (this.inspectT < 0) return;
    if (this.acp === 1) {
      if (this.v < 0.05) {
        this.acp = 2;
        this.call("GUARD", "Standing. Walking the train: checking the brake gear, the cattle guard and the hose pipes.");
      }
      return;
    }
    this.inspectT += dt;
    if (this.inspectT > 18) {
      this.inspectT = -1;
      this.acp = 0;
      this.call("GUARD", "Inspected: no damage to the brake gear or the pipes. Brake pipe charged: right away, and keep a sharp lookout.");
    }
  }

  /** The nearest event still on the line ahead that you have been warned of, for the HUD: what and how far. */
  get eventAhead(): { what: string; dist: number } | null {
    for (const e of this.events) {
      const d = e.pos - this.pos;
      if (!e.warned || d < -5 || d > 1800) continue;
      if ((e.kind === "cattle" || e.kind === "people") && e.state !== "waiting") continue;
      if ((e.kind === "tree" || e.kind === "rocks") && e.state === "cleared") continue;
      return { what: e.kind === "cattle" ? "CATTLE" : e.kind === "people" ? "PEOPLE" : e.state === "clearing" ? "GANG AT WORK" : "OBSTRUCTION", dist: Math.max(0, Math.round(d / 10) * 10) };
    }
    return null;
  }

  /** The events on the line ahead as the train comes up to them (see LineEvent). */
  private stepEvents(dt: number) {
    if (this.ghost || !this.events.length) return;
    // No surprises during the driving lessons.
    if (this.lesson >= 0) {
      this.events = [];
      return;
    }
    for (const e of this.events) {
      const d = e.pos - this.pos;
      if (e.kind === "cattle" || e.kind === "people") {
        const what = e.kind === "cattle" ? "cattle" : "people";
        if (e.state === "waiting") {
          if (!e.warned && d > 0 && d < 650) {
            e.warned = true;
            this.say(e.kind === "cattle" ? "CATTLE ON THE LINE" : "TRESPASSERS ON THE LINE", "Sound the horn (H) to clear them, or stop short", "bad");
          }
          if (d > 0 && d < 550 && this.t - this.lastHorn < 0.6) {
            e.state = "leaving";
            e.t = 0;
            if (d > 150) {
              this.points += 40;
              this.say("LINE CLEAR", `Your horn moved the ${what} off the line in good time. +40`, "good");
            }
          } else if (d > 0 && d < 250 && this.v < 0.1) {
            e.wait += dt;
            if (e.wait > 8) {
              e.state = "leaving";
              e.t = 0;
              this.say("LINE CLEAR", `The ${what} moved off. Carry on`, "info");
            }
          }
        } else if (e.state === "leaving") {
          e.t += dt;
          if (e.t > (e.kind === "cattle" ? 6 : 3)) e.state = "gone";
        }
        if (onTheLine(e) && d <= 0 && d > -40) {
          e.state = "gone";
          if (this.kmh > 5) {
            this.points -= 250;
            this.rating -= 0.5;
            this.comfort = Math.max(0, this.comfort - 15);
            this.ev.onSound?.("stumble");
            buzz([160, 60, 160]);
            this.say(e.kind === "cattle" ? "CATTLE HIT" : "NEAR MISS", e.kind === "cattle" ? "You ran into the cattle. Sound the horn early when you see them. −250" : "The people only just jumped clear. Horn early, brake if they stay. −250", "bad");
            // The rule after running into anything: stop, and the train is inspected before it moves on.
            this.acp = 1;
            this.inspectT = 0;
            this.ev.onSound?.("brake");
            this.call("GUARD", e.kind === "cattle" ? "We hit cattle! Emergency brakes on: bring the train to a stand, I will check the train." : "Someone was struck at the front! Emergency stop: bring the train to a stand.");
          }
        }
        continue;
      }
      // A fallen tree or boulders.
      if (e.state === "cleared") continue;
      if (!e.warned && this.pos > e.pos - FLAG_BACK - 700) {
        e.warned = true;
        this.ev.onSound?.("whistle");
        this.say("TRACKMAN SHOWING RED", `${e.kind === "tree" ? "A tree has fallen" : "Boulders have fallen"} across the line ahead: 30 km/h past the trackman, and stop short of it`, "bad");
      }
      if (e.state === "waiting" && d > 0 && d < 220 && this.v < 0.1) {
        e.state = "clearing";
        e.t = 0;
        this.say("GANG AT WORK", `The trackmen are clearing the ${e.kind === "tree" ? "tree" : "rocks"}: wait for them`, "info");
      }
      if (e.state === "clearing") {
        e.t += dt;
        if (e.t > 18) {
          e.state = "cleared";
          this.points += 100;
          this.say("LINE CLEAR", "The gang has cleared the line and the trackman shows green: proceed. +100", "good");
        }
      }
      if ((e.state === "waiting" || e.state === "clearing") && this.pos >= e.pos - 1.5) {
        this.pos = e.pos - 1.5;
        if (this.kmh > 12) {
          // Cleared away meanwhile, so a lifeline puts you back on a clear line.
          e.state = "cleared";
          this.status = "crashed";
          this.v = 0;
          this.ev.onSound?.("crash");
          buzz([220, 90, 220]);
          this.ev.onCrash?.("obstruction");
          return;
        }
        this.v = 0;
        if (e.state === "waiting") {
          e.state = "clearing";
          e.t = 0;
          this.points -= 100;
          this.say("INTO THE OBSTRUCTION", "You nudged it at walking pace: no harm done this time. The gang clears it. −100", "bad");
        }
      }
    }
  }

  /** Plans the duty's breakdown as the train first moves off, strikes it on the way, and clears what clears itself. */
  private stepFailure(dt: number) {
    if (this.ghost) return;
    if (!this.failPlanned && this.phase === "run") {
      this.failPlanned = true;
      if (failuresPref.get() === 1 && !this.freeRoam && Math.random() < 0.6) {
        const kinds: NonNullable<LocalGame["failure"]>["kind"][] = ["signal", "brakes"];
        kinds.push(this.diesel ? "engine" : "ohe");
        if (!this.emu) kinds.push("hotaxle");
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const room = Math.max(0, this.lineEnd - this.pos);
        this.failure = { kind, at: this.pos + room * (0.25 + Math.random() * 0.4), fired: false };
      }
    }
    const f = this.failure;
    if (f && !f.fired && this.pos >= f.at && this.phase === "run") {
      f.fired = true;
      if (f.kind === "ohe") {
        this.vcb = false;
        this.lineDead = 10 + Math.random() * 8;
        this.ev.onSound?.("vcb");
        this.say("VCB TRIPPED", "Overhead line power lost: coast. Close it again (ENGINE START) once the line is back", "bad");
      } else if (f.kind === "engine") {
        this.panto = false;
        this.cranking = 0;
        this.ev.onSound?.("clank");
        this.say("ENGINE SHUT DOWN", "Low lube oil pressure tripped the diesel. Restart it: ENGINE START", "bad");
      } else if (f.kind === "hotaxle") {
        this.hotAxle = true;
        // Its own message, not the plain speed-restriction notice.
        this.lastLimit = Math.min(this.lastLimit, this.limit);
        this.ev.onSound?.("bell");
        this.say("HOT AXLE", "The hot box detector flagged a coach: 60 km/h for the rest of the run", "bad");
      } else if (f.kind === "signal") {
        const s = this.signals.find((x) => !x.passed && x.pos - this.pos > 900);
        if (s) {
          s.hold = 1e6;
          s.callOn = true;
          this.say("SIGNAL FAILURE AHEAD", "The next signal is stuck at red: stop at it, wait for the calling-on, then 15 km/h", "bad");
        }
      } else {
        this.binding = true;
        this.say("BRAKES BINDING", "A coach's brakes are dragging: stop, and the guard will release them", "bad");
      }
    }
    if (this.lineDead > 0) {
      this.lineDead -= dt;
      if (this.lineDead <= 0) this.say("LINE VOLTAGE BACK", "Close the VCB: ENGINE START", "good");
    }
    if (this.binding && this.stillT > 6) {
      this.binding = false;
      this.say("BRAKES RELEASED", "The guard released the binding brakes. Carry on", "good");
    }
  }

  /** The steps of the driving lessons: what to do, and when it counts as done. */
  private static LESSONS: { title: string; text: string; done: (g: LocalGame) => boolean }[] = [
    { title: "LESSON 1: THE GUARD", text: "Passengers are boarding. Wait for the guard's bell and green flag before you move", done: (g) => g.guardReady || g.phase === "run" },
    { title: "LESSON 2: RELEASE THE BRAKES", text: "Move the controller up to N (↑, W, or drag the lever). The brake cylinders empty", done: (g) => g.notch >= 0 },
    { title: "LESSON 3: POWER", text: "Notch up to P2-P4 (↑ again). Heavy trains are slow to start: be patient", done: (g) => g.kmh > 12 },
    { title: "LESSON 4: LIMITS AND SIGNALS", text: "The red circle is the speed limit; the signal panel shows the next aspect. Green: line speed. Yellow: be ready to stop", done: (g) => g.kmh > 35 || g.lessonT > 14 },
    { title: "LESSON 5: THE HORN", text: "Sound the horn (H, or HORN) at every W/L board before a level crossing. Kavach brakes you if you overspeed", done: (g) => g.lessonT > 12 },
    { title: "LESSON 6: STOPPING", text: "Brake early for the halt: B1-B4 (↓). Aim the front at the STOP board, then hold B4 until the guard rings", done: (g) => g.lessonDone },
  ];
  /** Seconds on the current lesson step, and whether the halt in the last step was reached. */
  lessonT = 0;
  lessonDone = false;

  private stepLesson() {
    if (this.lesson < 0 || this.ghost) return;
    const steps = LocalGame.LESSONS;
    // The last step ends at the next halt the train stops at.
    if (this.lesson === steps.length - 1) {
      if (this.lessonHalt < 0) this.lessonHalt = this.next;
      this.lessonDone = this.next > this.lessonHalt;
    }
    const step = steps[this.lesson];
    if (step.done(this)) {
      this.lesson++;
      this.lessonT = 0;
      if (this.lesson >= steps.length) {
        this.lesson = -1;
        lessonsPref.set(0);
        this.say("LESSONS COMPLETE", "Well driven! Turn the lessons on again in Settings any time", "good");
        this.ev.onSound?.("level");
        return;
      }
      this.say(steps[this.lesson].title, steps[this.lesson].text, "info");
      return;
    }
    // Shown until done: said again whenever nothing else is on screen.
    if (!this.banner) this.say(step.title, step.text, "info");
  }

  /** Seconds into the electric start-up (pantograph rising), or -1. */
  private startT = -1;

  private stepStartUp(dt: number) {
    if (this.startT < 0) return;
    this.startT += dt;
    if (this.startT < 2.6) return;
    this.startT = -1;
    if (!this.panto || this.vcb) return;
    this.vcb = true;
    if (this.notch > 0) this.setNotch(0);
    this.ev.onSound?.("vcb");
    this.say("ENGINE RUNNING", "Compressors on: wait for air, then release the brakes", "good");
  }

  dash(id: string) {
    if (this.status !== "running" || this.ghost) return;
    if (id === "engine") {
      this.engineSwitch();
      return;
    }
    if (id === "panto") {
      if (this.diesel) {
        if (this.panto) {
          this.panto = false;
          this.say("ENGINE SHUT DOWN", "ENGINE START to start it again", "info");
        } else {
          this.panto = true;
          this.cranking = 4;
          this.ev.onSound?.("crank");
          this.say("ENGINE CRANKING", "The diesel fires up in a few seconds", "info");
        }
      } else {
        if (this.panto && this.vcb) {
          // Lowering under load draws an arc: the breaker trips first.
          this.vcb = false;
          this.say("VCB OPENED", "Open the VCB before lowering the pantograph", "info");
        }
        this.panto = !this.panto;
        this.say(this.panto ? "PANTOGRAPH RAISED" : "PANTOGRAPH LOWERED", this.panto ? "25 kV on the roof. Now close the VCB" : "No power to the loco", "info");
        this.ev.onSound?.("panto");
      }
    } else if (id === "vcb") {
      if (this.diesel) {
        this.say("DIESEL LOCO", "No VCB: press ENGINE START", "info");
        return;
      }
      if (!this.vcb && !this.panto) {
        this.say("ENGINE OFF", "Press ENGINE START", "bad");
        return;
      }
      this.vcb = !this.vcb;
      if (this.vcb && this.notch > 0) this.setNotch(0);
      this.say(this.vcb ? "VCB CLOSED" : "VCB OPENED", this.vcb ? "Compressors running. Wait for MR pressure before releasing the brakes" : "Traction cut", "info");
      this.ev.onSound?.("vcb");
    } else if (id === "sand") {
      this.sanding = 5;
      this.ev.onSound?.("brake");
    } else if (id === "head") {
      this.headlight = !this.headlight;
      this.ev.onSound?.("clank");
    } else if (id === "flasher") {
      this.flasher = !this.flasher;
      this.ev.onSound?.("clank");
    } else if (id === "wiper") {
      this.wipers = !this.wipers;
      this.ev.onSound?.("clank");
    } else if (id === "reverse") {
      if (this.v > 0.3) {
        this.say("STOP FIRST", "The reverser moves only at a stand", "bad");
        return;
      }
      if (this.notch > 0) {
        this.say("POWER OFF FIRST", "Put the controller to N or brake, then the reverser", "bad");
        return;
      }
      this.reverse = !this.reverse;
      this.ev.onSound?.("clank");
      this.say(this.reverse ? "REVERSER: REVERSE" : "REVERSER: FORWARD", this.reverse ? "Back up at 15 km/h at most. Watch behind (last coach view)" : "Ready to run forward", "info");
    } else if (id === "photo") {
      this.photo = !this.photo;
      // The free camera, to frame the shot (drag to look, pinch or wheel to zoom).
      if (this.photo) this.view = "free";
    } else if (id === "map") {
      mapPref.set(mapPref.get() === 1 ? 0 : 1);
      this.ev.onSound?.("clank");
    } else if (id === "lbrake") {
      if (this.emu || this.trainset) {
        this.say("NO LOCO BRAKE", "A multiple unit has the train brake only (the controller)", "info");
        return;
      }
      this.locoBrake = this.locoBrake === 0 ? 0.5 : this.locoBrake === 0.5 ? 1 : 0;
      this.ev.onSound?.(this.locoBrake > 0 ? "brake" : "brakerelease");
      this.say(this.locoBrake === 0 ? "LOCO BRAKE RELEASED" : `LOCO BRAKE ${this.locoBrake < 1 ? "HALF" : "FULL"}`, this.locoBrake ? "The engine's own brakes: they hold the train at a stand" : "The engine rolls free", "info");
    } else if (id === "dynbrake") {
      if (!this.tractionReady) {
        this.say("ENGINE OFF", "The dynamic brake needs the engine running", "bad");
        return;
      }
      if (this.notch > 0) this.setNotch(0);
      this.dynBrake = (this.dynBrake + 1) % 4;
      this.ev.onSound?.("clank");
      const regen = this.emu || this.trainset || LOCOS[this.rake.loco].sound === "3phase";
      this.say(this.dynBrake ? `${regen ? "REGENERATIVE" : "DYNAMIC"} BRAKE ${this.dynBrake}` : "DYNAMIC BRAKE OFF", this.dynBrake ? (regen ? "The motors brake the train and feed power back to the wire" : "The motors brake the train; the grids take the heat") + ". It fades below 10 km/h" : "Coasting", "info");
    }
  }

  /** Badges earned in this duty, for the duty report. */
  private badgesNow: string[] = [];

  /** Earns a badge (achievements.ts): a message and a chime the first time. */
  private earn(id: AchievementId) {
    if (this.ghost || !unlock(id)) return;
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return;
    this.badgesNow.push(a.title);
    this.say("ACHIEVEMENT UNLOCKED", `${a.title}: ${a.desc}`, "good");
    this.ev.onSound?.("level");
  }

  /** Photo mode (PHOTO or K): the controls and the HUD hidden, the free camera to frame the shot. */
  photo = false;

  endPhoto() {
    this.photo = false;
  }

  /** A word on a dashboard switch's button (its level), or null for its own label. */
  dashLabel(id: string) {
    if (id === "lbrake") return this.locoBrake ? `LOCO BRK ${this.locoBrake < 1 ? "½" : "FULL"}` : null;
    if (id === "dynbrake") return this.dynBrake ? `DYN BRK ${this.dynBrake}` : null;
    return null;
  }

  /** How far the loco brake has applied (0-1): the SA9 handle in the cab. */
  get locoBrakeApplied() {
    return this.locoBc;
  }

  dashOn(id: string) {
    if (id === "engine") return this.tractionReady || this.startT >= 0 || this.cranking > 0;
    if (id === "head") return this.headlight;
    if (id === "flasher") return this.flasher;
    if (id === "wiper") return this.wipers;
    if (id === "reverse") return this.reverse;
    if (id === "lbrake") return this.locoBrake > 0;
    if (id === "map") return mapPref.get() === 1;
    if (id === "photo") return this.photo;
    if (id === "dynbrake") return this.dynBrake > 0;
    return id === "panto" ? this.panto : id === "vcb" ? this.vcb : id === "sand" ? this.sanding > 0 : false;
  }

  /** The horn is being held (HORN, H or Space): it sounds until let go; the desk lamp shows it. */
  hornHeld = false;

  /** The horn button or key let go: the horn stops. */
  hold(action: Action, down: boolean) {
    if (down || !this.hornHeld || (action !== "kick" && action !== "punch")) return;
    this.hornHeld = false;
    this.ev.onSound?.("hornstop");
  }

  /** Sounds the horn (held until let go); it counts for any level crossing whose whistle board you have passed. */
  private horn() {
    this.hornHeld = true;
    this.lastHorn = this.t;
    const h = this.emu ? "emu" : LOCOS[this.rake.loco].horn;
    this.ev.onSound?.(h === "emd" ? "airhorn3" : h === "vb" ? "vbhorn" : h === "emu" ? "emuhorn" : h === "alco" ? "alcohorn" : "airhorn");
    for (const c of this.crossings) if (!c.passed && c.pos > this.pos && c.pos - this.pos < WHISTLE + 60) c.horn = true;
  }

  /** Whether a crossing's gates are down: from well before the train gets there until its last coach is over. */
  gatesDown(c: Crossing) {
    return c.pos - this.pos < 900 && c.pos > this.pos - this.trainLen - 15;
  }

  private checkCrossings(before: number, dt: number) {
    let near = false;
    for (const c of this.crossings) {
      if (Math.abs(c.pos - this.pos) < 220) near = true;
      if (c.passed) continue;
      const w = c.pos - WHISTLE;
      if (!c.warned && before < w && this.pos >= w) {
        c.warned = true;
        if (this.ghost) c.horn = true;
        else this.say("LEVEL CROSSING AHEAD", "W/L board: sound the horn (H)", "info");
      }
      if (before < c.pos && this.pos >= c.pos) {
        c.passed = true;
        if (this.ghost) continue;
        if (c.horn) {
          this.points += 25;
          if (bump(hornCrossings) >= 50) this.earn("horn");
          this.say("LEVEL CROSSING ✓", "Horn sounded at the whistle board. +25", "good");
        } else {
          this.points -= 40;
          this.rating -= 0.2;
          this.say("NO HORN AT THE CROSSING", "Always sound the horn at a W/L board. −40", "bad");
        }
      }
    }
    // The crossing's warning bell, heard as you pass.
    this.bellT -= dt;
    if (near && this.v > 1 && this.bellT <= 0 && !this.ghost) {
      this.bellT = 0.5;
      this.ev.onSound?.("lcbell");
    }
  }

  /** Drag (or Q / E): turns the camera, in every view (changing the view sets it straight again). */
  look(yaw: number, pitch: number) {
    this.camYaw += yaw;
    this.camPitch = Math.max(-0.26, Math.min(1.05, this.camPitch + pitch));
  }

  /** Multiplies the zoom (wheel, pinch, + / - keys): the free camera only. */
  zoomBy(factor: number) {
    if (this.view !== "free") return;
    // Far enough out to take in a whole 24-coach train.
    this.zoom = Math.max(0.2, Math.min(3, this.zoom * factor));
  }

  /** The free camera's slider: moves it along the train, 0 at the engine to 1 at the last coach. */
  /**
   * The coaches with seats and passengers, front to back: every passenger coach (not the power cars, the pantry
   * or the double-decker, which has no inside), the Vande Bharat's cars between its driving cars, a local's
   * middle cars. None on a freight.
   */
  get seatedCoaches(): SeatedCoach[] {
    if (this.emu) return Array.from({ length: CARS - 2 }, (_, i) => ({ z: (i + 1) * CAR_LEN, len: CAR_LEN, id: "emu", label: "", floor: 1.15 }));
    if (this.trainset) return Array.from({ length: 14 }, (_, i) => ({ z: (i + 1) * 24, len: 24, id: "cc", label: `C${i + 1}`, floor: 1.37 }));
    const out: SeatedCoach[] = [];
    const labels = coachLabels(this.rake.coaches);
    let z = LOCOS[this.rake.loco].len;
    this.rake.coaches.forEach((id, i) => {
      const len = coachLen(id, this.rake.family);
      if (["gs", "sl", "3a", "2a", "1a", "cc"].includes(id)) out.push({ z, len, id, label: labels[i], floor: 1.15 });
      z += len;
    });
    return out;
  }

  /** The coach the Inside view stands in: picked along the train by the slider. */
  get insideCoach(): SeatedCoach | null {
    const list = this.seatedCoaches;
    if (!list.length) return null;
    return list[Math.min(list.length - 1, Math.floor(this.camAlong * list.length))];
  }

  slideCam(v: number) {
    if (this.view !== "free" && this.view !== "inside") return;
    this.camAlong = Math.max(0, Math.min(1, v));
  }


  /** The on-screen controller lever: straight to a notch (-5 emergency ... 4 full power). */
  notchTo(n: number) {
    if (this.status !== "running" || this.ghost) return;
    if (this.phase === "done") {
      if (n > 0) this.input("up");
      return;
    }
    this.setNotch(n);
  }

  private setNotch(n: number) {
    const was = this.notch;
    this.notch = Math.max(-5, Math.min(4, n)) as Notch;
    if (this.notch === was) return;
    if (this.notch > 0 && this.dynBrake) {
      this.dynBrake = 0;
      this.say("DYNAMIC BRAKE OFF", "Power applied", "info");
    }
    if (this.notch < was && this.notch < 0) this.ev.onSound?.("brake");
    else if (was < 0 && this.notch >= 0) this.ev.onSound?.("brakerelease");
    else if (!this.emu && LOCOS[this.rake.loco].sound === "tap" && (this.notch > 0 || was > 0)) this.ev.onSound?.("tapchange");
    else this.ev.onSound?.("lane");
    if (this.notch === -5) this.say("EMERGENCY BRAKE", "Full brake application", "bad");
  }

  /**
   * Running into the back of a train on your line (only possible past a red signal with Kavach off): above 8 km/h a
   * collision (it plays out for about 3 s, then the incident); slower, buffering up against it.
   */
  private checkCollision() {
    if (this.ghost || this.collision || this.status !== "running") return;
    for (const t of this.traffic) {
      const span = mainSpan(t);
      if (!span) continue;
      const rear = span[0];
      if (this.pos < rear - 0.3 || this.pos > rear + 25) continue;
      if (this.kmh > 8) {
        const kmh = this.kmh;
        this.collision = { t: 0, kmh, id: t.id, at: rear };
        this.pos = rear - 0.3;
        this.v = 0;
        t.v = 0;
        this.notch = -5;
        this.ev.onSound?.("crash");
        buzz([400, 100, 300]);
        this.say("COLLISION!", `You ran into the train ahead at ${Math.round(kmh)} km/h`, "bad");
      } else {
        this.pos = rear - 0.5;
        this.v = 0;
        this.points -= 200;
        this.ev.onSound?.("clank");
        this.say("BUFFERED UP", "You touched the train ahead at walking pace. Wait for the signal. −200", "bad");
      }
      return;
    }
    // The light engine crossing over: its rear, while it is still on or across your line.
    const m = this.crossMove;
    if (m) {
      const rear = this.crossAt(m.s - m.len);
      if (rear.x < FOUL_X && this.pos >= rear.p - 0.3 && this.pos <= rear.p + 25 && m.s > 0) {
        if (this.kmh > 8) {
          const kmh = this.kmh;
          this.collision = { t: 0, kmh, id: -2, at: rear.p };
          this.pos = rear.p - 0.3;
          this.v = 0;
          m.moving = false;
          this.notch = -5;
          this.ev.onSound?.("crash");
          buzz([400, 100, 300]);
          this.say("COLLISION!", `You hit the light engine crossing over at ${Math.round(kmh)} km/h`, "bad");
        } else {
          this.pos = rear.p - 0.5;
          this.v = 0;
          this.points -= 200;
          this.ev.onSound?.("clank");
          this.say("BUFFERED UP", "You touched the light engine crossing over. Wait for the signal. −200", "bad");
        }
      }
    }
  }

  revive() {
    if (this.status !== "crashed" || this.lifelines <= 0) return false;
    this.lifelines--;
    this.status = "running";
    // After a side collision the light engine has been cleared away, and the move with it.
    if (this.collision?.id === -2) this.crossMove = null;
    this.collision = null;
    this.incidents++;
    // Back on the line after the inquiry, stopped short of where it went wrong, signals cleared.
    this.v = 0;
    this.reverse = false;
    this.locoBrake = 0;
    this.locoBc = 0;
    this.dynBrake = 0;
    this.notch = -4;
    this.emergency = 0;
    this.pos = Math.max(0, this.pos - 120);
    for (const s of this.signals) {
      if (s.pos > this.pos) s.passed = false;
      if (s.pos > this.pos - 5 && s.pos < this.pos + SIGNAL_GAP * 3) s.hold = 0;
    }
    // During the inquiry the train ahead has moved on.
    for (const t of this.traffic) if (!t.inLoop && t.front - t.len < this.pos + 4000) t.front = Math.max(t.front, this.pos + 4000 + t.len);
    this.updateOccupancy();
    // Restarting on the ghat climb: the bankers buffer up again.
    this.banker = this.onBankerStretch();
    this.say("BACK ON DUTY", "Watch the signals and the speed board", "good");
    return true;
  }

  // ---- duties -----------------------------------------------------------------------

  /** Builds the timetable and signals for a duty and puts the train at the first platform. */
  private layout(fast: boolean, up: boolean) {
    this.oldLoco = null;
    this.shedAt = null;
    this.collision = null;
    this.incidents = 0;
    this.fast = fast;
    this.up = up;
    const st = this.routeDef.stations;
    const list = up ? st : [...st].reverse();
    this.line = new LineMap(this.routeDef, this.freight ? freightStations(list) : list);
    this.banker = false;
    this.t = 0;
    this.v = 0;
    this.reverse = false;
    this.locoBrake = 0;
    this.locoBc = 0;
    this.dynBrake = 0;
    this.notch = -4;
    this.emergency = 0;
    this.stats = { perfect: 0, onTime: 0, late: 0, overshoots: 0, overspeed: 0 };
    this.rating = 0;
    this.warnedLimit = -1;
    this.start = up ? this.routeDef.start + Math.floor(this.duty / 2) * 3600 : 17 * 3600 + 52 * 60;
    // Day / night (picked with the duty): the clock, the timetable, the lights and the sky all follow from it.
    const career = this.ghost ? null : careerDutyFor(this.routeDef.id, this.service ? Number(this.service.no) : null);
    this.start = career?.time ? startForTime(this.start, career.time) : startForTime(this.start);
    const r = this.route;
    this.halts = [];
    let due = 0;
    let prev = 0;
    r.forEach((s, i) => {
      if (!this.haltsAt(s, i, r.length)) return;
      const pos = this.stationPos(i);
      // Dwell at the previous halt, the run, and a little recovery time.
      if (i > 0) due += (r[this.halts[this.halts.length - 1].idx].big ? 16 : 10) + (this.emu ? hopTime(pos - prev) + 10 : this.runTime(prev, pos)) + (i === r.length - 1 ? 45 : 0);
      // Platform number: busy stations have many, wayside halts one or two.
      const platform = 1 + Math.floor(hash(i * 7 + this.duty, s.en.length) * (s.big ? 6 : 2));
      this.halts.push({ idx: i, pos, due: Math.round(due), left: Math.random() < 0.5, platform: i === 0 ? 1 : platform });
      prev = pos;
    });
    this.halts[0].arrived = 0;
    this.halts[0].error = 0;
    // Each route is shortened, so a 600 m platform covers kilometres of real line: tunnels are cut back to the
    // platform ends and a river under a platform is left out.
    const clear = this.platformLen / 2 + 30;
    const zones = r.map((_, i) => [this.stationPos(i) - clear, this.stationPos(i) + clear]);
    const toP = ([a, b]: [number, number]): [number, number] => {
      const p = [this.line.posOfKm(a), this.line.posOfKm(b)].sort((x, y) => x - y);
      return [p[0], p[1]];
    };
    this.tunnelsP = [];
    for (const t of this.routeDef.tunnels.map(toP)) {
      let segs: [number, number][] = [t];
      for (const [z0, z1] of zones) {
        segs = segs.flatMap(([a, b]): [number, number][] =>
          b <= z0 || a >= z1
            ? [[a, b]]
            : ([
                [a, Math.min(b, z0)],
                [Math.max(a, z1), b],
              ] as [number, number][]).filter(([x, y]) => y > x),
        );
      }
      this.tunnelsP.push(...segs.filter(([a, b]) => b - a >= 40));
    }
    this.bridgesP = this.routeDef.bridges.map(toP).filter(([a, b]) => zones.every(([z0, z1]) => b + 25 < z0 || a - 25 > z1));
    this.next = 1;
    this.pos = this.stopAt(this.halts[0]);
    this.planSignals();
    // Level crossings out in the country, clear of platforms, tunnels and bridges (none on the Mumbai suburban line).
    this.crossings = [];
    if (this.routeDef.id !== "mumbai") {
      const busy = [...(this.siding ? [[this.siding.from - 200, this.siding.end + 150]] : []), ...zones.map(([a, b]) => [a - 150, b + 150]), ...this.tunnelsP.map(([a, b]) => [a - 220, b + 220]), ...this.bridgesP.map(([a, b]) => [a - 160, b + 160])];
      for (let p = this.pos + 1100; p < this.lineEnd - 400; p += rand(1400, 2800)) {
        if (busy.some(([a, b]) => p > a - WHISTLE * 0.2 && p < b)) continue;
        this.crossings.push({ pos: p, horn: false, warned: false, passed: false });
      }
    }
    // Caution orders: one or two stretches of track work with a temporary speed limit, clear of the stations.
    this.cautions = [];
    this.cautionTold = false;
    const free = (a: number, b: number) => zones.every(([z0, z1]) => b < z0 - 200 || a > z1 + 200) && this.crossings.every((c) => b < c.pos - WHISTLE - 50 || a > c.pos + 50);
    const n = this.ghost ? 1 : 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let tries = 0; tries < 40 && this.cautions.length < n; tries++) {
      const a = rand(this.pos + 1500, this.lineEnd - 1500);
      const b = a + rand(350, 700);
      if (!free(a, b) || this.cautions.some((c) => b > c.from - 800 && a < c.to + 800)) continue;
      const line = rangeAt(this.routeDef.limits, this.kmAt(a), this.routeDef.lineKmh);
      const lim = Math.min(line - 20, [30, 45, 60][Math.floor(Math.random() * 3)]);
      if (lim < 20) continue;
      const why = ["track renewal", "bridge work", "ballast cleaning", "welding of rails", "formation repairs"][Math.floor(Math.random() * 5)];
      const k1 = this.kmAt(a);
      const k2 = this.kmAt(b);
      this.cautions.push({ from: a, to: b, lim, why, kmFrom: Math.min(k1, k2), kmTo: Math.max(k1, k2) });
    }
    this.cautions.sort((x, y) => x.from - y.from);
    this.planEvents(zones, free);
    this.planSituations(free);
    this.planTraffic();
    this.planTimetable();
    this.planWeather();
    this.updateOccupancy();
    this.passengers = this.emu ? Math.round(rand(300, 600)) : Math.round(this.seats * rand(0.55, 0.8));
    this.carried = this.duty === 0 ? 0 : this.carried;
    this.revenue = this.duty === 0 ? 0 : this.revenue;
    this.revenueStart = this.revenue;
    this.comfort = 100;
    this.complained = 0;
    this.announcedApproach = -1;
  }

  /** Seats and berths on the train. */
/** Rupees a passenger pays a kilometre, averaged over the seats: general 0.3, sleeper 0.6, chair car 1.3, AC 3-tier 1.6, 2-tier 2.4, first 4. */
  get fareRate() {
    if (this.emu) return 0.2;
    if (this.trainset) return 1.8;
    const RATE: Record<string, number> = { gs: 0.3, sl: 0.6, cc: 1.3, dd: 1.3, "3a": 1.6, "2a": 2.4, "1a": 4 };
    let seats = 0;
    let rs = 0;
    for (const id of this.rake.coaches) {
      const n = coachById(id).seats;
      seats += n;
      rs += n * (RATE[id] ?? 0.5);
    }
    return seats ? rs / seats : 0;
  }

  /** Passengers on board as a share of the seats (over 1 when standing). */
  get load() {
    const s = this.seats;
    return s ? this.passengers / s : 0;
  }

  get seats() {
    return this.emu ? 1200 : this.trainset ? 1128 : this.rake.coaches.reduce((n, id) => n + coachById(id).seats, 0);
  }

  /**
   * Signals with their roles. At each halt: a Distant about a kilometre before the Home, the Home before the
   * platform and the Starter off its far end. Between stations, Automatic signals at block spacing. Some homes
   * route you into the loop line (yellow with the route indicator), and now and then a platform is still
   * occupied: the home stays red until the calling-on light lets you in.
   */
  private planSignals() {
    const half = this.platformLen / 2;
    const fixed: Signal[] = [];
    const add = (pos: number, kind: SignalKind, name: string) => fixed.push({ pos, kind, name, hold: 0, passed: false });
    const shortName = (i: number) => this.route[i].en.toUpperCase().split(" ")[0].slice(0, 9);
    this.halts.forEach((h, k) => {
      if (k > 0) {
        const home = h.pos - half - HOME_OFF;
        // A distant stands in the section before its own station: none where that would put it short of the last one.
        const prevEnd = this.halts[k - 1].pos + half + 300;
        if (home - 1100 > prevEnd) add(home - 1100, "distant", `DISTANT ${shortName(h.idx)}`);
        add(home, "home", `HOME ${shortName(h.idx)}`);
      }
      if (k < this.halts.length - 1) add(Math.max(h.pos + half + 40, k === 0 ? this.pos + 80 : 0), "starter", `STARTER ${shortName(h.idx)}`);
    });
    fixed.sort((a, b) => a.pos - b.pos);
    // Keep signals clear of each other and of the start; a distant that would fall behind the last starter goes.
    const kept: Signal[] = [];
    for (const s of fixed) {
      if (s.pos < this.pos + 60 || s.pos > this.lineEnd + half) continue;
      const prev = kept[kept.length - 1];
      if (prev && s.pos - prev.pos < 250) {
        if (s.kind === "distant") continue;
        if (prev.kind === "distant") kept.pop();
      }
      kept.push(s);
    }
    // Automatic signals in the long gaps between stations: closer on the Mumbai suburban section.
    const gap = this.emu ? 900 : 1300;
    const out: Signal[] = [];
    let n = 1;
    // From the start (no signal of its own) through every kept signal.
    for (let i = -1; i < kept.length; i++) {
      if (i >= 0) out.push(kept[i]);
      const a = i >= 0 ? kept[i].pos : this.pos;
      const b = kept[i + 1]?.pos ?? this.lineEnd - half - 400;
      const count = Math.floor((b - a) / gap);
      for (let j = 1; j < count; j++) out.push({ pos: a + ((b - a) * j) / count, kind: "auto", name: `AUTO ${n++}`, hold: 0, passed: false });
    }
    this.signals = out.sort((a, b) => a.pos - b.pos);
    this.loopsP = [];
    this.siding = null;
    this.bufferTouched = false;
    this.sidingSaid = false;
    if (this.ghost) return;
    // A freight is routed off the main into the goods siding before the last station, by its own home signal
    // (yellow with the route indicator, as into a loop). The last station's own signals are never reached.
    if (this.freight && this.halts.length > 1) {
      const last = this.halts[this.halts.length - 1];
      const prev = this.halts[this.halts.length - 2];
      // Long enough for the whole train clear of the points, with room to spare. Never in a tunnel or on a bridge,
      // nor at any station on the way (those you run through are there too), nor before the start: the nearest
      // clear stretch before the last station, up to 1.5 km further back; with none, the freight ends at the
      // platform as before.
      const half = this.platformLen / 2;
      const others = this.route.slice(0, -1).map((_, i) => this.stationPos(i));
      // m: room kept from the stations on the way; t: from tunnels and bridges; gap: from the buffer stop to the
      // last platform; run: the siding's length beyond the train and the turnout; back: how far back to look. The
      // roomy rule first; where the line is tight (a tunnel mouth or two stations close before the end, as on the
      // Konkan and at Nashik, or a long freight), closer ones.
      // A small station run through with its platform on the right (the other main line's side) leaves the left
      // clear for a yard beside it: allowed (beside) where nothing else fits, at a terminus.
      const haltAt = new Map(this.halts.map((h) => [h.idx, h]));
      const rightSide = (i: number) => !this.route[i].big && !haltAt.has(i) && hash(i, 13) <= 0.5;
      const clear = (from: number, end: number, m: number, t: number, beside = false) =>
        from > this.pos + 1500 &&
        from - 300 > prev.pos + half + m &&
        others.every((c, i) => c + half + m < from - 300 || c - half - m > end + 60 || (beside && rightSide(i))) &&
        ![...this.tunnelsP, ...this.bridgesP].some(([a, b]) => b > from - t && a < end + 60);
      let end = NaN;
      let run = 80;
      for (const r of [
        { gap: SIDING_GAP, m: 200, t: 250, run: 80, back: 1500, step: 100 },
        { gap: 120, m: 80, t: 80, run: 80, back: 6000, step: 50 },
        { gap: 60, m: 60, t: 60, run: 30, back: 6000, step: 25 },
      ]) {
        const len = this.trainLen + LOOP_TURN + r.run;
        for (let back = 0; back <= r.back; back += r.step) {
          const e = last.pos - half - r.gap - back;
          if (clear(e - len, e, r.m, r.t)) {
            end = e;
            run = r.run;
            break;
          }
        }
        if (Number.isFinite(end)) break;
      }
      // No room before it: the goods yard just past the last station, where it has one. Through the platform on the
      // main line, its points 250 m beyond the platform end.
      if (!Number.isFinite(end) && YARD_PAST.has(this.route[this.route.length - 1].en)) {
        run = 80;
        end = last.pos + half + 250 + this.trainLen + LOOP_TURN + run;
      }
      // A terminus (CSMT, LTT, Chennai Central: nothing past it), with stations close all the way in: the yard
      // beside a small station the freight runs through, on the side away from its platform.
      if (!Number.isFinite(end)) {
        run = 30;
        const len = this.trainLen + LOOP_TURN + run;
        for (let back = 0; back <= 8000; back += 25) {
          const e = last.pos - half - 60 - back;
          if (clear(e - len, e, 60, 60, true)) {
            end = e;
            break;
          }
        }
      }
      const from = end - this.trainLen - LOOP_TURN - run;
      if (Number.isFinite(end)) {
        this.siding = { from, end };
        this.signals = this.signals.filter((x) => x.pos < from - 300);
        this.signals.push({ pos: from - 40, kind: "home", name: "HOME GOODS", hold: 0, passed: false, loop: true });
      }
    }
    // Loop routing and occupied platforms at some halts (not the first, which you start from).
    for (const s of this.signals) {
      if (s.kind !== "home") continue;
      if (s.name === "HOME GOODS") continue;
      const h = this.halts.find((x) => x.pos > s.pos && x.pos - s.pos < 1000);
      const big = h ? this.route[h.idx].big : false;
      const r = Math.random();
      if (!this.emu && h && r < (big ? 0.3 : 0.12)) {
        s.loop = true;
        // Through the points just past the home signal, along the loop platform, back to the main beyond the starter.
        const starter = this.signals.find((x) => x.kind === "starter" && x.pos > h.pos);
        this.loopsP.push(starter ? this.loopSpan(h) : [this.loopSpan(h)[0], this.lineEnd + 800]);
        // The loop platform is on the outside of the loop.
        h.left = true;
      }
      else if (r > 0.86) {
        s.hold = 90;
        s.callOn = true;
        s.waitT = 0;
      }
    }
    this.planTurnouts();
  }

  /**
   * A halt's loop line, points to points: each turnout (LOOP_TURN long) wholly clear of the platform, 15 m off each
   * end, so the train is straight all along the platform and never swings across its edge (the points just past the
   * home signal, and just past the starter).
   */
  private loopSpan(h: Halt): [number, number] {
    const half = this.platformLen / 2;
    return [h.pos - half - LOOP_TURN - 15, h.pos + half + LOOP_TURN + 15];
  }

  /** Where the wheels run over points: into and out of each loop you are routed into, and the crossovers at both ends of big stations. */
  private planTurnouts() {
    const out: { pos: number; diverge: boolean }[] = [];
    for (const [a, b] of this.loopsP) out.push({ pos: a, diverge: true }, { pos: b - LOOP_TURN, diverge: true });
    if (this.siding) out.push({ pos: this.siding.from, diverge: true });
    if (!this.emu) {
      this.route.forEach((st, i) => {
        if (!st.big || i === this.route.length - 1) return;
        const c = this.stationPos(i);
        for (const d of [-1, 1]) out.push({ pos: c + d * (this.platformLen / 2 + XOVER_OFF), diverge: false });
      });
    }
    this.turnoutsP = out.sort((x, y) => x.pos - y.pos);
  }

  /** The front ran from `before` to here: rail joints every JOINT metres, and any points. */
  private trackHits(before: number) {
    if (this.ghost || this.pos <= before || this.pos - before > 60) return;
    const add = (kind: TrackHit["kind"], diverge: boolean) => {
      this.hits.push({ seq: ++this.hitSeq, kind, diverge, v: this.v });
      if (this.hits.length > 12) this.hits.shift();
    };
    for (const t of this.turnoutsP) if (before < t.pos && this.pos >= t.pos) add("points", t.diverge);
    if (Math.floor(before / JOINT) !== Math.floor(this.pos / JOINT)) add("joint", false);
  }

  /**
   * Where each wheelset is, metres behind the front: Co-Co locos on two three-axle bogies, coaches and EMU cars
   * on two two-axle bogies, each bogie about a sixth of the vehicle in from its end.
   */
  private get axleOffsets() {
    if (this.axleCache?.of !== this.vehicles) {
      const list: number[] = [];
      let z = 0;
      for (const v of this.vehicles) {
        const three = v.kind === "loco" && v.id !== "t18";
        const wheelbase = three ? 2 : 2.56;
        for (const c of [v.len * 0.17, v.len * 0.83]) {
          const axles = three ? [-wheelbase, 0, wheelbase] : [-wheelbase / 2, wheelbase / 2];
          for (const a of axles) list.push(z + c + a);
        }
        z += v.len;
      }
      this.axleCache = { of: this.vehicles, list };
    }
    return this.axleCache.list;
  }

  /** The nearest other train, for its sound: metres to it (0 alongside your cab) and how fast that closes. */
  private passingNow(): { dist: number; closing: number } | null {
    let best: { dist: number; closing: number } | null = null;
    const me = this.pos;
    const consider = (front: number, len: number, dir: number, vo: number) => {
      const a = dir > 0 ? front - len : front;
      const b = dir > 0 ? front : front + len;
      const dist = me < a ? a - me : me > b ? me - b : 0;
      if (dist > 600 || (best && best.dist <= dist)) return;
      const closing = dist === 0 ? Math.abs(this.v - vo) : me < a ? this.v - vo : vo - this.v;
      best = { dist, closing };
    };
    for (const tr of this.timetable) {
      const at = otherAt(tr, this.t);
      if (!at) continue;
      const later = otherAt(tr, this.t + 0.5);
      consider(at.p, tr.len, tr.dir, later ? (later.p - at.p) * 2 : 0);
    }
    for (const t of this.traffic) if (!t.gone) consider(t.front, t.len, 1, t.v);
    return best;
  }

  /** 0 out on the line to 1 alongside a platform (any station, stopping or not). */
  private platformNear() {
    if (this.ghost) return 0;
    const half = this.platformLen / 2;
    let level = 0;
    for (let i = 0; i < this.route.length; i++) {
      const c = this.stationPos(i);
      const d = Math.max(0, Math.abs(this.pos - c) - half);
      if (d < 500) level = Math.max(level, 1 - d / 500);
    }
    return level;
  }

  /**
   * The trains ahead of you on your line. Mumbai: two locals ahead, stopping where you stop. Long routes: a
   * freight that pulls into a loop between stations to let you pass, or a passenger train stopping everywhere.
   */
  private planTraffic() {
    this.traffic = [];
    if (this.ghost) return;
    // Trains ahead stop at the platforms (your own last stop may be a goods siding short of one).
    const stops = this.halts.slice(1).map((h) => h.pos + this.marker);
    let id = 1;
    const train = (kind: TrafficTrain["kind"], front: number, over: Partial<TrafficTrain> = {}): TrafficTrain => ({
      id: id++,
      kind,
      front,
      len: kind === "emu" ? CARS * CAR_LEN : kind === "freight" ? 17 + 40 * 10.7 : 20.6 + 18 * 24,
      v: 0,
      vmax: kind === "emu" ? 95 / 3.6 : kind === "freight" ? 65 / 3.6 : 105 / 3.6,
      acc: kind === "emu" ? 0.6 : kind === "freight" ? 0.12 : 0.3,
      dec: kind === "emu" ? 0.9 : kind === "freight" ? 0.25 : 0.45,
      stops: stops.filter((p) => p > front + 50),
      stopIdx: 0,
      dwellT: kind === "emu" ? rand(15, 40) : rand(20, 60),
      loop: null,
      inLoop: false,
      gone: false,
      dest: this.route[this.route.length - 1].en.toUpperCase(),
      ...over,
    });
    if (this.emu) {
      // The locals ahead stand at the next stations, about to leave.
      const ahead = this.halts.slice(1, 4);
      if (ahead[0]) this.traffic.push(train("emu", this.stopAt(ahead[0]), { dwellT: rand(20, 45) }));
      if (ahead[2]) this.traffic.push(train("emu", this.stopAt(ahead[2]), { dwellT: rand(5, 30) }));
      return;
    }
    if (Math.random() < 0.6) {
      // A freight a few kilometres ahead, with a loop to pull into somewhere clear between stations.
      const front = this.pos + rand(3200, 4800);
      const busy = (p: number) =>
        this.halts.some((h) => Math.abs(h.pos - p) < this.platformLen / 2 + 900) ||
        this.tunnelsP.some(([a, b]) => p > a - 300 && p < b + 900) ||
        this.bridgesP.some(([a, b]) => p > a - 300 && p < b + 900) ||
        this.crossings.some((c) => Math.abs(c.pos - p) < 700);
      let loop: TrafficTrain["loop"] = null;
      for (let p = front + 3000; p < this.lineEnd - 2500; p += 250) {
        if (!busy(p) && !busy(p + 700)) {
          loop = { from: p, to: p + 650 };
          break;
        }
      }
      if (loop) this.traffic.push(train("freight", front, { stops: [], loop, dwellT: rand(10, 40), dest: "GOODS" }));
    } else {
      // A passenger train stopping everywhere, a station or two ahead.
      const h = this.halts[Math.min(this.halts.length - 1, 2)];
      if (h && h.pos > this.pos + 2000) {
        const all = this.route.map((_, i) => this.stopAt({ idx: i, pos: this.stationPos(i), due: 0, left: false, platform: 1 }));
        this.traffic.push(train("express", h.pos + this.marker, { stops: all.filter((p) => p > h.pos + this.marker + 50), dwellT: rand(20, 50) }));
      }
    }
  }

  /**
   * The timetable on the other lines for this duty. Long routes: the real services coming the other way (under
   * their return numbers), all-stops passengers and freights, departing the far end through the duty. Mumbai:
   * slow and fast locals the other way, and fast locals overtaking on the fast line.
   */
  private planTimetable() {
    this.timetable = [];
    const end = this.lineEnd;
    const half = this.platformLen / 2;
    const st = this.route.map((s, i) => ({ s, p: this.stationPos(i) }));
    const duty = (this.halts[this.halts.length - 1]?.due ?? 1800) + 300;
    const speedAt = (p: number) => rangeAt(this.routeDef.limits, this.kmAt(p), this.routeDef.lineKmh) / 3.6;
    let id = 1;
    const add = (o: {
      no: string;
      name: string;
      kind: OtherTrain["kind"];
      dir: 1 | -1;
      lane: OtherTrain["lane"];
      dest: string;
      len: number;
      dep: number;
      vmax: number;
      dwell: number;
      stopsAt: (x: { s: Station; p: number }) => boolean;
    }) => {
      // Its front stops at the far end of the platform, the way it runs.
      const stops = st.filter(o.stopsAt).map((x) => x.p + o.dir * (half - 8));
      const from = o.dir < 0 ? end + 600 : -600 - o.len;
      const to = o.dir < 0 ? -600 - o.len : end + 600;
      const legs = scheduleRun({ dir: o.dir, dep: o.dep, from, to, stops, vmax: o.vmax, dwell: o.dwell, speedAt });
      this.timetable.push({ id: id++, no: o.no, name: o.name, kind: o.kind, dir: o.dir, lane: o.lane, dest: o.dest, len: o.len, legs });
    };
    // How long a run of the whole line takes, so departures start early enough to be met during the duty.
    const whole = (vmax: number) => {
      let t = 0;
      for (let p = 0; p < end; p += 100) t += 100 / Math.min(vmax, speedAt(p));
      return t * 1.3;
    };
    const first = this.route[0].en.toUpperCase();
    const last = this.route[this.route.length - 1].en.toUpperCase();
    if (this.emu) {
      const emuLen = CARS * CAR_LEN;
      const all = () => true;
      const fastOnly = (x: { s: Station }) => x.s.fast;
      for (let d = -whole(22); d < duty; d += rand(230, 330)) add({ no: "", name: "Slow local", kind: "emu", dir: -1, lane: "down", dest: first, len: emuLen, dep: d, vmax: 22, dwell: 20, stopsAt: all });
      for (let d = -whole(26); d < duty; d += rand(380, 520)) add({ no: "", name: "Fast local", kind: "emu", dir: -1, lane: "fast-other", dest: first, len: emuLen, dep: d, vmax: 26, dwell: 20, stopsAt: fastOnly });
      for (let d = rand(60, 200); d < duty; d += rand(420, 600)) add({ no: "", name: "Fast local", kind: "emu", dir: 1, lane: "fast-same", dest: last, len: emuLen, dep: d, vmax: 27, dwell: 20, stopsAt: fastOnly });
      return;
    }
    // The real services of this route coming the other way, each once (as they run once a day), under their numbers
    // for that direction: your own train's return working among them. Between them, passengers and freights.
    const services = [...this.routeDef.trains].sort(() => Math.random() - 0.5);
    let si = 0;
    let filler = 0;
    for (let d = -whole(28); d < duty; d += rand(620, 1000)) {
      // Every other slot a named express while there are any left; the rest goods and all-stops passengers.
      const svc = filler % 2 === 0 && si < services.length ? services[si++] : undefined;
      if (!svc) {
        const goods = filler++ % 3 !== 1;
        if (goods) add({ no: "", name: "Goods train", kind: "freight", dir: -1, lane: "down", dest: "GOODS", len: 17 + 40 * 10.7, dep: d, vmax: 65 / 3.6, dwell: 0, stopsAt: () => false });
        else add({ no: "", name: `${this.route[0].en} Passenger`, kind: "passenger", dir: -1, lane: "down", dest: first, len: 20.6 + 14 * 24, dep: d, vmax: 90 / 3.6, dwell: 30, stopsAt: () => true });
        continue;
      }
      filler++;
      const stops = new Set(svc.stops);
      const kind = svc.vb ? "vb" : "express";
      add({
        no: String(this.up ? svc.back : svc.no),
        name: svc.en,
        kind,
        dir: -1,
        lane: "down",
        dest: (this.up ? svc.from.en : svc.to.en).toUpperCase(),
        len: kind === "vb" ? 16 * 24 : 20.6 + 18 * 24,
        dep: d,
        vmax: (kind === "vb" ? 130 : 110) / 3.6,
        dwell: 40,
        stopsAt: (x) => stops.has(x.s.en),
      });
    }
  }

  /** The weather for this duty: Settings, or by the season of the line and the hour. */
  private planWeather() {
    this.weatherTold = false;
    const career = this.ghost ? null : careerDutyFor(this.routeDef.id, this.service ? Number(this.service.no) : null);
    const pick = career?.weather ?? Math.round(weatherPref.get());
    if (pick === 1) this.weather = "clear";
    else if (pick === 2) this.weather = "rain";
    else if (pick === 3) this.weather = "fog";
    else {
      const id = this.routeDef.id;
      const hour = (this.start / 3600) % 24;
      const wet = id === "konkan" || id === "ghat" || id === "dudhsagar" || id === "nashik" || id === "mumbai";
      const north = !wet;
      const r = Math.random();
      this.weather = north && hour < 10 && r < 0.4 ? "fog" : wet && r < 0.3 ? "rain" : "clear";
    }
    if (this.ghost) this.weather = "clear";
    // Weather Auto: about half the duties see it change on the way (rain coming on or clearing, the fog lifting).
    this.weatherShift = null;
    if (pick === 0 && !this.ghost && Math.random() < 0.5) {
      const id = this.routeDef.id;
      const wet = id === "konkan" || id === "ghat" || id === "dudhsagar" || id === "nashik" || id === "mumbai";
      const hour = (this.start / 3600) % 24;
      const to: Weather = this.weather !== "clear" ? "clear" : !wet && hour < 9 ? "fog" : "rain";
      this.weatherShift = { at: 150 + Math.random() * 450, to };
    }
    // Wipers on if it is raining when the duty starts; the headlight on; the flasher off.
    this.wipers = this.weather === "rain";
    this.headlight = true;
    this.flasher = false;
    this.headWarned = false;
    this.kavach = { on: kavachPref.get() !== 0 && !this.ghost, permitted: 0, target: null, state: "normal" };
  }

  /**
   * Kavach: the speed allowed now, from the braking curves to the next red signal (stop 20 m short) and the next
   * lower limit. Over it by a little: a warning; by more: Kavach brakes the train itself. Returns true while braking.
   */
  private updateKavach(dt: number) {
    const k = this.kavach;
    if (!k.on || this.phase !== "run") {
      k.state = "normal";
      k.target = null;
      return false;
    }
    const a = (this.emu ? 0.75 : this.trainset ? 0.65 : this.freight ? 0.2 : 0.4) * (this.weather === "rain" ? 0.85 : 1);
    const lim = this.limit;
    let permitted = lim / 3.6;
    let target: KavachInfo["target"] = null;
    // The next lower limit within 2 km.
    for (let d = 25; d <= 2000; d += 25) {
      const l = this.limitAt(this.pos + d);
      if (l < lim) {
        const v = brakeCurve(l / 3.6, d - 10, a);
        if (v < permitted) permitted = v;
        target = { kmh: l, dist: d, what: "limit" };
        break;
      }
    }
    // The next red signal within 3 km (the calling-on light lets you up to it at 15).
    for (let i = 0; i < this.signals.length; i++) {
      const s = this.signals[i];
      const d = s.pos - this.pos;
      if (d < 0) continue;
      if (d > 3000) break;
      if (this.aspect(i) !== "R") continue;
      // Calling-on lit: up to the red signal and past it under 15 km/h (Kavach aims at 12, leaving a margin).
      const vT = s.callOnLit ? 12 / 3.6 : 0;
      const v = brakeCurve(vT, s.callOnLit ? d : d - 20, a);
      if (v < permitted) {
        permitted = v;
        target = { kmh: Math.round(vT * 3.6), dist: Math.round(d), what: "signal" };
      }
      break;
    }
    k.permitted = Math.round(permitted * 3.6);
    k.target = target;
    const over = this.kmh - k.permitted;
    const was = k.state;
    // Past a red signal on calling-on the rule is 15 km/h: no margin there.
    const margin = target?.what === "signal" && target.kmh > 0 && target.dist < 400 ? 1.5 : 6;
    if (was === "brake" ? over > -3 : over > margin) {
      k.state = "brake";
      if (was !== "brake") {
        this.points -= 60;
        this.say("KAVACH BRAKE", `Over the braking curve: ${Math.round(this.kmh)} with ${k.permitted} allowed. −60`, "bad");
        this.ev.onSound?.("brake");
        if (this.notch > 0) this.notch = 0;
      }
    } else if (over > 2) {
      k.state = "warn";
      this.kavachBeep -= dt;
      if (this.kavachBeep <= 0) {
        this.kavachBeep = 1;
        this.ev.onSound?.("clank");
      }
    } else k.state = "normal";
    return k.state === "brake";
  }

  /** How far across onto a loop line the train is at p: 0 on the main, 1 in the loop. */
  loopBlend(p = this.pos) {
    // Into the goods siding: across over the turnout, and there to the buffers.
    if (this.siding && p > this.siding.from) {
      const t = Math.min(1, (p - this.siding.from) / LOOP_TURN);
      return t * t * (3 - 2 * t);
    }
    for (const [a, b] of this.loopsP) {
      if (p <= a || p >= b) continue;
      const k = (x: number) => {
        const t = Math.max(0, Math.min(1, x / LOOP_TURN));
        return t * t * (3 - 2 * t);
      };
      return Math.min(k(p - a), k(b - p));
    }
    return 0;
  }

  /** How loud the rain is, 0 to 1 (for the sound). */
  /**
   * Monsoon storms: in rain, lightning strikes somewhere round the train every 9-30 s; its thunder arrives as late
   * as sound takes to cover the distance (about 3 s a kilometre).
   */
  private storm(dt: number) {
    this.skyT += dt;
    if (!this.ghost && !this.headlight && !this.headWarned && this.phase === "run") {
      const hour = (this.clock / 3600) % 24;
      if (hour >= 18.5 || hour < 6 || this.inTunnel()) {
        this.headWarned = true;
        this.say("HEADLIGHT OFF", "Switch HEAD on: it is dark", "bad");
      }
    }
    if (this.weather !== "rain") {
      this.thunderAt = -1;
      return;
    }
    this.nextStrike -= dt;
    if (this.nextStrike <= 0) {
      this.nextStrike = 9 + Math.random() * 21;
      const dist = 450 + Math.random() * 1100;
      this.lightning = { at: this.skyT, az: (Math.random() - 0.5) * 2.6, dist };
      this.thunderAt = this.skyT + dist / 343;
    }
    if (this.thunderAt > 0 && this.skyT >= this.thunderAt) {
      this.thunderAt = -1;
      if (!this.ghost) this.ev.onSound?.("thunder");
    }
  }

  get rainLevel() {
    return this.weather === "rain" && this.status === "running" && this.phase !== "done" ? (this.inTunnel() ? 0.1 : 0.7) : 0;
  }

  /** Name of the service, for banners and announcements. */
  get serviceName() {
    // A freight is a goods train, not one of the route's passenger services.
    if (this.freight) return "Goods train";
    if (this.service) return `${this.identity.no} ${this.service.en}`;
    return this.routeDef.services[this.fast ? 0 : 1];
  }

  /**
   * Timetable running time between two line positions for this train: line speed (or the balancing speed on a
   * climb) at 94%, plus time to accelerate and brake.
   */
/**
   * The timetable again, once the line is fully laid out (caution orders included): each halt due after the stop
   * before, the run between the two stopping points by the same estimate lateness uses, and recovery time at the
   * end. So a train that leaves on time and keeps to the limits shows on time.
   */
  private retime() {
    let due = 0;
    this.halts.forEach((h, k) => {
      if (k === 0) return;
      const p = this.halts[k - 1];
      const run = this.emu ? hopTime(h.pos - p.pos) + 10 : this.runTime(this.stopAt(p), this.stopAt(h));
      due += (this.route[p.idx].big ? 16 : 10) + run + (h.idx === this.route.length - 1 ? 45 : 0);
      h.due = Math.round(due);
    });
  }

  private runTime(p0: number, p1: number) {
    const m = this.mass;
    const spec = LOCOS[this.rake.loco];
    let t = 0;
    let vmax = 0;
    for (let p = p0; p < p1; p += 25) {
      const lim = this.limitAt(p) / 3.6;
      const g = this.gradeAt(p);
      const balance = g > 0 ? (spec.power * (this.onBankerStretch(p) ? 2.6 : 1)) / (m * (G * g + 0.02)) : Infinity;
      const v = Math.max(5, 0.94 * Math.min(lim, balance));
      vmax = Math.max(vmax, v);
      t += Math.min(25, p1 - p) / v;
    }
    // Time lost accelerating (about 0.3 m/s²) and braking (about 0.5 m/s²) at each end of the hop.
    const cruise = t + vmax / 0.6 + vmax / 1.0 + 4;
    // A short hop never reaches line speed: power up, then brake straight away.
    const a1 = Math.min(0.45, (0.9 * spec.te) / m);
    const peak = Math.sqrt((2 * (p1 - p0)) / (1 / a1 + 1 / 0.6));
    return peak < vmax ? Math.min(cruise, peak / a1 + peak / 0.6 + 2) : cruise;
  }

  /** On the climb where bankers push (the ghat, uphill). */
  onBankerStretch(p = this.pos) {
    const b = this.routeDef.banker;
    if (!b || this.emu || this.trainset) return false;
    const st = this.routeDef.stations;
    const a = st.find((s) => s.en === b.from)?.km ?? 0;
    const z = st.find((s) => s.en === b.to)?.km ?? 0;
    const k = this.kmAt(p);
    return this.line.dir > 0 && k >= Math.min(a, z) - 0.3 && k <= Math.max(a, z) + 0.3;
  }

  private begin(fast: boolean, up: boolean) {
    this.dutyPoints = this.points;
    this.coinsDoubled = false;
    // Realistic mode: every duty starts with the loco shut down and the air low.
    this.panto = this.vcb = !this.realistic;
    this.mr = this.realistic ? 5.2 : 9;
    this.sanding = 0;
    this.slipping = false;
    this.cranking = 0;
    this.startupTip = false;
    this.layout(fast, up);
    this.trace = this.ghost ? null : [];
    this.traceT = 0;
    this.rival = this.ghost || ghostRacePref.get() !== 1 ? null : loadBest(this.runKey());
    this.retime();
    this.changeAt = this.planChange();
    this.startDwell(true);
    // A diesel duty opens with the engine being started: the starter grinds it over and it catches (a few seconds,
    // during boarding). In realistic mode the crew starts it with ENGINE START instead.
    if (this.diesel && !this.realistic && !this.ghost && !this.emu) {
      this.cranking = 4;
      this.ev.onSound?.("crank");
    }
    this.doors = true;
    const r = this.route;
    const first = r[0];
    const last = r[r.length - 1];
    const time = fmtClock(this.start).slice(0, 5);
    if (this.emu) {
      this.say(`${first.en.toUpperCase()} → ${last.en.toUpperCase()}`, `${fast ? "FAST" : "SLOW"} local. Wait for the guard's bell, then power up`, "info");
      if (this.tuneOn) this.ev.onSound?.("chime");
      if (this.announcing) {
        this.pending = {
          t: PA_SPEAK_AFTER,
          lines: [
            { text: `प्रवाशांनी कृपया लक्ष द्यावे. ${time} ची ${first.mr} ते ${last.mr} जाणारी ${fast ? "जलद" : "धीमी"} लोकल फलाट क्रमांक एक वर उभी आहे.`, lang: "mr-IN" },
            { text: `यात्रीगण कृपया ध्यान दें. ${time} की ${first.mr} से ${last.mr} जाने वाली ${fast ? "फ़ास्ट" : "धीमी"} लोकल प्लेटफ़ॉर्म क्रमांक एक पर खड़ी है.`, lang: "hi-IN" },
            { text: `Attention please. The ${time} ${fast ? "fast" : "slow"} local from ${spoken(first)} to ${spoken(last)} is standing on platform number one.`, lang: "en-IN" },
          ],
        };
      }
      return;
    }
    const loco = LOCOS[this.rake.loco];
    const id = this.identity;
    const what = this.trainset ? "16-car set" : `${loco.cls} + ${this.rake.coaches.length} ${this.freight ? "wagons" : "coaches"}`;
    if (this.freight) {
      this.say(`FREIGHT • ${first.en.toUpperCase()} → ${last.en.toUpperCase()}`, `${what}, ${Math.round(this.mass).toLocaleString()} t. Heavy: brake very early${this.siding ? `. You end in the goods siding before ${last.en}: berth at the buffers` : ""}`, "info");
      return;
    }
    const { from, to } = this.ends;
    this.say(`${id.no} ${id.en.toUpperCase()}`, `${from.en} → ${to.en} • you drive ${first.en} → ${last.en} • ${what}, ${Math.round(this.mass)} t`, "info");
    // The station announcement before departure, after the chime.
    this.pa(
      `यात्रीगण कृपया ध्यान दें. गाड़ी संख्या ${digits(id.no, "hi")}, ${from.hi} से ${to.hi} जाने वाली ${id.hi}, प्लेटफ़ॉर्म संख्या एक पर खड़ी है. यह गाड़ी ${time} बजे रवाना होगी.`,
      `May I have your attention please. Train number ${digits(id.no, "en")}, ${id.en} from ${from.en} to ${to.en}, is standing on platform number one. It will depart at ${time}.`,
      `प्रवाशांनी कृपया लक्ष द्यावे. गाडी क्रमांक ${digits(id.no, "mr")}, ${from.hi} ते ${to.hi} जाणारी ${id.mr}, फलाट क्रमांक एक वर उभी आहे.`,
      `பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் ${digits(id.no, "ta")}, ${from.ta ?? from.en} முதல் ${to.ta ?? to.en} வரை செல்லும் ${id.ta}, நடைமேடை எண் ஒன்றில் நின்று கொண்டிருக்கிறது. இந்த வண்டி ${time} மணிக்குப் புறப்படும்.`,
    );
  }

  /** Number and name of this train, as announced (odd numbers out, even numbers back, as on Indian Railways). */
  get identity() {
    const ids: Record<string, Record<string, number>> = {
      ghat: { sf: 12971, pass: 51317, t18: 22225 },
      agra: { sf: 12419, pass: 64911, t18: 22435 },
      konkan: { sf: 12977, pass: 50105, t18: 22239 },
      dudhsagar: { sf: 17311, pass: 57271, t18: 22245 },
      nashik: { sf: 11061, pass: 51153, t18: 22223 },
      prayagraj: { sf: 22129, pass: 51187, t18: 22427 },
      chennai: { sf: 12639, pass: 66017, t18: 20607 },
      mumbai: { sf: 0, pass: 0, t18: 0 },
    };
    const t = this.service;
    if (t) return { no: String(this.up ? t.no : t.back), en: t.en, hi: t.hi, mr: t.hi, ta: t.ta ?? t.en };
    // A goods train has no passenger train number.
    if (this.freight) return { no: "", en: "Goods train", hi: "मालगाड़ी", mr: "मालगाडी", ta: "சரக்கு வண்டி" };
    const kind = this.trainset ? "t18" : this.fast ? "sf" : "pass";
    const no = String(ids[this.routeDef.id][kind] + (this.up ? 0 : 1));
    const dest = this.route[this.route.length - 1];
    if (this.trainset) return { no, en: "Vande Bharat Express", hi: "वंदे भारत एक्सप्रेस", mr: "वंदे भारत एक्सप्रेस", ta: "வந்தே பாரத் எக்ஸ்பிரஸ்" };
    if (!this.fast) return { no, en: `${dest.en} Passenger`, hi: `${dest.mr} पैसेंजर`, mr: `${dest.mr} पॅसेंजर`, ta: `${dest.ta ?? dest.en} பயணிகள் வண்டி` };
    if (this.routeDef.id === "chennai") return { no, en: "Brindavan Express", hi: "वृंदावन एक्सप्रेस", mr: "वृंदावन एक्सप्रेस", ta: "பிருந்தாவன் எக்ஸ்பிரஸ்" };
    if (this.routeDef.id === "agra") return { no, en: "Yamuna Superfast Express", hi: "यमुना सुपरफ़ास्ट एक्सप्रेस", mr: "यमुना सुपरफास्ट एक्सप्रेस" };
    if (this.routeDef.id === "konkan") return { no, en: "Konkan Coast Superfast Express", hi: "कोंकण कोस्ट सुपरफ़ास्ट एक्सप्रेस", mr: "कोकण कोस्ट सुपरफास्ट एक्सप्रेस" };
    if (this.routeDef.id === "dudhsagar") return { no, en: "Dudhsagar Express", hi: "दूधसागर एक्सप्रेस", mr: "दूधसागर एक्सप्रेस" };
    if (this.routeDef.id === "prayagraj") return { no, en: "Tulsi Express", hi: "तुलसी एक्सप्रेस", mr: "तुलसी एक्सप्रेस" };
    return { no, en: "Ghat Rani Superfast Express", hi: "घाट रानी सुपरफ़ास्ट एक्सप्रेस", mr: "घाट राणी सुपरफास्ट एक्सप्रेस" };
  }

  /** Announcement in the route's languages: Hindi, English, then Marathi in Maharashtra; Tamil, English, Hindi in Tamil Nadu. */
  private announce(mr: string, hi: string, en: string, ta = ""): Speech[] {
    const out: Speech[] = [];
    if (this.routeDef.langs.includes("ta")) {
      if (ta) out.push({ text: ta, lang: "ta-IN" });
      out.push({ text: en, lang: "en-IN" }, { text: hi, lang: "hi-IN" });
      return out;
    }
    if (this.emu) {
      // Mumbai suburban keeps its own order: Marathi first.
      out.push({ text: mr, lang: "mr-IN" }, { text: hi, lang: "hi-IN" }, { text: en, lang: "en-IN" });
      return out;
    }
    out.push({ text: hi, lang: "hi-IN" }, { text: en, lang: "en-IN" });
    if (this.routeDef.langs.includes("mr")) out.push({ text: mr, lang: "mr-IN" });
    return out;
  }

  /** A station public-address announcement: the chime, then the voice a moment later. */
  /** Full station announcements (Settings), and this is not the title-screen demo. */
  private get announcing() {
    return !this.ghost && voicePref.get() === 1;
  }

  /** The station tune plays: with the full announcements, or on its own (Settings: Tune only, the default). */
  private get tuneOn() {
    return !this.ghost && (voicePref.get() === 1 || voicePref.get() === 2);
  }

  private pa(hi: string, en: string, mr: string, ta = "") {
    if (!this.tuneOn) return;
    this.ev.onSound?.("chime");
    if (!this.announcing) return;
    this.pending = { t: PA_SPEAK_AFTER, lines: this.announce(mr, hi, en, ta) };
  }

  private pending: { t: number; lines: Speech[] } | null = null;

  private nextDuty() {
    this.duty++;
    this.report = null;
    // Alternate: out to the far end, then back.
    this.begin(this.fast, !this.up);
  }

  private startDwell(big: boolean) {
    this.phase = "dwell";
    this.phaseT = 0;
    this.dwellT = big ? 16 : 10;
    this.guardReady = false;
    this.doors = true;
    // Bankers buffer up at the foot of the ghat and drop off at the top.
    const b = this.routeDef.banker;
    const here = this.route[this.halts[this.next - 1]?.idx ?? 0]?.en;
    if (b && !this.emu && !this.trainset && this.line.dir > 0) {
      if (here === b.from && !this.banker) {
        this.banker = true;
        this.dwellT = Math.max(this.dwellT, 20);
        this.say("BANKERS ATTACHED", "Two banker engines at the rear will push you up the ghat. Power up gently", "good");
        this.ev.onSound?.("clank");
      } else if (here === b.to && this.banker) {
        this.banker = false;
        this.say("BANKERS DETACHED", "Top of the ghat. You are on your own again", "info");
        this.ev.onSound?.("clank");
      }
    }
  }

  // ---- simulation ---------------------------------------------------------------------

  update(dt: number) {
    if (this.status !== "running") return;
    if (this.lesson >= 0) this.lessonT += Math.min(dt, 0.05);
    // Free roam: nothing is ever lost (a penalty taken last frame is put back), gains are kept.
    if (this.freeRoam) {
      this.points = Math.max(this.points, this.roamFloor.points);
      this.rating = Math.max(this.rating, this.roamFloor.rating);
      this.roamFloor = { points: this.points, rating: this.rating };
      if (!this.roamTold && this.phase === "dwell" && (!this.banner || this.phaseT > 2)) {
        this.roamTold = true;
        this.say("FREE ROAM", "No timetable pressure, no points lost: signals are clear and halts are optional", "info");
      }
    }
    // The engine picked was locked (coin shop): said once the duty has opened.
    if (this.shopSwapped && this.phaseT > 3.5 && !this.ghost) {
      this.shopSwapped = false;
      this.say("ENGINE LOCKED", "Buy it in the Garage with coins, or watch an ad there to try it: a free engine runs today", "info");
    }
    this.stepFailure(dt);
    this.stepEvents(dt);
    this.stepSituations(dt);
    this.stepInspection(dt);
    if (this.kmh >= 159.5) this.earn("century");
    this.stepLesson();
    // The weather changing on the way.
    const ws = this.weatherShift;
    if (ws && this.t >= ws.at && this.phase === "run" && !this.ghost) {
      const was = this.weather;
      this.weather = ws.to;
      this.weatherShift = null;
      // The weather's own message, not the plain limit notice (the fog rule comes and goes with it).
      this.lastLimit = this.limit;
      if (ws.to === "rain") this.say("RAIN STARTING", "Wet rails: the wheels slip sooner and the brakes need longer. Wipers: R", "info");
      else if (ws.to === "fog") this.say("FOG COMING DOWN", "Fog rule: 75 km/h. Signals show up late: trust the cab display", "info");
      else this.say(was === "fog" ? "FOG LIFTING" : "RAIN STOPPING", was === "fog" ? "Line speed again" : "The rails are drying", "good");
    }
    dt = Math.min(dt, 0.05);
    this.storm(dt);
    this.stepStartUp(dt);
    this.phaseT += dt;
    this.viewT = Math.max(0, this.viewT - dt);
    if (this.banner) {
      this.banner.t -= dt;
      if (this.banner.t <= 0) this.banner = null;
    }
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) {
        this.speak(this.pending.lines);
        this.pending = null;
      }
    }
    if (this.ghost) {
      // The title-screen demo follows the route and train picked on the menu.
      const key = this.pickKey();
      if (key !== this.configKey) {
        this.configKey = key;
        this.routeDef = selectedRoute();
        this.rake = selectedRake(this.routeDef);
        this.setTrain();
        this.duty = 0;
        this.begin(this.choose(servicePref.get()), directionPref.get() !== 1);
      }
    }
    if (this.phase === "done") {
      if (this.ghost && this.phaseT > 3) this.nextDuty();
      return;
    }
    this.t += dt;
    // A collision playing out: everything stands still while it does, then the incident.
    if (this.collision) {
      this.collision.t += dt;
      this.v = 0;
      if (this.collision.t > 3.2 && this.status === "running") {
        this.status = "crashed";
        this.ev.onCrash?.(this.collision.id === -2 ? "crossing" : "collision");
      }
      return;
    }
    // Ghost race: a sample of this run every two seconds; the best run's engine where it was at this time.
    if (this.trace) {
      this.traceT -= dt;
      if (this.traceT <= 0) {
        this.traceT += TRACE_STEP;
        this.trace.push(this.pos);
      }
    }
    if (this.rival) {
      this.rivalPos = ghostAt(this.rival, this.t);
      this.rivalGap = this.rivalPos - this.pos;
    }
    if (this.ghost) this.autopilot();
    else if (this.status === "running") {
      this.saveT -= dt;
      if (this.saveT <= 0) {
        this.saveT = 4;
        this.saveProgress();
      }
    }

    // The trains ahead move on; the blocks they are in set the signals.
    for (let i = 0; i < this.traffic.length; i++) {
      const t = this.traffic[i];
      const leader = this.traffic.slice(i + 1).find((o) => mainSpan(o) && o.front > t.front);
      stepTrain(t, dt, (p) => this.limitAt(p), leader ? leader.front - leader.len : null, this.lineEnd);
    }
    this.updateOccupancy();
    this.checkCollision();
    for (const tr of this.timetable) {
      // Trains coming the other way sound their horn as they near you (most of them, as drivers do).
      if (tr.dir < 0 && !tr.horned && !this.ghost) {
        const at = otherAt(tr, this.t);
        if (at && at.p > this.pos && at.p - this.pos < 350) {
          tr.horned = true;
          if (hash(tr.id, 71) < 0.75) this.ev.onSound?.("passhorn");
        }
      }
      if (tr.told || tr.dir > 0 || !tr.no) continue;
      const at = otherAt(tr, this.t);
      if (at && Math.abs(at.p - this.pos) < 40) {
        tr.told = true;
        if (!this.banner && !this.ghost) this.say(`CROSSING: ${tr.no} ${tr.name.toUpperCase()}`, `On the other line, bound for ${tr.dest.charAt(0) + tr.dest.slice(1).toLowerCase()}`, "info");
      }
    }
    // The platform speakers as you run in to a halt: every big station, about half the small ones.
    const nh = this.nextHalt;
    if (nh && !this.ghost && this.phase === "run" && this.next !== this.paHalt && this.next > 0) {
      const togo = this.stopAt(nh) - this.pos;
      if (togo > 0 && togo < 700) {
        this.paHalt = this.next;
        if (this.announcing && (this.route[nh.idx].big || hash(nh.idx, this.duty + 3) < 0.5)) this.ev.onSound?.("pa");
      }
    }
    const kavachBrake = this.updateKavach(dt);
    const n = this.emergency > 0 ? -5 : kavachBrake ? Math.min(this.notch, -4) : this.notch;
    // Air brakes: the brake handle sets a target, the brake cylinders fill and empty over seconds (faster with the
    // EMU's electro-pneumatic brakes, slower down a long freight's brake pipe). 1 = full service, 1.7 = emergency.
    // Realistic mode: the compressors fill the main reservoir once the loco is powered; below 6 kg/cm² the
    // brake pipe cannot charge and the brakes stay on.
    if (this.cranking > 0) this.cranking -= dt;
    if (this.sanding > 0) this.sanding -= dt;
    if (this.tractionReady) this.mr = Math.min(9.5, this.mr + 0.32 * dt);
    const held = this.mr < 6 ? 0.6 : 0;
    const want = Math.max(held, n === -5 ? 1.7 : n < 0 ? -n / 4 : 0);
    this.warnT -= dt;
    if (this.realistic && !this.ghost && this.warnT <= 0) {
      if (n > 0 && !this.tractionReady) {
        this.warnT = 3;
        this.say("NO TRACTION", this.startT >= 0 || this.cranking > 0 ? "Starting up: a moment" : "Press ENGINE START (U)", "bad");
      } else if (n > 0 && held) {
        this.warnT = 3;
        this.say(`BRAKES WON'T RELEASE • MR ${this.mr.toFixed(1)}`, "Wait for the main reservoir to reach 6 kg/cm²", "bad");
      }
    }
    if (!this.cautionTold && this.cautions.length && this.phase === "dwell" && !this.banner && !this.ghost) {
      this.cautionTold = true;
      const c = this.cautions[0];
      this.say(`CAUTION ORDER${this.cautions.length > 1 ? ` (1 OF ${this.cautions.length})` : ""}`, `${c.lim} km/h between km ${c.kmFrom.toFixed(1)} and ${c.kmTo.toFixed(1)}: ${c.why}`, "info");
    }
    if (!this.weatherTold && this.weather !== "clear" && this.phase === "dwell" && !this.banner && !this.ghost && this.cautionTold) {
      this.weatherTold = true;
      if (this.weather === "rain") this.say("MONSOON RAIN", "Wet rails: the wheels slip sooner and the brakes need longer. Brake early", "info");
      else this.say("DENSE FOG", "Fog rule: 75 km/h. Signals show up late: trust the cab display", "info");
    }
    if (this.realistic && !this.startupTip && this.phase === "dwell" && !this.banner) {
      this.startupTip = true;
      this.say("START-UP", "Press ENGINE START (U), wait for air, then power up", "info");
    }
    // The loco brake's cylinders fill and empty over a second or so; the dynamic brake fades below 10 km/h.
    this.locoBc += Math.max(-1.2 * dt, Math.min(1.2 * dt, this.locoBrake - this.locoBc));
    const dbFade = Math.min(1, this.v / 2.8);
    if (this.dynBrake && !this.tractionReady) this.dynBrake = 0;
    const base = this.emu ? 1.3 : this.freight ? 0.22 : this.trainset ? 0.8 : 0.45;
    const rate = base * (want > this.brakeFrac ? (want > 1 ? 3 : 1) : 0.65);
    this.brakeFrac += Math.max(-rate * dt, Math.min(rate * dt, want - this.brakeFrac));
    const bf = this.brakeFrac;
    /** Deceleration from the brakes as they are now, between full service and emergency. */
    const wet = this.weather === "rain" ? 0.9 : 1;
    const braking = (full: number, emerg: number) => (Math.min(bf, 1) * full + (Math.max(0, bf - 1) / 0.7) * (emerg - full)) * wet;
    let a = 0;
    if (this.emu) {
      // EMU: traction fades with speed; full service brakes about 1.2 m/s².
      if (n > 0 && !this.doors && this.tractionReady) a = n * 0.28 * Math.max(0.2, 1 - this.v / 31);
      a -= braking(1.2, 1.9);
      // Regenerative braking: about 0.75 m/s² at full, fading at the end.
      if (this.dynBrake) a -= (this.dynBrake / 3) * 0.75 * dbFade;
      a -= 0.012 + this.v * 0.0012;
      if (this.v <= 0 && a < 0) a = 0;
    } else {
      // Engine (and bankers): tractive effort limited by power at speed, over the whole train's mass.
      const spec = LOCOS[this.rake.loco];
      const m = this.mass;
      const v = Math.max(this.v, 0.5);
      this.slipping = false;
      if (n > 0 && (!this.doors || this.couple === 1) && this.tractionReady) {
        let f = (n / 4) * Math.min(spec.te, spec.power / v);
        // Wheel slip (realistic mode): more pull than the rails can grip. Damp tunnels and ghat curves grip less;
        // sand helps. The engine's own weight presses its wheels on the rail.
        if (this.realistic && !this.trainset) {
          // Modern locos have slip control: about 0.38 on dry rail, less climbing a ghat or in a damp tunnel.
          const mu = (this.inTunnel() ? 0.29 : this.grade > 0.012 ? 0.33 : 0.38) * (this.weather === "rain" && !this.inTunnel() ? 0.78 : 1) + (this.sanding > 0 ? 0.08 : 0);
          const grip = spec.mass * G * mu;
          if (f > grip) {
            this.slipping = true;
            f = grip * 0.8;
            if (this.warnT <= 0) {
              this.warnT = 2.5;
              this.say("WHEEL SLIP", "Ease the power or put sand down (N)", "bad");
              this.ev.onSound?.("clank");
            }
          }
        }
        if (this.banker && this.onBankerStretch()) f += (n / 4) * Math.min(700, 7400 / v);
        a = f / m;
      }
      // Brakes still dragging after a release slow the start, as on a real train.
      a -= braking(4 * (this.trainset ? 0.24 : this.freight ? 0.13 : 0.17), this.trainset ? 1.3 : 1.15);
      // The loco brake: about 1 m/s² on the engine alone, shared over the whole train's mass.
      if (this.locoBc > 0.01) a -= this.locoBc * 1.0 * Math.min(1, spec.mass / m) * wet;
      // The dynamic brake: the motors' braking effort, limited like their pull (by power at speed), fading at the end.
      if (this.dynBrake) a -= ((this.dynBrake / 3) * Math.min(spec.te * 0.55, (spec.power * 0.9) / Math.max(this.v, 0.5)) * dbFade) / m;
      if (n > 0 && this.locoBc > 0.3 && this.warnT <= 0 && !this.ghost) {
        this.warnT = 3;
        this.say("LOCO BRAKE ON", "Release the loco brake (J): the engine is dragging", "bad");
      }
      // Gravity on the grade, rolling and air resistance.
      a -= G * this.grade + 0.008 + this.v * 0.0004 + this.v * this.v * 0.000035;
      // Held on the brakes, the train does not roll back.
      if (this.v <= 0 && (n <= 0 || bf > 0.05 || this.locoBc > 0.3) && a < 0) a = 0;
    }
    // Binding brakes on a coach: a steady drag.
    if (this.binding && this.v > 0) a -= 0.06;
    // The alarm chain: the brake pipe vents and the brakes come on through the train; standing, it stays put.
    if (this.acp === 1 && this.v > 0) a = Math.min(a, 0) - 0.55;
    if (this.acp === 2) a = Math.min(a, 0);
    // In reverse: shunting speed, 15 km/h at most (the power cut and the brakes applied above it).
    if (this.reverse) {
      if (this.v > REVERSE_KMH / 3.6 - 0.3 && a > 0) a = 0;
      if (this.v > REVERSE_KMH / 3.6) a = Math.min(a, -0.4);
    }
    const v0 = this.v;
    this.v = Math.max(0, this.v + a * dt);
    if (!this.freight) this.ride(dt, v0);
    // The air brakes hiss as the train comes to a stand after a run.
    if (this.v > 3) this.rolled = true;
    else if (this.v === 0 && this.rolled) {
      this.rolled = false;
      if (!this.ghost) this.ev.onSound?.("airbrake");
    }
    if (this.emergency > 0) {
      this.emergency -= dt;
      if (this.v === 0) this.emergency = 0;
    }
    const before = this.pos;
    this.pos += (this.reverse ? -1 : 1) * this.v * dt;
    // How far back a reverse move may go: not past the line's start, nor far behind the furthest point reached.
    if (this.pos > this.furthest || this.furthest - this.pos > REVERSE_LIMIT + 200) this.furthest = this.pos;
    const back = Math.max(0, this.furthest - REVERSE_LIMIT);
    if (this.reverse && this.pos < back) {
      this.pos = back;
      if (this.v > 0.2 && !this.ghost) this.say("END OF REVERSE MOVE", `No further back than ${REVERSE_LIMIT} m`, "bad");
      this.v = 0;
    }
    this.stillT = this.v < 0.05 ? this.stillT + dt : 0;
    this.trackHits(before);

    this.checkSignals(before, dt);
    if (this.status !== "running") return;
    this.checkCrossings(before, dt);
    this.checkSpeed(dt);
    // The old engine of an engine change keeps going to the shed after you have left.
    this.stepOldLoco(dt);
    if (this.phase === "dwell") this.updateDwell(dt);
    else this.updateRun();
  }

  /** Driver for the hub preview and the attract mode: keep to limits and signals, brake on a curve to the marker. */
  private autopilot() {
    if (this.phase === "dwell") {
      this.notch = this.guardReady ? 4 : -3;
      return;
    }
    let target = this.limit / 3.6 - 1.2;
    const brakeA = this.emu ? 0.7 : 0.42;
    for (let d = 30; d <= (this.emu ? 480 : 1500); d += 30) {
      const ahead = this.limitAt(this.pos + d) / 3.6 - 1.2;
      if (ahead < target) target = Math.min(target, Math.sqrt(ahead * ahead + 2 * brakeA * Math.max(0, d - 25)));
    }
    const sig = this.nextSignal;
    if (sig && sig.aspect === "R") target = Math.min(target, sig.s.callOnLit ? 13 / 3.6 : Math.sqrt(Math.max(0, 2 * brakeA * (sig.dist - 30))));
    const h = this.nextHalt;
    if (h) target = Math.min(target, Math.sqrt(Math.max(0, 2 * (this.emu ? 0.85 : 0.5) * (this.stopAt(h) - this.pos - 0.5))) + 0.2);
    const err = target - this.v;
    this.notch = (err > 2 ? 4 : err > 0.6 ? 2 : err > -0.3 ? 0 : err > -1.5 ? -2 : -4) as Notch;
    if (h && this.stopAt(h) - this.pos < 1.2) this.notch = -4;
  }

  private checkSignals(before: number, dt: number) {
    for (let i = 0; i < this.signals.length; i++) {
      const s = this.signals[i];
      // A held signal clears some time after you get close (the train ahead moves on).
      if (s.hold > 0 && s.pos - this.pos < 700) s.hold = Math.max(0, s.hold - dt);
      // Calling-on: stand at the red home signal a few seconds and the small white light comes on.
      if (s.callOn && s.hold > 0 && !s.callOnLit && s.pos > this.pos && s.pos - this.pos < 120 && this.v < 0.3) {
        s.waitT = (s.waitT ?? 0) + dt;
        if (s.waitT > 6) {
          s.callOnLit = true;
          this.say("CALLING-ON SIGNAL", "Pass the red signal at 15 km/h, ready to stop. The platform is occupied", "info");
          this.ev.onSound?.("bell");
        }
      }
      if (!s.passed && before < s.pos && this.pos >= s.pos) {
        s.passed = true;
        // Passing red on calling-on is allowed at 15 km/h.
        if (this.aspect(i) === "R" && s.callOnLit && this.kmh <= 16) {
          s.callOnUsed = true;
          continue;
        }
        if (this.aspect(i) === "R" && !this.ghost) {
          if (this.kavach.on) {
            this.status = "crashed";
            this.v = 0;
            this.ev.onSound?.("crash");
            buzz([220, 90, 220]);
            this.ev.onCrash?.("spad");
            return;
          }
          // Kavach off: nothing stops the train but the driver. The block ahead may hold a train.
          this.points -= 500;
          this.rating -= 1;
          this.ev.onSound?.("bell");
          buzz([220, 90, 220]);
          this.say("SIGNAL PASSED AT DANGER", "Stop at once: the block ahead may be occupied. −500", "bad");
          this.call("CONTROL", `SPAD at ${s.name}! Stop your train immediately: there is a train in the section ahead.`);
        }
      }
    }
  }

  private checkSpeed(dt: number) {
    const lim = this.limit;
    // Warn once per restriction, about 500 m before it starts.
    const ahead = this.limitAhead;
    if (ahead && Math.abs(this.pos + ahead.dist - this.warnedLimit) > 120 && this.banner?.tone !== "bad") {
      this.warnedLimit = this.pos + ahead.dist;
      this.say(`CAUTION: ${ahead.lim} KM/H AHEAD`, `Speed restriction in ${ahead.dist} m. Start braking`, "info");
      this.ev.onSound?.("lane");
    }
    if (lim < this.lastLimit) this.say(`LIMIT ${lim} KM/H`, "Speed restriction: ease off", "info");
    else if (lim > this.lastLimit) this.say(`LINE SPEED ${lim}`, "Restriction over", "good");
    this.lastLimit = lim;
    const over = this.kmh - lim;
    if (over > 3 && !this.ghost) {
      const was = this.overspeedT;
      this.overspeedT += dt;
      this.points -= dt * 5;
      // Overspeed alarm: a beep every half second.
      if (Math.floor(this.overspeedT * 2) !== Math.floor(was * 2)) this.ev.onSound?.("clank");
      // Far over the limit, the safety system trips the brakes.
      if (over > 15 && this.emergency <= 0) {
        this.emergency = 4;
        this.points -= 150;
        this.stats.overspeed++;
        this.rating -= 0.5;
        this.say("AUTO EMERGENCY BRAKE", `Overspeed: ${Math.round(this.kmh)} in a ${lim} zone. −150`, "bad");
        this.ev.onSound?.("brake");
      }
    } else this.overspeedT = 0;
  }

  /** The next lower speed limit within 500 m, or null. */
  get limitAhead() {
    for (let d = 20; d <= 500; d += 20) {
      const l = this.limitAt(this.pos + d);
      if (l < this.limit) return { lim: l, dist: d };
    }
    return null;
  }

  /** True while the overspeed alarm is sounding. */
  get overspeed() {
    return this.overspeedT > 0;
  }

  /**
   * Where the old engine's front is: it stands 2.5 s (brakes off, a toot), then pulls away at 0.8 m/s² (a light
   * engine) up to 43 km/h.
   * Its front goes over the points at OLD_POINTS and swings out to the shed line over OLD_TURN.
   */
  oldLocoFront() {
    const o = this.oldLoco;
    if (!o) return 0;
    const t = Math.max(0, o.t - 2.5);
    const a = 0.8;
    const vmax = 12;
    const ta = vmax / a;
    return o.from + (t < ta ? 0.5 * a * t * t : 0.5 * a * ta * ta + vmax * (t - ta));
  }

  /** How far across onto the shed line the old engine is at line position p (0 on your line, 1 on the shed line). */
  oldLocoAcross(p: number) {
    const o = this.oldLoco;
    if (!o) return 0;
    const u = Math.max(0, Math.min(1, (p - o.from - OLD_POINTS) / OLD_TURN));
    return u * u * (3 - 2 * u);
  }

  /** A set of points being thrown near the camera (the scene says when): its point machine's sound. */
  /** Coins a rewarded ad on the duty-complete board would add (the duty's coins once more), or 0. */
  get coinOffer() {
    return SHOP_ON && !this.ghost && this.phase === "done" && this.status === "running" && this.earned > 0 && !this.coinsDoubled ? this.earned : 0;
  }

  /** The ad watched to the end: the duty's coins again. */
  doubleCoins() {
    const n = this.coinOffer;
    if (!n) return;
    coinsPref.set(coinsPref.get() + n);
    this.coinsDoubled = true;
    this.earned += n;
    this.report?.lines.push(`Coins doubled: +🪙 ${n}`);
  }

  /** A festival rocket bursting within earshot. */
  firework() {
    if (!this.ghost) this.ev.onSound?.("firework");
  }

  pointMachine() {
    if (!this.ghost) this.ev.onSound?.("pointmachine");
  }

  /** The old engine's own clock: its toot as it sets off, and gone once it is far down the shed line. */
  private stepOldLoco(dt: number) {
    const o = this.oldLoco;
    if (!o) return;
    const before = o.t;
    o.t += dt;
    if (before < 1.8 && o.t >= 1.8) this.ev.onSound?.("passhorn");
    if (this.oldLocoFront() - o.from > OLD_RUN) this.oldLoco = null;
  }

  private updateDwell(dt: number) {
    if (this.couple) {
      this.stepCouple(dt);
      return;
    }
    this.dwellT -= dt;
    // Passengers off and on, in a rush at first.
    if (this.doors && this.dwellT > 3 && Math.random() < dt * 4) {
      const big = this.route[this.atHalt?.idx ?? 0].big;
      const rate = (big ? 70 : 32) * (this.emu ? 1 : 0.35);
      const first = this.next === 1;
      const off = first ? 0 : Math.round(rand(0, rate * 0.5));
      const on = Math.round(rand(rate * 0.2, rate * (this.up ? 0.7 : 0.4)));
      const out = Math.min(this.passengers, off);
      this.passengers = Math.min(this.emu ? 5200 : Math.round(this.seats * 1.3), this.passengers - out + on);
      this.carried += out;
      this.points += out * 0.3;
    }
    if (this.doors && this.dwellT <= 1.5) this.doors = false;
    if (!this.guardReady && this.dwellT <= 0) {
      this.guardReady = true;
      this.ev.onSound?.("bell");
      this.say("GUARD: READY ✓", this.emu ? "Ding ding! Release the brake and power up" : "Green flag and whistle. Release the brake and power up", "good");
    }
    // Moving off before the guard's bell leaves people behind.
    if (this.v > 0.5) {
      if (!this.guardReady && !this.ghost) {
        this.points -= 120;
        this.say("NO GUARD SIGNAL!", "You moved before the bell. Passengers left behind. −120", "bad");
        this.ev.onSound?.("whistle");
      }
      this.doors = false;
      this.depart();
    }
  }

/** Coupling up: buffering up to the coaches (gently), then the brake test: full brake, then release. */
  /** Where this duty changes engines: a big station between the ends, on about half the loco-hauled duties. */
  private planChange() {
    if (this.ghost || this.lesson >= 0 || fixedSet(this.rake) || engineChangePref.get() !== 1 || Math.random() < 0.5) return -1;
    const big = this.halts.map((h, i) => (i > 0 && i < this.halts.length - 1 && this.route[h.idx].big && this.loopBlend(this.stopAt(h)) === 0 ? i : -1)).filter((i) => i > 0);
    return big.length ? pick(big) : -1;
  }

  /** The engine that takes over: the same kind (electric or diesel, so it suits the line), another class. */
  private relief(): LocoId {
    const next: Partial<Record<LocoId, LocoId>> = { wap7: "wap5", wap5: "wap7", wap4: "wap7", wag9: "wag12", wag12: "wag9", wag7: "wag9", wdm3a: "wdp4d", wdp4d: "wdm3a", wdg4: "wdm3a" };
    return next[this.rake.loco] ?? this.rake.loco;
  }

  /** At the engine-change halt: the old engine is uncoupled (a few seconds), then the new one backs on. */
  private startChange() {
    this.changeAt = -1;
    this.couple = 4;
    this.changeT = 5;
    this.notch = -4;
    const to = LOCOS[this.relief()];
    this.say("ENGINE CHANGE", `Your ${LOCOS[this.rake.loco].cls} comes off here and goes to the shed. A ${to.cls} takes over: it is waiting ahead`, "info");
    this.ev.onSound?.("clank");
    // The timetable allows for it: later halts are due a few minutes on.
    for (let i = this.next; i < this.halts.length; i++) this.halts[i].due += 150;
  }

  private stepCouple(dt: number) {
    if (this.couple === 4) {
      this.changeT -= dt;
      if (this.changeT > 0) return;
      // Into the new engine, standing ahead of the coaches: back on as at the start.
      const loco = this.relief();
      // The old engine stays where it stood, a train of its own now, and sets off for the shed.
      const old = LOCOS[this.rake.loco];
      this.oldLoco = { id: this.rake.loco, livery: this.rake.locoLivery, from: this.pos, t: 0 };
      this.shedAt = this.pos + OLD_POINTS;
      // Another livery where the class has one, so the fresh engine is plain to see (the same models either way).
      const livs = LOCOS[loco].liveries.map((l) => l.id);
      const liv = livs.find((l) => l !== this.rake.locoLivery) ?? livs[0];
      this.rake = { ...this.rake, loco, locoLivery: liv };
      this.setTrain();
      // Far enough ahead that the old engine is off your line before it reaches the new one's rear.
      const gap = Math.round(rand(115, 150));
      this.coupleHome = this.pos;
      this.pos += gap;
      this.furthest = this.pos;
      this.coupleStart = this.pos;
      this.v = 0;
      this.reverse = false;
      this.couple = 5;
      this.say(`YOUR ${old.cls} • OFF TO THE SHED`, `You are in the ${LOCOS[loco].cls}, ${gap} m ahead. The old engine pulls out onto the shed line and passes you on the left`, "info");
      return;
    }
    if (this.couple === 5) {
      // Held while the old engine leaves the main line; then back on.
      this.v = 0;
      if (this.oldLocoFront() < (this.oldLoco?.from ?? 0) + OLD_POINTS + OLD_TURN + LOCOS[this.oldLoco?.id ?? this.rake.loco].len + 10) return;
      this.couple = 1;
      this.say(`${LOCOS[this.rake.loco].cls} • BACK ON`, `The line is clear. You are ${Math.round(this.pos - this.coupleHome)} m ahead of the coaches. Reverser back (X), buffer up under 5 km/h, then the brake test`, "info");
      return;
    }
    if (this.couple === 1) {
      // The wrong way: forwards, away from the coaches and up to the starter signal. Stopped short of it.
      if (this.pos > this.coupleStart + 12) {
        this.pos = this.coupleStart + 12;
        this.v = 0;
        this.notch = -4;
        this.say("WRONG WAY", "The coaches are behind you: reverser back (X), then power gently", "bad");
        return;
      }
      if (this.pos > this.coupleHome) return;
      const k = this.kmh;
      this.pos = this.coupleHome;
      this.v = 0;
      this.couple = 2;
      this.ev.onSound?.("clank");
      const next = "Brake test: full brake (B4), then release";
      if (k <= 5) {
        this.points += 100;
        this.say("COUPLED ✓", `Gently done. +100 • ${next}`, "good");
      } else if (k <= 8) {
        this.points -= 100;
        this.comfort = Math.max(0, this.comfort - 15);
        this.say("HARD COUPLING", `${Math.round(k)} km/h: the coaches jolted. −100 • ${next}`, "bad");
      } else {
        this.points -= 300;
        this.comfort = Math.max(0, this.comfort - 40);
        this.say("ROUGH COUPLING!", `${Math.round(k)} km/h into the coaches: passengers thrown about. −300 • ${next}`, "bad");
        buzz([220, 90, 220]);
      }
      // That message is the passengers' complaint: no second one straight after it.
      this.complained = Math.max(this.complained, this.comfort < 40 ? 2 : this.comfort < 70 ? 1 : 0);
      return;
    }
    if (this.couple === 2 && this.brakeFrac >= 0.95) {
      this.couple = 3;
      this.say("BRAKES APPLIED", "Pressure holding through the train. Now release (N)", "info");
    } else if (this.couple === 3 && this.brakeFrac < 0.1) {
      this.couple = 0;
      this.dwellT = Math.max(this.dwellT, 6);
      this.say("BRAKE TEST OK ✓", this.reverse ? "Reverser to forward (X), then wait for the guard" : "Wait for the guard's signal", "good");
    }
  }

  private depart() {
    this.phase = "run";
    this.phaseT = 0;
    const h = this.nextHalt;
    if (!h) return;
    if (!this.ghost && !this.freeRoam && situationsPref.get() === 1) {
      const late = this.lateness;
      if (late > 120) {
        this.catchUp = this.next;
        this.call("CONTROL", `You are running ${Math.round(late / 60)} minutes late for ${this.route[h.idx].en}. Make up time where the road allows: line speed, never over it.`);
      }
    }
    const s = this.route[h.idx];
    const mr = this.routeDef.langs.includes("mr");
    const ta = this.routeDef.langs.includes("ta") && s.ta;
    this.say(`NEXT: ${s.en.toUpperCase()}`, ta ? `அடுத்த நிலையம் ${s.ta} • अगला स्टेशन ${s.mr}` : mr ? `पुढील स्थानक ${s.mr} • अगला स्टेशन ${s.mr}` : `अगला स्टेशन ${s.mr}`, "info");
    // On-board announcement: the coach chime, then the next station.
    if (!this.freight && this.announcing) {
      this.ev.onSound?.("onboard");
      this.pending = { t: 1.1, lines: this.announce(`पुढील स्थानक ${s.mr}`, `अगला स्टेशन ${s.mr} है.`, `The next station is ${spoken(s)}.`, `அடுத்த நிலையம் ${s.ta ?? s.en}.`) };
    }
  }

  private updateRun() {
    const h = this.nextHalt;
    if (!h) return;
    const stop = this.stopAt(h);
    const togo = stop - this.pos;
    const s = this.route[h.idx];
    const terminus = h.idx === this.route.length - 1;
    const ends = terminus && this.terminates;
    if (togo < 650 && this.announcedApproach !== this.next && !this.emu) {
      this.announcedApproach = this.next;
      // The station's announcement as the train comes in: number, name, from, to, platform.
      if (!this.freight) {
        const id = this.identity;
        const { from, to } = this.ends;
        this.pa(
          `यात्रीगण कृपया ध्यान दें. गाड़ी संख्या ${digits(id.no, "hi")}, ${from.hi} से ${to.hi} जाने वाली ${id.hi}, थोड़ी ही देर में प्लेटफ़ॉर्म संख्या ${h.platform} पर आ रही है.${ends ? " यह गाड़ी यहीं समाप्त होगी." : ""}`,
          `May I have your attention please. Train number ${digits(id.no, "en")}, ${id.en} from ${from.en} to ${to.en}, is arriving shortly on platform number ${h.platform}.${ends ? " This train will terminate here." : ""}`,
          `प्रवाशांनी कृपया लक्ष द्यावे. गाडी क्रमांक ${digits(id.no, "mr")}, ${from.hi} ते ${to.hi} जाणारी ${id.mr}, थोड्याच वेळात फलाट क्रमांक ${h.platform} वर येत आहे.`,
          `பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் ${digits(id.no, "ta")}, ${from.ta ?? from.en} முதல் ${to.ta ?? to.en} வரை செல்லும் ${id.ta}, இன்னும் சிறிது நேரத்தில் நடைமேடை எண் ${h.platform} க்கு வந்து சேரும்.${ends ? " இந்த வண்டி இங்கு முடிவடைகிறது." : ""}`,
        );
      }
    }
    if (togo < 650 && this.announcedApproach !== this.next && this.emu) {
      this.announcedApproach = this.next;
      // Tune only: the station tune as you run in, without the words.
      if (this.tuneOn && !this.announcing) this.ev.onSound?.("chime");
      const side = h.left;
      this.speak(this.announce(
        `${s.mr} स्थानक. ${terminus ? "ही गाडी इथेच थांबते." : `दरवाजे ${side ? "डाव्या" : "उजव्या"} बाजूला उघडतील.`}`,
        `${s.mr} स्टेशन. ${terminus ? "यह गाड़ी यहीं तक है." : `दरवाज़े ${side ? "बाईं" : "दाईं"} तरफ़ खुलेंगे.`}`,
        `${s.en}. ${terminus ? "This train terminates here." : `Doors will open on the ${side ? "left" : "right"} side.`}`,
      ));
    }
    if (this.siding && terminus && !this.sidingSaid && this.pos > this.siding.from - 40) {
      this.sidingSaid = true;
      this.say("INTO THE GOODS SIDING", `15 km/h. Berth close to the buffer stop without touching it: about ${BERTH} m short is perfect`, "info");
    }
    // The siding's buffer stop: touched gently, a penalty and the train stands there; harder, a crash.
    if (this.siding && terminus && this.pos > stop + BERTH) {
      this.pos = stop + BERTH;
      if (this.v > 1.5 && !this.ghost) {
        this.status = "crashed";
        this.v = 0;
        this.ev.onSound?.("crash");
        buzz([220, 90, 220]);
        this.ev.onCrash?.("buffer");
        return;
      }
      this.v = 0;
      if (!this.bufferTouched) {
        this.bufferTouched = true;
        this.points -= 100;
        this.ev.onSound?.("clank");
        this.say("ON THE BUFFERS", "You touched the buffer stop. Next time stop short of it. −100", "bad");
      }
    }
    // The buffer stops at the terminus.
    if (terminus && this.pos > stop + BUFFER) {
      this.pos = stop + BUFFER;
      if (this.v > 1.5 && !this.ghost) {
        this.status = "crashed";
        this.v = 0;
        this.ev.onSound?.("crash");
        buzz([220, 90, 220]);
        this.ev.onCrash?.("buffer");
        return;
      }
      this.v = 0;
    }
    // Stopped alongside the platform: a halt. Stopped further back (at a signal) is just waiting. Stopped more than
    // 3 m past the mark, the halt waits 5 s, time to throw the reverser and back up (in reverse it never counts
    // there); backed up to the mark, it counts once the train has stood 1.5 s.
    const settled = togo >= -3 ? !this.reverse || this.stillT > 1.5 : !this.reverse && this.stillT > 5;
    // In the goods siding a stop well short is only a pause: the berth counts within 16 m of the mark.
    const reach = this.siding && terminus ? 16 : 45;
    if (this.v < 0.05 && this.notch <= 0 && togo < reach && togo > -this.platformLen * 0.6 && settled) {
      if (this.reverse) {
        this.reverse = false;
        this.say("REVERSER: FORWARD", "Put back to forward at the halt", "info");
      }
      this.arrive(h, -togo);
      return;
    }
    // Ran through the platform without stopping.
    if (togo <= -this.platformLen * 0.6) {
      // Free roam: the halt is simply passed.
      if (this.freeRoam) {
        this.say(`PASSED ${s.en.toUpperCase()}`, "Free roam: halts are optional", "info");
        h.arrived = this.t;
        h.error = -togo;
        this.next++;
        this.announcedApproach = -1;
        if (!this.nextHalt) this.finish();
        else this.depart();
        return;
      }
      this.points -= 300;
      this.stats.overshoots++;
      this.rating -= 1;
      this.say(`MISSED ${s.en.toUpperCase()}!`, "You ran through a halt. Furious passengers. −300", "bad");
      this.ev.onSound?.("crash");
      h.arrived = this.t;
      h.error = -togo;
      this.next++;
      this.announcedApproach = -1;
      if (!this.nextHalt) this.finish();
      else this.depart();
    }
  }

  private arrive(h: Halt, error: number) {
    h.arrived = this.t;
    h.error = error;
    const late = this.t - h.due;
    const s = this.route[h.idx];
    const e = Math.abs(error);
    let pts = 0;
    let msg: string;
    this.rating += e <= 2 ? 1 : e <= 6 ? 0.7 : e <= 15 ? 0.3 : -0.5;
    this.rating += late >= -45 && late <= 20 ? 1 : late < 0 ? 0.6 : late <= 60 ? 0.5 : -0.3;
    if (e <= 2) {
      pts += 300;
      this.stats.perfect++;
      if (!this.ghost) {
        this.earn("bullseye");
        if (bump(perfectStops) >= 25) this.earn("precision");
      }
      msg = `${pick(GOOD)} ${e.toFixed(1)} m from the marker. +300`;
    } else if (e <= 6) {
      pts += 150;
      msg = `Good stop, ${e.toFixed(1)} m off the marker. +150`;
    } else if (e <= 15) {
      pts += 50;
      msg = `${error > 0 ? "Overshot" : "Short of"} the marker by ${e.toFixed(0)} m. +50`;
    } else {
      pts -= 100;
      this.stats.overshoots++;
      msg = `${error > 0 ? "Overshot" : "Stopped short"} by ${e.toFixed(0)} m: coaches off the platform. −100`;
    }
    // The goods siding: the stop is judged by the gap to the buffer stop.
    if (this.siding && h === this.halts[this.halts.length - 1]) {
      const gap = Math.max(0, this.siding.end - this.pos);
      msg =
        e <= 2
          ? `${pick(GOOD)} Berthed ${gap.toFixed(1)} m from the buffers. +300`
          : e <= 6
            ? `Good berth, ${gap.toFixed(1)} m from the buffers. +150`
            : e <= 15
              ? `${gap.toFixed(0)} m short of the buffers. +50`
              : `${gap.toFixed(0)} m short: the rear of the train still fouls the points. −100`;
    }
    let timing: string;
    if (late >= -45 && late <= 20) {
      pts += 200;
      this.stats.onTime++;
      if (!this.ghost && bump(onTimeArrivals) >= 10) this.earn("ontime");
      timing = "On time +200";
    } else if (late < 0) {
      pts += 60;
      timing = `${Math.round(-late)} s early +60`;
    } else if (late <= 60) {
      pts += 80;
      timing = `${Math.round(late)} s late +80`;
    } else {
      pts -= 50;
      this.stats.late++;
      timing = `${Math.round(late)} s late −50`;
    }
    // Made up the time control asked for.
    if (this.catchUp === this.next) {
      this.catchUp = -1;
      if (late <= 20) {
        pts += 150;
        this.call("CONTROL", "Right on time now. Time made up, well driven! +150");
      }
    }
    this.points += pts;
    this.say(s.en.toUpperCase(), `${msg} • ${timing}`, e <= 6 ? "good" : e <= 15 ? "info" : "bad");
    this.ev.onSound?.(e <= 6 ? "level" : "stumble");
    this.notch = -4;
    this.next++;
    if (!this.nextHalt) {
      // Everyone off at the end of the line.
      this.carried += this.passengers;
      this.points += this.passengers * 0.3;
      this.passengers = 0;
      this.doors = true;
      this.finish();
      return;
    }
    this.startDwell(s.big);
    if (this.next - 1 === this.changeAt) this.startChange();
  }

  /** Fares by the kilometre, and the ride: a jolt costs comfort, and the passengers say so. */
  private ride(dt: number, v0: number) {
    this.revenue += (this.passengers * this.fareRate * this.v * dt) / 1000;
    // Harsh handling: the controller swung five notches or more within about a second on the move (full power
    // straight to full brake, or the brake thrown off at once). Notch by notch it never counts.
    this.harshT = Math.max(0, this.harshT - dt);
    const trail = this.notchTrail;
    trail.push([this.t, this.notch]);
    while (trail.length && this.t - trail[0][0] > 0.9) trail.shift();
    if (this.v > 3 && v0 > 3 && this.harshT === 0) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const [, n] of trail) {
        lo = Math.min(lo, n);
        hi = Math.max(hi, n);
      }
      if (hi - lo >= 5) {
        this.harshT = 2;
        this.comfort = Math.max(0, this.comfort - (hi - lo - 4) * 3);
        if (!this.banner) this.say("HARSH HANDLING", "Passengers thrown about: move the controller a notch at a time", "bad");
      }
    }
    // Past full service into emergency: luggage and tea everywhere (worse with people standing).
    if (this.brakeFrac > 1.05 && this.v > 0.5) this.comfort = Math.max(0, this.comfort - 3 * (this.load > 1 ? 1.5 : 1) * dt);
    else if (this.v > 0) this.comfort = Math.min(100, this.comfort + 0.25 * dt);
    if (this.complained === 0 && this.comfort < 70) {
      this.complained = 1;
      this.say("PASSENGERS COMPLAINING", "Rough ride: ease the brakes and the power", "bad");
    } else if (this.complained === 1 && this.comfort < 40) {
      this.complained = 2;
      this.say("COMPLAINTS LOGGED", "Tea spilt down the coaches: drive smoothly", "bad");
    }
  }

  private finish() {
    this.phase = "done";
    this.phaseT = 0;
    const st = this.stats;
    const stops = this.halts.length - 1;
    const ratio = this.rating / (2 * Math.max(1, stops));
    const grade = ratio > 0.85 ? "A+" : ratio > 0.7 ? "A" : ratio > 0.5 ? "B" : ratio > 0.3 ? "C" : "D";
    const last = this.route[this.route.length - 1];
    // Done: nothing to resume.
    if (!this.ghost) resumePref.set("");
    this.report = {
      title: `${last.en.toUpperCase()} • DUTY COMPLETE`,
      grade,
      lines: [
        `${this.emu ? (this.fast ? "Fast local" : "Slow local") : `${this.serviceName}, ${LOCOS[this.rake.loco].cls} + ${this.rake.coaches.length}${this.freight ? " wagons" : ""}`}, ${this.route[0].en} → ${last.en}: ${Math.floor(this.t / 60)} min ${Math.round(this.t % 60)} s`,
        `Perfect stops ${st.perfect}/${stops} • On time ${st.onTime}/${stops}`,
        `Bad stops ${st.overshoots} • Overspeed trips ${st.overspeed} • Late ${st.late}`,
        this.freight
          ? `Load hauled ${Math.round(this.mass).toLocaleString()} t • Score ${this.score.toLocaleString()}`
          : `Passengers carried ${this.carried.toLocaleString()} • Score ${this.score.toLocaleString()}`,
      ],
    };
    if (!this.freight) this.report.lines.push(`Fares ₹${Math.round(this.revenue).toLocaleString("en-IN")} • Ride comfort ${Math.round(this.comfort)}%`);
    // Career: coins and experience for the duty, saved on the device.
    if (!this.ghost) {
      const gained = Math.max(0, Math.round(this.points - this.dutyPoints));
      this.earned = Math.max(10, Math.round(gained / 20)) + (grade === "A+" ? 50 : grade === "A" ? 25 : 0);
      coinsPref.set(coinsPref.get() + this.earned);
      xpPref.set(xpPref.get() + gained);
      dutiesPref.set(dutiesPref.get() + 1);
      // Badges for the duty as a whole.
      this.earn("first");
      if (st.overshoots === 0 && st.overspeed === 0) this.earn("clean");
      const hr = ((this.skyClock / 3600) % 24 + 24) % 24;
      if (hr >= 19.5 || hr < 5) this.earn("night");
      if (this.weather === "rain") this.earn("monsoon");
      if (this.weather === "fog") this.earn("fog");
      if (this.routeDef.id === "ghat") this.earn("ghat");
      const seen = noteDuty(this.routeDef.id, this.emu ? "emu" : this.rake.loco);
      if (seen.routes >= ROUTES.length) this.earn("explorer");
      if (seen.locos >= 6) this.earn("collector");
      if (this.failure?.fired) this.earn("survivor");
      if (this.emu) this.earn("local");
      if (this.badgesNow.length) this.report.lines.push(`Achievements: ${this.badgesNow.join(", ")}`);
      // Today's missions: coins for each one this duty completes.
      const missions = checkMissions({
        route: this.routeDef.id,
        kind: this.emu ? "emu" : LOCOS[this.rake.loco].kind,
        freight: this.freight,
        grade,
        stops,
        perfect: st.perfect,
        onTime: st.onTime,
        overshoots: st.overshoots,
        overspeed: st.overspeed,
        fares: this.revenue - this.revenueStart,
        comfort: this.comfort,
        weather: this.weather,
        night: hr >= 19.5 || hr < 5,
      });
      for (const m of missions) {
        this.earned += m.reward;
        coinsPref.set(coinsPref.get() + m.reward);
        this.report.lines.push(`Mission complete: ${m.title} (+🪙 ${m.reward})`);
      }
      const km = Math.abs(last.km - this.route[0].km);
      const career = recordDuty(this.routeDef.id, this.service ? Number(this.service.no) : null, grade, km, st.perfect, this.incidents);
      if (career) {
        this.report.lines.push(`Career: ${career.title} ${career.passed ? "passed ✓" : "not passed (B or better needed)"}`);
        if (career.promoted) {
          this.earned += 200;
          coinsPref.set(coinsPref.get() + 200);
          this.report.lines.push(`PROMOTED: you are now ${career.promoted}! (+🪙 200)`);
        }
      }
      // Ghost race: the best run of this duty, kept to race next time.
      if (this.trace && this.trace.length > 1) {
        const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
        const best = saveBest(this.runKey(), { score: gained, grade, time: this.t, trace: [...this.trace, this.pos] });
        if (best.saved && best.was) this.report.lines.push(`GHOST BEATEN: new best run, ${gained.toLocaleString()} pts (was ${best.was.score.toLocaleString()}) • ${mmss(this.t)}`);
        else if (best.saved) this.report.lines.push("Ghost race: this run is now the ghost to beat next time");
        else if (best.was) this.report.lines.push(`Ghost race: best ${best.was.score.toLocaleString()} pts in ${mmss(best.was.time)} • this run ${gained.toLocaleString()} pts in ${mmss(this.t)}`);
      }
      this.report.lines.push(`Earned 🪙 ${this.earned} coins • +${gained.toLocaleString()} XP`);
    }
    this.ev.onSound?.("cheer");
    if (this.emu)
      this.speak(this.announce(
        `${last.mr}. ही गाडी इथेच थांबते. कृपया सर्व प्रवाशांनी उतरावे.`,
        `${last.mr}. यह गाड़ी यहीं तक है. कृपया सभी यात्री उतर जाएं.`,
        `${spoken(last)}. This train terminates here. Thank you for travelling with us.`,
      ));
    else if (!this.freight) {
      const id = this.identity;
      const pf = this.halts[this.halts.length - 1].platform;
      const { from, to } = this.ends;
      if (this.terminates)
        this.pa(
          `यात्रीगण कृपया ध्यान दें. गाड़ी संख्या ${digits(id.no, "hi")}, ${id.hi}, प्लेटफ़ॉर्म संख्या ${pf} पर आ चुकी है. यह गाड़ी यहीं समाप्त होती है. कृपया अपना सामान साथ ले जाएं. आपकी यात्रा मंगलमय हो.`,
          `May I have your attention please. Train number ${digits(id.no, "en")}, ${id.en}, has arrived on platform number ${pf}. This train terminates here. Please take all your belongings with you. We wish you a pleasant journey.`,
          `प्रवाशांनी कृपया लक्ष द्यावे. गाडी क्रमांक ${digits(id.no, "mr")}, ${id.mr}, फलाट क्रमांक ${pf} वर आली आहे. ही गाडी इथेच थांबते. आपला प्रवास सुखाचा होवो.`,
          `பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் ${digits(id.no, "ta")}, ${id.ta}, நடைமேடை எண் ${pf} க்கு வந்து சேர்ந்துள்ளது. இந்த வண்டி இங்கு முடிவடைகிறது. உங்கள் உடைமைகளை மறக்காமல் எடுத்துச் செல்லவும். உங்கள் பயணம் இனிதாக அமைய வாழ்த்துகிறோம்.`,
        );
      // A through train: it goes on beyond your stretch (the next crew takes over here).
      else
        this.pa(
          `यात्रीगण कृपया ध्यान दें. गाड़ी संख्या ${digits(id.no, "hi")}, ${from.hi} से ${to.hi} जाने वाली ${id.hi}, प्लेटफ़ॉर्म संख्या ${pf} पर आ चुकी है.`,
          `May I have your attention please. Train number ${digits(id.no, "en")}, ${id.en} from ${from.en} to ${to.en}, has arrived on platform number ${pf}.`,
          `प्रवाशांनी कृपया लक्ष द्यावे. गाडी क्रमांक ${digits(id.no, "mr")}, ${from.hi} ते ${to.hi} जाणारी ${id.mr}, फलाट क्रमांक ${pf} वर आली आहे.`,
          `பயணிகளின் கனிவான கவனத்திற்கு. வண்டி எண் ${digits(id.no, "ta")}, ${from.ta ?? from.en} முதல் ${to.ta ?? to.en} வரை செல்லும் ${id.ta}, நடைமேடை எண் ${pf} க்கு வந்து சேர்ந்துள்ளது.`,
        );
    }
  }

  private speak(lines: Speech[]) {
    // Settings can switch the spoken announcements off (the chime still plays).
    const voice = announcerPref.get() === 1 ? "male" : "female";
    if (this.announcing) this.ev.onSpeak?.(lines.map((l) => ({ ...l, voice })));
  }

  private say(text: string, sub: string, tone: Banner["tone"]) {
    // Free roam takes nothing away: the penalty figures are left out of the messages.
    if (this.freeRoam) {
      text = text.replace(/\s*[−-]\d+$/, "");
      sub = sub.replace(/[.\s]*[−]\d+\.?/g, "").trim();
    }
    this.banner = { text, sub, t: 3.4, tone };
    // A short buzz with a warning (wheel slip, Kavach, overspeed, a breakdown).
    if (tone === "bad" && !this.ghost) buzz(70);
  }
}

const DIGITS = {
  hi: ["शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ"],
  mr: ["शून्य", "एक", "दोन", "तीन", "चार", "पाच", "सहा", "सात", "आठ", "नऊ"],
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
  ta: ["பூஜ்ஜியம்", "ஒன்று", "இரண்டு", "மூன்று", "நான்கு", "ஐந்து", "ஆறு", "ஏழு", "எட்டு", "ஒன்பது"],
};

/** A train number read digit by digit, as the announcers do: "one two nine seven one". */
export function digits(no: string, lang: keyof typeof DIGITS) {
  return no
    .split("")
    .map((d) => DIGITS[lang][Number(d)] ?? d)
    .join(" ");
}

/** How a station is said in English (the boards abbreviate some). */
const spoken = (s: Station) => s.spoken ?? s.en;

/** 08:05:30 style. */
export function fmtClock(sec: number) {
  const s = ((Math.floor(sec) % 86400) + 86400) % 86400;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}
