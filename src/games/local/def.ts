import type { GameDef } from "../shared/types";

import { LocalGame } from "./engine";
import { drawLocalHud } from "./hud";
import { renderLocal } from "./render2d";
import { localMeta } from "./meta";
import { RailMenu } from "./menu";

export const localDef: GameDef<LocalGame> = {
  ...localMeta,
  canvasLabel: "Game view: driving an Indian train from the cab, in 3D",
  chaseText: "",
  crashTitle: "INCIDENT",
  overTitle: "OFF DUTY",
  // The duty-complete board: watch an ad, the duty's coins twice over.
  rewardOffer: (g) => (g.coinOffer ? { id: "double-coins", label: `Watch an ad: double your coins (+🪙 ${g.coinOffer})`, grant: () => g.doubleCoins() } : null),
  crashText: {
    spad: "You passed a red signal. The train is stopped and there will be an inquiry.",
    buffer: "You hit the buffer stops at the terminus. Brake earlier on the approach.",
    collision: "You ran into the train ahead after passing a red signal. With Kavach off, only you can stop the train: obey every signal.",
    crossing: "You passed the home signal at danger and hit a light engine crossing over in front of you. With Kavach off, only you can stop the train: obey every signal.",
    obstruction: "You ran into an obstruction on the line. When a trackman shows a red flag, slow down and stop short of it.",
  },
  notes: [
    "Heavy trains are slow to start and slow to stop: brake early. On the ghat, gravity pulls you back up the climb and pushes you down it.",
    "Perfect stop within 2 m of the marker +300, on time +200. Red signal or buffer stops = incident.",
    "♥ A lifeline clears an incident and puts you back on the line.",
  ],
  keys: [
    [["↑", "W"], "power notch up / release brake"],
    [["↓", "S"], "brake notch (press more for emergency)"],
    [["←", "→", "C"], "camera: cab, chase, side, drone, front, trackside, window seat, last coach"],
    [["+", "-", "Wheel"], "zoom in / out"],
    [["Enter", "Space"], "depart after the guard's signal"],
    [["H"], "horn"],
    [["U"], "pantograph up / down (diesel: engine start)"],
    [["N"], "sand the rails (wheel slip)"],
    [["G"], "dynamic brake: off, 1, 2, 3 (fades below 10 km/h)"],
    [["J"], "loco brake (SA9): off, half, full (holds the train at a stand)"],
    [["M"], "route map on/off"],
    [["K"], "photo mode: hide the controls, free camera (K, Esc or ✕ to come back)"],
    [["X"], "reverser: forward / reverse (stopped, power off; 15 km/h back)"],
    [["Q", "E", "Mouse drag"], "look around 360°"],
    [["P", "Esc"], "pause"],
    [["Settings"], "Keyboard: change any of these letter keys"],
    [["Gamepad"], "A depart, B horn, RT/LT power/brake, LB/RB camera, Y view, X reverser, d-pad left/right dynamic/loco brake, right stick look, Start pause"],
  ],
  gestures: [
    ["POWER ▲", "notch up"],
    ["BRAKE ▼", "brake"],
    ["Swipe ← →", "change view"],
    ["Drag the controller", "power / brake notch"],
    ["VIEW → Free camera", "drag to look, pinch to zoom"],
    ["Pinch / wheel", "zoom (free camera)"],
  ],
  hud: "minimal",
  look3d: true,
  zoomable: true,
  // Cab switches. In Realistic mode (Settings) a duty starts with them off.
  dash: [
    // One ENGINE START over the speedometer (pantograph and VCB, or the diesel, behind the scenes); sand, the
    // lights and the wipers beside the controller.
    { id: "engine", label: "ENGINE START", labelOn: "ENGINE STOP", title: "Start or stop the loco (pantograph and VCB, or the diesel)", keys: ["KeyU"], group: "left", icon: "power" },
    { id: "dynbrake", label: "DYN BRAKE", title: "Dynamic (regenerative) brake: off, 1, 2, 3", keys: ["KeyG"], group: "left", icon: "regen" },
    { id: "lbrake", label: "LOCO BRAKE", title: "Loco brake (SA9): off, half, full", keys: ["KeyJ"], group: "left", icon: "brake" },
    { id: "sand", label: "SAND", title: "Sand the rails", keys: ["KeyN"], group: "right", icon: "sand" },
    { id: "head", label: "HEAD", title: "Headlight on/off", keys: ["KeyL"], group: "right", icon: "light" },
    { id: "flasher", label: "FLASHER", title: "Hazard flasher on/off", keys: ["KeyF"], blink: true, group: "right", icon: "hazard" },
    { id: "wiper", label: "WIPER", title: "Windscreen wipers on/off", keys: ["KeyR"], group: "right", icon: "wiper" },
    { id: "photo", label: "PHOTO", title: "Photo mode: hide the controls (K, Esc or ✕ to come back)", keys: ["KeyK"], group: "right", icon: "camera" },
    { id: "map", label: "MAP", title: "The route map on/off", keys: ["KeyM"], group: "right", icon: "map" },
    { id: "reverse", label: "REVERSER", title: "Reverser: forward or reverse (at a stand, power off)", keys: ["KeyX"], group: "lever", icon: "reverse" },
  ],
  // The master controller: traction notches above the neutral gate, brake steps and emergency below it.
  lever: {
    label: "CONTROLLER",
    stops: [
      { value: 4, label: "P4", tone: "power" },
      { value: 3, label: "P3", tone: "power" },
      { value: 2, label: "P2", tone: "power" },
      { value: 1, label: "P1", tone: "power" },
      { value: 0, label: "N", tone: "neutral" },
      { value: -1, label: "B1", tone: "brake" },
      { value: -2, label: "B2", tone: "brake" },
      { value: -3, label: "B3", tone: "brake" },
      { value: -4, label: "B4", tone: "brake" },
    ],
    // The emergency brake is its own red button in the cab, not a notch you pass through.
    emergency: { value: -5, release: -4, label: "EMERGENCY" },
    get: (g) => g.notch,
    set: (g, v) => g.notchTo(v),
  },
  timeOfDay: {
    options: [
      { label: "Daybreak", hour: 6 },
      { label: "Morning", hour: 9 },
      { label: "Afternoon", hour: 13 },
      { label: "Evening", hour: 17.5 },
      { label: "Night", hour: 20.5 },
      { label: "Late night", hour: 1 },
    ],
    get: (g) => ((g.skyClock / 3600) % 24 + 24) % 24,
    set: (g, hour, label) => g.setHour(hour, label),
  },
  camSlide: {
    from: "Engine",
    to: "Last coach",
    get: (g) => (g.view === "free" || g.view === "inside" ? g.camAlong : null),
    set: (g, v) => g.slideCam(v),
  },
  buttons: [
    // Arrow keys and W / S also step the controller (the lever on screen does it by touch and mouse).
    { action: "up", label: "POWER ▲", keys: [], touch: false },
    { action: "kick", label: "HORN", keys: ["KeyH"], icon: "horn" },
    { action: "down", label: "BRAKE ▼", keys: [], touch: false },
    { action: "grab", label: "VIEW", keys: ["KeyC", "KeyV"], icon: "camera" },
    // Space / Enter: start the duty, depart after the bell, next duty. Keyboard only.
    { action: "punch", label: "GO", keys: ["Space", "Enter", "NumpadEnter"], touch: false },
  ],
  // Its own main menu: player, coins, Quick play, Play, Garage, Routes, Popular routes, Settings.
  homeUi: RailMenu,
  resultLabels: ["Duties", "Passengers"],
  resultUnit: "",
  create: (events, ghost) => new LocalGame(events, ghost),
  makeView: (w, h) => ({ w, h, cx: w / 2, focal: 0, horizon: 0, camH: 0, back: 1, near: 0, camX: 0, curve: 0, backdrop: null }),
  render: renderLocal,
  scene3d: (canvas) => import("./scene3d").then((m) => m.createLocalScene(canvas)),
  overlay3d: drawLocalHud,
};
