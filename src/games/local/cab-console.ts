import * as THREE from "three";

import { mat, mesh } from "../shared/rig3d";

/**
 * The driving desk of an Indian electric (laid out after the WAP-7's), in 3D: an instrument console angled up to
 * the driver with the analog speedometer, two driver display units (traction; train and signals) and the pressure
 * gauges; on the desk top the push buttons with their lamps and the emergency stop; the traction/braking
 * controller under the left hand, the reverser key, and the A9 train brake and SA9 loco brake handles by the right
 * hand. The screens are live canvases, repainted a few times a second while the cab is in view, at twice the
 * pixel size so the text stays sharp.
 */

export interface DeskState {
  kmh: number;
  limit: number;
  notch: number;
  teKn: number;
  bp: number;
  bc: number;
  mr: number;
  kv: number;
  panto: boolean;
  vcb: boolean;
  sand: boolean;
  slip: boolean;
  head: boolean;
  /** The hazard flasher is on (its lamp blinks). */
  flash: boolean;
  /** The horn is being sounded. */
  horn: boolean;
  sigAspect: "G" | "Y" | "YY" | "R" | null;
  sigName: string;
  sigDist: number;
  clock: string;
  cls: string;
  number: string;
  diesel: boolean;
  kavachOn: boolean;
  kavachState: "normal" | "warn" | "brake";
  permitted: number;
  target: string;
  nextHalt: string;
  haltDist: number;
  message: string;
}

const FONT = "ui-monospace, Consolas, monospace";
const SANS = "system-ui, Arial, sans-serif";

/** A live canvas texture, drawn in w x h at twice the pixel size. */
class Live {
  readonly canvas = document.createElement("canvas");
  readonly tex: THREE.CanvasTexture;
  readonly c: CanvasRenderingContext2D;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.canvas.width = w * 2;
    this.canvas.height = h * 2;
    this.c = this.canvas.getContext("2d")!;
    this.c.scale(2, 2);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 16;
  }
  done() {
    this.tex.needsUpdate = true;
  }
}

let screens: { speedo: Live; ddu1: Live; ddu2: Live; gauges: Live } | null = null;

function liveScreens() {
  if (!screens) screens = { speedo: new Live(256, 256), ddu1: new Live(400, 300), ddu2: new Live(400, 300), gauges: new Live(256, 256) };
  return screens;
}

/** A small label plate, sharp. */
const plates = new Map<string, THREE.CanvasTexture>();
function plate(text: string) {
  let t = plates.get(text);
  if (!t) {
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 64;
    const c = cv.getContext("2d")!;
    c.fillStyle = "#e9e6dc";
    c.fillRect(0, 0, 256, 64);
    c.fillStyle = "#111";
    c.font = `900 ${text.length > 7 ? 30 : 36}px ${SANS}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 128, 34);
    t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 16;
    plates.set(text, t);
  }
  return t;
}

export interface DeskHandles {
  /** Traction/braking controller lever (forward for power). */
  power: THREE.Object3D;
  /** A9 automatic (train) brake handle. */
  brake: THREE.Object3D;
  /** SA9 independent (loco) brake handle. */
  loco?: THREE.Object3D;
  /** Push-button lamps by name. */
  lamps: Record<string, THREE.MeshStandardMaterial>;
  /** The emergency stop mushroom (pressed in at EB). */
  emerg: THREE.Object3D;
}

/**
 * Builds the desk into a cab. y0: the windscreen sill height; z0: the sill's distance ahead of the cab origin
 * (towards -z is forward); the driver sits at x = -0.7.
 */
export function buildDesk(cab: THREE.Group, width: number, y0: number, z0: number): DeskHandles {
  const S = liveScreens();
  const body = mat("#2a3136", 0.7, 0.25);
  const face = mat("#1a1f23", 0.6, 0.3);
  const top = mat("#3a444b", 0.8, 0.15);
  const steel = mat("#9aa0a6", 0.3, 0.8);
  const black = mat("#111", 0.45, 0.2);

  // Desk top: from under the windscreen back towards the driver, gently sloping.
  const deskZ0 = z0 + 0.25;
  const deskZ1 = z0 + 1.25;
  const deskY = y0 - 0.1;
  const deskTop = mesh(new THREE.BoxGeometry(width - 0.1, 0.06, deskZ1 - deskZ0), top, cab, 0, deskY, (deskZ0 + deskZ1) / 2);
  deskTop.rotation.x = 0.12;
  // Front of the desk down to the floor, by the driver's knees.
  mesh(new THREE.BoxGeometry(width - 0.1, 0.9, 0.08), body, cab, 0, deskY - 0.48, deskZ1 + 0.02);

  // Instrument console in front of the driver, leaning back to face him.
  const con = new THREE.Group();
  // Back from the windscreen sill and standing up to the driver, the way the WAP-7 console faces its seat.
  con.position.set(-0.55, deskY + 0.04, deskZ0 + 0.62);
  con.rotation.x = -0.5;
  cab.add(con);
  const CW = 1.3;
  const CH = 0.36;
  mesh(new THREE.BoxGeometry(CW + 0.06, CH + 0.06, 0.12), body, con, 0, CH / 2, -0.06);
  mesh(new THREE.BoxGeometry(CW, CH, 0.01), face, con, 0, CH / 2, 0.005);
  // Hood over the screens against glare.
  const hood = mesh(new THREE.BoxGeometry(CW + 0.06, 0.02, 0.14), body, con, 0, CH + 0.03, 0.06);
  hood.castShadow = false;
  const panel = (tex: THREE.Texture, w: number, h: number, x: number, round = false) => {
    const geo = round ? new THREE.CircleGeometry(w / 2, 40) : new THREE.PlaneGeometry(w, h);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    m.position.set(x, CH / 2, 0.016);
    con.add(m);
    // A bezel round each instrument, set back behind the glass so the two never fight for the same depth.
    const bz = round ? new THREE.TorusGeometry(w / 2 + 0.006, 0.008, 8, 40) : new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.006);
    const b = new THREE.Mesh(bz, black);
    b.position.set(x, CH / 2, round ? 0.014 : 0.006);
    con.add(b);
  };
  panel(S.speedo.tex, 0.26, 0.26, -0.5, true);
  panel(S.ddu1.tex, 0.36, 0.27, -0.14);
  panel(S.ddu2.tex, 0.36, 0.27, 0.25);
  panel(S.gauges.tex, 0.24, 0.24, 0.53);

  // Push buttons along the desk, each with its lamp and label plate.
  const lamps: Record<string, THREE.MeshStandardMaterial> = {};
  const buttons: [string, string, number][] = [
    ["panto", "PANTO", 0x2bd46a],
    ["vcb", "VCB", 0x2bd46a],
    ["head", "HEAD LT", 0xfff2c0],
    ["flash", "FLASHER", 0xffb020],
    ["sand", "SANDER", 0xffd447],
    ["horn", "HORN", 0x4cc9f0],
    ["vcd", "VCD", 0xff9f1c],
  ];
  buttons.forEach(([id, label, color], i) => {
    const x = -1.0 + i * 0.105;
    const z = deskZ0 + 0.83;
    const y = deskY + 0.04 - (z - (deskZ0 + deskZ1) / 2) * Math.tan(0.12);
    mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.025, 16), black, cab, x, y, z);
    const lm = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.35), emissive: new THREE.Color(color), emissiveIntensity: 0, roughness: 0.3 });
    mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 16), lm, cab, x, y + 0.02, z);
    lamps[id] = lm;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.028), new THREE.MeshBasicMaterial({ map: plate(label), toneMapped: false }));
    p.rotation.x = -Math.PI / 2 + 0.12;
    p.position.set(x, y + 0.004, z + 0.065);
    cab.add(p);
  });
  // Emergency stop: a red mushroom on a yellow collar.
  const ez = deskZ0 + 0.83;
  const ey = deskY + 0.04;
  mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 20), mat("#f2c200", 0.5), cab, 0.22, ey, ez);
  const emerg = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 10), black, emerg, 0, 0.025, 0);
  mesh(new THREE.SphereGeometry(0.045, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat("#d62828", 0.35), emerg, 0, 0.05, 0);
  emerg.position.set(0.22, ey, ez);
  emerg.userData.y0 = ey;
  cab.add(emerg);
  const ep = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.028), new THREE.MeshBasicMaterial({ map: plate("EMERG"), toneMapped: false }));
  ep.rotation.x = -Math.PI / 2 + 0.12;
  ep.position.set(0.22, ey + 0.004, ez + 0.075);
  cab.add(ep);

  // Traction/braking controller under the left hand: a quadrant with a lever that goes forward for power.
  const ctlX = -1.15;
  const ctlZ = deskZ1 - 0.25;
  mesh(new THREE.BoxGeometry(0.16, 0.06, 0.3), body, cab, ctlX, deskY + 0.05, ctlZ);
  mesh(new THREE.BoxGeometry(0.03, 0.005, 0.26), black, cab, ctlX, deskY + 0.083, ctlZ);
  const power = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 10), steel, power, 0, 0.1, 0);
  mesh(new THREE.SphereGeometry(0.038, 14, 10), black, power, 0, 0.21, 0);
  power.position.set(ctlX, deskY + 0.08, ctlZ);
  cab.add(power);
  // Reverser key beside it, set to forward.
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 14), body, cab, ctlX - 0.12, deskY + 0.07, ctlZ + 0.1);
  const rev = mesh(new THREE.BoxGeometry(0.012, 0.06, 0.03), mat("#c9a227", 0.35, 0.6), cab, ctlX - 0.12, deskY + 0.11, ctlZ + 0.1);
  rev.rotation.y = 0.5;

  // A9 automatic brake (train brake) and SA9 independent (loco) brake, right of the driver.
  const a9X = -0.2;
  const a9Z = deskZ1 - 0.18;
  mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.08, 18), body, cab, a9X, deskY + 0.06, a9Z);
  const brake = new THREE.Group();
  const arm = mesh(new THREE.BoxGeometry(0.03, 0.025, 0.22), steel, brake, 0, 0.03, -0.11);
  arm.castShadow = false;
  mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 10), mat("#c1272d", 0.45), brake, 0, 0.06, -0.21);
  brake.position.set(a9X, deskY + 0.1, a9Z);
  cab.add(brake);
  mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.07, 16), body, cab, a9X + 0.2, deskY + 0.06, a9Z + 0.05);
  const sa9 = mesh(new THREE.BoxGeometry(0.025, 0.022, 0.16), steel, cab, a9X + 0.2, deskY + 0.11, a9Z - 0.03);
  sa9.rotation.y = 0.4;
  for (const [x, label] of [
    [a9X, "A9"],
    [a9X + 0.2, "SA9"],
  ] as const) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.022), new THREE.MeshBasicMaterial({ map: plate(label), toneMapped: false }));
    p.rotation.x = -Math.PI / 2 + 0.12;
    p.position.set(x, deskY + 0.045, a9Z + 0.12);
    cab.add(p);
  }
  return { power, brake, lamps, emerg, loco: sa9 };
}

// ---- drawing the instruments ---------------------------------------------------------------------

function speedo(L: Live, s: DeskState) {
  const c = L.c;
  const R = 120;
  const cx = 128;
  const cy = 128;
  c.fillStyle = "#f4f1e8";
  c.fillRect(0, 0, 256, 256);
  const ang = (v: number) => Math.PI * 0.75 + (Math.max(0, Math.min(160, v)) / 160) * Math.PI * 1.5;
  // Red over the limit.
  c.strokeStyle = "#d62828";
  c.lineWidth = 10;
  c.beginPath();
  c.arc(cx, cy, R - 12, ang(s.limit), ang(160));
  c.stroke();
  for (let v = 0; v <= 160; v += 5) {
    const a = ang(v);
    const major = v % 20 === 0;
    c.strokeStyle = "#111";
    c.lineWidth = major ? 3 : 1.5;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * (R - (major ? 26 : 18)), cy + Math.sin(a) * (R - (major ? 26 : 18)));
    c.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8));
    c.stroke();
    if (major) {
      c.fillStyle = "#111";
      c.font = `800 16px ${SANS}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(String(v), cx + Math.cos(a) * (R - 44), cy + Math.sin(a) * (R - 44));
    }
  }
  // Kavach: the permitted speed as an orange marker on the rim.
  if (s.kavachOn) {
    const a = ang(s.permitted);
    c.fillStyle = s.kavachState === "brake" ? "#ff2d2d" : "#ff9f1c";
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * (R - 2), cy + Math.sin(a) * (R - 2));
    c.lineTo(cx + Math.cos(a - 0.06) * (R - 20), cy + Math.sin(a - 0.06) * (R - 20));
    c.lineTo(cx + Math.cos(a + 0.06) * (R - 20), cy + Math.sin(a + 0.06) * (R - 20));
    c.fill();
  }
  c.fillStyle = "#111";
  c.font = `900 13px ${SANS}`;
  c.textAlign = "center";
  c.fillText("km/h", cx, cy + 34);
  c.fillStyle = "#151515";
  c.fillRect(cx - 34, cy + 48, 68, 28);
  c.fillStyle = "#ffd447";
  c.font = `800 22px ${FONT}`;
  c.fillText(String(Math.round(s.kmh)).padStart(3, "0"), cx, cy + 63);
  const a = ang(s.kmh);
  c.strokeStyle = "#d62828";
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(cx - Math.cos(a) * 14, cy - Math.sin(a) * 14);
  c.lineTo(cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22));
  c.stroke();
  c.fillStyle = "#222";
  c.beginPath();
  c.arc(cx, cy, 10, 0, Math.PI * 2);
  c.fill();
  L.done();
}

function frame(c: CanvasRenderingContext2D, w: number, h: number, title: string, right: string) {
  c.fillStyle = "#041a26";
  c.fillRect(0, 0, w, h);
  c.fillStyle = "#0b3347";
  c.fillRect(0, 0, w, 30);
  c.fillStyle = "#cfe9f5";
  c.font = `800 15px ${FONT}`;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillText(title, 10, 16);
  c.textAlign = "right";
  c.fillText(right, w - 10, 16);
  c.textAlign = "left";
}

function ddu1(L: Live, s: DeskState) {
  const c = L.c;
  const { w, h } = L;
  frame(c, w, h, `${s.cls} ${s.number}`, s.clock);
  const notch = s.notch > 0 ? `P${s.notch}` : s.notch === 0 ? "N" : s.notch <= -5 ? "EB" : `B${-s.notch}`;
  // Speed, big; the limit beside it.
  c.fillStyle = s.kmh > s.limit + 3 ? "#ff5a5a" : "#e9f5ff";
  c.font = `800 64px ${FONT}`;
  c.textBaseline = "alphabetic";
  c.fillText(String(Math.round(s.kmh)), 14, 104);
  c.fillStyle = "#9fb7c6";
  c.font = `700 15px ${FONT}`;
  c.fillText("km/h", 16, 124);
  c.fillStyle = "#ffd447";
  c.font = `800 20px ${FONT}`;
  c.fillText(`LIMIT ${s.limit}`, 16, 152);
  // Notch.
  c.fillStyle = s.notch < 0 ? "#ff9f1c" : s.notch > 0 ? "#2ec4b6" : "#e9f5ff";
  c.font = `900 42px ${FONT}`;
  c.textAlign = "right";
  c.fillText(notch, w - 120, 96);
  c.textAlign = "left";
  // Tractive (green) or braking (red) effort as a bar.
  const bx = w - 96;
  c.fillStyle = "#0b3347";
  c.fillRect(bx, 44, 30, 140);
  const frac = Math.min(1, s.teKn / 450);
  c.fillStyle = "#2bd46a";
  c.fillRect(bx, 44 + 140 * (1 - frac), 30, 140 * frac);
  const bfrac = Math.min(1, s.bc / 3.7);
  c.fillStyle = "#0b3347";
  c.fillRect(bx + 40, 44, 30, 140);
  c.fillStyle = "#ff5a5a";
  c.fillRect(bx + 40, 44 + 140 * (1 - bfrac), 30, 140 * bfrac);
  c.fillStyle = "#9fb7c6";
  c.font = `700 12px ${FONT}`;
  c.fillText("TE", bx + 6, 200);
  c.fillText("BC", bx + 46, 200);
  // Status row.
  const row = (label: string, on: boolean, x: number, col = "#2bd46a") => {
    c.fillStyle = on ? col : "#3a4a54";
    c.fillRect(x, h - 64, 66, 24);
    c.fillStyle = on ? "#041a26" : "#9fb7c6";
    c.font = `800 13px ${FONT}`;
    c.textAlign = "center";
    c.fillText(label, x + 33, h - 47);
    c.textAlign = "left";
  };
  row(s.diesel ? "ENGINE" : "PANTO", s.panto, 10);
  row("VCB", s.vcb || s.diesel, 82);
  row("SAND", s.sand, 154, "#ffd447");
  row("SLIP", s.slip, 226, "#ff5a5a");
  c.fillStyle = "#cfe9f5";
  c.font = `700 14px ${FONT}`;
  c.fillText(`${s.diesel ? "ENGINE " + (s.panto ? "RUN" : "STOP") : "LINE " + s.kv.toFixed(1) + " kV"}   MR ${s.mr.toFixed(1)}   BP ${s.bp.toFixed(1)}`, 10, h - 14);
  L.done();
}

function ddu2(L: Live, s: DeskState) {
  const c = L.c;
  const { w, h } = L;
  frame(c, w, h, "TRAIN • SIGNALS", s.kavachOn ? "KAVACH" : "");
  // The next signal: its lamps, name and distance.
  const lit = s.sigAspect === "G" ? [1] : s.sigAspect === "Y" ? [3] : s.sigAspect === "YY" ? [0, 3] : s.sigAspect === "R" ? [2] : [];
  const cols = ["#ffc61a", "#2bff6a", "#ff2a2a", "#ffc61a"];
  c.fillStyle = "#000";
  c.fillRect(14, 42, 40, 132);
  cols.forEach((col, i) => {
    c.fillStyle = lit.includes(i) ? col : "#1c2328";
    c.beginPath();
    c.arc(34, 60 + i * 32, 12, 0, Math.PI * 2);
    c.fill();
  });
  c.fillStyle = "#cfe9f5";
  c.font = `800 16px ${FONT}`;
  c.fillText(s.sigName || "NO SIGNAL", 66, 62);
  c.fillStyle = "#e9f5ff";
  c.font = `800 34px ${FONT}`;
  c.fillText(s.sigAspect ? `${Math.round(s.sigDist)} m` : "-", 66, 104);
  // Kavach: the speed allowed and the target.
  if (s.kavachOn) {
    const col = s.kavachState === "brake" ? "#ff5a5a" : s.kavachState === "warn" ? "#ffd447" : "#2bd46a";
    c.fillStyle = col;
    c.fillRect(66, 124, w - 80, 4);
    c.font = `800 15px ${FONT}`;
    c.fillText(s.kavachState === "brake" ? "KAVACH BRAKING" : `ALLOWED ${s.permitted} km/h`, 66, 150);
    c.fillStyle = "#cfe9f5";
    c.font = `700 14px ${FONT}`;
    c.fillText(s.target ? `TARGET ${s.target}` : "LINE CLEAR", 66, 172);
  }
  c.fillStyle = "#0b3347";
  c.fillRect(0, h - 92, w, 1);
  c.fillStyle = "#9fb7c6";
  c.font = `700 14px ${FONT}`;
  c.fillText("NEXT HALT", 10, h - 70);
  c.fillStyle = "#ffd447";
  c.font = `800 18px ${FONT}`;
  c.fillText(s.nextHalt.toUpperCase().slice(0, 22), 10, h - 46);
  c.fillStyle = "#e9f5ff";
  c.textAlign = "right";
  c.fillText(s.haltDist > 0 ? (s.haltDist >= 1000 ? `${(s.haltDist / 1000).toFixed(1)} km` : `${Math.round(s.haltDist)} m`) : "", w - 10, h - 46);
  c.textAlign = "left";
  if (s.message) {
    c.fillStyle = "#ff9f1c";
    c.font = `800 14px ${FONT}`;
    c.fillText(s.message.slice(0, 40), 10, h - 14);
  }
  L.done();
}

function gauges(L: Live, s: DeskState) {
  const c = L.c;
  c.fillStyle = "#1a1f23";
  c.fillRect(0, 0, 256, 256);
  const dial = (x: number, y: number, label: string, v: number, max: number, red: number | null, col = "#d62828") => {
    const r = 54;
    c.fillStyle = "#f4f1e8";
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      c.strokeStyle = red !== null && (i / 10) * max >= red ? "#d62828" : "#111";
      c.lineWidth = i % 5 === 0 ? 3 : 1.5;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72);
      c.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
      c.stroke();
    }
    const a = Math.PI * 0.75 + Math.max(0, Math.min(1, v / max)) * Math.PI * 1.5;
    c.strokeStyle = col;
    c.lineWidth = 3.5;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
    c.stroke();
    c.fillStyle = "#111";
    c.font = `900 14px ${SANS}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(label, x, y + 24);
    c.font = `700 12px ${FONT}`;
    c.fillText(v.toFixed(1), x, y + 38);
  };
  dial(64, 64, "MR", s.mr, 12, null);
  dial(192, 64, "BP", s.bp, 10, null);
  dial(64, 192, "BC", s.bc, 5, null);
  dial(192, 192, s.diesel ? "RPM" : "kV", s.diesel ? (s.panto ? 400 + Math.max(0, s.notch) * 150 : 0) / 100 : s.kv, s.diesel ? 11 : 30, null, "#1d4f9b");
  L.done();
}

/** Repaints the screens and sets the lamps and levers. */
export function drawDesk(h: DeskHandles | null, s: DeskState, clock: number) {
  const S = liveScreens();
  speedo(S.speedo, s);
  ddu1(S.ddu1, s);
  ddu2(S.ddu2, s);
  gauges(S.gauges, s);
  if (!h) return;
  const set = (id: string, on: boolean) => {
    if (h.lamps[id]) h.lamps[id].emissiveIntensity = on ? 1.6 : 0;
  };
  set("panto", s.panto);
  set("vcb", s.vcb || s.diesel);
  set("head", s.head);
  set("flash", s.flash && Math.floor(clock * 2.4) % 2 === 0);
  set("sand", s.sand);
  set("horn", s.horn);
  // The vigilance (VCD) lamp blinks now and then, as it asks the driver to acknowledge.
  set("vcd", Math.floor(clock) % 60 > 54 && Math.floor(clock * 3) % 2 === 0);
}

/** Levers follow the controls every frame. */
export function poseDesk(h: DeskHandles | null, notch: number, loco = 0) {
  if (!h) return;
  // SA9: released, then round to the right as the loco brake applies.
  if (h.loco) h.loco.rotation.y = 0.4 - loco * 0.7;
  h.power.rotation.x = -Math.max(0, notch) * 0.16;
  // A9: running, then the service brake steps, then emergency, round to the right.
  h.brake.rotation.y = -Math.max(0, -notch) * 0.24;
  h.emerg.position.y = (h.emerg.userData.y0 as number) - (notch <= -5 ? 0.02 : 0);
}
