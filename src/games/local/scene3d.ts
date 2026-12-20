import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { hash } from "../shared/random";
import { cachedTexture, centreText, disposeTree, mat, mesh } from "../shared/rig3d";
import type { Scene3D } from "../shared/types";

import { addEnvironment } from "../shared/world3d";

import { type Aspect, BUFFER, CAR_LEN, CARS, type Crossing, fmtClock, type LocalGame, type Station, WHISTLE } from "./engine";
import { deskTexture, drawDesk } from "./cab-desk";
import { bendTree, TrackBender } from "./curves";
import {
  broadleafGeometry,
  crownMaterial,
  farTreeGeometry,
  GROUND_Y,
  Land,
  type LandInfo,
  PALM_LEAN,
  palmCrownGeometry,
  palmTrunkGeometry,
  plainMaterial,
  TREE_TINTS,
  treeMaterial,
  WATER_Y,
  waterMaterial,
  windTime,
} from "./landscape";
import { loadModels, model, modelsVersion } from "./models";
import { menuCamera } from "./progress";
import { rangeAt, type Theme } from "./routes";
import { buildFreight, buildRake, mergeStatic } from "./stock3d";
import { coachLen, LOCOS, PRESETS } from "./trains";

/**
 * Indian Rail Simulator in 3D (Mumbai Local is one of its routes). Everything is placed relative to the front of your train, which sits
 * at the world origin and faces -z: a point p metres along the line is at world z = game.pos - p.
 * Your line is at x = 0, the opposite slow line at DOWN_X and the two fast lines further right.
 */

const GAUGE = 0.84; // Broad gauge: rails 1.676 m apart.
const DOWN_X = 14;
const FAST_X = [19.5, 24.1];
const PLAT_Y = 0.95;
const PLAT_EDGE = 1.85;
const PLAT_W = 9;
const WIRE_Y = 5.55;
const BODY_W = 3.66;
const BODY_Y0 = 1.05;
const BODY_H = 3.3;
/** Haze at the horizon: the fog, and the foot of the painted skyline, in the same colour so they meet cleanly. */
const FOG_HILLS = "#c3ccd1";
const FOG_CITY = "#cbc8c0";
const FOG_EVE = "#433a50";

// ---- small helpers ----------------------------------------------------------------------

/** Instanced meshes placed fresh every frame. */
class Scatter {
  readonly mesh: THREE.InstancedMesh;
  private tmp = new THREE.Object3D();
  private col = new THREE.Color();
  private n = 0;

  constructor(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    private max: number,
    parent: THREE.Object3D,
    shadow = true,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, material, max);
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
  }

  begin() {
    this.n = 0;
  }

  /** rx tips the part forward or back about its own side-to-side axis (after turning by ry): swinging limbs. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, ry = 0, rx = 0) {
    if (this.n >= this.max) return;
    const t = this.tmp;
    t.position.set(x, y, z);
    t.rotation.set(rx, ry, 0, "YXZ");
    t.scale.set(sx, sy, sz);
    t.updateMatrix();
    this.mesh.setMatrixAt(this.n, t.matrix);
    this.mesh.setColorAt(this.n, this.col.set(color));
    this.n++;
  }

  end() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const SHIRTS = ["#9cc3e6", "#f1f1f1", "#f7c9d0", "#cfe8d0", "#e9d8a6", "#b8c6db", "#ffffff", "#d7b8f3", "#ff9f43", "#5c6b7a", "#c1272d", "#2a9d8f"];
const PANTS = ["#2b2d42", "#3d405b", "#1d3557", "#5c4d3c", "#4a4e69", "#222222"];
const SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#a5694f", "#8d5524"];

/** walk: stride phase (radians) for someone on the move; standing still when absent. */
type Person = { x: number; y: number; z: number; look: number; ry: number; lean?: number; walk?: number };

const SARIS = ["#e63946", "#f4a261", "#2a9d8f", "#e76f51", "#9b5de5", "#f15bb5", "#00bbf9", "#fee440", "#c1121f", "#ffafcc"];
const BAGS = ["#3d405b", "#6b4a2b", "#1d3557", "#2a2a2a", "#7b2d26"];

/**
 * Instanced people: men in shirts and trousers, women in saris, children, some with a bag. Legs and arms are
 * separate so people on the move stride, arms swinging against the legs.
 */
class People {
  private legs: Scatter;
  private arms: Scatter;
  private body: Scatter;
  private head: Scatter;
  private hair: Scatter;
  private sari: Scatter;
  private bag: Scatter;

  constructor(parent: THREE.Object3D, max: number) {
    const m = (rough: number) => new THREE.MeshStandardMaterial({ roughness: rough });
    this.legs = new Scatter(new THREE.CapsuleGeometry(0.075, 0.62, 3, 8), m(0.8), max * 2, parent);
    this.arms = new Scatter(new THREE.CapsuleGeometry(0.055, 0.46, 3, 8), m(0.75), max * 2, parent, false);
    this.body = new Scatter(new THREE.CapsuleGeometry(0.2, 0.38, 3, 10), m(0.75), max, parent);
    this.head = new Scatter(new THREE.SphereGeometry(0.135, 12, 10), m(0.6), max, parent, false);
    this.hair = new Scatter(new THREE.SphereGeometry(0.142, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m(0.9), max, parent, false);
    this.sari = new Scatter(new THREE.CylinderGeometry(0.2, 0.31, 0.92, 12), m(0.7), max, parent);
    this.bag = new Scatter(new THREE.BoxGeometry(0.3, 0.36, 0.14), m(0.8), max, parent, false);
  }

  /** lean tips the upper body sideways (x), for people hanging out of the doors. */
  update(list: Person[]) {
    const parts = [this.legs, this.arms, this.body, this.head, this.hair, this.sari, this.bag];
    for (const s of parts) s.begin();
    for (const p of list) {
      const child = p.look % 11 === 0;
      const woman = !child && (p.look >> 2) % 5 < 2;
      const k = child ? 0.62 : 0.9 + hash(p.look, 3) * 0.18;
      const lean = p.lean ?? 0;
      const swing = p.walk === undefined ? 0 : Math.sin(p.walk) * 0.5;
      const c = Math.cos(p.ry);
      const s = Math.sin(p.ry);
      // Person's own frame: lx to their left-right, lz forward.
      const at = (lx: number, lz: number) => [p.x + lx * c + lz * s, p.z - lx * s + lz * c] as const;
      const lx = (h: number) => Math.sin(lean) * h;
      const top = woman ? SARIS[p.look % SARIS.length] : SHIRTS[p.look % SHIRTS.length];
      const bob = p.walk === undefined ? 0 : Math.abs(Math.cos(p.walk)) * 0.04 * k;
      if (woman) {
        const [x, z] = at(0, 0);
        this.sari.add(x, p.y + 0.46 * k + bob, z, k, k, k, top, p.ry, swing * 0.08);
      } else {
        for (const side of [-1, 1]) {
          const a = side * swing;
          const [x, z] = at(side * 0.1 * k, -0.38 * k * Math.sin(a));
          this.legs.add(x, p.y + 0.86 * k - 0.38 * k * Math.cos(a) + bob, z, k, k, k, PANTS[(p.look >> 3) % PANTS.length], p.ry, a);
        }
      }
      for (const side of [-1, 1]) {
        const a = -side * swing * 0.8;
        const [x, z] = at(side * 0.27 * k, -0.24 * k * Math.sin(a));
        this.arms.add(x + lx(1.2), p.y + 1.34 * k - 0.24 * k * Math.cos(a) + bob, z, k, k, k, top, p.ry, a);
      }
      const [bx, bz] = at(0, 0);
      this.body.add(bx + lx(0.6), p.y + 1.14 * k + bob, bz, k, k, k, top, p.ry);
      this.head.add(bx + lx(1.1), p.y + 1.6 * k + bob, bz, k, k, k, SKINS[(p.look >> 5) % SKINS.length], p.ry);
      this.hair.add(bx + lx(1.12), p.y + 1.63 * k + bob, bz, k, k, k, (p.look >> 7) % 5 === 0 && !child ? "#7a7a7a" : "#16110e", p.ry);
      if (!child && p.look % 6 === 0) {
        const [gx, gz] = at(0, -0.22 * k);
        this.bag.add(gx, p.y + 1.15 * k + bob, gz, k, k, k, BAGS[p.look % BAGS.length], p.ry);
      }
    }
    for (const s of parts) s.end();
  }
}

function repeatTex(key: string, w: number, h: number, rx: number, ry: number, paint: (c: CanvasRenderingContext2D) => void) {
  const t = cachedTexture(key, w, h, paint).clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

const glowTex = () =>
  cachedTexture("glow", 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });

function glow(color: number, size: number) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  s.scale.set(size, size, 1);
  return s;
}

// ---- textures ---------------------------------------------------------------------------

/** Yellow station name board: Marathi over English, as on Central line stations. */
function stationBoardTex(st: Station) {
  return cachedTexture(`stn2|${st.en}`, 512, 170, (c) => {
    c.fillStyle = "#151515";
    c.fillRect(0, 0, 512, 170);
    c.fillStyle = "#ffd60a";
    c.fillRect(6, 6, 500, 158);
    centreText(c, st.mr, 256, 52, st.mr.length > 14 ? 30 : 46, "#111", 480);
    centreText(c, st.en.toUpperCase(), 256, 120, st.en.length > 10 ? 44 : 54, "#111", 480);
  });
}

type CarKind = "general" | "ladies" | "first" | "motor";

/** One side of a coach in the Central line livery: white body, magenta stripes, magenta doors, three open doorways. */
function coachSideTex(kind: CarKind) {
  return cachedTexture(`emu-side2|${kind}`, 1024, 176, (c) => {
    const PINK = "#c2368f";
    const body = c.createLinearGradient(0, 0, 0, 176);
    body.addColorStop(0, "#fbfbfc");
    body.addColorStop(0.7, "#eceef0");
    body.addColorStop(1, "#d6d9dc");
    c.fillStyle = body;
    c.fillRect(0, 0, 1024, 176);
    // Magenta stripes: a band under the roof, a broad one under the windows, a thin one above the skirt.
    c.fillStyle = PINK;
    c.fillRect(0, 14, 1024, 7);
    c.fillRect(0, 100, 1024, 20);
    c.fillStyle = "#e08cc0";
    c.fillRect(0, 124, 1024, 5);
    c.fillStyle = "#8e9399";
    c.fillRect(0, 160, 1024, 16);
    c.strokeStyle = "rgba(0,0,0,0.07)";
    for (let x = 0; x < 1024; x += 64) {
      c.beginPath();
      c.moveTo(x, 22);
      c.lineTo(x, 158);
      c.stroke();
    }
    const doors = [0.17, 0.5, 0.83].map((u) => u * 1024);
    for (let x = 22; x < 1000; x += 64) {
      if (doors.some((d) => Math.abs(d - (x + 20)) < 72)) continue;
      // Tall windows with rounded corners and grey frames.
      c.fillStyle = "#9aa0a8";
      c.beginPath();
      c.roundRect(x - 3, 30, 46, 66, 8);
      c.fill();
      const glass = c.createLinearGradient(0, 33, 0, 93);
      glass.addColorStop(0, "#c9d6e2");
      glass.addColorStop(0.35, "#6f8193");
      glass.addColorStop(1, "#2c3846");
      c.fillStyle = glass;
      c.beginPath();
      c.roundRect(x, 33, 40, 60, 6);
      c.fill();
      c.strokeStyle = "rgba(230,235,240,0.7)";
      c.lineWidth = 2;
      for (let y = 46; y < 92; y += 11) {
        c.beginPath();
        c.moveTo(x + 2, y);
        c.lineTo(x + 38, y);
        c.stroke();
      }
    }
    for (const d of doors) {
      // Magenta door leaves pushed open, the dark doorway, a grab pole in the middle.
      c.fillStyle = PINK;
      c.fillRect(d - 46, 22, 92, 138);
      c.fillStyle = "#0e1217";
      c.fillRect(d - 34, 26, 68, 134);
      c.fillStyle = "#2a3038";
      c.fillRect(d - 34, 146, 68, 14);
      c.fillStyle = "#d9dee3";
      c.fillRect(d - 2, 30, 4, 116);
      c.fillStyle = "#e9a7d0";
      for (const s of [-1, 1]) c.fillRect(d + s * 40 - 3, 40, 6, 40);
    }
    if (kind === "first") {
      for (let x = 0; x < 1024; x += 28) {
        c.fillStyle = (x / 28) % 2 ? "#c1272d" : "#f2b705";
        c.beginPath();
        c.moveTo(x, 130);
        c.lineTo(x + 14, 130);
        c.lineTo(x + 6, 142);
        c.lineTo(x - 8, 142);
        c.fill();
      }
    }
    const label = kind === "ladies" ? "LADIES • महिला" : kind === "first" ? "FIRST CLASS • प्रथम श्रेणी" : kind === "motor" ? "MOTOR COACH" : "GENERAL • सामान्य";
    c.font = "900 14px system-ui, sans-serif";
    c.textBaseline = "middle";
    for (const x of [290, 640]) {
      if (kind === "ladies") {
        c.fillStyle = "#2a9d3a";
        c.fillRect(x - 6, 102, c.measureText(label).width + 12, 16);
      }
      c.fillStyle = "#ffffff";
      c.fillText(label, x, 110);
    }
  });
}

/** The cab front: yellow nose, black band with the two windscreens, LED destination, twin headlights, grey skirt. */
function cabFrontTex(dest: string, fast: boolean) {
  return cachedTexture(`emu-front2|${dest}|${fast}`, 512, 464, (c) => {
    const yellow = c.createLinearGradient(0, 0, 0, 464);
    yellow.addColorStop(0, "#ffe23a");
    yellow.addColorStop(1, "#f2c500");
    c.fillStyle = yellow;
    c.fillRect(0, 0, 512, 464);
    // Destination board in the black strip above the windscreens.
    c.fillStyle = "#111";
    c.beginPath();
    c.roundRect(40, 22, 432, 44, 10);
    c.fill();
    c.font = "900 30px ui-monospace, Consolas, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ff8c1a";
    c.fillText(`${dest}  ${fast ? "F" : "S"}`, 256, 45, 400);
    // Windscreens.
    for (const x of [34, 268]) {
      c.fillStyle = "#111";
      c.beginPath();
      c.roundRect(x - 6, 80, 222, 160, 18);
      c.fill();
      const g = c.createLinearGradient(x, 86, x + 210, 234);
      g.addColorStop(0, "#4f6377");
      g.addColorStop(0.45, "#151d26");
      g.addColorStop(1, "#24313f");
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(x, 86, 210, 148, 14);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.16)";
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(x + 30, 220);
      c.lineTo(x + 110, 100);
      c.stroke();
    }
    // Black lamp band with twin headlights each side and red markers in the middle.
    c.fillStyle = "#151515";
    c.beginPath();
    c.roundRect(20, 262, 472, 62, 30);
    c.fill();
    for (const x of [62, 104, 408, 450]) {
      c.fillStyle = "#cfd3d6";
      c.beginPath();
      c.arc(x, 293, 19, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fffbe6";
      c.beginPath();
      c.arc(x, 293, 13, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "#ff2a2a";
    for (const x of [226, 286]) {
      c.beginPath();
      c.arc(x, 284, 6, 0, Math.PI * 2);
      c.arc(x, 304, 6, 0, Math.PI * 2);
      c.fill();
    }
    // White band and the grey skirt.
    c.fillStyle = "#f4f4f4";
    c.fillRect(0, 340, 512, 26);
    c.fillStyle = "#8d949b";
    c.fillRect(0, 366, 512, 98);
    c.fillStyle = "#6b7178";
    for (let x = 140; x < 380; x += 14) c.fillRect(x, 384, 7, 60);
  });
}

function speedBoardTex(lim: number) {
  return cachedTexture(`speed-board|${lim}`, 128, 128, (c) => {
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(64, 64, 60, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 12;
    c.strokeStyle = "#d62828";
    c.beginPath();
    c.arc(64, 64, 54, 0, Math.PI * 2);
    c.stroke();
    centreText(c, String(lim), 64, 68, lim >= 100 ? 44 : 54, "#111", 96);
  });
}

function kmPostTex(km: number) {
  return cachedTexture(`km-post|${km}`, 96, 64, (c) => {
    c.fillStyle = "#f4f4f0";
    c.fillRect(0, 0, 96, 64);
    c.strokeStyle = "#111";
    c.lineWidth = 4;
    c.strokeRect(2, 2, 92, 60);
    centreText(c, String(km), 48, 34, 34, "#111", 84);
  });
}

/** Sky and a far skyline, wrapped round a cylinder. The horizon is 3/4 of the way down. */
function skylineTex(evening: boolean, hills = false, flat = false) {
  return cachedTexture(`local-skyline|${evening}|${hills}|${flat}`, 2048, 512, (c) => {
    const H = 384;
    const sky = c.createLinearGradient(0, 0, 0, H);
    if (evening) {
      sky.addColorStop(0, "#141d45");
      sky.addColorStop(0.55, "#6d4a7c");
      sky.addColorStop(1, "#ff9a5a");
    } else {
      sky.addColorStop(0, "#6fa8dc");
      sky.addColorStop(0.6, "#bcd5ea");
      sky.addColorStop(1, "#e2e6e6");
    }
    c.fillStyle = sky;
    c.fillRect(0, 0, 2048, H);
    const sx = 1400;
    const sun = c.createRadialGradient(sx, H - 70, 0, sx, H - 70, 160);
    sun.addColorStop(0, evening ? "rgba(255,190,120,0.95)" : "rgba(255,250,230,0.9)");
    sun.addColorStop(1, "rgba(255,240,200,0)");
    c.fillStyle = sun;
    c.fillRect(sx - 160, H - 230, 320, 320);
    if (hills) {
      // Ranges of hills, far and pale to near and green (the Sahyadri, or a low horizon over the plains).
      const ranges: [number, number, string, string][] = [
        [150, 0.004, evening ? "#4b4466" : "#9fb2c4", evening ? "#3d3858" : "#8fa6b8"],
        [100, 0.007, evening ? "#3a3a52" : "#7f9a8a", evening ? "#33344a" : "#6f8f78"],
        [60, 0.012, evening ? "#2e3442" : "#5f7f55", evening ? "#2a2f3c" : "#557a4a"],
      ];
      ranges.forEach(([amp0, f, col], r) => {
        // The plains: a low line of distant trees and hills instead of mountains.
        const amp = flat ? amp0 * 0.16 : amp0;
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(0, H);
        for (let x = 0; x <= 2048; x += 16) c.lineTo(x, H - amp * (0.45 + 0.35 * Math.sin(x * f + r * 2) + 0.2 * Math.sin(x * f * 3.1 + r)) - hash(x, r + 5) * 6);
        c.lineTo(2048, H);
        c.fill();
      });
      haze(c, H, evening ? FOG_EVE : FOG_HILLS);
      return;
    }
    c.fillStyle = evening ? "#3a3352" : "#9eabb9";
    c.beginPath();
    c.moveTo(0, H);
    for (let x = 0; x <= 2048; x += 32) c.lineTo(x, H - 30 - Math.sin(x * 0.004) * 22 - hash(x, 1) * 10);
    c.lineTo(2048, H);
    c.fill();
    for (const [row, count, maxH, color] of [
      [0, 180, 150, evening ? "#2f2a48" : "#8f9cad"],
      [1, 120, 110, evening ? "#211d33" : "#77849a"],
    ] as const) {
      for (let i = 0; i < count; i++) {
        const x = hash(i, 11 + row) * 2048;
        const w = 12 + hash(i, 21 + row) * 40;
        const h = 14 + hash(i, 31 + row) * hash(i, 41 + row) * maxH;
        c.fillStyle = color;
        c.fillRect(x, H - h, w, h);
        if (evening) {
          c.fillStyle = "rgba(255,214,140,0.7)";
          for (let k = 0; k < h / 9; k++) if (hash(i * 31 + k, row) > 0.6) c.fillRect(x + 3 + hash(k, i) * (w - 6), H - h + 4 + k * 8, 2, 2);
        }
      }
    }
    haze(c, H, evening ? FOG_EVE : FOG_CITY);
  });
}

/** The foot of the skyline fades into the haze, and below the horizon is all haze. */
function haze(c: CanvasRenderingContext2D, H: number, color: string) {
  const col = new THREE.Color(color);
  const rgb = `${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)}`;
  const g = c.createLinearGradient(0, H - 110, 0, H);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(1, `rgba(${rgb},1)`);
  c.fillStyle = g;
  c.fillRect(0, H - 110, 2048, 110);
  c.fillStyle = color;
  c.fillRect(0, H, 2048, 512 - H);
}

// ---- the train ----------------------------------------------------------------------------

/** 12-car rake composition, from the leading cab. */
const RAKE: CarKind[] = ["motor", "ladies", "general", "general", "first", "motor", "general", "first", "ladies", "general", "motor", "general"];

/** A Central line EMU: CARS coaches, front of the train at local z = 0, coaches trailing towards +z. */
function buildTrain(dest: string, fast: boolean) {
  const g = new THREE.Group();
  const roofMat = mat("#a9adb2", 0.5, 0.5);
  const under = mat("#25272c", 0.8, 0.3);
  const endMat = mat("#c9cdd1", 0.6, 0.2);
  const front = new THREE.MeshStandardMaterial({ map: cabFrontTex(dest, fast), roughness: 0.35, metalness: 0.2 });
  const bodyGeo = new THREE.BoxGeometry(BODY_W, BODY_H, CAR_LEN - 0.6);
  const roofGeo = new THREE.CylinderGeometry(BODY_W / 2, BODY_W / 2, CAR_LEN - 0.6, 18);
  const bogieGeo = new THREE.BoxGeometry(2.5, 0.55, 2.9);
  const axleGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.9, 14);
  axleGeo.rotateZ(Math.PI / 2);
  const boxGeo = new THREE.BoxGeometry(2.6, 0.7, 8);
  const ventGeo = new THREE.BoxGeometry(0.9, 0.22, 1.4);
  const steel = mat("#5a5f66", 0.4, 0.8);
  const sides = new Map<CarKind, THREE.Material>();
  for (let i = 0; i < CARS; i++) {
    const cz = i * CAR_LEN + CAR_LEN / 2;
    const kind = RAKE[i];
    let side = sides.get(kind);
    if (!side) {
      side = new THREE.MeshStandardMaterial({ map: coachSideTex(kind), roughness: 0.4, metalness: 0.25 });
      sides.set(kind, side);
    }
    // Faces: +x, -x, +y, -y, +z (rear), -z (front).
    mesh(bodyGeo, [side, side, roofMat, under, i === CARS - 1 ? front : endMat, i === 0 ? front : endMat], g, 0, BODY_Y0 + BODY_H / 2, cz);
    const roof = mesh(roofGeo, roofMat, g, 0, BODY_Y0 + BODY_H, cz);
    roof.rotation.x = Math.PI / 2;
    roof.scale.z = 0.2;
    for (const dz of [-6.6, 6.6]) {
      mesh(bogieGeo, under, g, 0, 0.62, cz + dz);
      for (const a of [-1.05, 1.05]) mesh(axleGeo, under, g, 0, 0.46, cz + dz + a);
    }
    mesh(boxGeo, under, g, 0, 0.75, cz);
    for (const dz of [-3, 3]) mesh(ventGeo, roofMat, g, 0, BODY_Y0 + BODY_H + 0.35, cz + dz);
    if (kind === "motor") {
      // Pantograph up against the overhead wire.
      const panto = new THREE.Group();
      mesh(new THREE.BoxGeometry(1.6, 0.18, 1.4), steel, panto, 0, 0.1, 0);
      const armA = mesh(new THREE.BoxGeometry(0.06, 0.06, 1.3), steel, panto, 0, 0.55, -0.3);
      armA.rotation.x = -0.75;
      const armB = mesh(new THREE.BoxGeometry(0.06, 0.06, 1.1), steel, panto, 0, 0.95, 0.05);
      armB.rotation.x = 0.85;
      const top = BODY_Y0 + BODY_H + 0.25;
      mesh(new THREE.BoxGeometry(1.7, 0.06, 0.12), steel, panto, 0, WIRE_Y - top - 0.04, 0.25);
      panto.position.set(0, top, cz - 5);
      g.add(panto);
    }
  }
  // Nose details at both cabs: yellow roof cap, grey skirt, buffers and the coupler.
  const yellow = mat("#f7d117", 0.45, 0.2);
  const grey = mat("#7d848b", 0.6, 0.4);
  for (const [z0, dir] of [
    [0.3, -1],
    [CARS * CAR_LEN - 0.3, 1],
  ] as const) {
    const cap = mesh(new THREE.CylinderGeometry(BODY_W / 2 + 0.02, BODY_W / 2 + 0.02, 2.4, 18), yellow, g, 0, BODY_Y0 + BODY_H, z0 - dir * 1.2);
    cap.rotation.x = Math.PI / 2;
    cap.scale.z = 0.21;
    mesh(new THREE.BoxGeometry(BODY_W - 0.2, 0.75, 0.5), grey, g, 0, BODY_Y0 - 0.15, z0 + dir * 0.05);
    for (const x of [-1.2, 1.2]) {
      const b = mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.5, 14), grey, g, x, BODY_Y0 - 0.1, z0 + dir * 0.45);
      b.rotation.x = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), mat("#d9dcdf", 0.4, 0.6), g, x, BODY_Y0 - 0.1, z0 + dir * 0.72).rotation.x = Math.PI / 2;
    }
    mesh(new THREE.BoxGeometry(0.35, 0.3, 0.7), mat("#33373c", 0.5, 0.6), g, 0, BODY_Y0 - 0.2, z0 + dir * 0.45);
  }
  // Twin headlights each side, in the black lamp band.
  const lampY = BODY_Y0 + BODY_H * (1 - 293 / 464);
  for (const x of [-1.38, -1.06, 1.06, 1.38]) {
    mesh(new THREE.CircleGeometry(0.13, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), g, x, lampY, 0.28).rotation.y = Math.PI;
  }
  for (const x of [-1.22, 1.22]) {
    const hg = glow(0xfff2c0, 1.8);
    hg.position.set(x, lampY, 0.05);
    g.add(hg);
  }
  return mergeStatic(g);
}

/** The motorman's cab around the camera: desk with gauges, master controller, windscreen pillars. */
function buildCab() {
  const cab = new THREE.Group();
  const wall = mat("#4a5856", 0.7, 0.1);
  const dark = mat("#22272b", 0.6, 0.3);
  const floorY = BODY_Y0 + 0.1;
  const desk = cachedTexture("cab-desk", 512, 160, (c) => {
    c.fillStyle = "#2e3438";
    c.fillRect(0, 0, 512, 160);
    const gauge = (x: number, y: number, r: number, label: string, v: number, color: string) => {
      c.fillStyle = "#f4f1e8";
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#111";
      c.lineWidth = 3;
      c.stroke();
      c.strokeStyle = color;
      const a = Math.PI * 0.75 + v * Math.PI * 1.5;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
      c.stroke();
      c.font = "700 10px system-ui";
      c.fillStyle = "#111";
      c.textAlign = "center";
      c.fillText(label, x, y + r * 0.5);
    };
    gauge(70, 70, 44, "km/h", 0.1, "#d62828");
    gauge(170, 60, 30, "BP", 0.6, "#111");
    gauge(240, 60, 30, "MR", 0.7, "#111");
    gauge(310, 60, 30, "kV", 0.75, "#111");
    for (let i = 0; i < 8; i++) {
      c.fillStyle = ["#2a9d3a", "#f2b705", "#d62828", "#3a86ff"][i % 4];
      c.beginPath();
      c.arc(380 + (i % 4) * 30, 40 + Math.floor(i / 4) * 34, 9, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "#111";
    c.fillRect(150, 110, 220, 34);
    c.font = "700 16px ui-monospace, monospace";
    c.fillStyle = "#4cff7a";
    c.textAlign = "left";
    c.fillText("VCB ON  PANTO UP", 160, 132);
  });
  const deskTop = new THREE.MeshStandardMaterial({ map: desk, roughness: 0.6 });
  const d = mesh(new THREE.BoxGeometry(3.3, 0.8, 0.7), [dark, dark, deskTop, dark, dark, dark], cab, 0, floorY + 0.4, 0.6);
  d.rotation.x = 0.18;
  // Windscreen frame.
  mesh(new THREE.BoxGeometry(3.66, 0.7, 0.3), wall, cab, 0, BODY_Y0 + BODY_H - 0.3, 0.18);
  for (const x of [-1.72, 1.72]) mesh(new THREE.BoxGeometry(0.22, 2.2, 0.3), wall, cab, x, BODY_Y0 + 2.1, 0.2);
  mesh(new THREE.BoxGeometry(0.12, 1.5, 0.12), dark, cab, 0, BODY_Y0 + 2.2, 0.14);
  // Side walls with a window each side.
  for (const x of [-1.8, 1.8]) {
    mesh(new THREE.BoxGeometry(0.08, 1.35, 3.0), wall, cab, x, floorY + 0.68, 1.6);
    mesh(new THREE.BoxGeometry(0.08, 0.7, 3.0), wall, cab, x, BODY_Y0 + BODY_H - 0.35, 1.6);
    mesh(new THREE.BoxGeometry(0.08, 1.4, 0.3), wall, cab, x, BODY_Y0 + 2.2, 2.4);
  }
  mesh(new THREE.BoxGeometry(3.66, 0.08, 3.2), mat("#d9d6cf", 0.8), cab, 0, BODY_Y0 + BODY_H, 1.6);
  mesh(new THREE.BoxGeometry(3.66, BODY_H, 0.08), wall, cab, 0, BODY_Y0 + BODY_H / 2, 3.1);
  mesh(new THREE.BoxGeometry(3.66, 0.08, 3.2), mat("#3a3a3a", 0.9), cab, 0, floorY, 1.6);
  for (const x of [-0.9, 0.9]) {
    const w = mesh(new THREE.BoxGeometry(0.04, 0.9, 0.04), dark, cab, x, BODY_Y0 + 1.75, 0.04);
    w.rotation.z = 0.5;
  }
  // Master controller (left hand) and brake handle (right hand); their angles follow the notch.
  const power = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8), mat("#888", 0.3, 0.8), power, 0, 0.17, 0);
  mesh(new THREE.SphereGeometry(0.06, 10, 8), mat("#111", 0.4), power, 0, 0.36, 0);
  power.position.set(-1.15, floorY + 0.82, 0.85);
  cab.add(power);
  const brake = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.04, 0.04, 0.32), mat("#888", 0.3, 0.8), brake, 0, 0, -0.16);
  mesh(new THREE.BoxGeometry(0.1, 0.08, 0.08), mat("#c1272d", 0.5), brake, 0, 0, -0.32);
  brake.position.set(-0.2, floorY + 0.86, 0.9);
  cab.add(brake);
  mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), mat("#3a2a20", 0.8), cab, -0.7, floorY + 0.55, 2.0);
  mesh(new THREE.BoxGeometry(0.6, 0.7, 0.1), mat("#3a2a20", 0.8), cab, -0.7, floorY + 0.95, 2.3);
  return { cab, power, brake };
}

/**
 * Inside a locomotive cab, in train coordinates (front of the engine at z = 0). The electric has a windscreen
 * leaning back over its nose; the diesel looks out over the short hood through an upright one. Grey-blue walls,
 * a sloping desk with two driver displays and gauges, the master controller on the left, the brake handles in the
 * middle, the assistant's seat on the right.
 */
interface CabShape {
  width: number;
  floor: number;
  ceiling: number;
  /** Windscreen bottom and top: [z, y]. */
  screenLow: [number, number];
  screenHigh: [number, number];
  back: number;
}

type CabKind = "wap7" | "wdm3a" | "t18";

const CAB_SHAPES: Record<CabKind, CabShape> = {
  t18: { width: 2.9, floor: 1.75, ceiling: 3.85, screenLow: [2.45, 2.88], screenHigh: [3.6, 3.68], back: 6.6 },
  wap7: { width: 3.05, floor: 2.05, ceiling: 4.0, screenLow: [0.05, 2.62], screenHigh: [0.55, 3.78], back: 3.4 },
  wdm3a: { width: 2.76, floor: 2.1, ceiling: 4.05, screenLow: [3.55, 2.95], screenHigh: [3.55, 3.95], back: 6.1 },
};

function buildLocoCab(kind: CabKind) {
  const S = CAB_SHAPES[kind];
  const cab = new THREE.Group();
  const wall = mat("#7f949e", 0.75, 0.1);
  const trim = mat("#38454c", 0.6, 0.3);
  const dark = mat("#1e2428", 0.6, 0.3);
  const W = S.width / 2;
  const [zl, yl] = S.screenLow;
  const [zh, yh] = S.screenHigh;
  const lean = Math.atan2(zh - zl, yh - yl);
  const screenLen = Math.hypot(zh - zl, yh - yl);
  const midZ = (zl + zh) / 2;
  const midY = (yl + yh) / 2;
  // Windscreen frame: sill, header, the side posts and the centre pillar, all leaning with the glass.
  const framePart = (x: number, w: number) => {
    const p = mesh(new THREE.BoxGeometry(w, screenLen + 0.1, 0.12), trim, cab, x, midY, midZ + 0.05);
    p.rotation.x = -lean;
  };
  framePart(0, 0.16);
  framePart(-W + 0.08, 0.2);
  framePart(W - 0.08, 0.2);
  mesh(new THREE.BoxGeometry(S.width, 0.16, 0.5), trim, cab, 0, yl - 0.04, zl + 0.2);
  mesh(new THREE.BoxGeometry(S.width, S.ceiling - yh + 0.1, 0.4), wall, cab, 0, (yh + S.ceiling) / 2, zh + 0.15);
  // Tinted sun visors at the top of each pane.
  for (const x of [-W / 2, W / 2]) {
    const v = mesh(new THREE.BoxGeometry(W - 0.25, 0.32, 0.02), new THREE.MeshStandardMaterial({ color: "#20262b", transparent: true, opacity: 0.75, roughness: 0.3 }), cab, x, yh - 0.22, zh + 0.12);
    v.rotation.x = -lean;
    v.castShadow = false;
  }
  // Wipers parked on the glass.
  for (const x of [-W / 2 - 0.2, W / 2 - 0.2]) {
    const w = mesh(new THREE.BoxGeometry(0.03, 0.8, 0.03), dark, cab, x, yl + 0.4, zl + 0.2);
    w.rotation.set(-lean, 0, 0.55);
  }
  // Desk: from under the windscreen back towards the driver, sloping down; the displays and gauges on top.
  const deskZ0 = zl + 0.25;
  const deskZ1 = zl + 1.1;
  const deskTop = new THREE.MeshStandardMaterial({ map: deskTexture(), roughness: 0.6 });
  const desk = mesh(new THREE.BoxGeometry(S.width - 0.1, 0.12, deskZ1 - deskZ0), [dark, dark, deskTop, dark, dark, dark], cab, 0, yl - 0.08, (deskZ0 + deskZ1) / 2);
  desk.rotation.x = 0.28;
  mesh(new THREE.BoxGeometry(S.width - 0.1, yl - S.floor - 0.1, 0.12), trim, cab, 0, (yl + S.floor) / 2 - 0.1, deskZ1 + 0.05);
  // Side walls with sliding windows, the ceiling with a lamp, the back wall with its door, the floor.
  for (const side of [-1, 1]) {
    const x = side * W;
    const z0 = Math.min(zl, zh);
    const len = S.back - z0;
    mesh(new THREE.BoxGeometry(0.08, 3.0 - S.floor + 0.05, len), wall, cab, x, (3.0 + S.floor) / 2, z0 + len / 2);
    mesh(new THREE.BoxGeometry(0.08, S.ceiling - 3.75, len), wall, cab, x, (S.ceiling + 3.75) / 2, z0 + len / 2);
    mesh(new THREE.BoxGeometry(0.08, 0.76, 0.5), wall, cab, x, 3.37, z0 + 0.25);
    mesh(new THREE.BoxGeometry(0.08, 0.76, len - 1.6), wall, cab, x, 3.37, z0 + 1.6 + (len - 1.6) / 2);
    mesh(new THREE.BoxGeometry(0.1, 0.05, 1.1), trim, cab, x - side * 0.02, 3.0, z0 + 1.05);
  }
  mesh(new THREE.BoxGeometry(S.width, 0.06, S.back - Math.min(zl, zh) + 0.2), mat("#d8dcd9", 0.8), cab, 0, S.ceiling, (S.back + Math.min(zl, zh)) / 2);
  mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16), new THREE.MeshBasicMaterial({ color: 0xf7f2dc }), cab, 0, S.ceiling - 0.04, S.back - 1);
  mesh(new THREE.BoxGeometry(S.width, S.ceiling - S.floor, 0.08), wall, cab, 0, (S.ceiling + S.floor) / 2, S.back);
  mesh(new THREE.BoxGeometry(0.8, 1.9, 0.04), trim, cab, 0.6, S.floor + 0.95, S.back - 0.05);
  mesh(new THREE.BoxGeometry(S.width, 0.06, S.back - Math.min(zl, zh)), mat("#3a3a3a", 0.9), cab, 0, S.floor, (S.back + Math.min(zl, zh)) / 2);
  // The assistant loco pilot in the right-hand seat, watching the line.
  const alp = new THREE.Group();
  mesh(new THREE.CapsuleGeometry(0.21, 0.42, 3, 8), mat("#1d3557", 0.75), alp, 0, 0.42, 0);
  mesh(new THREE.SphereGeometry(0.14, 12, 10), mat("#8d5524", 0.6), alp, 0, 0.86, -0.02);
  mesh(new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat("#16110e", 0.9), alp, 0, 0.9, 0);
  for (const x of [-0.11, 0.11]) {
    const thigh = mesh(new THREE.CapsuleGeometry(0.08, 0.36, 3, 8), mat("#2b2d42", 0.8), alp, x, 0.06, -0.26);
    thigh.rotation.x = Math.PI / 2;
    mesh(new THREE.CapsuleGeometry(0.07, 0.36, 3, 8), mat("#2b2d42", 0.8), alp, x, -0.2, -0.46);
  }
  for (const x of [-0.25, 0.25]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.06, 0.32, 3, 8), mat("#1d3557", 0.75), alp, x, 0.45, -0.18);
    arm.rotation.x = 0.9;
  }
  alp.position.set(W - 0.6, S.floor + 0.62, deskZ1 + 0.85);
  cab.add(alp);
  // Fire extinguisher, the VHF radio and its handset, rolled red and green flags, the hand signal lamp.
  mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 12), mat("#c1121f", 0.4, 0.2), cab, -W + 0.2, S.floor + 0.3, S.back - 0.25);
  mesh(new THREE.BoxGeometry(0.16, 0.08, 0.24), mat("#111", 0.5), cab, W - 0.45, yl + 0.06, deskZ0 + 0.35);
  mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), mat("#222", 0.5), cab, W - 0.38, yl + 0.16, deskZ0 + 0.3);
  for (const [dz, col] of [
    [0, "#d62828"],
    [0.1, "#2a9d3a"],
  ] as [number, string][]) {
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 6), mat("#6b4a2b", 0.7), cab, -W + 0.08, S.floor + 1.3, S.back - 0.9 + dz);
    mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 10), mat(col, 0.7), cab, -W + 0.08, S.floor + 1.5, S.back - 0.9 + dz);
  }
  mesh(new THREE.BoxGeometry(0.16, 0.22, 0.14), mat("#3a3d42", 0.5, 0.4), cab, W - 0.08, S.floor + 1.55, S.back - 0.7).castShadow = false;
  for (const [y, col] of [
    [0.05, 0xff3b30],
    [-0.05, 0x2bd46a],
  ] as [number, number][]) {
    const lens = mesh(new THREE.CircleGeometry(0.035, 10), new THREE.MeshBasicMaterial({ color: col }), cab, W - 0.17, S.floor + 1.55 + y, S.back - 0.7);
    lens.rotation.y = -Math.PI / 2;
  }
  // Ceiling fan, and the emergency brake valve with its red handle by the driver.
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 12), mat("#d8dcd9", 0.6), cab, -0.4, S.ceiling - 0.08, deskZ1 + 0.6);
  for (let i = 0; i < 3; i++) {
    const blade = mesh(new THREE.BoxGeometry(0.42, 0.01, 0.08), mat("#d8dcd9", 0.6), cab, -0.4, S.ceiling - 0.12, deskZ1 + 0.6);
    blade.rotation.y = (i * Math.PI * 2) / 3;
  }
  mesh(new THREE.BoxGeometry(0.06, 0.3, 0.06), mat("#9aa0a6", 0.3, 0.8), cab, -W + 0.18, yl - 0.25, deskZ1 + 0.05);
  mesh(new THREE.BoxGeometry(0.18, 0.04, 0.04), mat("#c1272d", 0.5), cab, -W + 0.18, yl - 0.08, deskZ1 + 0.05);
  // Assistant's seat on the right.
  mesh(new THREE.BoxGeometry(0.55, 0.12, 0.55), mat("#2f3b44", 0.8), cab, W - 0.6, S.floor + 0.55, deskZ1 + 0.9);
  mesh(new THREE.BoxGeometry(0.55, 0.65, 0.1), mat("#2f3b44", 0.8), cab, W - 0.6, S.floor + 0.95, deskZ1 + 1.15);
  mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8), dark, cab, W - 0.6, S.floor + 0.25, deskZ1 + 0.9);
  // Master controller (left), automatic and independent brake handles (centre).
  const power = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.22, 0.2, 0.3), dark, power, 0, -0.05, 0);
  mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8), mat("#9aa0a6", 0.3, 0.8), power, 0, 0.17, 0);
  mesh(new THREE.SphereGeometry(0.06, 12, 10), mat("#111", 0.4), power, 0, 0.36, 0);
  power.position.set(-W + 0.55, yl + 0.06, deskZ1 - 0.25);
  cab.add(power);
  const brake = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.04, 0.04, 0.34), mat("#9aa0a6", 0.3, 0.8), brake, 0, 0, -0.17);
  mesh(new THREE.BoxGeometry(0.1, 0.08, 0.08), mat("#c1272d", 0.5), brake, 0, 0, -0.34);
  brake.position.set(-0.15, yl + 0.1, deskZ1 - 0.1);
  cab.add(brake);
  const indep = mesh(new THREE.BoxGeometry(0.04, 0.04, 0.26), mat("#9aa0a6", 0.3, 0.8), cab, 0.15, yl + 0.1, deskZ1 - 0.2);
  indep.rotation.y = 0.3;
  return { cab, power, brake };
}

// ---- stations ----------------------------------------------------------------------------

interface StationView {
  group: THREE.Group;
  people: People;
  /** stay: still on the platform after the train has gone (waiting for another train). */
  crowd: { x: number; z: number; look: number; ry: number; stay: boolean }[];
  lastCount: number;
  /** The side of the track your train's platform is on: -1 left, 1 right. */
  side: number;
}

/** A person with a load on the head: a porter's trunk or a vendor's basket. */
function carrier(g: THREE.Object3D, x: number, z: number, ry: number, shirt: string, load: "trunk" | "basket") {
  const p = new THREE.Group();
  mesh(new THREE.CapsuleGeometry(0.15, 0.62, 3, 8), mat("#2b2d42", 0.8), p, 0, 0.47, 0);
  mesh(new THREE.CapsuleGeometry(0.21, 0.4, 3, 8), mat(shirt, 0.75), p, 0, 1.12, 0);
  mesh(new THREE.SphereGeometry(0.14, 10, 8), mat("#a5694f", 0.6), p, 0, 1.58, 0);
  if (load === "trunk") mesh(new THREE.BoxGeometry(0.75, 0.32, 0.5), mat("#3b2a1a", 0.6, 0.2), p, 0, 1.88, 0);
  else {
    mesh(new THREE.CylinderGeometry(0.42, 0.28, 0.22, 14), mat("#b08a4a", 0.9), p, 0, 1.82, 0);
    for (let i = 0; i < 5; i++) mesh(new THREE.SphereGeometry(0.11, 8, 6), mat(i % 2 ? "#f4a261" : "#e9c46a", 0.7), p, Math.cos(i * 1.3) * 0.22, 1.96, Math.sin(i * 1.3) * 0.22);
  }
  p.position.set(x, PLAT_Y, z);
  p.rotation.y = ry;
  g.add(p);
}

/** A small painted signboard (both faces). */
function signBoard(g: THREE.Object3D, key: string, text: string, sub: string, bg: string, fg: string, w: number, h: number, x: number, y: number, z: number, ry: number) {
  const tex = cachedTexture(`sign|${key}`, 256, 96, (c) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, 256, 96);
    centreText(c, text, 128, sub ? 38 : 50, 34, fg, 240);
    if (sub) centreText(c, sub, 128, 76, 22, fg, 240);
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide });
  const b = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  b.position.set(x, y, z);
  b.rotation.y = ry;
  g.add(b);
}

/** Things on a platform: stalls, a water cooler, a clock, porters and vendors. */
function platformLife(g: THREE.Group, s: number, si: number, st: Station, len: number, big: boolean) {
  const back = s * (PLAT_EDGE + 7.6);
  const face = s < 0 ? Math.PI / 2 : -Math.PI / 2;
  // Book stall.
  mesh(new THREE.BoxGeometry(1.5, 1.7, 3.2), mat("#1d4e89", 0.6), g, back, PLAT_Y + 0.85, 40);
  mesh(new THREE.BoxGeometry(1.7, 0.1, 3.6), mat("#f1c453", 0.6), g, back, PLAT_Y + 2.5, 40);
  for (let i = 0; i < 6; i++) mesh(new THREE.BoxGeometry(0.06, 0.32, 0.24), mat(["#e63946", "#2a9d8f", "#e9c46a", "#f4f1de", "#457b9d", "#8338ec"][i], 0.6), g, back - s * 0.78, PLAT_Y + 1.2 + (i % 2) * 0.36, 39 + i * 0.32);
  signBoard(g, "books", "BOOKS", "पुस्तकें • पेपर", "#1d4e89", "#ffffff", 2.6, 0.95, back - s * 0.86, PLAT_Y + 2.05, 40, face);
  // Water cooler.
  mesh(new THREE.BoxGeometry(0.9, 1.3, 1.6), mat("#c8ccd0", 0.25, 0.85), g, back, PLAT_Y + 0.65, -62);
  for (let k = 0; k < 3; k++) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 6), mat("#9aa0a6", 0.3, 0.9), g, back - s * 0.5, PLAT_Y + 0.95, -62.5 + k * 0.5).rotation.z = Math.PI / 2;
  signBoard(g, "water", "पीने का पानी", "DRINKING WATER", "#0b6e4f", "#ffffff", 1.8, 0.65, back - s * 0.46, PLAT_Y + 1.75, -62, face);
  // Fruit cart.
  mesh(new THREE.BoxGeometry(1.2, 0.55, 2.2), mat("#7a4a26", 0.8), g, back - s * 2.4, PLAT_Y + 0.85, 12);
  for (const dz of [-0.8, 0.8]) mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), mat("#222", 0.6), g, back - s * 2.4 - s * 0.62, PLAT_Y + 0.32, 12 + dz).rotation.z = Math.PI / 2;
  for (let i = 0; i < 14; i++) mesh(new THREE.SphereGeometry(0.12, 8, 6), mat(["#f4a261", "#e9c46a", "#d62828", "#90be6d"][i % 4], 0.7), g, back - s * 2.4 + (hash(i, 61) - 0.5) * 0.9, PLAT_Y + 1.2, 12 + (hash(i, 62) - 0.5) * 1.8);
  // Clock hanging under the canopy.
  if (si === 0) {
    const face2 = cachedTexture("pf-clock", 128, 128, (c) => {
      c.fillStyle = "#fdfdf8";
      c.beginPath();
      c.arc(64, 64, 62, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = "#111";
      c.lineWidth = 6;
      c.stroke();
      c.lineWidth = 3;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        c.beginPath();
        c.moveTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50);
        c.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58);
        c.stroke();
      }
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(64, 64);
      c.lineTo(64, 26);
      c.moveTo(64, 64);
      c.lineTo(92, 74);
      c.stroke();
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshStandardMaterial({ map: face2, roughness: 0.4, side: THREE.DoubleSide }));
    disc.position.set(s * (PLAT_EDGE + 3.4), PLAT_Y + 3.7, 0);
    disc.rotation.y = face;
    g.add(disc);
    mesh(new THREE.BoxGeometry(0.05, 0.9, 0.05), mat("#333"), g, s * (PLAT_EDGE + 3.4), PLAT_Y + 4.25, 0);
  }
  // Porters in red with trunks on their heads, and a vendor with a basket.
  const n = big ? 3 : 1;
  for (let i = 0; i < n; i++) carrier(g, s * (PLAT_EDGE + 2.5 + hash(i, 71 + si) * 4), (hash(i, 72 + si) - 0.5) * (len - 60), face + (hash(i, 73) - 0.5), "#c1272d", "trunk");
  carrier(g, s * (PLAT_EDGE + 3 + hash(st.km, 74) * 3), (hash(st.km, 75 + si) - 0.5) * (len - 80), face + 0.6, "#f1f1f1", "basket");
}

/** A siding beside a big station with a rake of wagons standing in it. */
function siding(g: THREE.Group, st: Station, len: number) {
  const x = 30;
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.8, len + 120, 1, Math.ceil((len + 120) / 5)), mat("#6f675d", 0.95));
  bed.rotation.x = -Math.PI / 2;
  bed.position.set(x, 0.012, 0);
  bed.receiveShadow = true;
  g.add(bed);
  for (const dx of [-GAUGE, GAUGE]) mesh(new THREE.BoxGeometry(0.08, 0.16, len + 120, 1, 1, Math.ceil((len + 120) / 5)), mat("#9ba1a8", 0.35, 0.8), g, x + dx, 0.1, 0).castShadow = false;
  const tankers = hash(st.km, 81) > 0.6;
  const n = Math.floor((len - 40) / 11.2);
  const body = tankers ? mat("#2b2b2b", 0.5, 0.3) : mat(hash(st.km, 82) > 0.5 ? "#6b3a2a" : "#3d4b5c", 0.8);
  for (let i = 0; i < n; i++) {
    const z = -len / 2 + 20 + i * 11.2;
    mesh(new THREE.BoxGeometry(2.6, 0.35, 10.4), mat("#222", 0.7, 0.4), g, x, 1.0, z);
    if (tankers) mesh(new THREE.CylinderGeometry(1.35, 1.35, 9.6, 16), body, g, x, 2.6, z).rotation.x = Math.PI / 2;
    else mesh(new THREE.BoxGeometry(3.1, 2.9, 10.2), body, g, x, 2.65, z);
    for (const dz of [-3.6, 3.6]) mesh(new THREE.BoxGeometry(2.2, 0.6, 2.2), mat("#1a1a1a", 0.7, 0.5), g, x, 0.55, z + dz);
  }
}

/** A manned level crossing: road, lifting barriers, a gatekeeper's hut and traffic queued on both sides. */
interface CrossingView {
  g: THREE.Group;
  booms: { pivot: THREE.Group; sign: number }[];
  angle: number;
  vehicles: THREE.Group;
}

function vehicle(kind: number, color: string) {
  const v = new THREE.Group();
  const wheel = (x: number, z: number, r = 0.33) => (mesh(new THREE.CylinderGeometry(r, r, 0.22, 12), mat("#151515", 0.7), v, x, r, z).rotation.x = Math.PI / 2);
  if (kind === 0) {
    // Car.
    mesh(new THREE.BoxGeometry(4.1, 0.75, 1.75), mat(color, 0.35, 0.5), v, 0, 0.72, 0);
    mesh(new THREE.BoxGeometry(2.1, 0.62, 1.6), mat("#2d3a46", 0.2, 0.6), v, -0.2, 1.38, 0);
    for (const x of [-1.3, 1.3]) for (const z of [-0.82, 0.82]) wheel(x, z);
    return { v, len: 4.1 };
  }
  if (kind === 1) {
    // Auto-rickshaw: green and yellow, black hood.
    mesh(new THREE.BoxGeometry(2.5, 0.8, 1.35), mat("#2a9d4b", 0.5), v, 0, 0.75, 0);
    mesh(new THREE.BoxGeometry(1.9, 0.12, 1.4), mat("#111", 0.8), v, -0.2, 1.75, 0);
    mesh(new THREE.BoxGeometry(0.4, 0.6, 1.35), mat("#f2c811", 0.5), v, 1.1, 1.4, 0);
    wheel(1.05, 0, 0.26);
    for (const z of [-0.6, 0.6]) wheel(-0.8, z, 0.26);
    return { v, len: 2.5 };
  }
  if (kind === 2) {
    // Motorbike and rider.
    mesh(new THREE.BoxGeometry(1.8, 0.35, 0.3), mat(color, 0.4, 0.5), v, 0, 0.62, 0);
    for (const x of [-0.7, 0.7]) wheel(x, 0, 0.3);
    mesh(new THREE.CapsuleGeometry(0.2, 0.45, 3, 8), mat(SHIRTS[Math.floor(hash(color.length, 3) * SHIRTS.length)], 0.7), v, -0.15, 1.35, 0);
    mesh(new THREE.SphereGeometry(0.17, 10, 8), mat("#c1121f", 0.3, 0.3), v, -0.1, 1.85, 0);
    return { v, len: 2.0 };
  }
  // Truck: painted cab and a tarpaulin-covered load.
  mesh(new THREE.BoxGeometry(1.8, 2.0, 2.3), mat("#e76f51", 0.5), v, 3.1, 1.45, 0);
  mesh(new THREE.BoxGeometry(5.2, 2.3, 2.4), mat("#3a5a40", 0.85), v, -0.6, 1.75, 0);
  for (const x of [-2.4, 0.6, 3.1]) for (const z of [-1.05, 1.05]) wheel(x, z, 0.45);
  return { v, len: 7.2 };
}

function buildCrossing(): CrossingView {
  const g = new THREE.Group();
  const road = new THREE.Mesh(new THREE.PlaneGeometry(170, 7), mat("#4a4a4f", 0.95));
  road.rotation.x = -Math.PI / 2;
  road.position.set(7, 0.035, 0);
  road.receiveShadow = true;
  g.add(road);
  for (let x = -75; x < 90; x += 6) if (x < -6 || x > DOWN_X + 6) mesh(new THREE.BoxGeometry(2.6, 0.01, 0.15), mat("#f0f0f0", 0.6), g, x, 0.045, 0).castShadow = false;
  // Barriers: a post and a striped boom each side, lifted when the road is open.
  const stripe = cachedTexture("lc-boom", 128, 16, (c) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = i % 2 ? "#ffffff" : "#d62828";
      c.fillRect(i * 16, 0, 16, 16);
    }
  });
  const boomMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.5 });
  const booms: CrossingView["booms"] = [];
  for (const [x, z0, sign] of [
    [-6, -4.3, 1],
    [DOWN_X + 6, 4.3, -1],
  ] as [number, number, number][]) {
    mesh(new THREE.BoxGeometry(0.4, 1.3, 0.4), mat("#e9e5dc", 0.6), g, x, 0.65, z0 - sign * 0.3);
    const pivot = new THREE.Group();
    pivot.position.set(x, 1.15, z0);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 8.8), boomMat);
    boom.position.z = sign * 4.4;
    pivot.add(boom);
    mesh(new THREE.BoxGeometry(0.3, 0.3, 0.8), mat("#444", 0.6), pivot, 0, 0, -sign * 0.45);
    g.add(pivot);
    booms.push({ pivot, sign });
  }
  // Gatekeeper's hut with its board, and the gateman.
  mesh(new THREE.BoxGeometry(2.6, 2.4, 2.6), mat("#f1e6c8", 0.85), g, -10, 1.2, -7.5);
  const r = mesh(new THREE.ConeGeometry(2.3, 1.1, 4), mat("#9b2c2c", 0.8), g, -10, 2.95, -7.5);
  r.rotation.y = Math.PI / 4;
  signBoard(g, "lc-gate", "LC GATE", "समपार फाटक", "#ffd60a", "#111111", 2.2, 0.8, -8.65, 1.9, -7.5, Math.PI / 2);
  carrier(g, -8.2, -5.2, Math.PI / 2, "#264653", "basket");
  // The gateman carries no basket: hide it.
  const gm = g.children[g.children.length - 1];
  gm.children.slice(3).forEach((c) => (c.visible = false));
  gm.position.y = 0;
  const vehicles = new THREE.Group();
  g.add(vehicles);
  // West side waits heading east on the left of the road; east side heading west.
  const colors = ["#e63946", "#f1faee", "#1d3557", "#ffb703", "#8d99ae", "#2a9d8f", "#6d597a"];
  for (const side of [-1, 1]) {
    let x = side < 0 ? -10 : DOWN_X + 10;
    for (let i = 0; i < 5; i++) {
      const kind = Math.floor(hash(i + (side > 0 ? 9 : 0), 91) * 4.6) % 4;
      const { v, len } = vehicle(kind, colors[Math.floor(hash(i, 92 + side) * colors.length)]);
      x += side * (len / 2);
      v.position.set(x, 0.035, side < 0 ? -1.7 : 1.7);
      v.rotation.y = side < 0 ? 0 : Math.PI;
      // Bikes squeeze in beside the car in front.
      x += side * (len / 2 + 1.4);
      vehicles.add(v);
    }
  }
  return { g, booms, angle: 0, vehicles };
}

/** The W/L board where the driver sounds the horn. */
function buildWhistleBoard() {
  const g = new THREE.Group();
  const tex = cachedTexture("wl-board", 128, 128, (c) => {
    c.fillStyle = "#111";
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = "#ffd60a";
    c.fillRect(6, 6, 116, 116);
    centreText(c, "W/L", 64, 52, 46, "#111", 110);
    centreText(c, "सी/फा", 64, 100, 26, "#111", 110);
  });
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
  b.position.y = 2.4;
  g.add(b);
  mesh(new THREE.BoxGeometry(0.08, 2.4, 0.08), mat("#333"), g, 0, 1.2, -0.06);
  return g;
}

/** CSMT: Gothic stone facade, turrets and the central dome with the statue on top. */
function buildCsmt() {
  const stoneTex = repeatTex("csmt-stone", 256, 256, 6, 3, (c) => {
    c.fillStyle = "#c9a27a";
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = "#b5523b";
    for (let y = 0; y < 256; y += 64) c.fillRect(0, y + 58, 256, 6);
    for (let y = 8; y < 250; y += 64) {
      for (let x = 10; x < 250; x += 40) {
        c.fillStyle = "#5c4a3a";
        c.beginPath();
        c.moveTo(x, y + 44);
        c.lineTo(x, y + 18);
        c.quadraticCurveTo(x + 12, y, x + 24, y + 18);
        c.lineTo(x + 24, y + 44);
        c.closePath();
        c.fill();
      }
    }
  });
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.85 });
  const csmt = new THREE.Group();
  mesh(new THREE.BoxGeometry(90, 20, 22), stone, csmt, 0, 10, 0);
  mesh(new THREE.BoxGeometry(20, 28, 16), stone, csmt, 0, 14, 2);
  mesh(new THREE.CylinderGeometry(7, 7.5, 7, 16), stone, csmt, 0, 31.5, 2);
  mesh(new THREE.SphereGeometry(7.2, 22, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat("#8a9a8a", 0.6, 0.3), csmt, 0, 35, 2);
  mesh(new THREE.CylinderGeometry(0.35, 0.7, 6, 8), mat("#8a9a8a", 0.6, 0.3), csmt, 0, 44, 2);
  mesh(new THREE.SphereGeometry(0.8, 10, 8), mat("#d9c9a0", 0.5, 0.4), csmt, 0, 47.6, 2);
  for (const x of [-44, -22, 22, 44]) {
    mesh(new THREE.CylinderGeometry(1.6, 1.8, 26, 10), stone, csmt, x, 13, 11);
    mesh(new THREE.ConeGeometry(2.1, 6, 10), mat("#7a6a5a", 0.7), csmt, x, 29, 11);
  }
  const nameTex = cachedTexture("csmt-name2", 1024, 96, (c) => {
    c.fillStyle = "#2b2016";
    c.fillRect(0, 0, 1024, 96);
    centreText(c, "छत्रपती शिवाजी महाराज टर्मिनस • CHHATRAPATI SHIVAJI MAHARAJ TERMINUS", 512, 50, 34, "#f2d38a", 990);
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(40, 3.8), new THREE.MeshStandardMaterial({ map: nameTex }));
  board.position.set(0, 17, 11.05);
  csmt.add(board);
  for (let x = -36; x <= 36; x += 9) {
    if (Math.abs(x) < 8) continue;
    mesh(new THREE.BoxGeometry(4, 6, 0.4), mat("#2b2016", 0.9), csmt, x, 3, 11.05).castShadow = false;
  }
  return csmt;
}

/** A station building behind the platform on the long-distance routes: cream walls, a tiled roof, the name. */
function stationHouse(st: Station) {
  const g = new THREE.Group();
  const wall = mat("#efe0c0", 0.85);
  const roof = mat("#8c3b2a", 0.8);
  mesh(new THREE.BoxGeometry(10, 7, 40), wall, g, 0, 3.5, 0);
  const r = mesh(new THREE.CylinderGeometry(6.2, 6.2, 41, 3, 1), roof, g, 0, 7.9, 0);
  r.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  r.scale.set(1, 1, 0.45);
  for (let z = -16; z <= 16; z += 4) mesh(new THREE.BoxGeometry(0.1, 2.2, 1.4), mat("#5a3a24", 0.7), g, -5.02, 2.2, z).castShadow = false;
  const name = cachedTexture(`house|${st.en}`, 512, 96, (c) => {
    c.fillStyle = "#ffd60a";
    c.fillRect(0, 0, 512, 96);
    centreText(c, `${st.mr}  •  ${st.en.toUpperCase()}`, 256, 50, 36, "#111", 490);
  });
  const b = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshStandardMaterial({ map: name }));
  b.position.set(-5.05, 5.6, 0);
  b.rotation.y = -Math.PI / 2;
  g.add(b);
  return g;
}

function buildStation(st: Station, left: boolean, terminus: boolean, PLATFORM_LEN: number, emu: boolean): StationView {
  const MARKER = PLATFORM_LEN / 2 - 8;
  const g = new THREE.Group();
  const s0 = left ? -1 : 1;
  const sides = st.big || terminus ? [s0, -s0] : [s0];
  const tiles = new THREE.MeshStandardMaterial({
    map: repeatTex("plat-tiles2", 128, 128, PLAT_W / 1.5, PLATFORM_LEN / 1.5, (c) => {
      c.fillStyle = "#b5ada0";
      c.fillRect(0, 0, 128, 128);
      c.strokeStyle = "rgba(0,0,0,0.14)";
      c.lineWidth = 2;
      for (let i = 0; i <= 128; i += 64) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i, 128);
        c.moveTo(0, i);
        c.lineTo(128, i);
        c.stroke();
      }
    }),
    roughness: 0.85,
  });
  const edge = mat("#8f887c", 0.9);
  const boardMat = new THREE.MeshStandardMaterial({ map: stationBoardTex(st), roughness: 0.5 });
  // Two faces back to back, so the name reads the right way round from both sides.
  const board = (w: number, h: number) => {
    const b = new THREE.Group();
    const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), boardMat);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), boardMat);
    back.rotation.y = Math.PI;
    back.position.z = -0.02;
    mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.015), mat("#151515"), b, 0, 0, -0.01).castShadow = false;
    b.add(front, back);
    return b;
  };
  const green = mat("#2f6b4f", 0.6, 0.3);
  const roof = mat("#5d6e86", 0.6, 0.4);
  const crowd: StationView["crowd"] = [];
  sides.forEach((s, si) => {
    const cx = s * (PLAT_EDGE + PLAT_W / 2);
    mesh(new THREE.BoxGeometry(PLAT_W, PLAT_Y, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), [edge, edge, tiles, edge, edge, edge], g, cx, PLAT_Y / 2, 0).castShadow = false;
    mesh(new THREE.BoxGeometry(0.28, 0.01, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), mat("#f5c518", 0.6), g, s * (PLAT_EDGE + 0.35), PLAT_Y + 0.006, 0).castShadow = false;
    // Canopy on green pillars over the middle of the platform.
    const roofLen = PLATFORM_LEN * (st.big ? 0.8 : 0.55);
    mesh(new THREE.BoxGeometry(7, 0.22, roofLen), roof, g, s * (PLAT_EDGE + 5.2), PLAT_Y + 4.6, 0);
    for (let z = -roofLen / 2 + 6; z < roofLen / 2; z += 12) mesh(new THREE.CylinderGeometry(0.15, 0.17, 4.6, 10), green, g, s * (PLAT_EDGE + 5.6), PLAT_Y + 2.3, z);
    // Name boards hanging under the canopy, facing the track.
    for (let z = -roofLen / 2 + 15; z < roofLen / 2; z += 38) {
      const b = board(3.2, 1.06);
      b.position.set(s * (PLAT_EDGE + 2.4), PLAT_Y + 3.6, z);
      b.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(b);
    }
    // Standing name board at the near end, facing the approaching train.
    const end = board(4.6, 1.5);
    end.position.set(s * (PLAT_EDGE + 3.4), PLAT_Y + 2.6, PLATFORM_LEN / 2 - 8);
    g.add(end);
    for (const dx of [-2, 2]) mesh(new THREE.BoxGeometry(0.1, 2.6, 0.1), mat("#333"), g, s * (PLAT_EDGE + 3.4) + dx, PLAT_Y + 1.3, PLATFORM_LEN / 2 - 8.05);
    for (let z = -80; z <= 100; z += 45) mesh(new THREE.BoxGeometry(0.5, 0.08, 2.4), mat("#6b4a2b", 0.7), g, s * (PLAT_EDGE + 7.4), PLAT_Y + 0.48, z);
    platformLife(g, s, si, st, PLATFORM_LEN, !!st.big);
    if (si === 0) {
      mesh(new THREE.BoxGeometry(1.4, 1.2, 3), mat("#a0522d", 0.7), g, s * (PLAT_EDGE + 7.6), PLAT_Y + 0.6, -30);
      mesh(new THREE.BoxGeometry(1.6, 0.1, 3.4), mat("#c1272d", 0.6), g, s * (PLAT_EDGE + 7.6), PLAT_Y + 2.4, -30);
    }
    // Crowd waiting along the platform.
    const n = Math.round(((st.big ? 130 : 75) * Math.min(1.8, PLATFORM_LEN / 260)) / (si === 0 ? 1 : 2) / (emu ? 1 : 1.6));
    for (let i = 0; i < n; i++) {
      const z = (hash(i, st.km * 10 + si) - 0.5) * (PLATFORM_LEN - 30);
      const x = s * (PLAT_EDGE + 1.6 + hash(i, 7 + si) * 5.5);
      const turn = (hash(i, 9) - 0.5) * 1.2;
      crowd.push({ x, z, look: Math.floor(hash(i, 3 + si) * 4096), ry: (s < 0 ? Math.PI / 2 : -Math.PI / 2) + turn, stay: hash(i, 5 + si) < 0.18 });
    }
  });
  // 12-car stop marker (and the 9-car one), facing the cab.
  const markerTex = (n: number) =>
    cachedTexture(`car-stop|${n}`, 128, 160, (c) => {
      c.fillStyle = "#111";
      c.fillRect(0, 0, 128, 160);
      c.fillStyle = "#ffd60a";
      c.fillRect(6, 6, 116, 148);
      centreText(c, String(n), 64, 70, 76, "#111", 110);
      centreText(c, "CAR STOP", 64, 132, 18, "#111", 110);
    });
  // Engine trains: a STOP board where the engine stops.
  const stopTex = cachedTexture("engine-stop", 128, 160, (c) => {
    c.fillStyle = "#111";
    c.fillRect(0, 0, 128, 160);
    c.fillStyle = "#f4f4f2";
    c.fillRect(6, 6, 116, 148);
    centreText(c, "STOP", 64, 62, 40, "#c1121f", 110);
    centreText(c, "ENGINE", 64, 112, 20, "#111", 110);
  });
  for (const [n, z] of (emu
    ? [
        [12, -MARKER],
        [9, -MARKER + 60],
      ]
    : [[0, -MARKER]]) as [number, number][]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0), new THREE.MeshStandardMaterial({ map: n ? markerTex(n) : stopTex, roughness: 0.5 }));
    b.position.set(s0 * (PLAT_EDGE + 0.9), PLAT_Y + 2.3, z);
    g.add(b);
    // The post stands behind the board (the board faces the oncoming train).
    mesh(new THREE.BoxGeometry(0.08, 2.3, 0.08), mat("#333"), g, s0 * (PLAT_EDGE + 0.9), PLAT_Y + 1.15, z - 0.06);
    if (n === 12 || n === 0) mesh(new THREE.BoxGeometry(0.6, 0.012, 0.25), mat("#ffffff", 0.5), g, s0 * (PLAT_EDGE + 0.4), PLAT_Y + 0.01, z).castShadow = false;
  }
  // Foot overbridge across all the tracks.
  const fob = mat("#8b8f94", 0.7, 0.2);
  mesh(new THREE.BoxGeometry(48, 0.5, 3.2), fob, g, 6, 7.6, 70);
  for (const dz of [-1.5, 1.5]) mesh(new THREE.BoxGeometry(48, 1.2, 0.12), mat("#5d6e86", 0.6, 0.3), g, 6, 8.4, 70 + dz);
  mesh(new THREE.BoxGeometry(48, 0.12, 3.6), roof, g, 6, 10, 70);
  for (const x of [-16, -8, 10, 28]) mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), fob, g, x, 3.8, 70);
  const stair = mesh(new THREE.BoxGeometry(2.4, 0.3, 12), fob, g, s0 * (PLAT_EDGE + 6.5), PLAT_Y + 3.3, 78);
  stair.rotation.x = -0.55;
  if (terminus) {
    // Buffer stops just past the 12-car marker, the train shed, and (at CSMT) the heritage building.
    const buf = new THREE.Group();
    mesh(new THREE.BoxGeometry(3, 1.2, 1.2), mat("#c1272d", 0.6), buf, 0, 0.9, 0);
    for (const x of [-0.84, 0.84]) mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.6, 12), mat("#e9e5dc", 0.5), buf, x, 1.05, 0.7).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }), buf, 0, 1.7, 0.2).castShadow = false;
    const lg = glow(0xff3030, 1.6);
    lg.position.set(0, 1.7, 0.4);
    buf.add(lg);
    buf.position.set(0, 0, -(MARKER + BUFFER + 1.6));
    g.add(buf);
    const shedLen = PLATFORM_LEN + 40;
    const arch = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, shedLen, 24, 1, true, -Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({ color: "#7d8b99", roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    arch.rotation.x = Math.PI / 2;
    arch.scale.z = 0.4;
    arch.position.set(2, 8, -20);
    arch.castShadow = false;
    g.add(arch);
    for (let z = -shedLen / 2 - 20; z <= shedLen / 2 - 20; z += 20) for (const x of [-12, 16]) mesh(new THREE.BoxGeometry(0.4, 8, 0.4), mat("#3f4a55", 0.6, 0.4), g, x, 4, z);
    if (st.en === "CSMT") {
      const b = buildCsmt();
      b.position.set(4, 0, -(MARKER + 70));
      g.add(b);
    }
  }
  if (!emu) {
    // The station building: a big one at junctions, a small booking office at wayside halts.
    const h = stationHouse(st);
    if (!st.big) h.scale.set(0.6, 0.6, 0.45);
    h.position.set(s0 * (PLAT_EDGE + PLAT_W + (st.big ? 6 : 4)), 0, st.big ? 0 : -25);
    if (s0 > 0) h.rotation.y = Math.PI;
    g.add(h);
  }
  if (st.big && !terminus && !emu) siding(g, st, PLATFORM_LEN);
  // Town buildings (3models/buildings) behind the station, facing the line.
  const blocks = st.big ? 7 : 4;
  for (let i = 0; i < blocks; i++) {
    const b = model(`building${1 + Math.floor(hash(i, st.km * 3 + 1) * 4)}` as "building1");
    if (!b) break;
    const side = i % 3 === 2 ? -s0 : s0;
    const span = PLATFORM_LEN + 80;
    b.position.set(side * (40 + hash(i, st.km + 5) * 18), 0, -span / 2 + ((i + 0.5) / blocks) * span);
    b.rotation.y = (side < 0 ? Math.PI / 2 : -Math.PI / 2) + (hash(i, 9) - 0.5) * 0.3;
    g.add(b);
  }
  // The station master (3models/peoples) by the stop board, facing the line.
  const sm = model("person");
  if (sm) {
    sm.position.set(s0 * (PLAT_EDGE + 2.2), PLAT_Y, PLATFORM_LEN / 2 - 22);
    sm.rotation.y = s0 < 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(sm);
  }
  mergeStatic(g);
  // Room for the crowd and the passengers getting off.
  const people = new People(g, Math.ceil(crowd.length * 1.45) + 6);
  return { group: g, people, crowd, lastCount: -1, side: s0 };
}

// ---- signals ------------------------------------------------------------------------------

interface SignalView {
  group: THREE.Group;
  lamps: { mat: THREE.MeshBasicMaterial; glow: THREE.Sprite; on: number; off: number }[];
  /** The calling-on unit under the main head: a small white light. */
  callOn: { unit: THREE.Group; mat: THREE.MeshBasicMaterial; glow: THREE.Sprite };
}

function buildSignal(): SignalView {
  const g = new THREE.Group();
  const stripes = repeatTex("signal-post", 16, 64, 1, 6, (c) => {
    c.fillStyle = "#f7d117";
    c.fillRect(0, 0, 16, 64);
    c.fillStyle = "#111";
    c.fillRect(0, 0, 16, 32);
  });
  mesh(new THREE.CylinderGeometry(0.12, 0.14, 4.8, 10), new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.6 }), g, 0, 2.4, 0);
  for (let y = 0.4; y < 4.6; y += 0.6) mesh(new THREE.BoxGeometry(0.22, 0.12, 0.12), mat("#111"), g, 0, y, 0.12);
  mesh(new THREE.BoxGeometry(0.62, 1.95, 0.32), mat("#111", 0.6), g, 0, 5.6, 0);
  // Top to bottom: yellow, green, red, yellow (Indian 4-aspect colour light signal).
  const colors: [number, number][] = [
    [0xffc61a, 0x2a2410],
    [0x2bff6a, 0x0f2414],
    [0xff2a2a, 0x2a1010],
    [0xffc61a, 0x2a2410],
  ];
  const lamps = colors.map(([on, off], i) => {
    const y = 6.3 - i * 0.46;
    const m = new THREE.MeshBasicMaterial({ color: off, toneMapped: false });
    mesh(new THREE.CircleGeometry(0.15, 16), m, g, 0, y, 0.17).castShadow = false;
    mesh(new THREE.BoxGeometry(0.4, 0.04, 0.22), mat("#111"), g, 0, y + 0.18, 0.26).castShadow = false;
    const gl = glow(on, 1.9);
    gl.position.set(0, y, 0.3);
    g.add(gl);
    return { mat: m, glow: gl, on, off };
  });
  // Calling-on: a small head lower on the post with one white light, shown on home signals that have it.
  const unit = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.36, 0.4, 0.26), mat("#111", 0.6), unit, 0, 0, 0);
  const cm = new THREE.MeshBasicMaterial({ color: 0x2a2a2a, toneMapped: false });
  mesh(new THREE.CircleGeometry(0.09, 14), cm, unit, 0, 0, 0.14).castShadow = false;
  const cg = glow(0xffffff, 1.2);
  cg.position.set(0, 0, 0.2);
  unit.add(cg);
  unit.position.set(0, 4.25, 0);
  g.add(unit);
  return { group: g, lamps, callOn: { unit, mat: cm, glow: cg } };
}

function showAspect(s: SignalView, a: Aspect) {
  const lit = a === "G" ? [1] : a === "Y" ? [3] : a === "YY" ? [0, 3] : [2];
  s.lamps.forEach((l, i) => {
    const on = lit.includes(i);
    l.mat.color.setHex(on ? l.on : l.off);
    l.glow.visible = on;
  });
}

// ---- the scene -----------------------------------------------------------------------------

export async function createLocalScene(canvas: HTMLCanvasElement): Promise<Scene3D<LocalGame>> {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const showroom = location.hash === "#showroom";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = coarse ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  addEnvironment(renderer, scene, 0.45);
  const fog = new THREE.Fog(FOG_HILLS, 140, 1050);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(65, 1, 0.08, 2500);
  const view = { w: 1, h: 1 };

  // Sky: a cylinder of skyline that follows the camera.
  const SKY_H = 700;
  const skyMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.CylinderGeometry(900, 900, SKY_H, 48, 1, true), skyMat);
  sky.renderOrder = -1;
  // The skyline follows the camera; it is not part of the bent world.
  sky.userData.noBend = true;
  scene.add(sky);
  let evening: boolean | null = null;

  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x7d7262, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // The four tracks (the land around them is the terrain, built with the town scenery). The ballast texture
  // scrolls with the train.
  const world = new THREE.Group();
  scene.add(world);
  const TRACK_LEN = 2600;
  const TRACK_MID = -TRACK_LEN / 2 + 500;
  const SLEEPER_TILE = 2.4;
  const ballastTex = repeatTex("local-ballast3", 256, 512, 1, TRACK_LEN / SLEEPER_TILE, (c) => {
    // Broken granite: a dark gap colour, then stones, each lit on top and shaded underneath.
    c.fillStyle = "#3e3934";
    c.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 2600; i++) {
      const x = hash(i, 9) * 256;
      const y = hash(i, 10) * 512;
      const r = 3 + hash(i, 11) * 4.5;
      const v = 88 + hash(i, 12) * 70;
      const warm = hash(i, 13) * 14;
      c.fillStyle = `rgb(${v + warm},${v + warm * 0.6},${v - 6})`;
      c.beginPath();
      c.ellipse(x, y, r, r * (0.6 + hash(i, 14) * 0.4), hash(i, 15) * 3, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.18)";
      c.beginPath();
      c.ellipse(x - r * 0.2, y - r * 0.25, r * 0.5, r * 0.3, 0, 0, Math.PI * 2);
      c.fill();
    }
    // Brake dust: a rust-brown stain between the rails.
    const dust = c.createLinearGradient(0, 0, 256, 0);
    dust.addColorStop(0.2, "rgba(110,60,30,0)");
    dust.addColorStop(0.5, "rgba(110,60,30,0.28)");
    dust.addColorStop(0.8, "rgba(110,60,30,0)");
    c.fillStyle = dust;
    c.fillRect(0, 0, 256, 512);
  });
  const ballastMat = new THREE.MeshStandardMaterial({ map: ballastTex, bumpMap: ballastTex, bumpScale: 2.5, roughness: 0.95 });
  const shoulderMat = new THREE.MeshStandardMaterial({ map: ballastTex, bumpMap: ballastTex, bumpScale: 2.5, roughness: 0.95, color: "#d8d0c4" });
  /** Rail: the polished running surface on top, rust on the web and foot. */
  const railMat = [mat("#d9dee4", 0.18, 0.95), mat("#6a4a36", 0.75, 0.35), mat("#5e4130", 0.8, 0.3)];
  const wireMat = mat("#3a3a3a", 0.5, 0.6);
  // A flat-bottom rail: head, web and foot, in 4 m sections so it can follow real curves (curves.ts). Its top
  // is at 0.18, where the wheels run.
  const railPart = (w: number, h: number, y: number) => new THREE.BoxGeometry(w, h, TRACK_LEN, 1, 1, TRACK_LEN / 4).translate(0, y, 0);
  const railGeo = mergeGeometries([railPart(0.072, 0.045, 0.1575), railPart(0.02, 0.1, 0.085), railPart(0.14, 0.02, 0.035)], true)!;
  // Concrete sleepers with their four rail clips, one instanced mesh per track. The sleepers sit at fixed
  // places in the group, and the group slides by the train's position modulo the spacing.
  const SLEEPER = 0.6;
  const AHEAD = 520;
  const BEHIND = 640;
  const sleeperGeo = mergeGeometries(
    [new THREE.BoxGeometry(2.6, 0.12, 0.24).translate(0, -0.02, 0), ...[-GAUGE - 0.1, -GAUGE + 0.1, GAUGE - 0.1, GAUGE + 0.1].map((x) => new THREE.BoxGeometry(0.06, 0.05, 0.12).translate(x, 0.055, 0))],
    true,
  )!;
  const sleeperMats = [mat("#a29d94", 0.9), mat("#2b2d31", 0.5, 0.5), mat("#2b2d31", 0.5, 0.5), mat("#2b2d31", 0.5, 0.5), mat("#2b2d31", 0.5, 0.5)];
  const sleeperGroups: THREE.Group[] = [];
  /** The two fast lines (Mumbai only): beds, rails and wires, hidden on 2-track routes. */
  const fastLines: THREE.Object3D[] = [];
  for (const x of [0, DOWN_X, ...FAST_X]) {
    const before = world.children.length;
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.8, TRACK_LEN, 1, TRACK_LEN / 5), ballastMat);
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(x, 0.01, TRACK_MID);
    bed.receiveShadow = true;
    world.add(bed);
    // Ballast shoulders sloping down to the ground on both sides.
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, TRACK_LEN, 1, TRACK_LEN / 5), shoulderMat);
      sh.rotation.set(-Math.PI / 2, 0, 0);
      sh.rotateY(s * 0.14);
      sh.position.set(x + s * 2.33, -0.05, TRACK_MID);
      sh.receiveShadow = true;
      world.add(sh);
    }
    for (const dx of [-GAUGE, GAUGE]) mesh(railGeo, railMat, world, x + dx, 0, TRACK_MID).castShadow = false;
    const n = Math.round((AHEAD + BEHIND) / SLEEPER);
    const sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMats, n);
    const tmp = new THREE.Object3D();
    const shade = new THREE.Color();
    for (let i = 0; i < n; i++) {
      tmp.position.set(0, 0, -AHEAD + i * SLEEPER);
      tmp.updateMatrix();
      sleepers.setMatrixAt(i, tmp.matrix);
      // Concrete weathers unevenly.
      const k = 0.86 + hash(i, x + 3) * 0.16;
      sleepers.setColorAt(i, shade.setRGB(k, k * 0.99, k * 0.97));
    }
    sleepers.receiveShadow = true;
    sleepers.frustumCulled = false;
    const sg = new THREE.Group();
    sg.position.x = x;
    sg.add(sleepers);
    world.add(sg);
    sleeperGroups.push(sg);
    // Contact and catenary wires.
    mesh(new THREE.BoxGeometry(0.03, 0.03, TRACK_LEN, 1, 1, TRACK_LEN / 10), wireMat, world, x, WIRE_Y, TRACK_MID).castShadow = false;
    mesh(new THREE.BoxGeometry(0.02, 0.02, TRACK_LEN, 1, 1, TRACK_LEN / 10), wireMat, world, x, WIRE_Y + 1.1, TRACK_MID).castShadow = false;
    if (FAST_X.includes(x)) fastLines.push(...world.children.slice(before));
  }
  // Thane creek water (shown only on that stretch).
  const waterMat = waterMaterial();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(220, 1), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(-118, -0.06, 0);
  water.receiveShadow = true;
  const city = new THREE.Group();
  world.add(city);
  city.add(water);
  // The terrain: rebuilt with the town scenery and sliding with it.
  const land = new Land(city, coarse);
  let cityBase = Number.NaN;
  let cityKey = "";

  // Overhead masts every 60 m, as a pool that walks with the train.
  const MAST_GAP = 60;
  const steel = mat("#8b9097", 0.6, 0.5);
  const makeMast = (four: boolean) => {
    const m = new THREE.Group();
    mesh(new THREE.BoxGeometry(0.3, 7.4, 0.3), steel, m, -3.3, 3.7, 0);
    mesh(new THREE.BoxGeometry(3.6, 0.1, 0.1), steel, m, -1.5, WIRE_Y + 1.1, 0).castShadow = false;
    mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), steel, m, 0, WIRE_Y + 0.55, 0).castShadow = false;
    if (four) {
      for (const x of [DOWN_X - 3, FAST_X[1] + 3]) mesh(new THREE.BoxGeometry(0.35, 8, 0.35), steel, m, x, 4, 0);
      mesh(new THREE.BoxGeometry(FAST_X[1] - DOWN_X + 6, 0.45, 0.3), steel, m, (DOWN_X + FAST_X[1]) / 2, 7.8, 0);
    } else {
      // Two-track line: a mast on the far side with its own arm over the other line.
      mesh(new THREE.BoxGeometry(0.3, 7.4, 0.3), steel, m, DOWN_X + 3.3, 3.7, 0);
      mesh(new THREE.BoxGeometry(3.6, 0.1, 0.1), steel, m, DOWN_X + 1.5, WIRE_Y + 1.1, 0).castShadow = false;
      mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), steel, m, DOWN_X, WIRE_Y + 0.55, 0).castShadow = false;
    }
    world.add(mergeStatic(m));
    return m;
  };
  const masts4 = Array.from({ length: 32 }, () => makeMast(true));
  const masts2 = Array.from({ length: 32 }, () => makeMast(false));

  // City: instanced buildings with rooftop water tanks, hutments by the line, walls, trees and hills.
  const winTex = cachedTexture("local-windows", 128, 256, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 128, 256);
    for (let y = 10; y < 250; y += 24) {
      for (let x = 8; x < 124; x += 20) {
        c.fillStyle = hash(x, y) > 0.8 ? "#7c8692" : "#4a5562";
        c.fillRect(x, y, 12, 13);
        c.fillStyle = "rgba(0,0,0,0.12)";
        c.fillRect(x - 2, y + 14, 16, 3);
      }
    }
    for (let i = 0; i < 18; i++) {
      c.fillStyle = "rgba(60,60,50,0.12)";
      c.fillRect(hash(i, 4) * 128, 0, 3 + hash(i, 5) * 6, 256);
    }
  });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  unitBox.translate(0, 0.5, 0);
  const buildings = new Scatter(unitBox, new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.85 }), 520, city, false);
  const tanks = new Scatter(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 10).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 520, city, false);
  const huts = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 360, city, false);
  const tarps = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.7 }), 360, city, false);
  const walls = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 260, city, false);
  const trees = new Scatter(broadleafGeometry(coarse ? 3 : 5, 1), treeMaterial(), 1100, city, !coarse);
  /** Forest on the hillsides: simpler trees, many of them. */
  const forest = new Scatter(farTreeGeometry(), plainMaterial(), coarse ? 1400 : 2600, city, false);
  const tint = (a: number, b: number) => TREE_TINTS[Math.floor(hash(a, b) * TREE_TINTS.length)];
  // Plains: fields; ghat: rock cuttings and waterfalls.
  const fields = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 1 }), 260, city, false);
  const rocks = new Scatter(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), 320, city, false);
  const falls = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.2, emissive: new THREE.Color(0x445566), transparent: true, opacity: 0.85 }), 24, city, false);
  const FIELD = ["#6f9a3c", "#8fae4a", "#c9b45a", "#7c8f3a", "#a8a04c", "#5f8a3a", "#b98f52"];
  const ROCK = ["#6b5f52", "#7a6c5c", "#5c5348", "#857563"];
  const BUILD = ["#efe8dc", "#e9dcc6", "#f2d4c9", "#cfdbe6", "#d8d5cf", "#f4e3c3", "#cbd5c0", "#e7c9b0", "#bfc6cc"];
  const HUT = ["#8fa0b5", "#c9b79c", "#a3755a", "#d6cfc2", "#7f8f6a", "#b0b7bd"];
  const TARP = ["#1f5fbf", "#2a6fd6", "#3a3a3a", "#1f5fbf", "#6b7b8c", "#c1272d"];
  // Konkan: coconut palms, laterite cuttings, paddy, whitewashed houses under red Mangalore tiles.
  const palmTrunks = new Scatter(palmTrunkGeometry(), plainMaterial(), 900, city, !coarse);
  const palmCrowns = new Scatter(palmCrownGeometry(), crownMaterial(), 900, city, !coarse);
  /** A coconut palm h metres tall at (x, y, z), turned by ry: the crown sits on the leaning top of the trunk. */
  const palm = (x: number, y: number, z: number, h: number, r: number, ry: number, k: number) => {
    palmTrunks.add(x, y, z, 1, h, 1, tint(k, 1), ry);
    palmCrowns.add(x + PALM_LEAN * Math.cos(ry), y + h, z - PALM_LEAN * Math.sin(ry), r, r * 0.85, r, tint(k, 2), ry + hash(k, 3) * 2);
  };
  const PADDY = ["#6f9a3c", "#7ba844", "#5f8c35", "#86a64e", "#577f30"];
  const LATERITE = ["#9c4f2e", "#b0603a", "#8a4a2c", "#a4583a"];
  const KHOUSE = ["#efe6d4", "#e8d8b8", "#d9a06b", "#f2ece0", "#c98d5f"];
  const KROOF = ["#a9472c", "#b85a35", "#9a3f27", "#b24e30"];

  // Track-side boards and signals.
  const speedBoards = Array.from({ length: 5 }, () => {
    const g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshStandardMaterial({ roughness: 0.5 }));
    face.position.y = 3;
    g.add(face);
    mesh(new THREE.BoxGeometry(0.08, 3, 0.08), mat("#333"), g, 0, 1.5, -0.05);
    world.add(g);
    return { g, face, lim: -1 };
  });
  const kmPosts = Array.from({ length: 6 }, () => {
    const g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4), new THREE.MeshStandardMaterial({ roughness: 0.6 }));
    face.position.y = 1.3;
    g.add(face);
    mesh(new THREE.BoxGeometry(0.08, 1.1, 0.08), mat("#555"), g, 0, 0.55, -0.03);
    world.add(g);
    return { g, face, km: -1 };
  });
  const signals = Array.from({ length: 6 }, () => {
    const s = buildSignal();
    world.add(s.group);
    return s;
  });

  // Tunnels: a lining round each line, stone portals at both ends and the hill over the top.
  const tunnelMat = mat("#2c2a27", 0.95);
  const portalTex = repeatTex("tunnel-portal", 128, 128, 4, 2, (c) => {
    c.fillStyle = "#857a69";
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "rgba(0,0,0,0.25)";
    for (let y = 0; y < 128; y += 16) {
      for (let x = (y / 16) % 2 ? 0 : 16; x < 128; x += 32) c.strokeRect(x, y, 32, 16);
    }
  });
  const portalMat = new THREE.MeshStandardMaterial({ map: portalTex, roughness: 0.9 });
  const hillMat = new THREE.MeshStandardMaterial({ color: "#4f7a34", roughness: 1, flatShading: true });
  const tunnels = Array.from({ length: 3 }, () => {
    const t = new THREE.Group();
    const lining = new THREE.Group();
    for (const x of [0, DOWN_X]) {
      for (const dx of [-2.7, 2.7]) mesh(new THREE.BoxGeometry(0.6, 7, 1), tunnelMat, lining, x + dx, 3.5, 0);
      mesh(new THREE.BoxGeometry(6, 0.6, 1), tunnelMat, lining, x, 7.2, 0);
    }
    t.add(lining);
    const portals = [0, 1].map(() => {
      const p = new THREE.Group();
      mesh(new THREE.BoxGeometry(DOWN_X + 12, 11, 1.2), portalMat, p, DOWN_X / 2, 5.5, 0);
      for (const x of [0, DOWN_X]) mesh(new THREE.BoxGeometry(5.0, 7.2, 1.3), tunnelMat, p, x, 3.6, 0).castShadow = false;
      t.add(p);
      return p;
    });
    const hill = mesh(new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0), hillMat, t, DOWN_X / 2, 0, 0);
    hill.castShadow = false;
    world.add(t);
    return { t, lining, portals, hill };
  });

  // River bridges: steel Warren through-trusses over each line, on piers, with the river across the land.
  const SPAN = 30;
  const TRUSS_H = 7.3;
  const trussMat = mat("#56606b", 0.6, 0.5);
  const pierMat = mat("#a8a196", 0.9);
  const riverMat = waterMat;
  /** A straight member between two points in the y-z plane. */
  const strut = (parent: THREE.Object3D, x: number, y0: number, z0: number, y1: number, z1: number, w: number) => {
    const dy = y1 - y0;
    const dz = z1 - z0;
    const m = mesh(new THREE.BoxGeometry(w, w, Math.hypot(dy, dz)), trussMat, parent, x, (y0 + y1) / 2, (z0 + z1) / 2);
    m.rotation.x = Math.atan2(-dy, dz);
    return m;
  };
  const makeSpan = () => {
    const sp = new THREE.Group();
    const P = SPAN / 5;
    for (const x of [0, DOWN_X]) {
      for (const dx of [-2.45, 2.45]) {
        const X = x + dx;
        mesh(new THREE.BoxGeometry(0.32, 0.6, SPAN), trussMat, sp, X, 0.3, -SPAN / 2);
        mesh(new THREE.BoxGeometry(0.32, 0.4, SPAN - P), trussMat, sp, X, TRUSS_H, -SPAN / 2);
        for (let i = 0; i < 5; i++) {
          strut(sp, X, 0.5, -i * P, TRUSS_H, -(i + 0.5) * P, 0.26);
          strut(sp, X, TRUSS_H, -(i + 0.5) * P, 0.5, -(i + 1) * P, 0.26);
        }
      }
      // Top bracing over the line, clear of the wires.
      for (let i = 0; i < 5; i++) mesh(new THREE.BoxGeometry(4.9, 0.18, 0.18), trussMat, sp, x, TRUSS_H, -(i + 0.5) * P).castShadow = false;
    }
    // Pier at the start of the span, standing in the river.
    mesh(new THREE.BoxGeometry(DOWN_X + 9, 1.1, 2.6), pierMat, sp, DOWN_X / 2, -0.56, 0);
    return mergeStatic(sp);
  };
  const bridges = Array.from({ length: 2 }, () => {
    const b = new THREE.Group();
    const river = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), riverMat);
    river.rotation.x = -Math.PI / 2;
    // A sheet of water at river level across the valley: it shows only where the land dips below it.
    river.position.set(DOWN_X / 2, WATER_Y, 0);
    river.scale.set(1950, 1, 1);
    river.receiveShadow = true;
    b.add(river);
    const spans = Array.from({ length: 16 }, () => {
      const sp = makeSpan();
      b.add(sp);
      return sp;
    });
    // The pier at the far bank.
    const end = mesh(new THREE.BoxGeometry(DOWN_X + 9, 1.1, 2.6), pierMat, b, DOWN_X / 2, -0.56, 0);
    world.add(b);
    return { b, river, spans, end };
  });

  // Dudhsagar: a waterfall in tiers down a cliff beside the line, the water streaming.
  const fallsTex = repeatTex("dudhsagar-water", 128, 256, 1, 2, (c) => {
    c.clearRect(0, 0, 128, 256);
    // Three broad strands of white water, streaked.
    for (const [x0, w] of [
      [6, 34],
      [48, 30],
      [88, 34],
    ]) {
      c.fillStyle = "rgba(240,248,252,0.75)";
      c.fillRect(x0, 0, w, 256);
    }
    for (let i = 0; i < 420; i++) {
      const x = hash(i, 31) * 128;
      c.fillStyle = hash(i, 36) > 0.4 ? `rgba(255,255,255,${0.5 + hash(i, 32) * 0.5})` : "rgba(170,195,210,0.5)";
      c.fillRect(x, hash(i, 33) * 256, 1 + hash(i, 34) * 3, 20 + hash(i, 35) * 70);
    }
  });
  const fallsMat = new THREE.MeshStandardMaterial({ map: fallsTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: new THREE.Color(0x8899aa), emissiveMap: fallsTex, roughness: 0.3 });
  const bigFalls = new THREE.Group();
  {
    // The cliff stands beyond the bridge on the left, its face turned towards the approaching train; the stream
    // runs from the pool at its foot down to the river under the bridge.
    const set = new THREE.Group();
    set.rotation.y = -Math.PI / 4;
    set.position.set(-9.6, 0, -39.6);
    bigFalls.add(set);
    const stream = new THREE.Mesh(new THREE.PlaneGeometry(26, 84), riverMat);
    stream.rotation.x = -Math.PI / 2;
    stream.position.set(-45, -0.065, -38);
    bigFalls.add(stream);
    const cliff = mesh(new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0), mat("#56604a", 1), set, -125, -2, 0);
    cliff.scale.set(75, 170, 70);
    cliff.castShadow = false;
    // The face leans back with the cliff: atan(75 / 170) for this cone.
    const lean = new THREE.Group();
    lean.position.set(-82, 80, 0);
    lean.rotation.z = Math.atan(75 / 170);
    set.add(lean);
    for (const [w, y, x] of [
      [44, 0, 4],
      [30, -10, 5],
    ] as const) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, 180), fallsMat);
      sheet.rotation.y = Math.PI / 2;
      sheet.position.set(x, y, 0);
      lean.add(sheet);
    }
    // Spray at the foot.
    for (let i = 0; i < 4; i++) {
      const s = glow(0xffffff, 26 + i * 6);
      s.position.set(-48 - i * 4, 6 + i * 3, (i - 1.5) * 9);
      (s.material as THREE.SpriteMaterial).opacity = 0.35;
      (s.material as THREE.SpriteMaterial).blending = THREE.NormalBlending;
      set.add(s);
    }
    bigFalls.visible = false;
    world.add(bigFalls);
  }

  // Stations, built when they come near.
  const stations = new Map<string, StationView>();
  // Level crossings and their whistle boards, reused as the train moves on.
  const crossings = Array.from({ length: 3 }, () => {
    const c = buildCrossing();
    c.g.visible = false;
    world.add(c.g);
    return c;
  });
  const whistles = Array.from({ length: 3 }, () => {
    const b = buildWhistleBoard();
    b.visible = false;
    world.add(b);
    return b;
  });
  // Track work under a caution order: the caution board a little before it, gangmen in orange by the line, and
  // the termination board after it.
  const cautionBoard = (text: string, sub: string) => {
    const b = new THREE.Group();
    const tex = cachedTexture(`caution|${text}`, 128, 128, (c) => {
      c.fillStyle = "#111";
      c.fillRect(0, 0, 128, 128);
      c.fillStyle = "#ffd60a";
      c.fillRect(6, 6, 116, 116);
      centreText(c, text, 64, 58, 58, "#111", 110);
      centreText(c, sub, 64, 104, 16, "#111", 110);
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
    face.position.y = 2.1;
    b.add(face);
    mesh(new THREE.BoxGeometry(0.08, 2.1, 0.08), mat("#333"), b, 0, 1.05, -0.06);
    b.visible = false;
    world.add(b);
    return b;
  };
  const works = Array.from({ length: 2 }, () => {
    const w = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Group();
      mesh(new THREE.CapsuleGeometry(0.15, 0.62, 3, 8), mat("#2b2d42", 0.8), p, 0, 0.47, 0);
      mesh(new THREE.CapsuleGeometry(0.21, 0.4, 3, 8), mat("#ff7b00", 0.6), p, 0, 1.12, 0);
      mesh(new THREE.SphereGeometry(0.14, 10, 8), mat("#8d5524", 0.6), p, 0, 1.58, 0);
      mesh(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat("#ffd60a", 0.4), p, 0, 1.66, 0);
      p.position.set(-3.2 - (i % 2) * 1.2, 0, i * 14 - 28);
      p.rotation.y = Math.PI / 2;
      w.add(p);
    }
    // New rails and sleepers stacked by the line.
    for (let k = 0; k < 4; k++) mesh(new THREE.BoxGeometry(0.15, 0.15, 12), mat("#8a8f96", 0.4, 0.7), w, -5.4, 0.1 + k * 0.16, 0);
    for (let k = 0; k < 6; k++) mesh(new THREE.BoxGeometry(2.4, 0.2, 0.25), mat("#9c978f", 0.8), w, -7.2, 0.1 + (k % 3) * 0.22, -3 + k * 0.6);
    w.visible = false;
    world.add(w);
    return { w, start: cautionBoard("C", "CAUTION"), end: cautionBoard("T", "TERMINATION") };
  });
  const updateWorks = (g: LocalGame) => {
    const near = g.cautions.filter((c) => zOf(c.to) < 400 && zOf(c.from - 600) > -1700);
    works.forEach((wv, i) => {
      const c = near[i];
      wv.w.visible = wv.start.visible = wv.end.visible = !!c;
      if (!c) return;
      wv.w.position.z = zOf((c.from + c.to) / 2);
      wv.start.position.set(-3.4, 0, zOf(c.from - 500));
      wv.end.position.set(-3.4, 0, zOf(c.to + g.trainLen));
    });
  };

  const updateCrossings = (g: LocalGame, dt: number) => {
    const near = g.crossings.filter((c: Crossing) => zOf(c.pos) < 300 && zOf(c.pos) > -1700);
    crossings.forEach((cv, i) => {
      const c = near[i];
      cv.g.visible = !!c;
      if (!c) return;
      cv.g.position.z = zOf(c.pos);
      // Barriers swing down when the train is near and lift once it is over.
      const want = g.gatesDown(c) ? 0 : 1.35;
      cv.angle += Math.max(-dt * 0.7, Math.min(dt * 0.7, want - cv.angle));
      for (const b of cv.booms) b.pivot.rotation.x = -b.sign * cv.angle;
    });
    const boards = g.crossings.filter((c: Crossing) => zOf(c.pos - WHISTLE) < 300 && zOf(c.pos - WHISTLE) > -1500);
    whistles.forEach((w, i) => {
      const c = boards[i];
      w.visible = !!c;
      if (c) w.position.set(-3.4, 0, zOf(c.pos - WHISTLE));
    });
  };

  /** Where the doors of your train are, in metres back from its front. Freight trains have none. */
  let doorKey = "";
  let doorList: number[] = [];
  const doorsOf = (g: LocalGame) => {
    const key = JSON.stringify(g.rake);
    if (key === doorKey) return doorList;
    doorKey = key;
    doorList = [];
    if (g.freight) return doorList;
    if (g.emu) {
      for (let c = 0; c < CARS; c++) for (const u of [0.17, 0.5, 0.83]) doorList.push(c * CAR_LEN + 0.3 + (CAR_LEN - 0.6) * (1 - u));
    } else if (g.rake.loco === "t18") {
      for (let c = 0; c < 16; c++) doorList.push(c * 24 + 2, c * 24 + 22);
    } else {
      let at = LOCOS[g.rake.loco].len;
      for (const id of g.rake.coaches) {
        const l = coachLen(id, g.rake.family);
        doorList.push(at + 1.6, at + l - 1.6);
        at += l;
      }
    }
    return doorList;
  };

  /** Passengers at your halt: some step off and walk to the exit, the crowd walks to the nearest door and gets in. */
  const animateCrowd = (sv: StationView, stationZ: number, g: LocalGame, clock: number) => {
    const doors = doorsOf(g)
      .map((d) => d - stationZ)
      .filter((d) => Math.abs(d) < g.platformLen / 2 - 3);
    const edgeX = sv.side * (PLAT_EDGE + 0.55);
    const total = g.phaseT + Math.max(0, g.dwellT);
    const board = Math.max(0, Math.min(1, (g.phaseT - 3) / Math.max(3, total - 5)));
    const list: Person[] = [];
    sv.crowd.forEach((c, i) => {
      let door = Infinity;
      for (const d of doors) if (Math.abs(d - c.z) < Math.abs(door - c.z)) door = d;
      const mine = Math.sign(c.x) === sv.side && !c.stay && Math.abs(door - c.z) < 32;
      const w = mine ? Math.max(0, Math.min(1, (board - hash(i, 91) * 0.7) / 0.3)) : 0;
      if (w >= 1) return;
      if (w <= 0) {
        list.push({ x: c.x, y: PLAT_Y, z: c.z, look: c.look, ry: c.ry });
        return;
      }
      list.push({ x: c.x + (edgeX - c.x) * w, y: PLAT_Y, z: c.z + (door - c.z) * w, look: c.look, ry: Math.atan2(edgeX - c.x, door - c.z), walk: clock * 8 + i });
    });
    // Off the train: out of the door, a few steps back, then along the platform to the bridge stairs.
    const off = doors.length && g.next > 2 ? Math.min(doors.length * 3, Math.round(sv.crowd.length * 0.4)) : 0;
    for (let j = 0; j < off; j++) {
      const door = doors[j % doors.length] + (Math.floor(j / doors.length) - 1) * 0.5;
      const walked = (g.phaseT - 0.8 - hash(j, 55) * 4) * 1.35;
      if (walked < 0) continue;
      const out = 4 + hash(j, 56) * 2;
      const toStairs = 78 - door;
      let x = edgeX + sv.side * Math.min(walked, out);
      let z = door;
      let ry = Math.atan2(sv.side, 0);
      if (walked > out) {
        const along = walked - out;
        if (along > Math.abs(toStairs) + 3) continue;
        z = door + Math.sign(toStairs) * along;
        ry = Math.atan2(0, Math.sign(toStairs));
        x += sv.side * hash(j, 57) * 1.5;
      }
      list.push({ x, y: PLAT_Y, z, look: Math.floor(hash(j, 58) * 4096), ry, walk: clock * 8 + j });
    }
    sv.people.update(list);
  };

  // Your train, its cab, and the passengers hanging out of the doors.
  let trainKey = "";
  let train = new THREE.Group();
  scene.add(train);
  const emuCab = buildCab();
  const locoCabs = { wap7: buildLocoCab("wap7"), wdm3a: buildLocoCab("wdm3a"), t18: buildLocoCab("t18") };
  scene.add(locoCabs.wap7.cab, locoCabs.wdm3a.cab, locoCabs.t18.cab);
  /** Which cab a train has: the WAG-9 shares the WAP-7's. */
  // The diesels share the WDM-3A cab, the electrics the WAP-7 cab.
  const cabOf = (g: LocalGame): CabKind => (g.rake.loco === "t18" ? "t18" : LOCOS[g.rake.loco].kind === "diesel" ? "wdm3a" : "wap7");
  /** Driver's eye, and the headlights, per cab. */
  const EYE: Record<CabKind, { y: number; z: number; lampY: number; lampZ: number }> = {
    wap7: { y: 3.35, z: 2.25, lampY: 4.2, lampZ: 0.2 },
    wdm3a: { y: 3.55, z: 5.4, lampY: 2.8, lampZ: 0.6 },
    t18: { y: 3.2, z: 4.75, lampY: 1.85, lampZ: 0.35 },
  };
  const { cab } = emuCab;
  scene.add(cab);
  const hangers = new People(scene, 230);
  const headBeam = new THREE.SpotLight(0xfff2cc, 0, 260, 0.32, 0.5, 1.2);
  headBeam.position.set(0, BODY_Y0 + BODY_H - 0.3, -0.5);
  headBeam.target.position.set(0, 0, -60);
  scene.add(headBeam, headBeam.target);

  // Other trains: a slow local the other way and fast locals on the through lines.
  const others = [
    { o: buildTrain("KALYAN", false), x: DOWN_X, dir: -1, q: 0, u: 20, on: false, wait: 8 },
    { o: buildTrain("CSMT", true), x: FAST_X[0], dir: 1, q: 0, u: 26, on: false, wait: 25 },
    { o: buildTrain("KASARA", true), x: FAST_X[1], dir: -1, q: 0, u: 24, on: false, wait: 40 },
  ];
  // Long-distance routes: an express and a freight on the other line.
  others.push(
    { o: buildRake(PRESETS[0].rake, "PUNE - CSMT"), x: DOWN_X, dir: -1, q: 0, u: 26, on: false, wait: 12 },
    { o: buildFreight(28), x: DOWN_X, dir: -1, q: 0, u: 16, on: false, wait: 45 },
  );
  const otherLen = [CARS * CAR_LEN, CARS * CAR_LEN, CARS * CAR_LEN, 20.6 + 18 * 24, 17.1 + 28 * 10.7];
  for (const t of others) {
    if (t.dir < 0) t.o.rotation.y = Math.PI;
    t.o.visible = false;
    scene.add(t.o);
  }
  // The 3D models (3models/) load in the background; trains and stations are rebuilt with them as they arrive.
  loadModels();
  let othersVersion = modelsVersion();
  // Night and tunnel lights on the front of your engine.
  const engineGlow = [glow(0xfff2c0, 2.2), glow(0xfff2c0, 2.2)];
  for (const s of engineGlow) scene.add(s);
  let tunnelDim = 0;

  let dutyKey = "";
  let boardPts: { pos: number; lim: number }[] = [];
  const camPos = new THREE.Vector3(0, 3, 10);
  const camLook = new THREE.Vector3(0, 2, -20);
  let lastMode = "";
  /** Line position of the trackside camera. */
  let trackCam: number | null = null;
  const bender = new TrackBender();
  let deskT = -9;
  let bendScan = -9;

  let skyHills = false;
  const base = { hemi: 1, sun: 2.6, env: 0.45 };
  let skyFlat = false;
  const setSky = (eve: boolean, hillsKind = false, flat = false) => {
    if (evening === eve && skyHills === hillsKind && skyFlat === flat) return;
    evening = eve;
    skyHills = hillsKind;
    skyFlat = flat;
    const tex = skylineTex(eve, hillsKind, flat).clone();
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    tex.needsUpdate = true;
    skyMat.map?.dispose();
    skyMat.map = tex;
    skyMat.needsUpdate = true;
    scene.background = new THREE.Color(eve ? "#141d45" : "#6fa8dc");
    fog.color.set(eve ? FOG_EVE : hillsKind ? FOG_HILLS : FOG_CITY);
    base.hemi = hemi.intensity = eve ? 0.45 : 1.0;
    hemi.color.set(eve ? "#8a8cc0" : "#dfeeff");
    sun.color.set(eve ? "#ff9a5a" : "#fff1d6");
    base.sun = sun.intensity = eve ? 0.9 : 2.6;
    renderer.toneMappingExposure = eve ? 1.25 : 1.05;
    headBeam.intensity = eve ? 60 : 0;
    base.env = scene.environmentIntensity = eve ? 0.25 : 0.45;
  };

  /** World z of a line position. */
  let origin = 0;
  const zOf = (p: number) => origin - p;

  const updateCity = (g: LocalGame) => {
    const key = `${g.routeDef.id}|${g.up}|${g.duty}`;
    if (key === cityKey && Math.abs(g.pos - cityBase) < 40) {
      city.position.z = g.pos - cityBase;
      return;
    }
    cityKey = key;
    cityBase = g.pos;
    city.position.z = 0;
    const pos = g.pos;
    const SLOT = 26;
    const mumbai = g.routeDef.id === "mumbai";
    const themeAt = (p: number): Theme => rangeAt(g.routeDef.themes, g.kmAt(p), "plains");
    const right0 = g.routeDef.tracks === 4 ? FAST_X[1] : DOWN_X;
    const rivers = g.bridgesP;
    // The cliff stands about 100 m beyond the bridge.
    const fallsP = g.routeDef.falls === undefined ? null : g.line.posOfKm(g.routeDef.falls) + 100;
    /** On a river, or under the Dudhsagar cliff: nothing to plant here. */
    const wet = (p: number) => rivers.some(([a, b]) => p > a - 22 && p < b + 22) || (fallsP !== null && p > fallsP - 380 && p < fallsP + 110);
    const stationPs = g.route.map((_, i) => g.stationPos(i));
    const info: LandInfo = {
      key,
      routeId: g.routeDef.id,
      right0,
      themeAt,
      kmAt: (p) => g.kmAt(p),
      stations: stationPs,
      platformLen: g.platformLen,
      bridges: rivers,
      tunnels: g.tunnelsP,
      crossings: g.crossings.map((c) => c.pos),
      falls: fallsP,
    };
    land.rebuild(info, pos);
    /** Ground height under (x, z) in the town scenery, which starts out at the train. */
    const ground = (x: number, z: number) => land.surface(x, pos - z);
    /** Dry land here: not in a river channel. */
    const dry = (x: number, z: number) => ground(x, z) > GROUND_Y - 0.3;
    buildings.begin();
    tanks.begin();
    for (let k = Math.floor((pos - 300) / SLOT); k <= Math.floor((pos + 1500) / SLOT); k++) {
      const p = k * SLOT;
      const z = zOf(p);
      const km = g.kmAt(p);
      const th = themeAt(p);
      if (th === "ghat" || th === "plains" || th === "konkan") continue;
      const creek = mumbai && km > 33.9 && km < 35.9;
      const city = !mumbai ? (th === "town" ? 0.45 : 1) : km < 16 ? 1.6 : km < 34 ? 1.1 : 0.75;
      for (const side of [-1, 1]) {
        for (let row = 0; row < 3; row++) {
          if (hash(k * 3 + row, side > 0 ? 17 : 5) < (th === "town" ? 0.5 : 0.15)) continue;
          if (th === "town" && row === 2) continue;
          if (side < 0 && creek) continue;
          if (mumbai && side < 0 && row === 2 && km > 36.5 && km < 44) continue;
          const w = 10 + hash(k, row * 2 + side + 40) * 10;
          const d = 9 + hash(k, row * 3 + side + 50) * 10;
          let h = (6 + hash(k, row + side * 7 + 60) * 22) * city;
          // Now and then a tall tower.
          if (hash(k, row + 77 + side) > 0.93) h = 45 + hash(k, 88) * 70;
          const x = side < 0 ? -(17 + row * 26 + d / 2 + hash(k, 91 + row) * 4) : right0 + 6 + row * 26 + d / 2 + hash(k, 93 + row) * 4;
          const zz = z + (hash(k, 95 + row) - 0.5) * 6;
          const y0 = ground(x, zz) - 0.4;
          buildings.add(x, y0, zz, d, h, w, BUILD[Math.floor(hash(k, row * 5 + side + 99) * BUILD.length)]);
          if (h < 40 && hash(k, row + 111) > 0.35) tanks.add(x + (hash(k, 3) - 0.5) * d * 0.5, y0 + h, zz + (hash(k, 4) - 0.5) * w * 0.5, 1, 1, 1, hash(k, row + 5) > 0.3 ? "#1d1d1d" : "#2a6fd6");
        }
      }
    }
    buildings.end();
    tanks.end();

    huts.begin();
    tarps.begin();
    walls.begin();
    const H = 7;
    for (let k = Math.floor((pos - 120) / H); k <= Math.floor((pos + 700) / H); k++) {
      const z = zOf(k * H);
      const km = g.kmAt(k * H);
      const th = themeAt(k * H);
      // Mumbai: hutments along the line in the inner city. Elsewhere: small villages now and then.
      const konkan = th === "konkan";
      const village = !mumbai && (th === "plains" || th === "town" || konkan) && hash(Math.floor(k / 9), 207) > (konkan ? 0.6 : 0.72);
      if (mumbai ? km > 20 || km < 1.5 : !village || wet(k * H)) continue;
      for (const side of [-1, 1]) {
        if (hash(k, side + 200) < 0.35) continue;
        const out = mumbai ? 0 : 14 + hash(Math.floor(k / 9), side + 208) * 30;
        const x = side < 0 ? -12.5 - out - hash(k, 201) * 3 : right0 + 4.5 + out + hash(k, 202) * 3;
        const w = 3 + hash(k, 203 + side) * 3;
        const h = 2.2 + hash(k, 204 + side) * 2.6;
        if (!dry(x, z)) continue;
        const y0 = ground(x, z) - 0.3;
        if (konkan) {
          huts.add(x, y0, z, 4.2, h, w + 1, KHOUSE[Math.floor(hash(k, 205 + side) * KHOUSE.length)]);
          tarps.add(x, y0 + h, z, 5.2, 0.5, w + 1.8, KROOF[Math.floor(hash(k, 206 + side) * KROOF.length)]);
          continue;
        }
        huts.add(x, y0, z, 3.4, h, w, HUT[Math.floor(hash(k, 205 + side) * HUT.length)]);
        tarps.add(x, y0 + h, z, 3.8, 0.12, w + 0.4, TARP[Math.floor(hash(k, 206 + side) * TARP.length)]);
      }
    }
    const WG = 12;
    for (let k = Math.floor((pos - 150) / WG); k <= Math.floor((pos + 600) / WG); k++) {
      const km = g.kmAt(k * WG);
      if (mumbai ? km > 33.9 && km < 35.9 : themeAt(k * WG) !== "suburban") continue;
      walls.add(-10.9, ground(-10.9, zOf(k * WG)) - 0.2, zOf(k * WG), 0.3, 1.8, WG - 0.4, hash(k, 300) > 0.85 ? "#e9c46a" : "#cfc6b5");
    }
    huts.end();
    tarps.end();
    walls.end();

    trees.begin();
    forest.begin();
    fields.begin();
    rocks.begin();
    falls.begin();
    palmTrunks.begin();
    palmCrowns.begin();
    const T = 13;
    for (let k = Math.floor((pos - 200) / T); k <= Math.floor((pos + 1200) / T); k++) {
      const z = zOf(k * T);
      const km = g.kmAt(k * T);
      const th = themeAt(k * T);
      if (wet(k * T)) continue;
      if (th === "konkan") {
        const atStation = stationPs.some((sp) => Math.abs(sp - k * T) < g.platformLen / 2 + 40);
        // Coconut palms in groves, some close to the line, most standing back.
        const grove = hash(Math.floor(k / 6), 700) > 0.35;
        for (let j = 0; j < (grove ? 4 : 1); j++) {
          const side = hash(k, j + 701) > 0.5 ? 1 : -1;
          const out = (atStation ? 14 : 0) + hash(k, j + 702) * (j < 2 ? 22 : 60);
          const x = side < 0 ? -8.5 - out : right0 + 5.5 + out;
          const h = 8 + hash(k, j + 704) * 9;
          const zz = z + hash(k, j + 705) * T;
          if (!dry(x, zz)) continue;
          palm(x, ground(x, zz) - 0.2, zz, h, 3.6 + hash(k, j + 708) * 1.4, hash(k, j + 706) * 6, k * 7 + j);
        }
        // Paddy fields in the valleys.
        if (hash(k, 710) > 0.62) {
          const side = hash(k, 711) > 0.5 ? 1 : -1;
          const w = 24 + hash(k, 712) * 36;
          const d = 26 + hash(k, 713) * 30;
          const x = side < 0 ? -16 - w / 2 - hash(k, 714) * 40 : right0 + 12 + w / 2 + hash(k, 715) * 40;
          if (land.slope(x, pos - z) < 0.05 && dry(x, z)) fields.add(x, ground(x, z) - 0.9, z, w, 1, d, PADDY[Math.floor(hash(k, 716) * PADDY.length)]);
        }
        // Red laterite cuttings either side of the line.
        if (hash(k, 720) > 0.55 && !atStation) {
          const r = 2 + hash(k, 721) * 3.5;
          const side = hash(k, 722) > 0.5 ? 1 : -1;
          const x = side < 0 ? -6.2 - r : right0 + 4.6 + r;
          rocks.add(x, ground(x, z) + r * 0.4, z, r, r * (1 + hash(k, 723)), r * 1.8, LATERITE[Math.floor(hash(k, 724) * LATERITE.length)], hash(k, 725) * 3);
        }
        // Mango and cashew trees between the palms.
        if (hash(k, 730) > 0.55) {
          const side = hash(k, 731) > 0.5 ? 1 : -1;
          const x = side < 0 ? -12 - hash(k, 732) * 40 : right0 + 8 + hash(k, 733) * 40;
          const r = 2.4 + hash(k, 734) * 2.4;
          const zz = z + hash(k, 735) * T;
          if (dry(x, zz)) trees.add(x, ground(x, zz) + r * 1.3, zz, r, r * 0.95, r, tint(k, 736), hash(k, 737) * 6);
        }
        continue;
      }
      if (th === "ghat") {
        // Thick forest on the slopes, rock cuttings beside the line, now and then a waterfall.
        for (let j = 0; j < 4; j++) {
          const side = j % 2 ? 1 : -1;
          const x = side < 0 ? -7 - j * 7 - hash(k, j + 600) * 10 : right0 + 5 + j * 7 + hash(k, j + 601) * 12;
          const r = 2.2 + hash(k, j + 602) * 2.6;
          const zz = z + hash(k, j + 603) * 9;
          if (dry(x, zz)) trees.add(x, ground(x, zz) + r * 1.3, zz, r, r * 1.1, r, tint(k, j + 604), hash(k, j + 605) * 6);
        }
        // Rock cuttings on the hill side of the line, clear of the train and of the stations.
        const atStation = stationPs.some((sp) => Math.abs(sp - k * T) < g.platformLen / 2 + 40);
        if (hash(k, 610) > 0.35 && !atStation) {
          const r = 2.5 + hash(k, 611) * 4;
          rocks.add(-6.2 - r, ground(-6.2 - r, z) + r * 0.5, z, r, r * (1.2 + hash(k, 612)), r * 1.6, ROCK[Math.floor(hash(k, 613) * ROCK.length)], hash(k, 614) * 3);
        }
        if (hash(k, 620) > 0.965) {
          // A monsoon waterfall streaming down the hillside.
          // Turned side-on to the line, the sheet runs from the foot of the slope to a point L metres up the hill.
          const x = -34 - hash(k, 621) * 20;
          const L = 14;
          const y0 = ground(x, z) - 1;
          const rise = ground(x - L, z) - y0;
          if (rise > 12) falls.add(x, y0, z, 2.2, Math.hypot(L, rise), 0.4, "#e9f2f7", Math.PI / 2, -Math.atan2(L, rise));
        }
        continue;
      }
      if (th === "plains" && hash(k, 630) > 0.55) {
        // Fields: flat patches either side, crops in season colours.
        const side = hash(k, 631) > 0.5 ? 1 : -1;
        const w = 28 + hash(k, 632) * 40;
        const d = 30 + hash(k, 633) * 40;
        const x = side < 0 ? -14 - w / 2 - hash(k, 634) * 40 : right0 + 10 + w / 2 + hash(k, 635) * 40;
        if (land.slope(x, pos - z) < 0.05 && dry(x, z)) fields.add(x, ground(x, z) - 0.9, z, w, 1, d, FIELD[Math.floor(hash(k, 636) * FIELD.length)]);
      }
      if (mumbai && km > 33.9 && km < 35.9) {
        // Mangroves along the creek.
        for (let j = 0; j < 3; j++) trees.add(-7 - j * 6 - hash(k, j) * 5, 1.2, z + hash(k, j + 9) * 6, 2.4 + hash(k, j + 1) * 1.6, 1.0, 2.4, tint(k, j + 3), hash(k, j + 5) * 6);
        continue;
      }
      if (hash(k, 400) > (th === "plains" ? 0.6 : 0.45)) continue;
      const side = hash(k, 401) > 0.5 ? 1 : -1;
      const far = th === "plains" ? hash(k, 406) * 50 : 0;
      const x = side < 0 ? -11.5 - far - hash(k, 402) * 5 : right0 + 3 + far + hash(k, 403) * 2;
      const r = 2 + hash(k, 404) * 2.2;
      if (dry(x, z)) trees.add(x, ground(x, z) + r * 1.3, z, r, r * 1.05, r, tint(k, 405), hash(k, 406) * 6);
    }
    // Forest and groves on the land away from the line, on a world-fixed grid so trees stay put.
    const CELL = coarse ? 30 : 22;
    const corridorL = -40;
    const corridorR = right0 + 40;
    for (let kp = Math.floor((pos - 150) / CELL); kp <= Math.floor((pos + 1050) / CELL); kp++) {
      const p = kp * CELL;
      const th = themeAt(p);
      const dense = th === "ghat" ? 0.62 : th === "konkan" ? 0.4 : th === "plains" ? 0.07 : th === "town" ? 0.04 : 0;
      if (!dense || wet(p)) continue;
      const nearStation = stationPs.some((sp) => Math.abs(sp - p) < g.platformLen / 2 + 120);
      for (let kx = -26; kx <= 26; kx++) {
        const x0 = kx * CELL;
        if (x0 > corridorL - CELL && x0 < corridorR + CELL) continue;
        if (nearStation && Math.abs(x0) < 160) continue;
        // Groves: forest comes in patches.
        const patch = hash(Math.floor(kx / 3), Math.floor(kp / 3) + 911);
        if (hash(kx, kp + 913) > dense * (0.5 + patch)) continue;
        const x = x0 + (hash(kx, kp + 915) - 0.5) * CELL * 0.8;
        const pp = p + (hash(kx, kp + 917) - 0.5) * CELL * 0.8;
        const z = pos - pp;
        if (!dry(x, z) || land.slope(x, pp) > 0.9) continue;
        const y = ground(x, z);
        if (th === "konkan" && y < GROUND_Y + 6 && hash(kx, kp + 919) > 0.45) {
          palm(x, y - 0.2, z, 9 + hash(kx, kp + 921) * 8, 3.6 + hash(kx, kp + 923) * 1.2, hash(kx, kp + 925) * 6, kx * 131 + kp);
          continue;
        }
        const r = 3 + hash(kx, kp + 927) * 3;
        forest.add(x, y + r * 1.25, z, r, r * (1 + hash(kx, kp + 929) * 0.3), r, tint(kx, kp + 931), hash(kx, kp + 933) * 6);
      }
    }
    trees.end();
    forest.end();
    palmTrunks.end();
    palmCrowns.end();
    fields.end();
    rocks.end();
    falls.end();

    const posOfKm = (km: number) => g.line.posOfKm(km);
    const za = zOf(posOfKm(35.9));
    const zb = zOf(posOfKm(33.9));
    water.visible = mumbai && Math.min(za, zb) < 1500 && Math.max(za, zb) > -1500;
    water.scale.y = Math.abs(zb - za);
    water.position.z = (za + zb) / 2;
  };

  const updateStations = (g: LocalGame, clock: number) => {
    const route = g.route;
    const haltIdx = new Map(g.halts.map((h, i) => [h.idx, i]));
    const near = new Set<string>();
    route.forEach((st, i) => {
      const z = zOf(g.stationPos(i));
      if (z > 450 || z < -1700) return;
      const hi = haltIdx.get(i);
      const h = hi !== undefined ? g.halts[hi] : null;
      const left = h ? h.left : hash(i, 13) > 0.5;
      const terminus = i === route.length - 1;
      const key = `${st.en}|${left}|${terminus}|${g.platformLen}|${g.emu}|${modelsVersion()}`;
      near.add(key);
      let sv = stations.get(key);
      if (!sv) {
        sv = buildStation(st, left, terminus, g.platformLen, g.emu);
        stations.set(key, sv);
        world.add(sv.group);
      }
      sv.group.visible = true;
      sv.group.position.z = z;
      // The crowd walks to the doors during your dwell; a few are left waiting once you've gone.
      if (h && hi !== undefined && hi === g.next - 1 && g.phase === "dwell") {
        animateCrowd(sv, z, g, clock);
        sv.lastCount = -2;
        return;
      }
      const gone = h && hi !== undefined && (hi < g.next - 1 || (hi === g.next - 1 && g.phase !== "dwell")) ? 1 : 0;
      if (gone !== sv.lastCount) {
        sv.lastCount = gone;
        sv.people.update(sv.crowd.filter((c) => !gone || c.stay).map((c) => ({ x: c.x, y: PLAT_Y, z: c.z, look: c.look, ry: c.ry })));
      }
    });
    for (const [key, sv] of stations) {
      if (near.has(key)) continue;
      sv.group.visible = false;
      if (stations.size > 6) {
        world.remove(sv.group);
        disposeTree(sv.group);
        stations.delete(key);
      }
    }
  };

  const updateTrackside = (g: LocalGame) => {
    const key = `${g.up}|${g.fast}|${g.duty}`;
    if (key !== dutyKey) {
      dutyKey = key;
      boardPts = [];
      let prev = g.limitAt(0);
      for (let p = 0; p < g.lineEnd + 200; p += 10) {
        const lim = g.limitAt(p);
        if (lim !== prev) boardPts.push({ pos: p, lim });
        prev = lim;
      }
    }
    let bi = 0;
    for (const b of boardPts) {
      const z = zOf(b.pos);
      if (z > 60 || z < -1200 || bi >= speedBoards.length) continue;
      const sb = speedBoards[bi++];
      sb.g.visible = true;
      sb.g.position.set(-3.1, 0, z);
      if (sb.lim !== b.lim) {
        sb.lim = b.lim;
        const m = sb.face.material as THREE.MeshStandardMaterial;
        m.map = speedBoardTex(b.lim);
        m.needsUpdate = true;
      }
    }
    for (; bi < speedBoards.length; bi++) speedBoards[bi].g.visible = false;
    // Km posts at every real kilometre (closer together where the route is shortened more).
    let ki = 0;
    const dir = g.line.dir;
    for (let km = Math.ceil(g.kmAt(g.pos - 60) * dir) * dir; ki < kmPosts.length; km += dir) {
      const p = g.line.posOfKm(km);
      if (p > g.pos + 1100) break;
      if (p < g.pos - 60) continue;
      const kp = kmPosts[ki++];
      kp.g.visible = true;
      kp.g.position.set(-3.8, 0, zOf(p));
      if (kp.km !== km) {
        kp.km = km;
        const m = kp.face.material as THREE.MeshStandardMaterial;
        m.map = kmPostTex(km);
        m.needsUpdate = true;
      }
    }
    for (; ki < kmPosts.length; ki++) kmPosts[ki].g.visible = false;
    // Signals: the one just passed and those ahead.
    const first = g.signals.findIndex((s) => s.pos > g.pos - 80);
    signals.forEach((sv, j) => {
      const i = first + j;
      const s = first < 0 ? undefined : g.signals[i];
      sv.group.visible = !!s;
      if (!s) return;
      sv.group.position.set(-2.6, 0, zOf(s.pos));
      showAspect(sv, g.aspect(i));
      sv.callOn.unit.visible = !!s.callOn;
      const lit = !!s.callOnLit && !s.passed;
      sv.callOn.mat.color.set(lit ? 0xffffff : 0x2a2a2a);
      sv.callOn.glow.visible = lit;
    });
    const mbase = Math.floor((g.pos - 300) / MAST_GAP);
    const four = g.routeDef.tracks === 4;
    for (const o of fastLines) o.visible = four;
    for (const [list, on] of [
      [masts4, four],
      [masts2, !four],
    ] as const) {
      list.forEach((m, i) => {
        const p = (mbase + i) * MAST_GAP;
        m.visible = on && !g.inTunnel(p);
        m.position.set(0, 0, zOf(p));
      });
    }
    // Tunnels near the train.
    const near = g.tunnelsP.filter(([p0, p1]) => zOf(p1) < 400 && zOf(p0) > -1600);
    tunnels.forEach((tn, i) => {
      const r = near[i];
      tn.t.visible = !!r;
      if (!r) return;
      const [p0, p1] = r;
      const len = p1 - p0;
      tn.t.position.set(0, 0, zOf((p0 + p1) / 2));
      tn.lining.scale.z = len;
      tn.portals[0].position.z = len / 2;
      tn.portals[1].position.z = -len / 2;
      tn.hill.scale.set(len * 0.55 + 26, 16 + len * 0.12, len * 0.5 + 10);
    });
    // River bridges near the train: spans of about 30 m from bank to bank.
    const rv = g.bridgesP.filter(([p0, p1]) => zOf(p1) < 500 && zOf(p0) > -1700);
    bridges.forEach((br, i) => {
      const r = rv[i];
      br.b.visible = !!r;
      if (!r) return;
      const [p0, p1] = r;
      const len = p1 - p0;
      const n = Math.max(1, Math.min(br.spans.length, Math.round(len / SPAN)));
      const each = len / n;
      br.b.position.set(0, 0, zOf(p0));
      br.spans.forEach((sp, j) => {
        sp.visible = j < n;
        sp.position.z = -j * each;
        sp.scale.z = each / SPAN;
      });
      br.end.position.z = -len;
      br.river.position.z = -len / 2;
      br.river.scale.y = len + 440;
    });
    const fz = g.routeDef.falls === undefined ? null : zOf(g.line.posOfKm(g.routeDef.falls));
    bigFalls.visible = fz !== null && fz < 900 && fz > -2600;
    if (fz !== null) bigFalls.position.z = fz;
  };

  const updateOthers = (g: LocalGame, dt: number) => {
    const moving = g.phase === "run" || g.phase === "dwell";
    others.forEach((t, i) => {
      // Mumbai: the three EMUs. Long routes: the express and the freight, one at a time on the single other line.
      const mine = g.emu ? i < 3 : i >= 3;
      if (!mine) {
        t.on = false;
        t.o.visible = false;
        return;
      }
      if (!g.emu && !t.on && others.some((o, j) => j >= 3 && j !== i && o.on)) return;
      if (!t.on) {
        t.wait -= dt;
        if (t.wait <= 0 && moving) {
          t.on = true;
          // Oncoming trains start far ahead; overtaking fast trains start behind you.
          t.q = t.dir < 0 ? g.pos + 1300 : g.pos - 420;
          t.u = t.dir < 0 ? 18 + Math.random() * 8 : Math.max(24, g.v + 6);
        }
      }
      if (t.on) {
        t.q += t.dir * t.u * dt;
        const rel = t.q - g.pos;
        if (rel < -500 - otherLen[i] || rel > 1600) {
          t.on = false;
          t.wait = 20 + Math.random() * 40;
        }
      }
      t.o.visible = t.on && !g.inTunnel(t.q);
      t.o.position.set(t.x, 0, zOf(t.q));
    });
  };

  let hangT = 0;
  const updateHangers = (g: LocalGame, clock: number) => {
    if (clock - hangT < 0.15) return;
    hangT = clock;
    const load = g.emu ? g.passengers : 0;
    const perDoor = load > 2600 ? 3 : load > 1500 ? 2 : load > 700 ? 1 : 0;
    const list: Person[] = [];
    for (let c = 0; c < CARS && perDoor > 0; c++) {
      for (const u of [0.17, 0.5, 0.83]) {
        const dz = c * CAR_LEN + 0.3 + (CAR_LEN - 0.6) * (1 - u);
        for (const side of [-1, 1]) {
          for (let k = 0; k < perDoor; k++) {
            const look = c * 97 + Math.round(u * 10) * 13 + k * 7 + (side > 0 ? 3 : 0);
            const out = k === 0 && g.kmh > 5 ? 0.25 + Math.sin(clock * 3 + look) * 0.04 : 0;
            list.push({ x: side * (BODY_W / 2 - 0.15 - k * 0.45), y: BODY_Y0, z: dz + (k - 1) * 0.4, look, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2, lean: side * out });
          }
        }
      }
    }
    hangers.update(list);
  };

  return {
    resize(w, h, pixelRatio) {
      view.w = w;
      view.h = h;
      renderer.setPixelRatio(Math.min(pixelRatio, coarse ? 1.25 : 1.5));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    project(x, y, z) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * view.w, y: ((1 - v.y) / 2) * view.h, visible: v.z < 1 };
    },
    render(g, clock, dt) {
      // Screenshot scripts (#showroom in the address) reach the game to set up a shot.
      if (showroom) Object.assign(window, { localGame: g, localScene: scene });
      const portrait = view.w < view.h;
      origin = g.pos;
      const theme = rangeAt(g.routeDef.themes, g.kmAt(g.pos), "plains");
      setSky(g.start >= 17 * 3600, theme !== "suburban", theme === "plains" || (theme === "town" && g.routeDef.id === "agra"));

      const dest = g.route[g.route.length - 1].en.toUpperCase();
      const tk = `${dest}|${g.fast}|${JSON.stringify(g.rake)}|${g.panto}|${modelsVersion()}`;
      if (tk !== trainKey) {
        trainKey = tk;
        scene.remove(train);
        disposeTree(train);
        train = g.emu ? buildTrain(dest, g.fast) : buildRake(g.rake, `${g.route[0].en.toUpperCase()} - ${dest}`, g.panto);
        scene.add(train);
      }
      // The driver's seat: in the EMU's cab, the electric's cab behind its nose, or the diesel's cab behind the short hood.
      const eye = g.emu ? { y: BODY_Y0 + 1.9, z: 2.1 } : EYE[cabOf(g)];
      const cabSet = g.emu ? emuCab : locoCabs[cabOf(g)];
      // Light bounced off the ground takes its colour: red laterite in the Konkan, green in the ghats.
      hemi.groundColor.set(evening ? "#3a3040" : theme === "konkan" ? "#8a5a40" : theme === "ghat" ? "#5f6a45" : theme === "plains" ? "#8f8762" : "#7d7262");
      windTime.value = clock;
      if (waterMat.normalMap) {
        waterMat.normalMap.offset.x = (clock * 0.004) % 1;
        waterMat.normalMap.offset.y = (clock * 0.011) % 1;
      }
      if (bigFalls.visible) fallsTex.offset.y = (fallsTex.offset.y + dt * 0.55) % 1;
      // Tunnels: dark inside, the headlight on.
      const inside = g.inTunnel(g.pos - 2);
      tunnelDim += ((inside ? 1 : 0) - tunnelDim) * Math.min(1, dt * 5);
      hemi.intensity = base.hemi * (1 - 0.88 * tunnelDim);
      sun.intensity = base.sun * (1 - 0.95 * tunnelDim);
      scene.environmentIntensity = base.env * (1 - 0.85 * tunnelDim);
      headBeam.intensity = (evening ? 60 : 0) + tunnelDim * 90;
      const lampY = g.emu ? BODY_Y0 + BODY_H * (1 - 293 / 464) : EYE[cabOf(g)].lampY;
      const lampZ = g.emu ? 0.05 : EYE[cabOf(g)].lampZ;
      engineGlow.forEach((s, i) => {
        s.visible = !g.emu && (!!evening || tunnelDim > 0.2);
        s.position.set((i ? 1 : -1) * (cabOf(g) === "t18" ? 0.72 : 0.26), lampY, lampZ);
      });
      ballastTex.offset.y = (g.pos / SLEEPER_TILE) % 1;
      // The sleepers slide with the train, one spacing at a time.
      for (const sg of sleeperGroups) sg.position.z = ((g.pos % SLEEPER) + SLEEPER) % SLEEPER;

      // Real curves (routes with track geometry): set the bend for this spot, and teach new materials to bend.
      bender.update(g);
      if (clock - bendScan > 1 || clock < bendScan) {
        bendScan = clock;
        bendTree(scene);
      }
      updateCity(g);
      updateStations(g, clock);
      updateCrossings(g, dt);
      updateWorks(g);
      updateTrackside(g);
      if (othersVersion !== modelsVersion()) {
        // The passing express, now with the engine and coach models.
        othersVersion = modelsVersion();
        const t = others[3];
        const shown = t.o.visible;
        scene.remove(t.o);
        t.o = buildRake(PRESETS[0].rake, "PUNE - CSMT");
        if (t.dir < 0) t.o.rotation.y = Math.PI;
        t.o.visible = shown;
        scene.add(t.o);
      }
      updateOthers(g, dt);
      updateHangers(g, clock);

      // The live desk in the loco cab: a few repaints a second while you look at it.
      if (g.view === "cab" && g.phase !== "done" && !g.ghost && !g.emu && clock - deskT > 0.2) {
        deskT = clock;
        const spec = LOCOS[g.rake.loco];
        const sig = g.nextSignal;
        const gauges = g.brakeGauges;
        drawDesk({
          kmh: g.kmh,
          limit: g.limit,
          notch: g.notch,
          teKn: g.notch > 0 && g.tractionReady ? (g.notch / 4) * Math.min(spec.te, spec.power / Math.max(0.5, g.v)) : 0,
          bp: gauges.bp,
          bc: gauges.bc,
          mr: gauges.mr,
          kv: g.panto && g.vcb && !g.diesel ? 25 : 0,
          panto: g.panto,
          vcb: g.vcb || g.diesel,
          sand: g.sanding > 0,
          slip: g.slipping,
          head: !!evening || tunnelDim > 0.2,
          sigText: sig && sig.dist < 1400 ? `${sig.aspect === "G" ? "GREEN" : sig.aspect === "YY" ? "2 YEL" : sig.aspect === "Y" ? "YELLOW" : "RED"} ${Math.round(sig.dist)}m` : "",
          sigColor: !sig ? "#9fb7c6" : sig.aspect === "G" ? "#2bff6a" : sig.aspect === "R" ? "#ff5a5a" : "#ffd447",
          clock: fmtClock(g.clock).slice(0, 8),
          cls: spec.cls,
          diesel: g.diesel,
        });
      }
      cabSet.power.rotation.x = -Math.max(0, g.notch) * 0.18;
      cabSet.brake.rotation.y = Math.min(0, g.notch) * 0.22;
      sun.position.set(-40, 70, -30);
      sun.target.position.set(0, 0, -30);

      // Camera: cab, chase or side view; an orbit for the menu, the end of a duty and the hub preview.
      const mode = g.phase === "done" || g.ghost ? "orbit" : g.view;
      const snap = mode !== lastMode;
      lastMode = mode;
      cab.visible = mode === "cab" && g.emu;
      for (const k of ["wap7", "wdm3a", "t18"] as const) locoCabs[k].cab.visible = mode === "cab" && !g.emu && cabOf(g) === k;
      const shake = Math.min(1, g.kmh / 100);
      const want = new THREE.Vector3();
      const look = new THREE.Vector3();
      const z = g.zoom;
      let fov = 55;
      if (mode === "cab") {
        const sway = Math.sin(clock * 9.3) * 0.012 * shake + Math.sin(clock * 2.1) * 0.02 * shake;
        const bob = Math.abs(Math.sin(clock * 11)) * 0.012 * shake;
        want.set(-0.7 + sway, eye.y + bob, eye.z);
        const yaw = g.camYaw;
        const pitch = (g.emu ? -0.04 : -0.1) + g.camPitch;
        look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(20).add(want);
        // Zoom in the cab narrows the lens (binoculars for distant signals).
        fov = (portrait ? 82 : 68) / z;
      } else if (mode === "chase") {
        const a = 0.28 + g.camYaw;
        const D = (portrait ? 30 : 24) / z;
        want.set(-Math.sin(a) * D, (9 + g.camPitch * 14) / Math.sqrt(z), Math.cos(a) * D - 4);
        look.set(Math.sin(a) * 30, 1.5, -Math.cos(a) * 30 - 10);
        fov = portrait ? 72 : 58;
      } else if (mode === "side") {
        const a = Math.PI * 0.8 + g.camYaw;
        const D = (portrait ? 22 : 17) / z;
        look.set(0, 2.6, 8);
        want.set(-Math.sin(a) * D, 1.2 + g.camPitch * 10, Math.cos(a) * D).add(look);
        fov = portrait ? 72 : 55;
      } else if (mode === "top") {
        // Drone: high above, looking down the line.
        const a = g.camYaw;
        const H = (portrait ? 70 : 55) / z;
        look.set(-Math.sin(a) * 30, 0, -Math.cos(a) * 30 + 10);
        want.set(Math.sin(a) * H * 0.5 - 8, H, Math.cos(a) * H * 0.5 + 40);
        fov = portrait ? 70 : 55;
      } else if (mode === "front") {
        // Ahead of the cab, looking back at the yellow nose and the rake behind it.
        const a = g.camYaw;
        const D = (portrait ? 18 : 14) / z;
        look.set(0, 2.4, 6);
        want.set(-Math.sin(a) * D - 3, 2.4 + g.camPitch * 10, -Math.cos(a) * D - 4);
        fov = portrait ? 72 : 55;
      } else if (mode === "window") {
        // A window seat a few coaches back, looking out and a little ahead (the HUD draws the window and its bars).
        const zc = g.emu ? CAR_LEN * 2.5 : Math.min(g.trainLen * 0.4, LOCOS[g.rake.loco].len + 30);
        want.set(-(BODY_W / 2 - 0.35), BODY_Y0 + 1.55, zc);
        const yaw = Math.PI / 2 - 0.3 + g.camYaw;
        const pitch = -0.06 + g.camPitch;
        look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(20).add(want);
        fov = (portrait ? 78 : 62) / z;
      } else if (mode === "rear") {
        // From the last coach, watching the line run away behind.
        want.set(-0.4, 3.3, g.trainLen + 1.2);
        const yaw = g.camYaw;
        look.set(Math.sin(yaw) * 30, 1.4 + g.camPitch * 20, g.trainLen + 1.2 + Math.cos(yaw) * 30);
        fov = (portrait ? 78 : 60) / z;
      } else if (mode === "track") {
        // A camera on a post by the line: the train runs past it, then it jumps ahead again.
        if (trackCam === null || trackCam < g.pos - g.trainLen - 30 || trackCam > g.pos + 700) trackCam = g.pos + 260 + g.v * 6;
        want.set(-7 + Math.sin(g.camYaw) * 4, 2.2 + g.camPitch * 8, zOf(trackCam));
        look.set(0, 2.2, Math.min(zOf(trackCam) + 30, Math.max(zOf(trackCam) - 40, 20)));
        fov = (portrait ? 70 : 50) / z;
      } else if (g.ghost && menuCamera.showroom) {
        // Showroom (the menu's train picker): close in on the engine and walk slowly round its front.
        const a = Math.PI * 0.82 + Math.sin(clock * 0.22) * 0.45;
        const D = portrait ? 22 : 17;
        look.set(0, 2.2, 5);
        want.set(-Math.sin(a) * D, 2.6, Math.cos(a) * D * 0.8).add(look);
        fov = portrait ? 68 : 46;
      } else {
        const a = Math.PI * 0.72 + Math.sin(clock * 0.15) * 0.55 + g.camYaw;
        const D = (portrait ? 26 : 20) / z;
        look.set(0, 2.4, 10);
        want.set(-Math.sin(a) * D, 3.2 + g.camPitch * 10, Math.cos(a) * D).add(look);
        fov = portrait ? 70 : 55;
      }
      camera.fov = Math.max(14, Math.min(100, fov));
      // From the driver's seat the electric's nose is hidden: the cab interior frames the windscreen.
      const nose = train.getObjectByName("nose");
      if (nose) nose.visible = mode !== "cab";
      if (mode !== "track") trackCam = null;
      // Title screen on a wide screen: frame the train to the right of the main menu.
      // In the showroom, centre it in the space between the menu and the slim panel.
      if (g.ghost && !portrait && view.w > 820) camera.setViewOffset(view.w, view.h, menuCamera.showroom ? 50 : -view.w * 0.2, 0, view.w, view.h);
      else if (camera.view) camera.clearViewOffset();
      const k = snap || mode === "cab" || mode === "track" || mode === "window" || mode === "rear" ? 1 : Math.min(1, dt * 4);
      camPos.lerp(want, k);
      camLook.lerp(look, k);
      camera.updateProjectionMatrix();
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      // An outside camera inside a tunnel's hill sees a cutaway: that hill and the lining are hidden.
      for (const tn of tunnels) {
        if (!tn.t.visible) continue;
        const half = tn.lining.scale.z / 2 + 40;
        const inHill = mode !== "cab" && mode !== "window" && mode !== "rear" && Math.abs(camPos.z - tn.t.position.z) < half && camPos.x > -60 && camPos.x < DOWN_X + 60;
        tn.hill.visible = !inHill;
        tn.lining.visible = !inHill;
        for (const p of tn.portals) p.visible = !inHill;
      }
      // Keep the skyline's horizon level with the eye.
      sky.position.set(camPos.x, SKY_H / 2 - SKY_H / 4 + camPos.y * 0.5, camPos.z);
      renderer.render(scene, camera);
    },
    dispose() {
      disposeTree(scene);
      renderer.dispose();
      // Free the GPU context now when the page is gone (otherwise each visit to the hub and back leaves one
      // alive until GC). Not while the canvas is still mounted: React dev mode remounts and reuses it.
      if (!renderer.domElement.isConnected) renderer.forceContextLoss();
    },
  };
}
