import type { ComponentType } from "react";

import type { storedNumber } from "@/lib/stored";

import type { Ctx, View } from "./scene";

export type Action = "left" | "right" | "up" | "down" | "punch" | "kick" | "grab" | "special";

export type Sound =
  | "coin"
  | "jump"
  | "crouch"
  | "lane"
  | "stumble"
  | "crash"
  | "lifeline"
  | "nitro"
  | "smash"
  | "brake"
  | "clank"
  | "horn"
  | "bell"
  | "chime"
  | "whistle"
  | "level"
  | "hit"
  | "cheer"
  | "shot"
  | "reload"
  | "empty"
  | "hurt"
  | "go"
  /** Indicator relay click. */
  | "tick"
  /** The station's PA recording, quiet in the background (Station Chaiwala). */
  | "pa"
  | "passhorn"
  /** A point machine throwing a set of points: the motor's whirr, then the blades locking with a clunk. */
  | "pointmachine"
  /** A festival rocket bursting in the distance: the pop and the crackle. */
  | "firework"
  /** The cab radio: a crackle and a beep before a message from control, the guard or the station master. */
  | "radio"
  /** The driver lets go of the horn: a held horn fades out. */
  | "hornstop"
  /** Thunder after a lightning strike: a crack, then the long rumble. */
  | "thunder"
  /** WDM-3A (Alco) diesel horn. */
  | "alcohorn"
  /** Air brakes releasing as a train stops. */
  | "airbrake"
  /** Level-crossing warning bell. */
  | "lcbell"
  /** Locomotive two-tone air horn. */
  | "airhorn"
  /** EMD diesel three-chime horn. */
  | "airhorn3"
  /** Vande Bharat electronic horn. */
  | "vbhorn"
  /** EMU horn. */
  | "emuhorn"
  /** Start-up: pantograph rising, breaker closing, diesel cranking. */
  | "panto"
  | "vcb"
  | "crank"
  /** Brakes released: air rushing back into the brake pipe. */
  | "brakerelease"
  /** Tap changer stepping (older electrics). */
  | "tapchange"
  /** On-board announcement chime. */
  | "onboard";

/** One spoken line, e.g. a station announcement. lang is a BCP 47 tag like "hi-IN". */
export interface Speech {
  text: string;
  lang: string;
  /** The announcer: a woman's voice (the default) or a man's. */
  voice?: "female" | "male";
}

/** Locomotive sound state, read every frame: what kind of engine, how fast, how hard it is working. */
export interface LocoSound {
  kind: "electric" | "diesel" | "emu";
  /** Sound family: three-phase or tap-changer electric, Alco or EMD diesel, EMU, trainset. */
  variant: "3phase" | "tap" | "alco" | "emd" | "emu" | "trainset";
  kmh: number;
  /** Brake cylinders: 0 released, 1 full service, 1.7 emergency. */
  brake: number;
  /** 0 standing to 1 at about 140 km/h. */
  speed: number;
  /** Throttle, 0..1. */
  load: number;
  /** Breaker closed (electric) or engine running (diesel). */
  powered: boolean;
  /** The compressor is filling the main reservoir. */
  compressor: boolean;
  /** Heard from the cab (muffled, close) rather than from outside. */
  inside?: boolean;
  inTunnel?: boolean;
  onBridge?: boolean;
  /** Axle positions behind the front of the train, metres: each wheelset clacks over a joint or points in turn. */
  axles?: number[];
  /** The last few rail joints and points the front of the train ran over (see TrackHit.seq). */
  hits?: TrackHit[];
  /** The nearest other train: metres to the nearest part of it (0 alongside), and how fast it closes (m/s). */
  passing?: { dist: number; closing: number } | null;
  /** 0 out on the line to 1 alongside the platform of the next or current halt. */
  platform?: number;
  /**
   * Where the camera hears the train from (outside views): metres to the engine and to the nearest part of the
   * train, the engine's side on screen (-1 left, 1 right), and how fast the engine is closing on the camera (m/s).
   */
  listen?: { dist: number; trainDist: number; pan: number; closing: number } | null;
}

/** The front of the train running over a rail joint or a set of points. */
export interface TrackHit {
  /** Counts up; the sound plays each hit once. */
  seq: number;
  kind: "joint" | "points";
  /** Through the turnout's curve (into or out of a loop): louder, with flange squeal. */
  diverge: boolean;
  /** Train speed at the time, m/s. */
  v: number;
}

export interface ArcadeEvents {
  onSound?: (sound: Sound) => void;
  onCrash?: (reason: string) => void;
  /** Announcements, read out with the device's speech voices. */
  onSpeak?: (lines: Speech[]) => void;
  /**
   * A natural break the player chose to move on from (a duty or a day is over): on games platforms the shell
   * may show an ad here, with the game paused.
   */
  onBreak?: () => void;
}

/** One thing to buy in a game's in-run shop. */
export interface MenuItem {
  id: string;
  title: string;
  desc: string;
  price: number;
  /** "buy": can buy now; "poor": not enough money; "owned": done (or at its top level). */
  state: "buy" | "poor" | "owned";
  /** Small text such as "Level 1/3". */
  level?: string;
}

/** A shop or choice screen the game opens itself (between days, say). The game is frozen while it is open. */
export interface GameMenu {
  title: string;
  subtitle?: string;
  items: MenuItem[];
  buy(id: string): void;
  close(): void;
  closeLabel: string;
}

/** What the shared game shell needs from every game engine. */
export interface ArcadeGame {
  readonly status: "running" | "crashed";
  readonly score: number;
  readonly coins: number;
  readonly distance: number;
  /** Writable so a rewarded ad can grant one more. */
  lifelines: number;
  /** Seconds left in a police chase; 0 when nobody is chasing. */
  readonly chaseT: number;
  update(dt: number): void;
  input(action: Action): void;
  /** Spend a lifeline after a crash. Returns false when there is none to spend. */
  revive(): boolean;
  /** Analog movement for stick games, each axis -1..1. */
  steer?(x: number, y: number): void;
  /** Zoom the camera by a factor (above 1 = closer). */
  zoomBy?(factor: number): void;
  /** Turn the camera (360° look), in radians. */
  look?(yaw: number, pitch: number): void;
  /** Locomotive sound (Indian Rail Simulator), polled every frame. */
  readonly locoSound?: LocoSound;
  /** Photo mode: the shell hides every control and panel over the 3D view, leaving one small way out. */
  readonly photo?: boolean;
  /** Leaves photo mode (the shell's exit button, and pausing). */
  endPhoto?(): void;
  /** Train rumble loudness, 0..1, polled every frame. */
  readonly rumble?: number;
  /** Rain loudness, 0..1, polled every frame. */
  readonly rainLevel?: number;
  /** Car engine for racing games, polled every frame: throttle load and rpm, each 0..1. */
  readonly engine?: { load: number; rpm: number };
  /** An open shop or choice screen; the shell shows it and frees the mouse. */
  readonly menu?: GameMenu | null;
  /** A button or key held down (true) or let go (false), for actions that repeat while held (auto-fire, aim). */
  hold?(action: Action, down: boolean): void;
  /** A dashboard switch (see GameDef.dash) was pressed. */
  dash?(id: string): void;
  /** Whether a dashboard switch is on, for its button. */
  dashOn?(id: string): boolean;
  /** A word for a switch's button that shows its level ("DYN BRK 2"), or null for its own label. */
  dashLabel?(id: string): string | null;
}

/** Engine coordinates to screen pixels, for drawing 2D labels over a 3D scene. */
export type Project = (x: number, y: number, z: number) => { x: number; y: number; visible: boolean };

/** A WebGL scene that draws a game in real 3D. Loaded on demand so other games don't download it. */
export interface Scene3D<G extends ArcadeGame = ArcadeGame> {
  resize(w: number, h: number, pixelRatio: number): void;
  render(game: G, clock: number, dt: number): void;
  project: Project;
  dispose(): void;
  /** False while it is still getting ready (3D models loading): the shell shows a loading screen meanwhile. */
  ready?(): boolean;
}

export interface SetupChoice {
  id: string;
  label: string;
  /** One short line under the choices when it is picked. */
  note?: string;
}

/** One row of choices on a game's title screen; `pref` keeps the picked index. */
export interface SetupGroup {
  key: string;
  label: string;
  choices: SetupChoice[];
  pref: ReturnType<typeof storedNumber>;
}

export interface Meter {
  label: string;
  /** 0..1 */
  value: number;
  segments: number;
  active: boolean;
}

/**
 * Everything the shell needs to run one game: how to create and draw it, and the texts around it.
 * Methods (not arrow properties) so a GameDef<RunnerGame> is assignable to GameDef<ArcadeGame>.
 */
/** A picture on an on-screen button (drawn by the shell). */
export type ButtonIcon = "horn" | "camera";

/** One notch of an on-screen controller lever (GameDef.lever). */
export interface LeverStop {
  value: number;
  label: string;
  tone: "power" | "neutral" | "brake" | "emergency";
}

/** A driver's controller lever on screen, for touch and mouse: notches from the top (full power) down. */
export interface LeverDef<G extends ArcadeGame = ArcadeGame> {
  label: string;
  stops: LeverStop[];
  /** A separate emergency button: `value` when pushed, `release` when pushed again. */
  emergency?: { value: number; release: number; label: string };
  get(g: G): number;
  set(g: G, value: number): void;
}

/** A slider on screen for a camera that can travel (GameDef.camSlide): shown only while get() is not null. */
export interface CamSlideDef<G extends ArcadeGame = ArcadeGame> {
  /** The words at each end, e.g. engine and last coach. */
  from: string;
  to: string;
  /** 0..1, or null to hide the slider. */
  get(g: G): number | null;
  set(g: G, value: number): void;
}

/** A time-of-day picker beside the pause button (GameDef.timeOfDay): each choice moves the game clock to its hour. */
export interface TimeOfDayDef<G extends ArcadeGame = ArcadeGame> {
  options: { label: string; hour: number }[];
  /** The hour on the game clock now, 0..24. */
  get(g: G): number;
  set(g: G, hour: number, label: string): void;
}

export interface GameDef<G extends ArcadeGame = ArcadeGame> {
  id: string;
  title: string;
  titleAccent: string;
  eyebrow: string;
  tagline: string;
  /** Short line on the hub card. */
  blurb: string;
  /** Main colour of the game's branding. */
  color: string;
  canvasLabel: string;
  chaseText: string;
  crashTitle: string;
  overTitle: string;
  crashText: Record<string, string>;
  notes: string[];
  keys: [keys: string[], text: string][];
  gestures: [gesture: string, text: string][];
  best: ReturnType<typeof storedNumber>;
  /** setup: the player's choices on the title screen (see `setup`), by group key. */
  create(events: ArcadeEvents, ghost: boolean, setup?: Record<string, string>): G;
  /** Choices on the title screen, such as mode and car. Each is remembered on the device. */
  setup?: SetupGroup[];
  makeView(w: number, h: number): View;
  render(ctx: Ctx, view: View, game: G, clock: number): void;
  meter?(game: G): Meter | null;
  /** "swipe" (default): lane games. "stick": free movement with keys or a drag joystick (Slam Night). "tap": the game handles taps itself (see `tap`). */
  control?: "swipe" | "stick" | "tap";
  /** Tap games: a tap or click at (x, y) in CSS pixels of the game view. */
  tap?(game: G, x: number, y: number, view: View): void;
  /** Extra keyboard keys while playing (KeyboardEvent.code). Return true when the key was used. */
  onKey?(game: G, code: string): boolean;
  /** Labels for the two numbers on the game-over screen (defaults: Distance, Coins). */
  resultLabels?: [string, string];
  /** Results that depend on the run (for games with several modes). Overrides resultLabels and resultUnit. */
  resultText?(game: G): { labels: [string, string]; unit: string };
  /** Unit after the first result number (default " m"). */
  resultUnit?: string;
  /** "minimal": the game draws its own HUD; the shell shows only the pause button. */
  hud?: "full" | "minimal";
  /** Real 3D renderer. When it loads, `render` is only used as a fallback and `overlay3d` draws the HUD on top. */
  scene3d?(canvas: HTMLCanvasElement): Promise<Scene3D<G>>;
  overlay3d?(ctx: Ctx, view: View, game: G, clock: number, project: Project): void;
  /** 360° camera: mouse drag, the right side of a touch screen, or Q / E turn the view. */
  look3d?: boolean;
  /** Camera zoom: mouse wheel, pinch, or the + / - keys call game.zoomBy. */
  zoomable?: boolean;
  /** "drive": on-screen steering arrows bottom left, pedals bottom right (driving sims). Default: a 2x2 pad. */
  pad?: "drive";
  /** First-person mouse aim: clicking the game locks the pointer, mouse moves call game.look, left button holds "punch", right button holds "special". */
  pointerLock?: boolean;
  /**
   * A reward a rewarded ad would give now (the shell shows a button for it while playing, where the platform has
   * rewarded ads): its id for the ad network, the button's words, and what it grants once the ad is watched.
   */
  rewardOffer?(game: G): { id: string; label: string; grant: () => void } | null;
  /** false: no lifelines; the run ends at the first onCrash (races, matches). Default true. */
  revives?: boolean;
  /** Per run: false ends the run at this crash even when lifelines are left (a two-player match is over). */
  revivable?(game: G): boolean;
  /** First line of the touch-screen hint shown when play starts. */
  hint?: string;
  /** On-screen action buttons (touch screens) and their keyboard keys (KeyboardEvent.code). */
  /** touch: false makes a keyboard-only binding with no on-screen button. */
  buttons?: { action: Action; label: string; keys: string[]; touch?: boolean; icon?: ButtonIcon }[];
  /** Dashboard switches (indicators, lights...): a row of small toggle buttons while playing, plus their keys. */
  dash?: DashSwitch[];
  /** A controller lever beside the play view (touch and mouse); its buttons can then be keyboard-only. */
  lever?: LeverDef<G>;
  /** A slider that moves a camera along the player's vehicle (Indian Rail Simulator: the free camera, engine to last coach). */
  camSlide?: CamSlideDef<G>;
  /** A time-of-day button under the pause button (Indian Rail Simulator). */
  timeOfDay?: TimeOfDayDef<G>;
  /** Where the dashboard switches sit: bottom left (default) or top centre (Indian Rail Simulator, whose HUD owns the corners). */
  dashAt?: "bottom" | "top";
  /** Title-screen panel drawn in place of the setup chips (a garage, mission cards...). */
  titleUi?: ComponentType;
  /** Coins kept between runs, shown on the main menu's top bar, with a tooltip. */
  wallet?: { value: ReturnType<typeof storedNumber>; title: string };
  /** Main menu: the name and one-line hint of the panel with the title-screen choices (default "Game options"). */
  optionsLabel?: string;
  optionsHint?: string;
  /** Main menu: a React hook giving the Quick play line (the picks made in a title-screen panel such as a garage). */
  useSummary?: () => string;
  /** A whole title screen of the game's own (a main menu), drawn instead of the arcade menu. */
  homeUi?: ComponentType<HomeUiProps>;
  /** Called once when a run ends; the returned line is shown on the results screen (coins earned...). */
  onFinish?(game: G): string | null;
}

/** The hub card of a game: its texts, colour and best score (each game's meta.ts). */
export type GameMeta = Pick<GameDef, "id" | "title" | "titleAccent" | "eyebrow" | "tagline" | "blurb" | "color" | "best">;

/** What the shell gives a game's own title screen. */
export interface HomeUiProps {
  /** Starts a run with the choices saved on the device. */
  start: () => void;
  /** An ad is showing: Play is disabled. */
  busy: boolean;
  muted: boolean;
  toggleMute: () => void;
  /** Show the link back to the arcade hub (not inside games platforms). */
  showBack: boolean;
  /** The Install button in the menu's top bar: on the website (not inside a games portal), until installed. */
  showInstall: boolean;
  /** Offer the sound switch (YouTube has its own). */
  showMute: boolean;
  canInstall: boolean;
  install: () => void;
  best: number;
  keys: GameDef["keys"];
  gestures: GameDef["gestures"];
}

export interface DashSwitch {
  id: string;
  label: string;
  /** Tooltip and accessible name. */
  title: string;
  keys: string[];
  /** Blinks while on (indicators, hazard). */
  blink?: boolean;
  /** The label while on, when it differs (ENGINE START / ENGINE STOP). */
  labelOn?: string;
  /**
   * Where the switch sits: "left" over the HUD's console (bottom left), "right" in a grid of icons beside the
   * controller lever, "lever" on the lever itself (the reverser key). Without groups, all switches sit in one row
   * (dashAt).
   */
  group?: "left" | "right" | "lever";
  /** The picture on the switch (grouped switches). */
  icon?: DashIcon;
}

/** Pictures for the cab switches. */
export type DashIcon = "power" | "regen" | "brake" | "sand" | "light" | "hazard" | "wiper" | "camera" | "map" | "reverse";
