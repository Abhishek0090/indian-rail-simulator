import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { hash } from "../shared/random";
import { buildRig, cachedTexture, centreText, disposeTree, type Hair, mat, mesh, type Pose, releaseTree, type Rig, setPose, standPose } from "../shared/rig3d";
import type { Scene3D } from "../shared/types";
import { photoCopy, uvMetres, whenPhoto } from "./photo-tex";


import { type Aspect, BERTH, BUFFER, FLAG_BACK, type LineEvent, OLD_RUN, OLD_TURN, OLD_X, CAR_LEN, CARS, type Crossing, fmtClock, type LocalGame, LOOP_TURN, type Station, WHISTLE, XOVER_OFF } from "./engine";
import { buildDesk, type DeskHandles, drawDesk, poseDesk } from "./cab-console";
import { bendAt, bendTree, TrackBender } from "./curves";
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
  grassMaterial,
  grassTuftGeometry,
  plainMaterial,
  TREE_TINTS,
  treeMaterial,
  WATER_Y,
  waterMaterial,
  windTime,
} from "./landscape";
import { loadModels, model, modelsSettled, modelsVersion, paint, simplifyFar, withLowDetail } from "./models";
import { currentFestival, type Festival, fireworksNow } from "./festival";
import { graphicsLevel, graphicsPref, menuCamera, sharpPref } from "./progress";
import { rangeAt, type Theme } from "./routes";
import { buildCoach, buildEmuSet, buildFreight, buildRake, insideRoom, mergeStatic, TAIL_GLOW, TAIL_LENS } from "./stock3d";
import { mainSpan, otherAt, type TrafficTrain } from "./traffic";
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

/** Where a station loop line runs, beside your line (left). */
const STN_LOOP_X = -7.5;

/**
 * A set of points (a turnout): the switch blades and stock rails at the toe, the check rails and the frog where
 * the rails cross, and the point machine beside the track that throws the blades. Built along -z, diverging
 * towards x = side * 1.
 */
function pointsSet(side: 1 | -1) {
  const root = new THREE.Group();
  const g = new THREE.Group();
  const steel = mat("#c9ced4", 0.25, 0.9);
  const rust = mat("#6a4a36", 0.75, 0.35);
  const dark = mat("#2b2f35", 0.6, 0.4);
  // Switch blades: tapered rails from the toe, thrown across by the point machine (throwPoints), with the
  // stretcher bars that join them. Kept apart from the rest so they can move.
  const blades = new THREE.Group();
  blades.userData.keep = true;
  const parts: { o: THREE.Object3D; x: number; turn: boolean }[] = [];
  for (const dx of [-0.84, 0.84]) {
    const blade = mesh(new THREE.BoxGeometry(0.06, 0.14, 9), steel, blades, dx, 0.12, -4.5);
    blade.castShadow = false;
    parts.push({ o: blade, x: dx, turn: true });
  }
  for (const z of [-0.4, -1.4]) {
    const bar = mesh(new THREE.BoxGeometry(1.9, 0.05, 0.08), dark, blades, 0, 0.06, z);
    bar.castShadow = false;
    parts.push({ o: bar, x: 0, turn: false });
  }
  root.userData.points = { parts, side, t: -1 };
  // The point machine (a grey box with its rodding) beside the toe.
  mesh(new THREE.BoxGeometry(0.5, 0.36, 1.0), mat("#7d848b", 0.55, 0.4), g, -side * 1.7, 0.18, -0.8);
  mesh(new THREE.BoxGeometry(0.9, 0.04, 0.06), dark, g, -side * 1.2, 0.08, -0.4).castShadow = false;
  // Check rails and the frog where the two routes cross.
  for (const dx of [-0.84, 0.84]) mesh(new THREE.BoxGeometry(0.05, 0.1, 4), rust, g, dx - Math.sign(dx) * 0.12, 0.1, -16).castShadow = false;
  const frog = mesh(new THREE.BoxGeometry(0.12, 0.14, 3), steel, g, side * 0.4, 0.12, -22);
  frog.rotation.y = side * 0.05;
  frog.castShadow = false;
  root.add(mergeStatic(g), blades);
  throwPoints(root, 0);
  return root;
}

/**
 * Sets a points set's blades: 0 lying for the straight road, 1 thrown for the diverging road (the toes swing
 * about 12 cm across). With a dt, moves there at the point machine's pace (about 2.5 s end to end) instead.
 */
function throwPoints(o: THREE.Object3D, want: number, dt?: number) {
  const pts = o.userData.points as { parts: { o: THREE.Object3D; x: number; turn: boolean }[]; side: number; t: number } | undefined;
  if (!pts) return false;
  const t = dt === undefined || pts.t < 0 ? want : pts.t + Math.max(-dt / 2.5, Math.min(dt / 2.5, want - pts.t));
  if (t === pts.t) return false;
  // Set off from rest (lying or thrown): the point machine starts (its sound, near the camera).
  const started = dt !== undefined && (pts.t === 0 || pts.t === 1);
  pts.t = t;
  const s = (t * t * (3 - 2 * t)) * 2 - 1;
  for (const p of pts.parts) {
    p.o.position.x = p.x + pts.side * 0.06 * s;
    if (p.turn) p.o.rotation.y = pts.side * 0.012 * s;
  }
  return started;
}

/**
 * Your train following the points vehicle by vehicle: the world slides under the front of the train as it runs
 * through a turnout, and every part of the train behind is moved sideways to where the track is under it. Sampled
 * along the train's length (its z, back from the front) and applied in the vertex shader of your train's own
 * materials.
 */
const SHIFT_N = 64;
const trainShift = { value: new Float32Array(SHIFT_N) };
const trainShiftStep = { value: 10 };
const SHIFT_GLSL = `
uniform float trainShift[${SHIFT_N}];
uniform float trainShiftStep;
float trainShiftAt(float z) {
  float u = clamp(z / trainShiftStep, 0.0, ${(SHIFT_N - 1.001).toFixed(3)});
  int i = int(floor(u));
  return mix(trainShift[i], trainShift[min(i + 1, ${SHIFT_N - 1})], u - float(i));
}
`;
const SHIFT_PROJECT = `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
vec4 trainWorld = modelMatrix * mvPosition;
trainWorld.x += trainShiftAt( trainWorld.z );
mvPosition = viewMatrix * trainWorld;
gl_Position = projectionMatrix * mvPosition;
`;

/** Gives your train its own copies of its materials, each moving with the track under it (see trainShift). */
function followPoints(root: THREE.Object3D) {
  const copies = new Map<THREE.Material, THREE.Material>();
  const own = (m: THREE.Material) => {
    let c = copies.get(m);
    if (!c) {
      c = m.clone();
      c.onBeforeCompile = (shader) => {
        shader.uniforms.trainShift = trainShift;
        shader.uniforms.trainShiftStep = trainShiftStep;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${SHIFT_GLSL}`).replace("#include <project_vertex>", SHIFT_PROJECT);
      };
      c.customProgramCacheKey = () => "train-shift";
      // The curves (curves.ts) are faded to nothing over the train: leave your train out of them.
      c.userData.noBend = true;
      copies.set(m, c);
    }
    return c;
  };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    m.userData.noBend = true;
    m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
  });
}

/** Ready-made trains used for timetabled trains: the Vande Bharat set, and the classic mail for passengers. */
const VB_INDEX = Math.max(0, PRESETS.findIndex((p) => p.rake.loco === "t18"));
const MAIL_INDEX = Math.max(0, PRESETS.findIndex((p) => p.id === "mail"));

/** What each graphics level (Settings) draws. */
const QUALITY = {
  1: { ratio: 1, shadows: false, shadowMap: 1024, treeShadows: false, forest: 0.35, cell: 34, fineLand: false, grass: 0.2 },
  2: { ratio: 1.25, shadows: true, shadowMap: 1024, treeShadows: false, forest: 0.7, cell: 28, fineLand: false, grass: 0.45 },
  3: { ratio: 2, shadows: true, shadowMap: 2048, treeShadows: true, forest: 1, cell: 22, fineLand: true, grass: 0.8 },
  4: { ratio: 2, shadows: true, shadowMap: 4096, treeShadows: true, forest: 1, cell: 22, fineLand: true, grass: 1 },
} as const;

/** How thick the grass grows by the line, by area (times the graphics level's share), and its colours. */
const GRASS_DENSITY: Record<Theme, number> = { suburban: 0.15, town: 0.4, plains: 0.65, konkan: 0.8, ghat: 0.75 };
const GRASS_TINTS: Record<Theme, string[]> = {
  suburban: ["#7f8c4e", "#8f9656", "#71804a"],
  town: ["#869a4c", "#97a055", "#7a8f46"],
  plains: ["#b3a75c", "#c4b46a", "#9d9e4e", "#a9a050", "#d0bd78"],
  konkan: ["#6f9a3c", "#7fa845", "#5e8a34", "#8aa84a"],
  ghat: ["#5f8a36", "#6e9a40", "#4f7a2e", "#7a9c44"],
};

/**
 * The last step on Ultra, after the tone mapping: a soft vignette (the corners a little darker, as through a
 * lens) and a touch more colour.
 */
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, vignette: { value: 0.32 }, saturation: { value: 1.08 } },
  vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform float vignette;
uniform float saturation;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float grey = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  c.rgb = mix(vec3(grey), c.rgb, saturation);
  vec2 d = vUv - 0.5;
  c.rgb *= 1.0 - vignette * smoothstep(0.12, 0.75, dot(d, d) * 2.0);
  gl_FragColor = c;
}`,
};

/**
 * Sharpening, the very last step (contrast-adaptive, after AMD's FidelityFX CAS): each pixel is pushed away from
 * its four neighbours, by less where the local contrast is already high, so edges and fine detail (rails, ballast,
 * lettering, leaves) come out crisp without halos or noise in flat sky. amount 0..1; px: one pixel in UV.
 */
const SHARPEN_SHADER = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, amount: { value: 0.5 }, px: { value: new THREE.Vector2(1 / 1920, 1 / 1080) } },
  vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform float amount;
uniform vec2 px;
varying vec2 vUv;
void main() {
  vec4 c4 = texture2D(tDiffuse, vUv);
  vec3 c = c4.rgb;
  vec3 a = texture2D(tDiffuse, vUv + vec2(0.0, -px.y)).rgb;
  vec3 b = texture2D(tDiffuse, vUv + vec2(-px.x, 0.0)).rgb;
  vec3 d = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb;
  vec3 e = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb;
  vec3 mn = min(c, min(min(a, b), min(d, e)));
  vec3 mx = max(c, max(max(a, b), max(d, e)));
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
  vec3 w = -amp * mix(0.125, 0.2, amount);
  vec3 o = (c + (a + b + d + e) * w) / (1.0 + 4.0 * w);
  gl_FragColor = vec4(clamp(o, 0.0, 1.0), c4.a);
}`,
};

// ---- small helpers ----------------------------------------------------------------------

/** Colours by name, worked out once: the crowd is laid out again every frame at a stop, hundreds of parts each time. */
const COLORS = new Map<string, THREE.Color>();
function colorOf(name: string) {
  let c = COLORS.get(name);
  if (!c) COLORS.set(name, (c = new THREE.Color(name)));
  return c;
}

/** Instanced meshes placed fresh every frame. */
class Scatter {
  readonly mesh: THREE.InstancedMesh;
  private tmp = new THREE.Object3D();
  private n = 0;
  /** Places nothing may stand (tracks, stations, roads): checked for each part added; see updateCity. */
  keepOut: ((x: number, z: number, half: number) => boolean) | null = null;
  /** Half-width for that check: 0 uses the part's own width; set for parts that must stay together (palms, huts). */
  footprint = 0;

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
    if (this.n >= this.max) return false;
    if (this.keepOut?.(x, z, this.footprint || sx / 2)) return false;
    const t = this.tmp;
    t.position.set(x, y, z);
    t.rotation.set(rx, ry, 0, "YXZ");
    t.scale.set(sx, sy, sz);
    t.updateMatrix();
    this.mesh.setMatrixAt(this.n, t.matrix);
    this.mesh.setColorAt(this.n, colorOf(color));
    this.n++;
    return true;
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

/**
 * walk: stride phase (radians) for someone on the move; standing still when absent. carry: a porter's trunk or a
 * vendor's basket on the head, the chaiwala's kettle in hand. top: the shirt's colour (porters' red, the chaiwala's
 * white); man: never drawn as a woman or a child.
 */
type Person = { x: number; y: number; z: number; look: number; ry: number; lean?: number; walk?: number; carry?: "trunk" | "basket" | "kettle"; top?: string; man?: boolean };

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
  private load: Scatter;
  private kettle: Scatter;

  constructor(parent: THREE.Object3D, max: number) {
    const m = (rough: number) => new THREE.MeshStandardMaterial({ roughness: rough });
    this.legs = new Scatter(new THREE.CapsuleGeometry(0.075, 0.62, 3, 8), m(0.8), max * 2, parent);
    this.arms = new Scatter(new THREE.CapsuleGeometry(0.055, 0.46, 3, 8), m(0.75), max * 2, parent, false);
    this.body = new Scatter(new THREE.CapsuleGeometry(0.2, 0.38, 3, 10), m(0.75), max, parent);
    this.head = new Scatter(new THREE.SphereGeometry(0.135, 12, 10), m(0.6), max, parent, false);
    this.hair = new Scatter(new THREE.SphereGeometry(0.142, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m(0.9), max, parent, false);
    this.sari = new Scatter(new THREE.CylinderGeometry(0.2, 0.31, 0.92, 12), m(0.7), max, parent);
    this.bag = new Scatter(new THREE.BoxGeometry(0.3, 0.36, 0.14), m(0.8), max, parent, false);
    this.load = new Scatter(new THREE.BoxGeometry(1, 1, 1), m(0.7), 24, parent, false);
    this.kettle = new Scatter(new THREE.CylinderGeometry(0.08, 0.11, 0.22, 10), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.8 }), 8, parent, false);
  }

  /** lean tips the upper body sideways (x), for people hanging out of the doors. */
  update(list: Person[]) {
    const parts = [this.legs, this.arms, this.body, this.head, this.hair, this.sari, this.bag, this.load, this.kettle];
    for (const s of parts) s.begin();
    for (const p of list) {
      const child = !p.man && p.look % 11 === 0;
      const woman = !p.man && !child && (p.look >> 2) % 5 < 2;
      const k = child ? 0.62 : 0.9 + hash(p.look, 3) * 0.18;
      const lean = p.lean ?? 0;
      const swing = p.walk === undefined ? 0 : Math.sin(p.walk) * 0.5;
      const c = Math.cos(p.ry);
      const s = Math.sin(p.ry);
      // Person's own frame: lx to their left-right, lz forward.
      const at = (lx: number, lz: number) => [p.x + lx * c + lz * s, p.z - lx * s + lz * c] as const;
      const lx = (h: number) => Math.sin(lean) * h;
      const top = p.top ?? (woman ? SARIS[p.look % SARIS.length] : SHIRTS[p.look % SHIRTS.length]);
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
      if (p.carry === "trunk") this.load.add(bx, p.y + 1.88 * k + bob, bz, 0.75 * k, 0.32 * k, 0.5 * k, "#3b2a1a", p.ry);
      else if (p.carry === "basket") this.load.add(bx, p.y + 1.84 * k + bob, bz, 0.8 * k, 0.24 * k, 0.8 * k, "#b08a4a", p.ry);
      else if (p.carry === "kettle") {
        const [kx, kz] = at(0.3 * k, 0.12 * k);
        this.kettle.add(kx, p.y + 0.86 * k + bob, kz, k, k, k, "#c9ccd1", p.ry);
      }
      if (!child && !p.carry && p.look % 6 === 0) {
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

// Platform lamps after dark: the lamp heads light up, glow, and throw a pool of light on the platform. Shared by
// every station, so one switch (setStationLamps) turns them all on or off.
const lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xbfc2c4 });
// Changed at dusk and dawn: never baked into a merge.
lampHeadMat.userData.live = true;
let lampGlowMat: THREE.SpriteMaterial | null = null;
let lampPoolMat: THREE.MeshBasicMaterial | null = null;
function lampMats() {
  if (!lampGlowMat) {
    // A soft warm halo, not a white ball: lamps seen close up stay pleasant.
    lampGlowMat = new THREE.SpriteMaterial({ map: glowTex(), color: 0xffc27a, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
    lampGlowMat.visible = false;
  }
  if (!lampPoolMat) {
    const pool = cachedTexture("lamp-pool", 128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,214,150,0.55)");
      g.addColorStop(0.5, "rgba(255,200,130,0.22)");
      g.addColorStop(1, "rgba(255,190,120,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    });
    lampPoolMat = new THREE.MeshBasicMaterial({ map: pool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 });
    lampPoolMat.visible = false;
  }
  return { glowMat: lampGlowMat, poolMat: lampPoolMat };
}

function setStationLamps(on: boolean) {
  const { glowMat, poolMat } = lampMats();
  lampHeadMat.color.set(on ? 0xfff2cf : 0xbfc2c4);
  glowMat.visible = on;
  poolMat.visible = on;
}

/** Glass of signal cabins and gate huts: dark by day, lit warm at night (userData.window). */
const cabinGlass = new THREE.MeshStandardMaterial({ color: 0x24303a, roughness: 0.15, metalness: 0.3, emissive: 0x000000 });
cabinGlass.userData.window = true;

/**
 * The station's signal cabin at the end of the platform: a brick ground floor and the glazed operating room
 * above (the levers and the panel inside, lit at night), a sloping roof, the outside stair and its name board.
 */
function signalCabin(g: THREE.Object3D, st: Station, x: number, z: number, side: number) {
  const c = new THREE.Group();
  mesh(new THREE.BoxGeometry(4.2, 3.0, 3.6), mat("#9c4a3a", 0.85), c, 0, 1.5, 0);
  mesh(new THREE.BoxGeometry(4.6, 0.18, 4.0), mat("#d8d2c4", 0.7), c, 0, 3.08, 0);
  // The operating room: cream posts and a band of glass all round.
  mesh(new THREE.BoxGeometry(4.4, 2.3, 3.8), mat("#efe6cf", 0.75), c, 0, 4.3, 0);
  const glass = mesh(new THREE.BoxGeometry(4.46, 1.1, 3.86), cabinGlass, c, 0, 4.45, 0);
  glass.castShadow = false;
  mesh(new THREE.BoxGeometry(5.0, 0.22, 4.5), mat("#8e2b25", 0.7), c, 0, 5.55, 0).rotation.z = side * 0.06;
  // Outside stair up the end wall.
  const stair = mesh(new THREE.BoxGeometry(0.9, 0.12, 4.2), mat("#5f646b", 0.6, 0.5), c, -2.6, 1.6, 0);
  stair.rotation.x = -0.72;
  signBoard(c, `cabin|${st.en}`, `${st.en.toUpperCase()} CABIN`, "केबिन", "#ffd60a", "#111111", 2.6, 0.7, side * -2.23, 2.4, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2);
  c.position.set(x, 0, z);
  g.add(c);
}

/** A street lamp at a road: a tall pole, an arm out over the road, the lamp head, its glow and pool of light. */
function streetLamp(g: THREE.Object3D, x: number, z: number, armDx: number, armDz: number) {
  const { glowMat, poolMat } = lampMats();
  const pole = mat("#4f555c", 0.5, 0.6);
  const H = 6.2;
  mesh(new THREE.CylinderGeometry(0.08, 0.12, H, 8), pole, g, x, H / 2, z);
  const hx = x + armDx;
  const hz = z + armDz;
  const arm = mesh(new THREE.BoxGeometry(Math.max(0.08, Math.abs(armDx)) + 0.1, 0.07, Math.max(0.08, Math.abs(armDz)) + 0.1), pole, g, (x + hx) / 2, H, (z + hz) / 2);
  arm.castShadow = false;
  const head = mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), lampHeadMat, g, hx, H - 0.1, hz);
  head.castShadow = false;
  const gl = new THREE.Sprite(glowMat);
  gl.scale.set(2.2, 2.2, 1);
  gl.position.set(hx, H - 0.25, hz);
  g.add(gl);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(hx, 0.06, hz);
  pool.castShadow = false;
  g.add(pool);
}

/** Lit windows: every coach material tagged userData.window glows warm after dark. */
function lightWindows(root: THREE.Object3D, on: boolean) {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined;
    if (!m) return;
    for (const mm of Array.isArray(m) ? m : [m]) {
      // The passengers (and their seats) in the coach lights after dark.
      if (mm.userData?.pax && mm.emissive) {
        mm.emissive.set(on ? 0x57534b : 0x3a3a3a);
        continue;
      }
      if (!mm.userData?.window || !mm.emissive) continue;
      mm.emissive.set(on ? 0xffd49a : 0x000000);
      mm.emissiveIntensity = on ? (mm.emissiveMap ? 1.5 : 0.85) : 1;
    }
  });
}

/**
 * Platform lighting every 24 m: tube lamps hung under the canopy, and lamp posts with an arm over the platform
 * beyond it. Each lamp head lights up after dark, with its glow and a pool of light on the platform.
 */
function platformLamps(g: THREE.Object3D, side: number, len: number, roofLen: number) {
  const { glowMat, poolMat } = lampMats();
  const pole = mat("#4f555c", 0.5, 0.6);
  const headX = side * (PLAT_EDGE + 3.2);
  const poleX = side * (PLAT_EDGE + 6.8);
  const H = 4.6;
  for (let z = -len / 2 + 12; z <= len / 2 - 8; z += 24) {
    const covered = Math.abs(z) < roofLen / 2 - 1;
    const y = covered ? PLAT_Y + 4.38 : PLAT_Y + H - 0.08;
    if (covered) {
      mesh(new THREE.BoxGeometry(0.03, 0.12, 0.03), pole, g, headX, PLAT_Y + 4.47, z);
    } else {
      mesh(new THREE.CylinderGeometry(0.06, 0.09, H, 8), pole, g, poleX, PLAT_Y + H / 2, z);
      mesh(new THREE.BoxGeometry(Math.abs(poleX - headX) + 0.1, 0.06, 0.06), pole, g, (poleX + headX) / 2, PLAT_Y + H, z);
    }
    const head = mesh(new THREE.BoxGeometry(covered ? 0.16 : 0.5, 0.08, covered ? 1.2 : 0.22), lampHeadMat, g, headX, y, z);
    head.castShadow = false;
    const gl = new THREE.Sprite(glowMat);
    gl.scale.set(1.8, 1.8, 1);
    gl.position.set(headX, y - 0.1, z);
    g.add(gl);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(headX, PLAT_Y + 0.03, z);
    pool.receiveShadow = false;
    pool.castShadow = false;
    g.add(pool);
  }
}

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
    // Tamil Nadu boards: Tamil, Hindi and English, three lines.
    if (st.ta) {
      centreText(c, st.ta, 256, 36, 34, "#111", 480);
      centreText(c, st.mr, 256, 82, 30, "#111", 480);
      centreText(c, st.en.toUpperCase(), 256, 132, 40, "#111", 480);
      return;
    }
    centreText(c, st.mr, 256, 52, st.mr.length > 14 ? 30 : 46, "#111", 480);
    centreText(c, st.en.toUpperCase(), 256, 120, st.en.length > 10 ? 44 : 54, "#111", 480);
  });
}

type CarKind = "general" | "ladies" | "first" | "motor";

/** The cab front: yellow nose, black band with the two windscreens, LED destination, twin headlights, grey skirt. */
/** A Mumbai local's destination board: the station in orange on black, F for a fast local, S for a slow one. */
function emuBoardTex(dest: string, fast: boolean) {
  return cachedTexture(`emu-board|${dest}|${fast}`, 360, 80, (c) => {
    c.fillStyle = "#111";
    c.fillRect(0, 0, 360, 80);
    c.font = "900 46px ui-monospace, Consolas, monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#ff8c1a";
    c.fillText(`${dest}  ${fast ? "F" : "S"}`, 180, 42, 330);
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

/**
 * The far skyline (hills or towns), wrapped round a cylinder; the horizon is 3/4 of the way down. Above it the
 * texture is clear: the sky dome behind (sun, moon, stars, colours by the hour) shows through. The haze at the
 * foot is white, tinted with the sky's horizon colour by the material, so it always matches the sky.
 */
function skylineTex(evening: boolean, hills = false, flat = false) {
  return cachedTexture(`local-skyline2|${evening}|${hills}|${flat}`, 2048, 512, (c) => {
    const H = 384;
    c.clearRect(0, 0, 2048, 512);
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
      haze(c, H, "#ffffff");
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
    haze(c, H, "#ffffff");
  });
}

// ---- the sky by the hour ------------------------------------------------------------------

/**
 * Sky colours through the day: [hour, zenith, horizon]. Night, dawn, sunrise, a soft warm morning, a white midday,
 * a warming afternoon, the golden evening from 5 pm, sunset about 6, dusk, and night from about 7:45 pm.
 */
const SKY_KEYS: [number, string, string][] = [
  [0, "#040817", "#0e1830"],
  [4.6, "#040817", "#0e1830"],
  [5.4, "#18204a", "#a2587a"],
  [6.0, "#33508f", "#f08a5d"],
  [6.6, "#4a78b8", "#ffc790"],
  [8.2, "#4f8bd4", "#f2e2c6"],
  [10.8, "#3f86d6", "#d4e5f2"],
  [14.2, "#3f86d6", "#cfe2f1"],
  [15.9, "#4a7cc4", "#eedab6"],
  [17.0, "#3d66aa", "#ffc382"],
  [17.8, "#2d3374", "#ff8a52"],
  [18.4, "#1c1f55", "#c45a5e"],
  [19.1, "#0d1338", "#3f3160"],
  [19.8, "#040817", "#0e1830"],
  [24, "#040817", "#0e1830"],
];

function skyColors(hour: number, top: THREE.Color, hor: THREE.Color) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < SKY_KEYS.length - 2 && SKY_KEYS[i + 1][0] <= h) i++;
  const [h0, t0, z0] = SKY_KEYS[i];
  const [h1, t1, z1] = SKY_KEYS[i + 1];
  const u = (h - h0) / Math.max(0.001, h1 - h0);
  top.set(t0).lerp(new THREE.Color(t1), u);
  hor.set(z0).lerp(new THREE.Color(z1), u);
}

/**
 * Where the sun (day) or the moon (night) is: it rises in the east (+x), climbs ahead of the line (-z) and sets
 * in the west. Returns a unit vector; its y is below zero while it is down.
 */
function bodyDir(hour: number, rise: number, span: number, maxEl: number, out: THREE.Vector3) {
  const t = ((((hour - rise) % 24) + 24) % 24) / span;
  const az = Math.PI * Math.min(1.2, t);
  const el = Math.sin(Math.PI * Math.max(-0.2, Math.min(1.2, t))) * maxEl;
  const flat = new THREE.Vector3(Math.cos(az), 0, -0.6 - 0.4 * Math.sin(az)).normalize();
  return out.set(flat.x * Math.cos(el), Math.sin(el), flat.z * Math.cos(el));
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
const SKY_FRAG = `
uniform vec3 top;
uniform vec3 hor;
uniform vec3 sunDir;
uniform vec3 sunCol;
uniform float glow;
uniform vec3 ground;
uniform float groundMix;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 c = mix(hor, top, pow(up, 0.5));
  // The sky brightens round the sun, most of all near the horizon at sunrise and sunset.
  float s = max(dot(d, normalize(sunDir)), 0.0);
  c += sunCol * glow * (pow(s, 6.0) * 0.28 + pow(s, 48.0) * 0.45) * (1.0 - up * 0.5);
  // The copy that lights the scene has the land below the horizon (the sky seen on screen never shows there).
  c = mix(c, ground, groundMix * smoothstep(0.0, -0.12, d.y));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  // A touch of noise breaks up the bands a smooth gradient leaves on 8-bit screens.
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}`;

/**
 * Today's moon: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter (from a known new moon, 6 Jan 2000 18:14
 * UTC, and the 29.53-day lunar month), so the sky shows the phase people see outside tonight.
 */
function moonPhase(now = Date.now()) {
  const days = (now - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
  return (((days / 29.530588853) % 1) + 1) % 1;
}

/**
 * The moon in its phase: the lit part bright, the rest a faint earthshine. Waxing, the right side is lit (as
 * seen from India); waning, the left. The terminator is the ellipse x = cos(2πp)·√(1 − y²) across the disc.
 */
function moonTex(step: number, steps: number) {
  return cachedTexture(`moon|${step}`, 128, 128, (c) => {
    const p = step / steps;
    const g = c.createRadialGradient(56, 54, 4, 64, 64, 48);
    g.addColorStop(0, "#fbf8ee");
    g.addColorStop(1, "#d9d5c6");
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 46, 0, Math.PI * 2);
    c.fill();
    for (const [x, y, r, a] of [
      [50, 52, 13, 0.18],
      [74, 46, 10, 0.16],
      [70, 74, 15, 0.14],
      [46, 78, 8, 0.12],
      [84, 64, 6, 0.12],
    ]) {
      c.fillStyle = `rgba(120,120,112,${a})`;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    const img = c.getImageData(0, 0, 128, 128);
    const k = Math.cos(2 * Math.PI * p);
    for (let py = 0; py < 128; py++) {
      const y = (py - 64) / 46;
      const half = Math.sqrt(Math.max(0, 1 - y * y));
      for (let px = 0; px < 128; px++) {
        const x = (px - 64) / 46;
        const lit = p <= 0.5 ? x > k * half : x < -k * half;
        if (lit) continue;
        const i = (py * 128 + px) * 4;
        img.data[i] *= 0.16;
        img.data[i + 1] *= 0.17;
        img.data[i + 2] *= 0.22;
        img.data[i + 3] *= 0.55;
      }
    }
    c.putImageData(img, 0, 0);
  });
}

/** Soft cumulus clouds that tile seamlessly, white on clear; the material tints them for the hour. */
function cloudTex() {
  return cachedTexture("clouds", 512, 512, (c) => {
    c.clearRect(0, 0, 512, 512);
    for (let i = 0; i < 70; i++) {
      const cx = hash(i, 401) * 512;
      const cy = hash(i, 402) * 512;
      const puffs = 5 + Math.floor(hash(i, 403) * 8);
      const size = 18 + hash(i, 404) * 34;
      for (let j = 0; j < puffs; j++) {
        const x = cx + (hash(i * 13 + j, 405) - 0.5) * size * 3;
        const y = cy + (hash(i * 13 + j, 406) - 0.5) * size * 1.2;
        const r = size * (0.5 + hash(i * 13 + j, 407) * 0.7);
        // Drawn again across each edge so the texture tiles without a seam.
        for (const ox of [-512, 0, 512]) {
          for (const oy of [-512, 0, 512]) {
            const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
            g.addColorStop(0, "rgba(255,255,255,0.5)");
            g.addColorStop(0.6, "rgba(255,255,255,0.22)");
            g.addColorStop(1, "rgba(255,255,255,0)");
            c.fillStyle = g;
            c.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
          }
        }
      }
    }
  });
}

/** A soft round disc: the sun (warm white) or the moon (pale, with its seas). */
function discTex(kind: "sun" | "moon") {
  return cachedTexture(`disc|${kind}`, 128, 128, (c) => {
    if (kind === "sun") {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,255,250,1)");
      g.addColorStop(0.42, "rgba(255,248,225,1)");
      g.addColorStop(0.5, "rgba(255,230,180,0.6)");
      g.addColorStop(1, "rgba(255,210,150,0)");
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
      return;
    }
    c.clearRect(0, 0, 128, 128);
    const g = c.createRadialGradient(56, 54, 4, 64, 64, 48);
    g.addColorStop(0, "#fbf8ee");
    g.addColorStop(1, "#d9d5c6");
    c.fillStyle = g;
    c.beginPath();
    c.arc(64, 64, 46, 0, Math.PI * 2);
    c.fill();
    // The maria: grey seas across the face.
    for (const [x, y, r, a] of [
      [50, 52, 13, 0.18],
      [74, 46, 10, 0.16],
      [70, 74, 15, 0.14],
      [46, 78, 8, 0.12],
      [84, 64, 6, 0.12],
    ]) {
      c.fillStyle = `rgba(120,120,112,${a})`;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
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

/**
 * The Mumbai local, built in code (buildEmuSet in stock3d.ts): CARS cars from the leading cab, front at local z = 0,
 * the destination and S/F (slow/fast) on the boards at both ends.
 */
function buildTrain(dest: string, fast: boolean) {
  return buildEmuSet(RAKE, CAR_LEN, emuBoardTex(dest, fast));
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
  // Wipers on their pivots at the foot of the glass, parked; they sweep in the rain.
  for (const x of [-W / 2 - 0.2, W / 2 - 0.2]) {
    const pivot = new THREE.Group();
    pivot.name = "wiper";
    pivot.userData.lean = lean;
    pivot.position.set(x + 0.3, yl + 0.04, zl + 0.2 - Math.sin(lean) * 0.04);
    pivot.rotation.set(-lean, 0, 0.55);
    mesh(new THREE.BoxGeometry(0.03, 0.8, 0.03), dark, pivot, 0, 0.4, 0);
    cab.add(pivot);
  }
  // The driving desk: instrument console, push buttons, controller and brake handles (cab-console.ts).
  const deskZ0 = zl + 0.25;
  const deskZ1 = zl + 1.25;
  const desk: DeskHandles = buildDesk(cab, S.width, yl, zl);
  mesh(new THREE.BoxGeometry(S.width - 0.1, Math.max(0.1, yl - S.floor - 1.0), 0.12), trim, cab, 0, S.floor + Math.max(0.1, yl - S.floor - 1.0) / 2, deskZ1 + 0.05);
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
  return { cab, power: desk.power, brake: desk.brake, desk };
}

// ---- stations ----------------------------------------------------------------------------

/**
 * Someone on the move up and down a platform: between z0 and z1 at v m/s and back (from phase metres along), at x
 * across. pause: stops now and then (the chaiwala at the windows).
 */
interface Walker {
  x: number;
  z0: number;
  z1: number;
  v: number;
  phase: number;
  look: number;
  carry?: Person["carry"];
  top?: string;
  pause: boolean;
  /** The side of the track the platform is on, to turn to the train when stopping. */
  side: number;
}

/** Where a walker is at time t (s): striding along, or standing (facing the track) during a pause. */
function walkerAt(w: Walker, t: number): Person {
  // Pausers walk 11 s of every 15.
  const moving = !w.pause || t % 15 < 11;
  const tw = w.pause ? Math.floor(t / 15) * 11 + Math.min(t % 15, 11) : t;
  const L = Math.max(1, w.z1 - w.z0);
  const d = (w.phase + tw * w.v) % (2 * L);
  const fwd = d < L;
  const z = fwd ? w.z0 + d : w.z1 - (d - L);
  return { x: w.x, y: PLAT_Y, z, look: w.look, ry: moving ? (fwd ? 0 : Math.PI) : -w.side * (Math.PI / 2), walk: moving ? tw * 6.2 * w.v : undefined, carry: w.carry, top: w.top, man: !!w.carry };
}

interface StationView {
  group: THREE.Group;
  people: People;
  /** People walking up and down the platforms (porters, a vendor, the chaiwala, passengers). */
  walkers: Walker[];
  /** The stop lamp beside the STOP board: off, amber on the approach, green at the mark, red past it. */
  stopLamp: THREE.MeshBasicMaterial;
  /** stay: still on the platform after the train has gone (waiting for another train). */
  crowd: { x: number; z: number; look: number; ry: number; stay: boolean }[];
  lastCount: number;
  /** The side of the track your train's platform is on: -1 left, 1 right. */
  side: number;
  /**
   * Parts on the main lines (the crossovers and their points): they stay where the lines are when the station
   * is shifted over to a loop line your train is routed into (userData.baseX: their place across).
   */
  fixed: THREE.Object3D[];
  /**
   * The buildings, each kept apart from the merged station with materials of its own, so one standing between the
   * free camera and your train can turn see-through: its box (in the station's space), materials and opacity now.
   */
  solid: { box: THREE.Box3; fade: number }[];
  /** The buildings merged into a few meshes: their materials and the opacity of each building (by its number). */
  solidMats: THREE.Material[];
  solidFade: { value: Float32Array };
  /** The small parts (boards, markers, signs, each its own material) and the crowd: drawn only within about 600 m. */
  detail: THREE.Group;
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
function platformLife(g: THREE.Group, s: number, si: number, st: Station, len: number, big: boolean, walkers: Walker[]) {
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
  // On the move up and down the platform: porters in red with trunks on their heads, a vendor with his fruit
  // basket, the chaiwala with his kettle (stopping now and then at the windows), and passengers walking about.
  const lim = len / 2 - 25;
  const add = (k: number, carry: Walker["carry"], top: string | undefined, v: number, pause = false) => {
    const a = (hash(k, 82 + si) - 0.5) * (len - 70);
    const b = a + (45 + hash(k, 83 + si) * 90) * (hash(k, 84 + si) > 0.5 ? 1 : -1);
    walkers.push({
      x: s * (PLAT_EDGE + 1.9 + hash(k, 81 + si) * 4.6),
      z0: Math.max(-lim, Math.min(a, b)),
      z1: Math.min(lim, Math.max(a, b)),
      v,
      phase: hash(k, 85 + si) * 500,
      look: Math.floor(hash(k, 86 + si) * 4096),
      carry,
      top,
      pause,
      side: s,
    });
  };
  for (let i = 0; i < (big ? 3 : 1); i++) add(10 + i, "trunk", "#c1272d", 1.0 + hash(i, 87) * 0.2);
  add(20, "basket", "#f1f1f1", 0.9);
  if (si === 0 || big) add(21, "kettle", "#f4f1e6", 0.8, true);
  for (let i = 0; i < (big ? 5 : 2); i++) add(30 + i, undefined, undefined, 1.15 + hash(i, 88) * 0.35);
  // Stray dogs asleep by the back wall, curled up out of the way.
  for (let i = 0; i < (big ? 2 : 1); i++) {
    const dz = (hash(i, 89 + si) - 0.5) * (len - 90);
    const fur = ["#8a6a42", "#3a302a", "#c9b79c"][Math.floor(hash(i, 90) * 3)];
    const dx = s * (PLAT_EDGE + 7.2);
    mesh(new THREE.CapsuleGeometry(0.17, 0.5, 3, 8), mat(fur, 0.9), g, dx, PLAT_Y + 0.17, dz).rotation.set(Math.PI / 2, 0, 0.2);
    mesh(new THREE.SphereGeometry(0.13, 8, 6), mat(fur, 0.9), g, dx + 0.12, PLAT_Y + 0.16, dz - 0.42);
    for (const ex of [-0.06, 0.06]) mesh(new THREE.ConeGeometry(0.04, 0.09, 4), mat(fur, 0.9), g, dx + 0.12 + ex, PLAT_Y + 0.28, dz - 0.44);
  }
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
  // Street lamps on both approaches, over the road.
  streetLamp(g, -16, -4.6, 0, 2.2);
  streetLamp(g, DOWN_X + 16, 4.6, 0, -2.2);
  // Gatekeeper's hut with its board (and its lit window), and the gateman.
  mesh(new THREE.BoxGeometry(2.6, 2.4, 2.6), mat("#f1e6c8", 0.85), g, -10, 1.2, -7.5);
  mesh(new THREE.BoxGeometry(2.64, 0.7, 0.9), cabinGlass, g, -10, 1.5, -7.5).castShadow = false;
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
    centreText(c, `${st.ta ?? st.mr}  •  ${st.en.toUpperCase()}`, 256, 50, 36, "#111", 490);
  });
  const b = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshStandardMaterial({ map: name }));
  b.position.set(-5.05, 5.6, 0);
  b.rotation.y = -Math.PI / 2;
  g.add(b);
  return g;
}

/**
 * A station's buildings merged into one mesh per material, few draws in all, while each can still fade on its own
 * for the free camera: every vertex carries its building's number (bid) and the shader takes the opacity from a
 * small table (bFade), shared by the station's copies of the materials. The objects are removed from the station.
 */
function mergeSolids(g: THREE.Object3D, objs: THREE.Object3D[], toStation: THREE.Matrix4) {
  const fade = { value: new Float32Array(16).fill(1) };
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  objs.forEach((o, k) => {
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(geo.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") geo.deleteAttribute(name);
      if (!geo.attributes.normal) geo.computeVertexNormals();
      if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      geo.setAttribute("bid", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(k), 1));
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toStation, m.matrixWorld));
      const list = byMat.get(m.material) ?? [];
      list.push(geo);
      byMat.set(m.material, list);
    });
    o.removeFromParent();
  });
  const mats: THREE.Material[] = [];
  for (const [material, geos] of byMat) {
    const merged = mergeGeometries(geos);
    for (const x of geos) x.dispose();
    if (!merged) continue;
    const own = material.clone();
    own.onBeforeCompile = (sh) => {
      sh.uniforms.bFade = fade;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float bid;\nvarying float vBid;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBid = bid;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float bFade[16];\nvarying float vBid;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= bFade[int(vBid + 0.5)];");
    };
    own.customProgramCacheKey = () => "station-solid";
    mats.push(own);
    const mesh = new THREE.Mesh(merged, own);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.keep = true;
    g.add(mesh);
  }
  return { mats, fade };
}

/** The platform surface, shared by every station: drawn tiles (1.5 m) until the photographed concrete (3 m a repeat) is in. */
let platformTopMat: THREE.MeshStandardMaterial | null = null;
function platformTop() {
  if (platformTopMat) return platformTopMat;
  const tex = cachedTexture("plat-tiles3", 128, 128, (c) => {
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
  }).clone();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  whenPhoto("concrete", (t) => {
    m.map = t;
    m.color.set("#d9d3c8");
    m.needsUpdate = true;
  });
  whenPhoto("concrete-normal", (t) => {
    m.normalMap = t;
    m.normalScale.set(0.6, 0.6);
    m.needsUpdate = true;
  });
  platformTopMat = m;
  return m;
}

/** The canopy roof, shared: blue-grey sheeting, then photographed corrugated steel (3 m a repeat, ribs across the platform). */
let canopyRoofMat: THREE.MeshStandardMaterial | null = null;
function canopyRoof() {
  if (canopyRoofMat) return canopyRoofMat;
  const m = new THREE.MeshStandardMaterial({ color: "#5d6e86", roughness: 0.6, metalness: 0.4 });
  const turned = (t: THREE.Texture) => {
    const c = t.clone();
    c.center.set(0.5, 0.5);
    c.rotation = Math.PI / 2;
    c.needsUpdate = true;
    return c;
  };
  whenPhoto("roof", (t) => {
    m.map = turned(t);
    m.color.set("#9aa6b8");
    m.needsUpdate = true;
  });
  whenPhoto("roof-normal", (t) => {
    m.normalMap = turned(t);
    m.needsUpdate = true;
  });
  canopyRoofMat = m;
  return m;
}

// ---- Festivals (festival.ts): the platforms dressed for the season.
/** Lamps that light themselves (unlit colour, so they glow at night and pick up the bloom on Ultra), one per colour. */
const glowMats = new Map<string, THREE.MeshBasicMaterial>();
const bulbMat = (col: string) => {
  let m = glowMats.get(col);
  if (!m) glowMats.set(col, (m = new THREE.MeshBasicMaterial({ color: col })));
  return m;
};
const FEST_BULBS: Record<Festival, string[]> = {
  none: [],
  diwali: ["#ffcf4a", "#ff8a1e", "#ff3d6e", "#ffe9a0"],
  holi: ["#ff4fa3", "#ffe14d", "#3ddc84", "#3fa9ff", "#b46bff"],
  christmas: ["#ff3030", "#3ddc5a", "#ffd34a", "#f4f8ff", "#4aa3ff"],
  tricolour: ["#ff9933", "#ffffff", "#2fb44a"],
};
/** A rangoli: rings of petals and dots in festival colours, on a transparent square. */
const rangoliTex = () =>
  cachedTexture("rangoli", 256, 256, (c) => {
    const cols = ["#e63946", "#ffb703", "#2a9d8f", "#8338ec", "#ff006e", "#fb8500"];
    c.translate(128, 128);
    c.fillStyle = cols[0];
    c.beginPath();
    c.arc(0, 0, 122, 0, Math.PI * 2);
    c.fill();
    for (let ring = 0; ring < 5; ring++) {
      const r = 112 - ring * 22;
      const n = 8 + (4 - ring) * 4;
      c.fillStyle = cols[(ring + 1) % cols.length];
      for (let i = 0; i < n; i++) {
        c.save();
        c.rotate((i / n) * Math.PI * 2);
        c.beginPath();
        c.ellipse(0, -r + 10, 7 + ring, 15, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      c.fillStyle = "#fff8e8";
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        c.beginPath();
        c.arc(Math.sin(a) * (r - 4), -Math.cos(a) * (r - 4), 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.fillStyle = "#ffd60a";
    c.beginPath();
    c.arc(0, 0, 14, 0, Math.PI * 2);
    c.fill();
  });
/** Holi: a splash of colour powder on the platform. */
const powderTex = (col: string) =>
  cachedTexture(`powder|${col}`, 128, 128, (c) => {
    for (let i = 0; i < 9; i++) {
      const x = 64 + (hash(i, 1) - 0.5) * 60;
      const y = 64 + (hash(i, 2) - 0.5) * 60;
      const r = 18 + hash(i, 3) * 30;
      const gr = c.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col);
      gr.addColorStop(1, `${col}00`);
      c.fillStyle = gr;
      c.fillRect(0, 0, 128, 128);
    }
  });
const decalMats = new Map<string, THREE.MeshStandardMaterial>();
const decal = (key: string, tex: () => THREE.Texture) => {
  let m = decalMats.get(key);
  if (!m) decalMats.set(key, (m = new THREE.MeshStandardMaterial({ map: tex(), transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 })));
  return m;
};
/** The national flag: saffron, white and green with the navy chakra. */
const flagTex = () =>
  cachedTexture("tiranga", 192, 128, (c) => {
    c.fillStyle = "#ff9933";
    c.fillRect(0, 0, 192, 43);
    c.fillStyle = "#ffffff";
    c.fillRect(0, 43, 192, 42);
    c.fillStyle = "#138808";
    c.fillRect(0, 85, 192, 43);
    c.strokeStyle = "#000080";
    c.lineWidth = 2;
    c.beginPath();
    c.arc(96, 64, 17, 0, Math.PI * 2);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      c.moveTo(96, 64);
      c.lineTo(96 + Math.cos(a) * 17, 64 + Math.sin(a) * 17);
    }
    c.stroke();
  });
/** One platform side's festival dress: string lights under the canopy edge and the festival's own pieces. */
function festivalDecor(g: THREE.Group, s: number, si: number, roofLen: number, PLATFORM_LEN: number, f: Festival) {
  if (f === "none") return;
  const cols = FEST_BULBS[f];
  // Strings of bulbs sagging between the canopy pillars (12 m apart), along the edge over the track.
  const bulb = new THREE.IcosahedronGeometry(0.075, 0);
  const ex = s * (PLAT_EDGE + 1.85);
  let i = 0;
  for (let z = -roofLen / 2 + 0.4; z < roofLen / 2; z += 0.8, i++) {
    const u = (((z + roofLen / 2 - 6) % 12) + 12) % 12 / 12;
    mesh(bulb, bulbMat(cols[i % cols.length]), g, ex, PLAT_Y + 4.42 - 0.34 * Math.sin(Math.PI * u), z).castShadow = false;
  }
  // Lanterns under the canopy, between the pillars.
  if (f === "diwali" || f === "christmas") {
    const lantern = new THREE.OctahedronGeometry(0.34, 0);
    const lcols = f === "diwali" ? ["#ff7a1a", "#ff3d6e", "#ffcf4a"] : ["#f4f8ff", "#ff3030", "#ffd34a"];
    let k = 0;
    for (let z = -roofLen / 2 + 12; z < roofLen / 2 - 4; z += 12, k++) {
      const l = mesh(lantern, bulbMat(lcols[k % lcols.length]), g, s * (PLAT_EDGE + 3.4), PLAT_Y + 3.55, z);
      l.scale.set(1, 1.35, 1);
      l.castShadow = false;
      mesh(new THREE.BoxGeometry(0.02, 0.7, 0.02), mat("#3a2a1a"), g, s * (PLAT_EDGE + 3.4), PLAT_Y + 4.15, z).castShadow = false;
    }
  }
  if (f === "diwali") {
    // Diyas along the back of the platform: clay lamps with their flames, and rangoli by the canopy.
    const bowl = new THREE.CylinderGeometry(0.1, 0.06, 0.06, 8);
    const flame = new THREE.ConeGeometry(0.035, 0.11, 6);
    const clay = mat("#9a4a22", 0.85);
    const bx = s * (PLAT_EDGE + PLAT_W - 0.5);
    for (let z = -roofLen / 2; z < roofLen / 2; z += 2.4) {
      mesh(bowl, clay, g, bx, PLAT_Y + 0.03, z).castShadow = false;
      mesh(flame, bulbMat("#ffb347"), g, bx, PLAT_Y + 0.11, z).castShadow = false;
    }
    for (const z of [-roofLen / 4, roofLen / 4 + 6]) {
      const r = mesh(new THREE.PlaneGeometry(2.4, 2.4), decal("rangoli", rangoliTex), g, s * (PLAT_EDGE + 5.6), PLAT_Y + 0.015, z);
      r.rotation.x = -Math.PI / 2;
      r.userData.keep = true;
      r.castShadow = false;
    }
  }
  if (f === "christmas" && si === 0) {
    // A tree on the platform: three tiers, baubles, a star on top.
    const t = new THREE.Group();
    mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.6, 8), mat("#5a3a22", 0.9), t, 0, 0.3, 0);
    const tiers: [number, number, number][] = [[1.25, 1.6, 1.2], [1.0, 1.4, 2.1], [0.7, 1.2, 2.9]];
    tiers.forEach(([r, h, y], j) => {
      mesh(new THREE.ConeGeometry(r, h, 10), mat("#1f6b3a", 0.8), t, 0, y, 0);
      for (let b = 0; b < 8; b++) {
        const a = (b / 8) * Math.PI * 2 + j;
        mesh(new THREE.IcosahedronGeometry(0.08, 0), bulbMat(cols[(b + j) % cols.length]), t, Math.cos(a) * r * 0.72, y - h * 0.32, Math.sin(a) * r * 0.72);
      }
    });
    mesh(new THREE.OctahedronGeometry(0.22, 0), bulbMat("#ffd34a"), t, 0, 3.65, 0);
    t.position.set(s * (PLAT_EDGE + 6.4), PLAT_Y, 30);
    t.traverse((o) => (o.castShadow = true));
    g.add(t);
  }
  if (f === "tricolour" || f === "holi") {
    // Bunting: little pennants along the canopy edge.
    const pennant = new THREE.ConeGeometry(0.17, 0.34, 3);
    const pc = f === "tricolour" ? ["#ff9933", "#f4f4f2", "#138808"] : cols;
    let k = 0;
    for (let z = -roofLen / 2 + 0.3; z < roofLen / 2; z += 0.6, k++) {
      const p = mesh(pennant, mat(pc[k % pc.length], 0.7), g, s * (PLAT_EDGE + 1.95), PLAT_Y + 4.22, z);
      p.rotation.x = Math.PI;
      p.scale.x = 0.25;
      p.castShadow = false;
    }
  }
  if (f === "tricolour" && si === 0) {
    // The flag on its pole near the station building.
    const z = Math.min(PLATFORM_LEN / 2 - 22, roofLen / 2 + 4);
    mesh(new THREE.CylinderGeometry(0.06, 0.08, 7.5, 8), mat("#e8e8e8", 0.4, 0.5), g, s * (PLAT_EDGE + 7.8), PLAT_Y + 3.75, z);
    const fl = mesh(new THREE.PlaneGeometry(2.1, 1.4), new THREE.MeshStandardMaterial({ map: flagTex(), side: THREE.DoubleSide, roughness: 0.8 }), g, s * (PLAT_EDGE + 7.8), PLAT_Y + 6.7, z - 1.1);
    fl.rotation.y = Math.PI / 2;
    fl.userData.keep = true;
  }
  if (f === "holi") {
    // Colour powder thrown about on the platform.
    const pcs = ["#ff4fa3", "#ffe14d", "#3ddc84", "#3fa9ff", "#b46bff"];
    for (let k = 0; k < 16; k++) {
      const col = pcs[k % pcs.length];
      const sz = 1.2 + hash(k, 41 + si) * 2;
      const d = mesh(new THREE.PlaneGeometry(sz, sz), decal(`powder|${col}`, () => powderTex(col)), g, s * (PLAT_EDGE + 1.2 + hash(k, 43 + si) * (PLAT_W - 2.4)), PLAT_Y + 0.014 + k * 0.0004, (hash(k, 47 + si) - 0.5) * (PLATFORM_LEN - 40));
      d.rotation.x = -Math.PI / 2;
      d.rotation.z = hash(k, 49) * 6;
      d.userData.keep = true;
      d.castShadow = false;
    }
  }
}

/**
 * A big station's extra platforms beyond the other main line (two-track lines only; on four, the fast lines are
 * there): two island platforms with their own tracks (YARD_X), platforms 3 to 6.
 */
const YARD_X = [28, 42];
const ISLAND_X = [21, 35];

/** A platform number board hanging under a canopy: "3 | 4", white on blue. */
const platNumberTex = (a: number, b: number) =>
  cachedTexture(`plat-no|${a}|${b}`, 256, 96, (c) => {
    c.fillStyle = "#1f3f8f";
    c.fillRect(0, 0, 256, 96);
    c.strokeStyle = "#f4f4f2";
    c.lineWidth = 5;
    c.strokeRect(4, 4, 248, 88);
    centreText(c, `${a}  |  ${b}`, 128, 50, 58, "#ffffff", 236);
  });

/**
 * The extra island platforms of a big station, beyond the other main line: their two tracks (stone ballast, sleepers,
 * rails), the islands with canopies on pillars, yellow edges, lamps and platform numbers, the footbridge stairs down
 * to each, a crowd waiting, and at most of them a train of ICF coaches standing at the outer one. One merged group
 * kept on the main lines' places (fixed), so it stays put when the station shifts across to a loop.
 */
function extraPlatforms(
  g: THREE.Group,
  st: Station,
  PLATFORM_LEN: number,
  fixed: THREE.Object3D[],
  crowd: StationView["crowd"],
  fob: THREE.Material,
  roof: THREE.Material,
  green: THREE.Material,
  tiles: THREE.Material,
  edge: THREE.Material,
  shift: number,
) {
  const yard = new THREE.Group();
  const len = PLATFORM_LEN + 160;
  const stones = repeatTex("yard-ballast", 128, 256, 1, len / 2.4, (c) => {
    c.fillStyle = "#3e3934";
    c.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 900; i++) {
      const v = 88 + hash(i, 61) * 70;
      c.fillStyle = `rgb(${v + 8},${v + 4},${v - 6})`;
      c.beginPath();
      c.ellipse(hash(i, 62) * 128, hash(i, 63) * 256, 2 + hash(i, 64) * 3, 1.5 + hash(i, 65) * 2, hash(i, 66) * 3, 0, Math.PI * 2);
      c.fill();
    }
  });
  const ballast = new THREE.MeshStandardMaterial({ map: stones, roughness: 0.95 });
  const sleeperMat = mat("#a29d94", 0.9);
  const head = mat("#d9dee4", 0.18, 0.95);
  const web = mat("#6a4a36", 0.75, 0.35);
  const segs = Math.ceil(len / 4);
  const stopRed = mat("#c1272d", 0.6);
  const stopWhite = mat("#e9e5dc", 0.5);
  const stopLamp = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  for (const x of YARD_X) {
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.2, len, 1, segs), ballast);
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(x, 0.01, 0);
    bed.receiveShadow = true;
    yard.add(bed);
    const n = Math.floor(len / 0.6);
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.12, 0.24), sleeperMat, n);
    const tmp = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      tmp.position.set(x, 0.04, -len / 2 + (i + 0.5) * 0.6);
      tmp.updateMatrix();
      sleepers.setMatrixAt(i, tmp.matrix);
    }
    sleepers.receiveShadow = true;
    yard.add(sleepers);
    for (const dx of [-GAUGE, GAUGE]) {
      mesh(new THREE.BoxGeometry(0.072, 0.045, len, 1, 1, segs), head, yard, x + dx, 0.1575, 0).castShadow = false;
      mesh(new THREE.BoxGeometry(0.02, 0.1, len, 1, 1, segs), web, yard, x + dx, 0.085, 0).castShadow = false;
    }
    // Stub lines: a buffer stop at each end (a red beam with its two buffers facing the platform and a red lamp).
    for (const e of [-1, 1]) {
      const z = e * (len / 2 - 1);
      mesh(new THREE.BoxGeometry(3, 1.2, 1.2), stopRed, yard, x, 0.9, z);
      for (const bx of [-0.84, 0.84]) mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.6, 12), stopWhite, yard, x + bx, 1.05, z - e * 0.7).rotation.x = Math.PI / 2;
      mesh(new THREE.SphereGeometry(0.16, 10, 8), stopLamp, yard, x, 1.7, z - e * 0.2).castShadow = false;
    }
  }
  const yellow = mat("#f5c518", 0.6);
  const lampPost = mat("#2b2d31", 0.6, 0.4);
  const lampHead = new THREE.MeshBasicMaterial({ color: 0xfff2cf });
  const roofLen = Math.min(PLATFORM_LEN * 0.6, 200);
  ISLAND_X.forEach((cx, k) => {
    const w = 10.3;
    mesh(uvMetres(new THREE.BoxGeometry(w, PLAT_Y, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), w / 3, PLATFORM_LEN / 3), [edge, edge, tiles, edge, edge, edge], yard, cx, PLAT_Y / 2, 0).castShadow = false;
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.28, 0.01, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), yellow, yard, cx + s * (w / 2 - 0.35), PLAT_Y + 0.006, 0).castShadow = false;
    // The canopy on a row of pillars down the middle.
    mesh(uvMetres(new THREE.BoxGeometry(7.4, 0.22, roofLen, 1, 1, Math.ceil(roofLen / 5)), 7.4 / 3, roofLen / 3), roof, yard, cx, PLAT_Y + 4.6, 0);
    for (let z = -roofLen / 2 + 6; z < roofLen / 2; z += 12) mesh(new THREE.CylinderGeometry(0.15, 0.17, 4.6, 10), green, yard, cx, PLAT_Y + 2.3, z);
    // Lamps beyond the canopy, the platform numbers under it, benches.
    for (const z of [-PLATFORM_LEN / 2 + 15, -roofLen / 2 - 18, roofLen / 2 + 18, PLATFORM_LEN / 2 - 15]) {
      mesh(new THREE.BoxGeometry(0.12, 5, 0.12), lampPost, yard, cx, PLAT_Y + 2.5, z);
      mesh(new THREE.BoxGeometry(0.5, 0.12, 0.3), lampHead, yard, cx, PLAT_Y + 5, z).castShadow = false;
    }
    const numbers = new THREE.MeshStandardMaterial({ map: platNumberTex(3 + k * 2, 4 + k * 2), roughness: 0.5, side: THREE.DoubleSide });
    for (const z of [-roofLen / 4, roofLen / 4]) {
      const b = mesh(new THREE.PlaneGeometry(1.8, 0.68), numbers, yard, cx, PLAT_Y + 3.9, z);
      b.castShadow = false;
    }
    for (let z = -roofLen / 2 + 12; z < roofLen / 2; z += 24) mesh(new THREE.BoxGeometry(0.5, 0.08, 2.4), mat("#6b4a2b", 0.7), yard, cx + 1.4, PLAT_Y + 0.48, z);
    // Stairs down from the footbridge.
    const stair = mesh(new THREE.BoxGeometry(2.4, 0.3, 12), fob, yard, cx - 2.2, PLAT_Y + 3.3, 78);
    stair.rotation.x = -0.55;
    // People waiting for their trains (they stay: your train is not theirs).
    for (let i = 0; i < 46; i++) {
      crowd.push({
        x: cx + (hash(i, st.km * 10 + k + 31) - 0.5) * (w - 3) - shift,
        z: (hash(i, st.km * 10 + k + 37) - 0.5) * (PLATFORM_LEN - 50),
        look: Math.floor(hash(i, k + 43) * 4096),
        ry: hash(i, k + 47) * Math.PI * 2,
        stay: true,
      });
    }
  });
  // A train standing at the outer platform, now and then: ICF coaches in blue.
  if (hash(st.km * 7, 3) > 0.35) {
    const ids = ["gs", "sl", "sl", "sl", "3a", "3a", "2a", "sl", "sl", "gs"] as const;
    let z = -PLATFORM_LEN / 2 + 30;
    for (const id of ids) {
      const c = buildCoach(id, "icf", "", "");
      c.position.set(YARD_X[1], 0, z);
      yard.add(c);
      z += coachLen(id, "icf");
    }
  }
  mergeStatic(yard, true);
  yard.userData.keep = true;
  yard.userData.baseX = 0;
  fixed.push(yard);
  g.add(yard);
}

function buildStation(st: Station, left: boolean, terminus: boolean, PLATFORM_LEN: number, emu: boolean, theme: Theme = "suburban", fest: Festival = "none", inLoop = false, fourTrack = false): StationView {
  const MARKER = PLATFORM_LEN / 2 - 8;
  const g = new THREE.Group();
  const s0 = left ? -1 : 1;
  // Routed into the loop, the station is shifted across to it: only the loop's own (outer) platform then, as there
  // is no room for one between the loop and the main line (7.5 m apart), where it stood over the main line's track.
  const sides = (st.big || terminus) && !inLoop ? [s0, -s0] : [s0];
  const tiles = platformTop();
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
  const roof = canopyRoof();
  const crowd: StationView["crowd"] = [];
  const walkers: Walker[] = [];
  sides.forEach((s, si) => {
    const cx = s * (PLAT_EDGE + PLAT_W / 2);
    mesh(uvMetres(new THREE.BoxGeometry(PLAT_W, PLAT_Y, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), PLAT_W / 3, PLATFORM_LEN / 3), [edge, edge, tiles, edge, edge, edge], g, cx, PLAT_Y / 2, 0).castShadow = false;
    mesh(new THREE.BoxGeometry(0.28, 0.01, PLATFORM_LEN, 1, 1, Math.ceil(PLATFORM_LEN / 5)), mat("#f5c518", 0.6), g, s * (PLAT_EDGE + 0.35), PLAT_Y + 0.006, 0).castShadow = false;
    // Canopy on green pillars over the middle of the platform: a long stretch at a big station, a short one at a
    // wayside halt (over the whole 600 m platform it read as one long grey slab beside the train).
    const roofLen = Math.min(PLATFORM_LEN * (st.big ? 0.8 : 0.55), st.big ? 220 : 90);
    // In 5 m sections, so it follows the curve like the platform under it (one long box was bent only at its ends
    // and cut straight across the line on a curve).
    mesh(uvMetres(new THREE.BoxGeometry(7, 0.22, roofLen, 1, 1, Math.ceil(roofLen / 5)), 7 / 3, roofLen / 3), roof, g, s * (PLAT_EDGE + 5.2), PLAT_Y + 4.6, 0);
    platformLamps(g, s, PLATFORM_LEN, roofLen);
    festivalDecor(g, s, si, roofLen, PLATFORM_LEN, fest);
    // Beyond each end of the canopy, a platform shelter (the station model, public/models/platform.glb: an umbrella
    // canopy on columns with benches, hanging boards, lamps and clocks, 15.4 m long and 4.7 m across).
    for (const end of [-1, 1]) {
      const z = end * (roofLen / 2 + 11);
      if (Math.abs(z) + 8 > PLATFORM_LEN / 2) continue;
      const shelter = model("platform");
      if (!shelter) break;
      shelter.position.set(s * (PLAT_EDGE + 4.2), PLAT_Y, z);
      shelter.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
      g.add(shelter);
    }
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
    platformLife(g, s, si, st, PLATFORM_LEN, !!st.big, walkers);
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
  // Stop markings for the driver on the platform edge: the distance to the STOP board painted at 50, 25, 10 and 5 m
  // (black on yellow), a white STOP bar at the mark itself, and the stop lamp beside the board.
  const markTex = (d: number) =>
    cachedTexture(`stop-mark|${d}`, 128, 64, (c) => {
      c.fillStyle = "#f5c518";
      c.fillRect(0, 0, 128, 64);
      c.fillStyle = "#111";
      c.fillRect(0, 0, 128, 8);
      c.fillRect(0, 56, 128, 8);
      centreText(c, `${d} m`, 64, 34, 34, "#111", 120);
    });
  const flat = (tex: THREE.Texture, w: number, h: number, z: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
    p.rotation.set(-Math.PI / 2, 0, s0 < 0 ? -Math.PI / 2 : Math.PI / 2);
    p.position.set(s0 * (PLAT_EDGE + 1.05), PLAT_Y + 0.012, z);
    p.castShadow = false;
    g.add(p);
  };
  for (const d of [50, 25, 10, 5]) flat(markTex(d), 1.8, 0.9, -MARKER + d);
  flat(
    cachedTexture("stop-bar", 128, 32, (c) => {
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, 128, 32);
      centreText(c, "STOP", 64, 17, 24, "#c1121f", 120);
    }),
    1.9,
    0.5,
    -MARKER,
  );
  const stopLamp = new THREE.MeshBasicMaterial({ color: 0x222222 });
  stopLamp.userData.live = true;
  mesh(new THREE.BoxGeometry(0.06, 3.1, 0.06), mat("#333"), g, s0 * (PLAT_EDGE + 1.55), PLAT_Y + 1.55, -MARKER - 0.1);
  mesh(new THREE.BoxGeometry(0.5, 0.5, 0.24), mat("#1a1a1a", 0.6), g, s0 * (PLAT_EDGE + 1.55), PLAT_Y + 3.15, -MARKER);
  const lamp = mesh(new THREE.SphereGeometry(0.19, 14, 10), stopLamp, g, s0 * (PLAT_EDGE + 1.55), PLAT_Y + 3.15, -MARKER + 0.11);
  lamp.castShadow = false;
  lamp.userData.keep = true;
  // A big station on a two-track line: two more island platforms beyond the other main line (extraPlatforms).
  const extra = st.big && !emu && !fourTrack && !terminus;
  // Foot overbridge across all the tracks (to the far islands too at a big station), stairs down to each platform.
  const fob = mat("#8b8f94", 0.7, 0.2);
  const fobW = extra ? 66 : 48;
  const fobX = extra ? 15 : 6;
  mesh(new THREE.BoxGeometry(fobW, 0.5, 3.2), fob, g, fobX, 7.6, 70);
  for (const dz of [-1.5, 1.5]) mesh(new THREE.BoxGeometry(fobW, 1.2, 0.12), mat("#5d6e86", 0.6, 0.3), g, fobX, 8.4, 70 + dz);
  mesh(new THREE.BoxGeometry(fobW, 0.12, 3.6), roof, g, fobX, 10, 70);
  for (const x of extra ? [-16, -8, 10, ISLAND_X[0], ISLAND_X[1], 47] : [-16, -8, 10, 28]) mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), fob, g, x, 3.8, 70);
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
      new THREE.CylinderGeometry(16, 16, shedLen, 24, Math.ceil(shedLen / 6), true, -Math.PI / 2, Math.PI),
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
    // With the extra platforms on the right, the station building stands on the left, behind platform 1.
    const hs = extra ? -1 : s0;
    h.position.set(hs * (PLAT_EDGE + PLAT_W + (st.big ? 6 : 4)), 0, st.big ? 0 : -25);
    if (hs > 0) h.rotation.y = Math.PI;
    h.userData.solid = true;
    g.add(h);
  }
  if (st.big && !terminus && !emu) siding(g, st, PLATFORM_LEN);
  // The signal cabin beyond the platform end, beside the line.
  // Always on the far left, clear of every track (the loop at -7.5, your line, the down and fast lines and the
  // siding on the right) and of the left platform.
  if (!emu) signalCabin(g, st, -(PLAT_EDGE + PLAT_W + 8), -PLATFORM_LEN / 2 - 30, -1);
  // Crossovers at both ends of big stations: real track (stone ballast, concrete sleepers, rails) on a shallow
  // diagonal from your line across to the other main line, with a set of points at each end.
  const fixed: THREE.Object3D[] = [];
  if (st.big) {
    const len = 90;
    const diag = Math.hypot(len, DOWN_X);
    const stones = repeatTex("xover-ballast", 128, 256, 1, diag / 2.4, (c) => {
      c.fillStyle = "#3e3934";
      c.fillRect(0, 0, 128, 256);
      for (let i = 0; i < 900; i++) {
        const v = 88 + hash(i, 61) * 70;
        c.fillStyle = `rgb(${v + 8},${v + 4},${v - 6})`;
        c.beginPath();
        c.ellipse(hash(i, 62) * 128, hash(i, 63) * 256, 2 + hash(i, 64) * 3, 1.5 + hash(i, 65) * 2, hash(i, 66) * 3, 0, Math.PI * 2);
        c.fill();
      }
    });
    const ballast = new THREE.MeshStandardMaterial({ map: stones, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    const sleeperMat = mat("#a29d94", 0.9);
    const head = mat("#d9dee4", 0.18, 0.95);
    const web = mat("#6a4a36", 0.75, 0.35);
    const n = Math.floor(diag / 0.6);
    // The bed and the rails in short lengths (every 3 m): the curves bend the world vertex by vertex, and in one
    // 90 m piece they stayed straight chords across a curve while the sleepers followed it, off over the grass.
    const segs = Math.ceil(diag / 3);
    for (const [z0, dir] of [
      [-PLATFORM_LEN / 2 - XOVER_OFF, -1],
      [PLATFORM_LEN / 2 + XOVER_OFF, 1],
    ] as const) {
      const xo = new THREE.Group();
      // The bed lies a few centimetres under the main lines' (and is pushed back in the depth test), so where
      // the diagonal crosses them their sleepers and rails always show on top; 4 mm apart, it flickered over them.
      const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.2, diag, 1, segs), ballast);
      bed.rotation.x = -Math.PI / 2;
      bed.position.y = -0.035;
      bed.receiveShadow = true;
      xo.add(bed);
      const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.12, 0.24), sleeperMat, n);
      const tmp = new THREE.Object3D();
      // No sleepers where the diagonal runs into the main lines: theirs carry the points there.
      let ns = 0;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        if (u * DOWN_X < 1.7 || u * DOWN_X > DOWN_X - 1.7) continue;
        tmp.position.set(0, 0.04, -diag / 2 + u * diag);
        tmp.updateMatrix();
        sleepers.setMatrixAt(ns++, tmp.matrix);
      }
      sleepers.count = ns;
      sleepers.receiveShadow = true;
      xo.add(sleepers);
      for (const dx of [-GAUGE, GAUGE]) {
        mesh(new THREE.BoxGeometry(0.072, 0.045, diag, 1, 1, segs), head, xo, dx, 0.1575, 0).castShadow = false;
        mesh(new THREE.BoxGeometry(0.02, 0.1, diag, 1, 1, segs), web, xo, dx, 0.085, 0).castShadow = false;
        mesh(new THREE.BoxGeometry(0.14, 0.02, diag, 1, 1, segs), web, xo, dx, 0.035, 0).castShadow = false;
      }
      xo.rotation.y = Math.atan2(DOWN_X, len) * -dir;
      xo.position.set(DOWN_X / 2, 0, z0);
      g.add(xo);
      const p1 = pointsSet(1);
      p1.position.set(0, 0, z0 + (dir * len) / 2);
      if (dir > 0) p1.rotation.y = Math.PI;
      g.add(p1);
      const p2 = pointsSet(-1);
      p2.position.set(DOWN_X, 0, z0 - (dir * len) / 2);
      if (dir < 0) p2.rotation.y = Math.PI;
      g.add(p2);
      // Kept whole (not merged into the station), so they can stay on the main lines.
      for (const o of [xo, p1, p2]) {
        o.userData.keep = true;
        o.userData.baseX = o.position.x;
        fixed.push(o);
      }
    }
  }
  if (extra) extraPlatforms(g, st, PLATFORM_LEN, fixed, crowd, fob, roof, green, tiles, edge, inLoop ? STN_LOOP_X : 0);
  // Shunt signals: ground position-light signals at both platform ends, on the far side of your line.
  for (const z of [-PLATFORM_LEN / 2 - 25, PLATFORM_LEN / 2 + 25]) {
    const sh = new THREE.Group();
    mesh(new THREE.BoxGeometry(0.42, 0.5, 0.22), mat("#141414", 0.6), sh, 0, 0.4, 0);
    mesh(new THREE.BoxGeometry(0.12, 0.15, 0.12), mat("#3a3a3a", 0.7), sh, 0, 0.08, 0);
    for (const [x, y] of [
      [-0.11, 0.3],
      [0.11, 0.3],
    ] as const) {
      mesh(new THREE.CircleGeometry(0.06, 10), new THREE.MeshBasicMaterial({ color: x < 0 ? 0xff3a3a : 0xfff4dc, toneMapped: false }), sh, x, y, 0.115).castShadow = false;
    }
    sh.position.set(-s0 * 2.35, 0, z);
    g.add(sh);
  }
  // Town buildings (3models/buildings) behind the station, facing the line: a city's worth in the suburbs, a few in a
  // town, and out in the country a couple at a big station, none at a wayside halt (no tower blocks in the fields).
  const blocks = (theme === "suburban" ? (st.big ? 7 : 4) : theme === "town" ? (st.big ? 4 : 2) : st.big ? 2 : 0) + (extra ? 2 : 0);
  for (let i = 0; i < blocks; i++) {
    const b = model(`building${1 + Math.floor(hash(i, st.km * 3 + 1) * 4)}` as "building1");
    if (!b) break;
    const side = i % 3 === 2 ? -s0 : s0;
    const span = PLATFORM_LEN + 80;
    // Beyond the extra platforms on that side at a big station.
    b.position.set(side * ((extra && side > 0 ? 62 : 40) + hash(i, st.km + 5) * 18), 0, -span / 2 + ((i + 0.5) / blocks) * span);
    b.rotation.y = (side < 0 ? Math.PI / 2 : -Math.PI / 2) + (hash(i, 9) - 0.5) * 0.3;
    b.userData.solid = true;
    g.add(b);
  }
  // The station master (3models/peoples) by the stop board, facing the line.
  const sm = model("person");
  if (sm) {
    // In uniform: white shirt, black trousers and cap, the green flag held out to the train.
    paint(sm, "outfit_top", "#f4f4ef");
    paint(sm, "outfit_bottom", "#16181c");
    paint(sm, "outfit_shoes", "#101010");
    const h = (sm.userData.size as THREE.Vector3).y;
    const cap = mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.07, 14), mat("#16181c", 0.6), sm, 0, h - 0.03, 0);
    cap.castShadow = false;
    mesh(new THREE.BoxGeometry(0.28, 0.015, 0.1), mat("#16181c", 0.6), sm, 0, h - 0.06, 0.1).castShadow = false;
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), mat("#8a6a42", 0.8), sm, 0.3, h * 0.62, 0.18).rotation.x = 0.5;
    const flag = mesh(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshStandardMaterial({ color: "#1f9d3a", roughness: 0.8, side: THREE.DoubleSide }), sm, 0.3, h * 0.62 + 0.3, 0.33);
    flag.rotation.y = Math.PI / 2;
    // At the front end, a few metres behind the STOP board: beside the engine's cab when it stands at the platform.
    sm.position.set(s0 * (PLAT_EDGE + 2.2), PLAT_Y, -MARKER + 8);
    sm.rotation.y = s0 < 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(sm);
  }
  // The buildings' boxes, taken before their meshes are merged into the rest.
  g.updateMatrixWorld(true);
  const toStation = g.matrixWorld.clone().invert();
  const solidObjs = g.children.filter((o) => o.userData.solid);
  const solid = solidObjs.map((o) => ({ box: new THREE.Box3().setFromObject(o).applyMatrix4(toStation), fade: 1 }));
  const { mats: solidMats, fade: solidFade } = mergeSolids(g, solidObjs, toStation);
  mergeStatic(g, true);
  // What the merge leaves apart are the small parts with materials of their own (name boards, markers, signs, clocks):
  // about a hundred draws a station, a few pixels each from afar. They and the crowd go in a group shown only near.
  const detail = new THREE.Group();
  for (const c of [...g.children]) {
    const m = c as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || m.userData.keep) continue;
    const mt = m.material as THREE.Material;
    if (!Array.isArray(m.material) && mt.userData?.live) continue;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    if ((m.geometry.boundingSphere?.radius ?? 99) * Math.max(m.scale.x, m.scale.y, m.scale.z) < 4) detail.add(m);
  }
  g.add(detail);
  // Room for the crowd and the passengers getting off.
  const people = new People(detail, Math.ceil(crowd.length * 1.45) + walkers.length + 8);
  // Nothing in a station moves against the station except the parts on the main lines (fixed) and the crowd (its
  // instances): the rest have their matrices worked out once here, not again every frame.
  const moving = new Set<THREE.Object3D>();
  for (const o of fixed) o.traverse((x) => moving.add(x));
  g.traverse((o) => {
    if (o === g || moving.has(o)) return;
    o.updateMatrix();
    o.matrixAutoUpdate = false;
  });
  return { group: g, people, walkers, stopLamp, crowd, lastCount: -1, side: s0, fixed, solid, solidMats, solidFade, detail };
}

// ---- signals ------------------------------------------------------------------------------

interface SignalView {
  group: THREE.Group;
  lamps: { mat: THREE.MeshBasicMaterial; glow: THREE.Sprite; on: number; off: number }[];
  /** The calling-on unit under the main head: a small white light. */
  callOn: { unit: THREE.Group; mat: THREE.MeshBasicMaterial; glow: THREE.Sprite };
  /** The "A" marker plate of an automatic signal. */
  plate: THREE.Object3D;
  /** Junction route indicator: five white lights in a row, lit for the loop line. */
  feather: THREE.Group;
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
  // Automatic signals carry an "A" marker plate on the post.
  const aTex = cachedTexture("signal-a-plate", 64, 64, (c) => {
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(32, 32, 30, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#111";
    c.font = "900 40px Arial";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("A", 32, 35);
  });
  const plate = new THREE.Mesh(new THREE.CircleGeometry(0.22, 20), new THREE.MeshStandardMaterial({ map: aTex, roughness: 0.6 }));
  plate.position.set(0, 3.35, 0.16);
  g.add(plate);
  // Junction route indicator: five white lights leaning up to the left of the head (a diverging route).
  const feather = new THREE.Group();
  const fm = new THREE.MeshBasicMaterial({ color: 0xfff8e6, toneMapped: false });
  for (let i = 0; i < 5; i++) {
    mesh(new THREE.CircleGeometry(0.07, 10), fm, feather, -0.2 - i * 0.2, 0.12 + i * 0.16, 0.18).castShadow = false;
    const fg = glow(0xffffff, 0.7);
    fg.position.set(-0.2 - i * 0.2, 0.12 + i * 0.16, 0.22);
    feather.add(fg);
  }
  mesh(new THREE.BoxGeometry(1.15, 0.12, 0.2), mat("#111", 0.6), feather, -0.6, 0.02, 0.06);
  feather.position.set(0, 6.65, 0);
  feather.visible = false;
  g.add(feather);
  // The post, head and hoods in a few draws; the parts shown or hidden per signal stay whole.
  unit.userData.keep = true;
  plate.userData.keep = true;
  feather.userData.keep = true;
  mergeStatic(g);
  return { group: g, lamps, callOn: { unit, mat: cm, glow: cg }, plate, feather };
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
  const showroom = location.hash.startsWith("#showroom");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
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
  skyMat.transparent = true;
  // The skyline has a day and an evening painting (the same hills and buildings, dusk colours and lit windows);
  // the material blends from one to the other as the sun goes down, instead of switching at 5 pm.
  const skyEve = { map: { value: null as THREE.Texture | null }, mix: { value: 0 } };
  skyMat.onBeforeCompile = (sh) => {
    sh.uniforms.eveMap = skyEve.map;
    sh.uniforms.eveMix = skyEve.mix;
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nuniform sampler2D eveMap;\nuniform float eveMix;").replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
  diffuseColor *= mix(texture2D(map, vMapUv), texture2D(eveMap, vMapUv), eveMix);
#endif`,
    );
  };
  skyMat.customProgramCacheKey = () => "skyline-dusk";
  // Behind it: the sky dome (colours by the hour), the stars, the sun and the moon. They follow the camera.
  const domeU = {
    top: { value: new THREE.Color() },
    hor: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    sunCol: { value: new THREE.Color() },
    glow: { value: 0 },
    ground: { value: new THREE.Color() },
    groundMix: { value: 0 },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1300, 40, 20),
    new THREE.ShaderMaterial({ uniforms: domeU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }),
  );
  // Light from the sky: the same dome, with the land below, blurred into the scene's environment light. It
  // lights the shade and shows in paint and glass: blue at noon, gold at sunset, dark blue at night. It is
  // redrawn as the sky changes (a few times an hour of the sky's clock), not every frame.
  const envU = { ...domeU, ground: { value: new THREE.Color() }, groundMix: { value: 1 } };
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ uniforms: envU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, toneMapped: false })));
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let envKey = "";
  /** Redraws the light from the sky when the hour (in steps of about 5 minutes), the weather or the land has changed. */
  const skyLight = (hour: number, weather: string, groundCol: THREE.Color) => {
    const key = `${Math.round(hour * 12)}|${weather}|${groundCol.getHexString()}`;
    if (key === envKey) return;
    envKey = key;
    envU.ground.value.copy(groundCol).multiplyScalar(0.55);
    const next = pmrem.fromScene(envScene, 0, 1, 200, { size: 128 });
    scene.environment = next.texture;
    envTarget?.dispose();
    envTarget = next;
  };
  dome.renderOrder = -3;
  dome.frustumCulled = false;
  const heavens = new THREE.Group();
  heavens.add(dome);
  // Stars: about 1,800 over the upper sky, a few bright, most faint; they fade out at dawn.
  const starPos: number[] = [];
  const starCol: number[] = [];
  for (let i = 0; i < 1800; i++) {
    const y = 0.04 + hash(i, 301) * 0.96;
    const a = hash(i, 302) * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    starPos.push(Math.cos(a) * r * 1200, y * 1200, Math.sin(a) * r * 1200);
    const b = 0.35 + Math.pow(hash(i, 303), 3) * 0.65;
    const warm = hash(i, 304);
    starCol.push(b * (warm > 0.8 ? 1 : 0.86), b * 0.92, b * (warm < 0.2 ? 0.86 : 1));
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  starGeo.setAttribute("color", new THREE.Float32BufferAttribute(starCol, 3));
  const starMat = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -2;
  stars.frustumCulled = false;
  heavens.add(stars);
  const celestial = (tex: THREE.Texture, scale: number, blend: THREE.Blending) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: blend, transparent: true, depthWrite: false, fog: false }));
    sp.scale.set(scale, scale, 1);
    sp.renderOrder = -2;
    heavens.add(sp);
    return sp;
  };
  const sunGlow = celestial(glowTex(), 520, THREE.AdditiveBlending);
  const sunDisc = celestial(discTex("sun"), 95, THREE.NormalBlending);
  const moonGlow = celestial(glowTex(), 260, THREE.AdditiveBlending);
  const MOON_STEPS = 24;
  const phase = moonPhase();
  const moonDisc = celestial(moonTex(Math.round(phase * MOON_STEPS) % MOON_STEPS, MOON_STEPS), 62, THREE.NormalBlending);
  // How much of the moon is lit (0 new, 1 full): its glow and the moonlight follow.
  const moonLit = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  // Clouds: a wide layer overhead drifting with the wind, fading towards the horizon. Clear weather: scattered
  // cumulus; monsoon: a heavy grey deck.
  const fade = cachedTexture("cloud-fade", 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.55, "#fff");
    g.addColorStop(1, "#000");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  }, false);
  const cloudMap = cloudTex().clone();
  cloudMap.wrapS = cloudMap.wrapT = THREE.RepeatWrapping;
  cloudMap.repeat.set(4, 4);
  cloudMap.needsUpdate = true;
  const cloudMat = new THREE.MeshBasicMaterial({ map: cloudMap, alphaMap: fade, transparent: true, depthWrite: false, fog: false, opacity: 0.85 });
  const clouds = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), cloudMat);
  clouds.rotation.x = Math.PI / 2;
  clouds.position.y = 320;
  clouds.renderOrder = -1.5;
  clouds.frustumCulled = false;
  heavens.add(clouds);
  // Lightning: a jagged bolt from the cloud base down to the land, in the distance.
  const boltMat = new THREE.LineBasicMaterial({ color: 0xe8eeff, transparent: true, depthWrite: false, fog: false });
  const bolt = new THREE.Line(new THREE.BufferGeometry(), boltMat);
  bolt.renderOrder = -1.2;
  bolt.frustumCulled = false;
  bolt.visible = false;
  heavens.add(bolt);
  const boltGlow = celestial(glowTex(), 600, THREE.AdditiveBlending);
  boltGlow.material.color.set("#b9c8ff");
  boltGlow.visible = false;
  let boltAt = -99;
  heavens.traverse((o) => (o.userData.noBend = true));
  scene.add(heavens);
  const sunDir = new THREE.Vector3(0, 1, 0);
  const tmpDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3(0, -1, 0);
  const skyTop = new THREE.Color();
  const skyHor = new THREE.Color();
  const tmpCol = new THREE.Color();
  /** Sets the dome, sun, moon and stars for the hour; returns the horizon colour (for the haze). */
  const paintSky = (hour: number, rainy: boolean) => {
    skyColors(hour, skyTop, skyHor);
    bodyDir(hour, 6.1, 12.1, 1.2, sunDir);
    bodyDir(hour, 18.3, 11.4, 0.95, moonDir);
    if (rainy) {
      // Monsoon cloud: the colours greyed and dimmed, no sun or stars to be seen.
      const grey = tmpCol.set("#7d8489").multiplyScalar(Math.max(0.12, Math.min(1, (sunDir.y + 0.1) * 3)));
      skyTop.lerp(grey, 0.75);
      skyHor.lerp(grey, 0.7);
    }
    const sunUp = Math.max(0, Math.min(1, (sunDir.y + 0.08) / 0.2));
    const warm = Math.max(0, Math.min(1, sunDir.y / 0.45));
    domeU.top.value.copy(skyTop);
    domeU.hor.value.copy(skyHor);
    domeU.sunDir.value.copy(sunDir);
    domeU.sunCol.value.set("#ff9a4d").lerp(tmpCol.set("#fff2d8"), warm);
    domeU.glow.value = rainy ? 0 : sunUp;
    sunDisc.position.copy(sunDir).multiplyScalar(1150);
    sunGlow.position.copy(sunDisc.position);
    sunDisc.visible = sunGlow.visible = !rainy && sunDir.y > -0.06;
    sunGlow.material.color.copy(domeU.sunCol.value);
    sunGlow.material.opacity = 0.55 + (1 - warm) * 0.45;
    moonDisc.position.copy(moonDir).multiplyScalar(1150);
    moonGlow.position.copy(moonDisc.position);
    const moonUp = !rainy && moonDir.y > -0.04;
    moonDisc.visible = moonGlow.visible = moonUp;
    moonGlow.material.color.set("#9fb3ff");
    moonGlow.material.opacity = (0.1 + 0.3 * moonLit) * (1 - sunUp);
    moonDisc.material.opacity = 1 - sunUp * 0.6;
    starMat.opacity = rainy ? 0 : Math.max(0, Math.min(1, (-sunDir.y - 0.03) / 0.16));
    // Clouds: white by day, gold and pink when the sun is low, grey-blue by moonlight, dark under the monsoon.
    const night = Math.max(0, Math.min(1, (-sunDir.y + 0.02) / 0.14));
    const low = Math.max(0, 1 - Math.abs(sunDir.y - 0.04) / 0.22) * (1 - night);
    cloudMat.color.set("#ffffff").lerp(tmpCol.set("#ff9f7a"), low * 0.8).lerp(tmpCol.set("#2a3246").multiplyScalar(0.6 + moonLit * 0.6), night);
    if (rainy) cloudMat.color.lerp(tmpCol.set("#5d646c").multiplyScalar(1 - night * 0.75), 0.85);
    cloudMat.opacity = rainy ? 1 : 0.8;
    cloudMap.repeat.set(rainy ? 2 : 4, rainy ? 2 : 4);
    starMat.size = 1.7 * renderer.getPixelRatio();
    return skyHor;
  };
  let evening: boolean | null = null;

  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x7d7262, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.castShadow = true;
  let quality = graphicsLevel();
  let q: (typeof QUALITY)[1 | 2 | 3 | 4] = QUALITY[quality];
  sun.castShadow = q.shadows;
  sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 300 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  // The four tracks (the land around them is the terrain, built with the town scenery). The ballast texture
  // scrolls with the train.
  const world = new THREE.Group();
  scene.add(world);
  // For the fog cull: each part's bounding sphere, around its own position (parts move along the line, not turn).
  // Parts with any material outside the fog (fog: false) are never culled.
  const fogDir = new THREE.Vector3();
  const listenAt = new THREE.Vector3();
  const listenQ = new THREE.Quaternion();
  let listenLast = -1;
  let listenClose = 0;
  const fogAt = new THREE.Vector3();
  const fogSpheres = new WeakMap<THREE.Object3D, { center: THREE.Vector3; radius: number } | null>();
  const fogBounds = (o: THREE.Object3D) => {
    if (fogSpheres.has(o)) return fogSpheres.get(o) ?? null;
    // Big parts (stations, trains) go even with lamp glows that ignore the fog; small ones (signals) keep theirs.
    let ok = true;
    let parts = 0;
    o.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) parts++;
    });
    o.traverse((x) => {
      const m = (x as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m && !((x as THREE.Sprite).isSprite && parts > 40)) for (const mm of Array.isArray(m) ? m : [m]) if ((mm as THREE.MeshBasicMaterial).fog === false) ok = false;
    });
    o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) return null;
    const s = ok ? box.getBoundingSphere(new THREE.Sphere()) : null;
    const wp = o.getWorldPosition(new THREE.Vector3());
    const r = s ? { center: s.center.sub(wp), radius: s.radius } : null;
    fogSpheres.set(o, r);
    return r;
  };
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
  // The photographed ballast and its relief, once loaded: 1.2 m of stones a repeat (the photo is about a metre of
  // ballast), a shade darker, scrolling with the train.
  const PHOTO_TILE = SLEEPER_TILE / 2;
  const ballastPhotos: THREE.Texture[] = [];
  const ballastOn = (m: THREE.MeshStandardMaterial, width: number, key: "map" | "normalMap", t: THREE.Texture) => {
    const c = photoCopy(t, width / PHOTO_TILE, TRACK_LEN / PHOTO_TILE);
    ballastPhotos.push(c);
    m[key] = c;
    if (key === "map") m.color.multiplyScalar(0.82);
    if (key === "normalMap") m.bumpMap = null;
    m.needsUpdate = true;
  };
  whenPhoto("ballast", (t) => {
    ballastOn(ballastMat, 3.8, "map", t);
    ballastOn(shoulderMat, 0.9, "map", t);
  });
  whenPhoto("ballast-normal", (t) => {
    ballastOn(ballastMat, 3.8, "normalMap", t);
    ballastOn(shoulderMat, 0.9, "normalMap", t);
  });
  /** Rail: the polished running surface on top, rust on the web and foot. */
  const railMat = [mat("#d9dee4", 0.18, 0.95), mat("#6a4a36", 0.75, 0.35), mat("#5e4130", 0.8, 0.3)];
  const wireMat = mat("#3a3a3a", 0.5, 0.6);
  /**
   * The wires are 2-3 cm thick, thinner than a pixel from the chase or drone camera, so they vanished: each also gets
   * a hairline (always a pixel wide, whatever the distance), in points every 10 m so it bends with the track.
   */
  const wireLineMat = new THREE.LineBasicMaterial({ color: 0x2b2b2b });
  const wireLine = (x: number, y: number) => {
    const pts: number[] = [];
    for (let z = -TRACK_LEN / 2; z <= TRACK_LEN / 2; z += 10) pts.push(x, y, TRACK_MID + z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.Line(geo, wireLineMat);
    l.frustumCulled = false;
    world.add(l);
  };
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
    wireLine(x, WIRE_Y);
    wireLine(x, WIRE_Y + 1.1);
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
  const land = new Land(city, q.fineLand);
  let cityBase = Number.NaN;
  /** Counts the town's rebuilds: a block hidden before one is not put back by its old place. */
  let cityBuild = 0;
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
  // After dark about a third of the flats have their lights on (the same window grid, lit in places).
  const litTex = cachedTexture("local-windows-lit", 128, 256, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, 128, 256);
    for (let y = 10; y < 250; y += 24) {
      for (let x = 8; x < 124; x += 20) {
        if (hash(x * 3, y * 7) > 0.36) continue;
        c.fillStyle = hash(x, y * 5) > 0.7 ? "#cfe3ff" : "#ffd59a";
        c.fillRect(x, y, 12, 13);
      }
    }
  });
  const buildingMat = new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.85, emissiveMap: litTex, emissive: 0x000000 });
  buildingMat.userData.window = true;
  const buildings = new Scatter(unitBox, buildingMat, 520, city, false);
  // See-through copies of the blocks standing between the free camera and your train (see fadeBlockers).
  // Each copy has its own opacity (ghostA), so every block fades out and back in on its own.
  const ghostMat = buildingMat.clone();
  ghostMat.transparent = true;
  ghostMat.depthWrite = false;
  ghostMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float ghostA;\nvarying float vGhostA;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGhostA = ghostA;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vGhostA;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vGhostA;");
  };
  ghostMat.customProgramCacheKey = () => "city-ghost";
  const ghostGeo = unitBox.clone();
  const ghostA = new THREE.InstancedBufferAttribute(new Float32Array(24).fill(1), 1);
  ghostGeo.setAttribute("ghostA", ghostA);
  const ghosts = new THREE.InstancedMesh(ghostGeo, ghostMat, 24);
  ghosts.count = 0;
  ghosts.frustumCulled = false;
  ghosts.castShadow = false;
  city.add(ghosts);
  const tanks = new Scatter(new THREE.CylinderGeometry(0.8, 0.8, 1.4, 10).translate(0, 0.7, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 520, city, false);
  const huts = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 360, city, false);
  const tarps = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.7 }), 360, city, false);
  const walls = new Scatter(unitBox, new THREE.MeshStandardMaterial({ roughness: 0.9 }), 260, city, false);
  const trees = new Scatter(broadleafGeometry(5, 1), treeMaterial(), 1100, city, q.treeShadows);
  /** Forest on the hillsides: simpler trees, many of them. */
  const forest = new Scatter(farTreeGeometry(), plainMaterial(), 2600, city, false);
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
  const palmTrunks = new Scatter(palmTrunkGeometry(), plainMaterial(), 900, city, q.treeShadows);
  const palmCrowns = new Scatter(palmCrownGeometry(), crownMaterial(), 900, city, q.treeShadows);
  /** Grass by the line: tufts on a world-fixed grid, not casting shadows (they would only cost). */
  const grass = new Scatter(grassTuftGeometry(), grassMaterial(), 9000, city, false);
  // Keep the scenery off the railway: the station loops and their turnouts, the stations (platform, building and
  // signal cabin on the left), the sidings at big stations, and the roads over level crossings. In line positions
  // (p) and across (x); the town is laid out round the train at keepPos.
  let keepPos = 0;
  let keepZones: { p0: number; p1: number; x0: number; x1: number }[] = [];
  const keepOut = (x: number, z: number, half: number) => {
    const p = keepPos - z;
    for (const k of keepZones) if (p > k.p0 && p < k.p1 && x + half > k.x0 && x - half < k.x1) return true;
    return false;
  };
  for (const sc of [buildings, tanks, huts, tarps, walls, trees, forest, fields, rocks, palmTrunks, palmCrowns, grass]) sc.keepOut = keepOut;
  // Parts that go together are checked at one size, so none is left without the other.
  for (const sc of [palmTrunks, palmCrowns]) sc.footprint = 2.5;
  for (const sc of [huts, tarps]) sc.footprint = 3;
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
      // Not the two driving cars at the ends: they are the WAG-9 body, which has no passenger doors.
      for (let c = 1; c < CARS - 1; c++) for (const u of [0.17, 0.5, 0.83]) doorList.push(c * CAR_LEN + 0.3 + (CAR_LEN - 0.6) * (1 - u));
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
    for (const w of sv.walkers) list.push(walkerAt(w, clock));
    // Late: in the last seconds before the train leaves, someone sprints along the platform for a door.
    const runT = 7 - g.dwellT;
    if (doors.length && runT > 0 && g.dwellT > 0) {
      const door = doors[Math.floor(doors.length / 2)];
      const z = door + 42 - runT * 5.8;
      if (z > door + 0.5) list.push({ x: edgeX + sv.side * 1.6, y: PLAT_Y, z, look: 6 * 211, ry: Math.PI, walk: clock * 16, lean: 0 });
    }
    sv.people.update(list);
  };

  // Your train and its cab.
  let trainKey = "";
  let train = new THREE.Group();
  /** The local's headlight glows, and the train they were found in. */
  /**
   * Diesel exhaust: puffs from the stack, thin and pale at idle, thick and dark under power, a burst as the engine
   * catches; they rise, spread, fade and are left behind as the train runs. A small pool of sprites, reused.
   */
  const SMOKE_N = 72;
  const smokeTex = cachedTexture("smoke-puff", 64, 64, (c) => {
    const gr = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.55, "rgba(255,255,255,0.7)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = gr;
    c.fillRect(0, 0, 64, 64);
  });
  const puffs = Array.from({ length: SMOKE_N }, () => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0, fog: true }));
    sp.visible = false;
    sp.userData = { life: 0, max: 1, vy: 0, s0: 1, a: 0.5, grey: 0.5 };
    scene.add(sp);
    return sp;
  });
  let smokeNext = 0;
  let smokeI = 0;
  let wasCranking = false;
  const puff = (x: number, y: number, z: number, size: number, grey: number, alpha: number, rise: number, life: number, tint = -1) => {
    const sp = puffs[smokeI++ % SMOKE_N];
    sp.position.set(x + (Math.random() - 0.5) * 0.15, y, z + (Math.random() - 0.5) * 0.15);
    Object.assign(sp.userData, { life: 0, max: life, vy: rise, s0: size, a: alpha, grey, tint });
    sp.visible = true;
  };
  const updateSmoke = (g: LocalGame, dt: number, dark: boolean) => {
    const ls = g.locoSound;
    const diesel = !!ls && ls.kind === "diesel" && !g.inTunnel(g.pos);
    // The stack: the WDG-4G body's on the roof behind the cab (its top 4.46 m up, 7.0 m back: see modelDiesel), the
    // ALCO's on the long hood behind the cab, the Gevo's on the roof halfway back.
    const stack = g.rake.loco === "wdm3a" ? { y: 4.5, z: 12.0 } : g.rake.loco === "wdp4d" ? { y: 4.5, z: 11.0 } : { y: 4.55, z: 7.0 };
    const x = trainShift.value[0];
    if (diesel) {
      const cranking = g.crankingNow;
      if (wasCranking && !cranking && ls.powered) for (let i = 0; i < 6; i++) puff(x, stack.y + i * 0.15, stack.z, 0.6 + i * 0.1, 0.07, 0.9, 1.6 + i * 0.25, 2.4);
      wasCranking = cranking;
      smokeNext -= dt;
      if (smokeNext <= 0 && (ls.powered || cranking)) {
        const load = cranking ? 0.6 : ls.load;
        // Dense, dark exhaust: a puff every 0.06-0.16 s, dark grey at idle, black under power, lasting 2.2-3.4 s and
        // spreading to about 3.5 m (the stack's plume, not a cloud over the whole train).
        smokeNext = 0.16 - 0.1 * load;
        puff(x, stack.y, stack.z, 0.5 + load * 0.4, 0.16 - load * 0.12, 0.78 + load * 0.2, 1.4 + load * 2.0, 2.2 + load * 1.2);
      }
    }
    for (const sp of puffs) {
      if (!sp.visible) continue;
      const u = sp.userData as { life: number; max: number; vy: number; s0: number; a: number; grey: number; tint: number };
      u.life += dt;
      if (u.life >= u.max) {
        sp.visible = false;
        continue;
      }
      const t = u.life / u.max;
      // Rising and slowing, left behind by the train, spreading as it thins.
      sp.position.y += u.vy * dt;
      u.vy *= Math.max(0, 1 - dt * 0.8);
      sp.position.z += (g.reverse ? -g.v : g.v) * dt + dt * 0.3;
      sp.scale.setScalar(u.s0 + u.life * 0.75);
      const m = sp.material as THREE.SpriteMaterial;
      m.opacity = u.a * (1 - t * t) * Math.min(1, u.life * 6);
      if (u.tint >= 0) m.color.setHex(u.tint).multiplyScalar(dark ? 0.4 : 1);
      else m.color.setScalar(u.grey * (dark ? 0.35 : 1));
    }
  };

  // ---- Festivals: which one (checked every few seconds: the date or the Settings pick), Holi colour in the air
  // over the platform, and fireworks over the line after dark.
  let festNow: Festival = currentFestival();
  let festCheck = 0;
  /** Holi: the nearest station's place (in the world group) and its platform side, while it is close. */
  let holiAt: { x: number; z: number; side: number } | null = null;
  let holiNext = 0;
  const HOLI_COLS = [0xff4fa3, 0xffe14d, 0x3ddc84, 0x3fa9ff, 0xb46bff, 0xff7a1a];
  const sparkTex = cachedTexture("spark", 32, 32, (c) => {
    const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.35, "rgba(255,255,255,0.6)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = gr;
    c.fillRect(0, 0, 32, 32);
  });
  const FW_N = 7;
  const FW_P = 80;
  const FW_COLS = [0xffd34a, 0xff4060, 0x4ae0ff, 0x7dff6a, 0xff8a1e, 0xd27bff, 0xffffff];
  interface Burst {
    pts: THREE.Points;
    pos: Float32Array;
    dir: Float32Array;
    /** The line position it rises from, how far across, how high it bursts. */
    at: number;
    x: number;
    top: number;
    t: number;
    live: boolean;
    popped: boolean;
  }
  const bursts: Burst[] = Array.from({ length: FW_N }, () => {
    const pos = new Float32Array(FW_P * 3);
    const dir = new Float32Array(FW_P * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.6, map: sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    pts.visible = false;
    pts.frustumCulled = false;
    world.add(pts);
    return { pts, pos, dir, at: 0, x: 0, top: 50, t: 0, live: false, popped: false };
  });
  let fwNext = 0;
  const RISE_T = 1.1;
  const BURST_T = 2.6;
  const launch = (at: number, x: number) => {
    const b = bursts.find((u) => !u.live);
    if (!b) return;
    Object.assign(b, { at, x, top: 38 + Math.random() * 36, t: 0, live: true, popped: false });
    (b.pts.material as THREE.PointsMaterial).color.setHex(FW_COLS[Math.floor(Math.random() * FW_COLS.length)]);
    for (let i = 0; i < FW_P; i++) {
      // Even over a sphere, each spark a little faster or slower.
      const y = 1 - (2 * (i + 0.5)) / FW_P;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const sp = 0.8 + Math.random() * 0.4;
      b.dir.set([Math.cos(a) * r * sp, y * sp, Math.sin(a) * r * sp], i * 3);
    }
  };
  const updateFestival = (g: LocalGame, dt: number) => {
    festCheck -= dt;
    if (festCheck <= 0) {
      festCheck = 3;
      festNow = currentFestival();
    }
    // Holi by day: puffs of colour thrown up over the platform crowd.
    if (holiAt && !lampsOn && g.phase !== "done") {
      holiNext -= dt;
      if (holiNext <= 0) {
        holiNext = 0.18 + Math.random() * 0.3;
        const x = world.position.x + holiAt.x + holiAt.side * (PLAT_EDGE + 1.8 + Math.random() * 6);
        const z = holiAt.z + (Math.random() - 0.5) * Math.min(220, g.platformLen * 0.8);
        puff(x, PLAT_Y + 1.6 + Math.random(), z, 1.1 + Math.random() * 0.8, 1, 0.75, 0.7, 2.6, HOLI_COLS[Math.floor(Math.random() * HOLI_COLS.length)]);
      }
    }
    // Fireworks after dark: thick over a station ahead, now and then over the villages on the way.
    const on = fireworksNow(festNow) && lampsOn && g.phase !== "done" && !g.inTunnel(g.pos);
    if (on) {
      fwNext -= dt;
      if (fwNext <= 0) {
        let stn = -1;
        for (let i = 0; i < g.route.length; i++) {
          const z = zOf(g.stationPos(i));
          if (z < 200 && z > -1400) {
            stn = g.stationPos(i);
            break;
          }
        }
        fwNext = stn >= 0 ? 0.45 + Math.random() * 0.8 : 2.2 + Math.random() * 3;
        const at = stn >= 0 ? stn + (Math.random() - 0.5) * 320 : g.pos + 150 + Math.random() * 600;
        launch(at, (Math.random() < 0.5 ? -1 : 1) * (30 + Math.random() * 90));
      }
    }
    for (const b of bursts) {
      if (!b.live) {
        b.pts.visible = false;
        continue;
      }
      b.t += dt;
      const m = b.pts.material as THREE.PointsMaterial;
      b.pts.visible = true;
      b.pts.position.set(b.x, 0, zOf(b.at));
      const geo = b.pts.geometry;
      if (b.t < RISE_T) {
        // The rocket climbing: one spark.
        const u = b.t / RISE_T;
        b.pos[0] = Math.sin(b.t * 9) * 0.2;
        b.pos[1] = 2 + (b.top - 2) * (1 - (1 - u) * (1 - u));
        b.pos[2] = 0;
        geo.setDrawRange(0, 1);
        m.opacity = 0.9;
        m.size = 4;
      } else {
        const t = b.t - RISE_T;
        if (!b.popped) {
          b.popped = true;
          const w = new THREE.Vector3(b.x + world.position.x, b.top, zOf(b.at));
          if (w.distanceTo(camera.position) < 800) g.firework();
        }
        if (t > BURST_T) {
          b.live = false;
          continue;
        }
        const out = (36 * (1 - Math.exp(-1.7 * t))) / 1.7;
        const fall = 3 * t * t;
        for (let i = 0; i < FW_P; i++) {
          b.pos[i * 3] = b.dir[i * 3] * out;
          b.pos[i * 3 + 1] = b.top + b.dir[i * 3 + 1] * out - fall;
          b.pos[i * 3 + 2] = b.dir[i * 3 + 2] * out;
        }
        geo.setDrawRange(0, FW_P);
        const f = 1 - t / BURST_T;
        m.opacity = f * f * (0.75 + 0.25 * Math.sin(t * 40));
        m.size = 8;
      }
      (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  };
  /** The wheelsets of your train that turn (named "wheel"), and the train they were found in. */
  let wheels: THREE.Object3D[] = [];
  let wheelsOf: THREE.Object3D | null = null;
  /** The coaches' wheelsets (stock3d coachWheels: one instanced mesh a block), turned axle by axle. */
  let coachWheelSets: THREE.InstancedMesh[] = [];
  const wheelM = new THREE.Matrix4();
  const wheelQ = new THREE.Quaternion();
  const wheelP = new THREE.Vector3();
  const xAxis = new THREE.Vector3(1, 0, 0);
  let emuGlows: THREE.Object3D[] = [];
  let emuGlowsOf: THREE.Object3D | null = null;
  /** Platform lamps and coach windows are lit (dusk to dawn). */
  let lampsOn = false;
  /** Your train's pantographs and where each is between folded (0) and raised (1). */
  let pantos: { pose: (t: number) => void; active: boolean; t: number }[] = [];
  // Trains stay hidden until the 3D models have arrived (or 6 s pass), so the built-in stand-ins never flash up first.
  const modelsAsked = performance.now();
  const modelsWait = () => !modelsSettled() && performance.now() - modelsAsked < 6000;
  scene.add(train);
  const emuCab = buildCab();
  const locoCabs = { wap7: buildLocoCab("wap7"), wdm3a: buildLocoCab("wdm3a"), t18: buildLocoCab("t18") };
  scene.add(locoCabs.wap7.cab, locoCabs.wdm3a.cab, locoCabs.t18.cab);
  /** Which cab a train has: the WAG-9 shares the WAP-7's. */
  // The diesels share the WDM-3A cab, the electrics the WAP-7 cab.
  const eyeOf = (g: LocalGame) => (g.rake.loco === "wdg4" ? EYE.emd : g.rake.loco === "wdp4d" ? EYE.gevo : g.rake.loco === "wag12" ? EYE.wag12 : g.rake.loco === "wap4" || g.rake.loco === "wag7" ? EYE.boxcab : EYE[cabOf(g)]);
  const cabOf = (g: LocalGame): CabKind => (g.rake.loco === "t18" ? "t18" : LOCOS[g.rake.loco].kind === "diesel" ? "wdm3a" : "wap7");
  /** Driver's eye, and the headlights, per cab. */
  // lampY/lampZ: the headlight (on the WAP-7 it sits above the raked windscreen, about a metre back from the buffers);
  // lowX/lowY/lowZ: the two lower lamps on the nose (lowX 0: none).
  const EYE: Record<CabKind | "emd" | "gevo" | "wag12" | "boxcab", { y: number; z: number; lampY: number; lampZ: number; lowX: number; lowY: number; lowZ: number }> = {
    wap7: { y: 3.35, z: 2.25, lampY: 4.32, lampZ: 1.85, lowX: 0.72, lowY: 1.9, lowZ: 0.3 },
    // The WDM-3A (the ALCO model): the cab behind the short hood, the headlight on top of the short hood.
    wdm3a: { y: 3.55, z: 5.4, lampY: 4.1, lampZ: 1.4, lowX: 0, lowY: 0, lowZ: 0 },
    // The EMD diesels (WDP-4D, WDG-4: the WDG-4G model) share the diesel cab set, but their cab is right at the front,
    // the headlights low on the nose.
    emd: { y: 3.35, z: 1.5, lampY: 2.72, lampZ: 0.3, lowX: 0, lowY: 0, lowZ: 0 },
    // The WDP-4D (the GE Evolution model): its cab at the front, set back behind the short nose.
    gevo: { y: 3.6, z: 3.2, lampY: 2.9, lampZ: 0.35, lowX: 0, lowY: 0, lowZ: 0 },
    // The WAG-12B (built in code): the cab behind its raked front, a lamp pair high on the cab and one low on the nose.
    wag12: { y: 3.45, z: 1.75, lampY: 3.72, lampZ: 0.9, lowX: 0.95, lowY: 1.92, lowZ: -0.2 },
    // The WAP-4 and WAG-7 (built in code): the cab right behind the flat face, the twin lamp pod on the roof edge.
    boxcab: { y: 3.3, z: 1.0, lampY: 3.92, lampZ: -0.22, lowX: 1.15, lowY: 1.82, lowZ: -0.12 },
    t18: { y: 3.2, z: 4.75, lampY: 1.3, lampZ: -0.1, lowX: 0, lowY: 0, lowZ: 0 },
  };
  const { cab } = emuCab;
  scene.add(cab);
  const headBeam = new THREE.SpotLight(0xfff2cc, 0, 260, 0.32, 0.5, 1.2);
  headBeam.position.set(0, BODY_Y0 + BODY_H - 0.3, -0.5);
  headBeam.target.position.set(0, 0, -60);
  scene.add(headBeam, headBeam.target);

  // Other trains: a slow local the other way and fast locals on the through lines.
  /** Timetabled trains on the other lines, built as they come into view and dropped once they have gone. */
  const otherViews = new Map<number, THREE.Object3D>();
  // The 3D models (3models/) load in the background; trains and stations are rebuilt with them as they arrive.
  loadModels();
  let othersVersion = modelsVersion();
  // Night and tunnel lights on the front of your engine: the twin headlight up top and the two lower lamps on the
  // nose. They ride with the train (not bent with the track, and shifted with it into a loop line).
  // (Sized to the lamps: at 2.2 m the pair was one white blob over the whole cab front.)
  const engineGlow = [glow(0xfff2c0, 0.85), glow(0xfff2c0, 0.85), glow(0xfff6dc, 0.6), glow(0xfff6dc, 0.6)];
  for (const s of engineGlow) {
    s.userData.noBend = true;
    scene.add(s);
  }
  // The hazard flasher on the nose: an amber lamp blinking.
  const flasher = glow(0xffa21a, 2.6);
  flasher.visible = false;
  scene.add(flasher);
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

  // ---- Weather: rain falling round the camera, fog, a darker sky; and the hour of the day.
  const RAIN = 1400;
  const rain = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.018, 0.85, 0.018),
    new THREE.MeshBasicMaterial({ color: "#b9c6d2", transparent: true, opacity: 0.45, depthWrite: false, fog: false }),
    RAIN,
  );
  rain.userData.noBend = true;
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);
  const drops = Array.from({ length: RAIN }, () => new THREE.Vector3((Math.random() - 0.5) * 50, Math.random() * 22, -Math.random() * 70 + 8));
  const dropM = new THREE.Object3D();
  let wxKey = "";
  /** Light factors for the weather, applied on top of the light by the sun's height. */
  const wx = { hemi: 1, sun: 1, env: 1, night: false };
  const setWeather = (g: LocalGame) => {
    const hour = (g.skyClock / 3600) % 24;
    const night = hour >= 19.3 || hour < 5;
    const key = `${g.weather}|${night}`;
    if (key === wxKey) return;
    wxKey = key;
    const rainy = g.weather === "rain";
    const foggy = g.weather === "fog";
    wx.night = night;
    wx.sun = rainy ? 0.35 : foggy ? 0.3 : 1;
    wx.hemi = rainy ? 1.15 : foggy ? 1.2 : 1;
    wx.env = rainy ? 0.8 : foggy ? 0.6 : 1;
    rain.visible = rainy;
    // Wet ground and ballast shine a little.
    (land.mesh.material as THREE.MeshStandardMaterial).roughness = rainy ? 0.72 : 1;
    ballastMat.roughness = rainy ? 0.6 : 0.95;
    evening = null;
  };
  /** Fog, sky and background for the weather and the hour, after the sky preset is set. */
  const applyWeatherSky = (g: LocalGame) => {
    const rainy = g.weather === "rain";
    const foggy = g.weather === "fog";
    const near = rainy ? 30 : foggy ? 6 : 140;
    const far = rainy ? 430 : foggy ? 165 : 1050;
    fog.near = near;
    fog.far = far;
    if (rainy) fog.color.set(wx.night ? "#232833" : "#8e979e");
    if (foggy) fog.color.set(wx.night ? "#30343c" : "#c7ccd0");
    if (!rainy && !foggy && wx.night) fog.color.set("#1c2030");
    // Dense fog hides the sky. Otherwise the sky follows the hour, and the far skyline's haze and the fog over
    // the land take its horizon colour, so the land fades into the sky at sunrise, noon, sunset and night alike.
    sky.visible = !foggy;
    heavens.visible = !foggy;
    // The sky is worked out even in fog (the light follows the sun behind it); it shows only out of the fog.
    const horizon = paintSky((g.skyClock / 3600) % 24, rainy);
    if (!foggy) {
      skyMat.color.copy(horizon);
      fog.color.copy(horizon);
    }
    scene.background = fog.color.clone();
  };

  // ---- Station loop lines your train is routed into: the loop track, and points off and back onto your line.
  /** A length of proper track for loops and turnouts: stone ballast (its own, not scrolling), concrete sleepers, rails. */
  const sleeperGeo1 = new THREE.BoxGeometry(2.6, 0.12, 0.24);
  const sleeperMat1 = mat("#a29d94", 0.9);
  /** keep(z): whether a sleeper at local z is laid (a turnout leaves out those that would sit on the main line's). */
  const trackPiece = (len: number, keep: (z: number) => boolean = () => true) => {
    const t = new THREE.Group();
    const tex = ballastTex.clone();
    tex.repeat.set(1, len / SLEEPER_TILE);
    tex.offset.set(0, 0);
    tex.needsUpdate = true;
    // Under the main lines' bed (and pushed back), so a turnout never covers the line it leaves.
    const pieceMat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 2.5, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    whenPhoto("ballast", (p) => {
      pieceMat.map = photoCopy(p, 3.6 / PHOTO_TILE, len / PHOTO_TILE);
      pieceMat.color.multiplyScalar(0.82);
      pieceMat.needsUpdate = true;
    });
    whenPhoto("ballast-normal", (p) => {
      pieceMat.normalMap = photoCopy(p, 3.6 / PHOTO_TILE, len / PHOTO_TILE);
      pieceMat.bumpMap = null;
      pieceMat.needsUpdate = true;
    });
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.6, len, 1, Math.ceil(len / 5)), pieceMat);
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -0.035;
    bed.receiveShadow = true;
    t.add(bed);
    const n = Math.floor(len / SLEEPER);
    const sl = new THREE.InstancedMesh(sleeperGeo1, sleeperMat1, n);
    const o = new THREE.Object3D();
    let laid = 0;
    for (let i = 0; i < n; i++) {
      const z = -len / 2 + (i + 0.5) * SLEEPER;
      if (!keep(z)) continue;
      o.position.set(0, 0.04, z);
      o.updateMatrix();
      sl.setMatrixAt(laid++, o.matrix);
    }
    sl.count = laid;
    sl.receiveShadow = true;
    sl.frustumCulled = false;
    t.add(sl);
    for (const dx of [-GAUGE, GAUGE]) {
      // In sections, so the rails follow a curve.
      const seg = Math.ceil(len / 5);
      mesh(new THREE.BoxGeometry(0.072, 0.045, len, 1, 1, seg), railMat[0], t, dx, 0.1575, 0).castShadow = false;
      mesh(new THREE.BoxGeometry(0.02, 0.1, len, 1, 1, seg), railMat[1], t, dx, 0.085, 0).castShadow = false;
      mesh(new THREE.BoxGeometry(0.14, 0.02, len, 1, 1, seg), railMat[2], t, dx, 0.035, 0).castShadow = false;
    }
    return t;
  };
  /** Loop lines are built in lengths of this many metres, laid end to end. */
  const LOOP_PIECE = 100;
  // Four: where stations stand close (round Mumbai) three loops can be in view at once.
  const stnLoops = Array.from({ length: 4 }, () => {
    const o = new THREE.Group();
    // Up to 2.4 km of loop: pieces shown as needed.
    const pieces = Array.from({ length: 24 }, () => {
      const p = trackPiece(LOOP_PIECE);
      o.add(p);
      return p;
    });
    // The turnouts: angled track from your line across to the loop at each end, with the points on your line.
    const tl = Math.hypot(LOOP_TURN, STN_LOOP_X);
    // Where a turnout still runs over the main line (less than 2.7 m out, its sleepers would cross the main line's),
    // it has none of its own: the main line's sleepers carry both, as on real points. The piece is centred halfway
    // out and turned, so its lateral offset is STN_LOOP_X / 2 + side * slope * z.
    const slope = -STN_LOOP_X / tl;
    const turns = [1, -1].map((side) => {
      const t = trackPiece(tl, (z) => Math.abs(STN_LOOP_X / 2 + side * slope * z) > 2.7);
      o.add(t);
      return t;
    });
    // Facing points off your line, and trailing points back on (turned round, so built to the other hand).
    const pts = [pointsSet(-1), pointsSet(1)];
    for (const p of pts) o.add(p);
    o.visible = false;
    o.userData.movingParts = true;
    world.add(o);
    return { o, pieces, turns, pts };
  });
  /** A set of points starting to move: its point machine heard when the camera is within about 350 m. */
  const pointAt = new THREE.Vector3();
  const heard = (g: LocalGame, o: THREE.Object3D, started: boolean) => {
    if (started && o.getWorldPosition(pointAt).distanceTo(camera.position) < 350) g.pointMachine();
  };
  /**
   * Points on your route: set (thrown) from 300 m before the train reaches them until its rear has cleared them, so
   * you see them move and hear the point machine as you come up (at 700 m they moved out of earshot).
   */
  const routeSet = (g: LocalGame, at: number) => (g.pos > at - 300 && g.pos - g.trainLen < at + 8 ? 1 : 0);
  const updateStationLoops = (g: LocalGame, dt: number) => {
    // The loop you are in or coming to first, then the rest by distance: never one behind you taking its track.
    const dist = ([a, b]: [number, number]) => (g.pos < a ? a - g.pos : g.pos > b ? (g.pos - b) * 3 : 0);
    const near = g.loopsP.filter(([a, b]) => zOf(b) < 700 && zOf(a) > -2200).sort((x, y) => dist(x) - dist(y));
    stnLoops.forEach((L, i) => {
      const r = near[i];
      L.o.visible = !!r;
      if (!r) return;
      const [a, b] = r;
      // A loop just come into view: its points shown as they stand, not swung from the last loop's.
      const fresh = L.o.userData.forA !== a;
      L.o.userData.forA = a;
      heard(g, L.pts[0], throwPoints(L.pts[0], routeSet(g, a), fresh ? undefined : dt));
      heard(g, L.pts[1], throwPoints(L.pts[1], routeSet(g, b), fresh ? undefined : dt));
      // The loop proper, between the two turnouts, in lengths laid end to end.
      const za = zOf(a + LOOP_TURN);
      const zb = zOf(b - LOOP_TURN);
      const len = Math.max(0, za - zb);
      const count = Math.min(L.pieces.length, Math.ceil(len / LOOP_PIECE));
      L.o.position.set(0, 0, 0);
      L.pieces.forEach((p, k) => {
        p.visible = k < count;
        // The last piece overlaps the one before rather than running past the turnout.
        const zc = Math.max(zb + LOOP_PIECE / 2, za - LOOP_PIECE / 2 - k * LOOP_PIECE);
        p.position.set(STN_LOOP_X, 0, zc);
      });
      // Turnouts: from your line at the points across to the loop.
      const ang = Math.atan2(-STN_LOOP_X, LOOP_TURN);
      L.turns[0].position.set(STN_LOOP_X / 2, 0, zOf(a + LOOP_TURN / 2));
      L.turns[0].rotation.y = ang;
      L.turns[1].position.set(STN_LOOP_X / 2, 0, zOf(b - LOOP_TURN / 2));
      L.turns[1].rotation.y = -ang;
      L.pts[0].position.set(0, 0, zOf(a));
      L.pts[0].rotation.y = 0;
      L.pts[1].position.set(0, 0, zOf(b));
      L.pts[1].rotation.y = Math.PI;
    });
  };

  // ---- The goods yard a freight duty ends in: the siding off your line on the left (its facing points, the turnout,
  // the track to a buffer stop with its red lamp), and a second road beside it, off its own points, with a rake of
  // wagons stabled on it. Placed from g.siding as the train comes up to it.
  const yard = (() => {
    const o = new THREE.Group();
    const tl = Math.hypot(LOOP_TURN, STN_LOOP_X);
    const slope = -STN_LOOP_X / tl;
    const turn = trackPiece(tl, (z) => Math.abs(STN_LOOP_X / 2 + slope * z) > 2.7);
    o.add(turn);
    // Up to 1.2 km of siding (the longest freight, the turnout and room to spare).
    const pieces = Array.from({ length: 12 }, () => {
      const p = trackPiece(LOOP_PIECE);
      o.add(p);
      return p;
    });
    const pts = pointsSet(-1);
    o.add(pts);
    // The second road: 5.5 m further out, off points in the siding, a short turnout across.
    const ROAD2 = STN_LOOP_X - 5.5;
    const tl2 = Math.hypot(90, 5.5);
    const turn2 = trackPiece(tl2, (z) => Math.abs(-5.5 / 2 + (5.5 / tl2) * z) > 2.7);
    o.add(turn2);
    const pieces2 = Array.from({ length: 10 }, () => {
      const p = trackPiece(LOOP_PIECE);
      o.add(p);
      return p;
    });
    const pts2 = pointsSet(-1);
    o.add(pts2);
    const bufferStop = () => {
      const b = new THREE.Group();
      mesh(new THREE.BoxGeometry(3, 1.2, 1.2), mat("#c1272d", 0.6), b, 0, 0.9, 0);
      for (const x of [-0.84, 0.84]) mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.6, 12), mat("#e9e5dc", 0.5), b, x, 1.05, 0.7).rotation.x = Math.PI / 2;
      mesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }), b, 0, 1.7, 0.2).castShadow = false;
      const lg = glow(0xff3030, 1.6);
      lg.position.set(0, 1.7, 0.4);
      b.add(lg);
      o.add(b);
      return b;
    };
    const buf = bufferStop();
    const buf2 = bufferStop();
    // A stop board 'BERTH' where the front should stand, beside the siding.
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.6),
      new THREE.MeshStandardMaterial({
        roughness: 0.5,
        map: cachedTexture("berth-board", 128, 84, (c) => {
          c.fillStyle = "#f4f4f0";
          c.fillRect(0, 0, 128, 84);
          c.strokeStyle = "#c1272d";
          c.lineWidth = 8;
          c.strokeRect(4, 4, 120, 76);
          centreText(c, "STOP", 64, 44, 34, "#111", 110);
        }),
      }),
    );
    o.add(board);
    const post = mesh(new THREE.BoxGeometry(0.08, 2.0, 0.08), mat("#333"), o, 0, 1.0, 0);
    // Stabled wagons on the second road: covered wagons (BCN) in railway brown, a few in grey.
    const wagons = new THREE.Group();
    const brown = mat("#6b3a2a", 0.8);
    const grey = mat("#5c6670", 0.8);
    const under = mat("#222", 0.7, 0.4);
    const bogie = mat("#1a1a1a", 0.7, 0.5);
    for (let i = 0; i < 24; i++) {
      const z = -i * 11.2;
      mesh(new THREE.BoxGeometry(2.6, 0.35, 10.4), under, wagons, 0, 1.0, z);
      mesh(new THREE.BoxGeometry(3.1, 2.9, 10.2), hash(i, 991) > 0.8 ? grey : brown, wagons, 0, 2.65, z);
      for (const dz of [-3.6, 3.6]) mesh(new THREE.BoxGeometry(2.2, 0.6, 2.2), bogie, wagons, 0, 0.55, z + dz);
    }
    o.add(mergeStatic(wagons));
    o.visible = false;
    o.userData.movingParts = true;
    world.add(o);
    return { o, turn, pieces, pts, turn2, pieces2, pts2, buf, buf2, board, post, wagons: o.children[o.children.length - 1], ROAD2 };
  })();
  const updateGoodsYard = (g: LocalGame, dt: number) => {
    const sd = g.siding;
    const Y = yard;
    Y.o.visible = !!sd && zOf(sd.end) < 700 && zOf(sd.from) > -2200;
    if (!sd || !Y.o.visible) return;
    const { from, end } = sd;
    const ang = Math.atan2(-STN_LOOP_X, LOOP_TURN);
    Y.turn.position.set(STN_LOOP_X / 2, 0, zOf(from + LOOP_TURN / 2));
    Y.turn.rotation.y = ang;
    Y.pts.position.set(0, 0, zOf(from));
    // The siding: from the end of the turnout to the buffer stop, in lengths laid end to end.
    const za = zOf(from + LOOP_TURN);
    const zb = zOf(end + 2);
    Y.pieces.forEach((p, k) => {
      const zc = Math.max(zb + LOOP_PIECE / 2, za - LOOP_PIECE / 2 - k * LOOP_PIECE);
      p.visible = za - k * LOOP_PIECE > zb;
      p.position.set(STN_LOOP_X, 0, zc);
    });
    Y.buf.position.set(STN_LOOP_X, 0, zOf(end) - 1.0);
    Y.board.position.set(STN_LOOP_X + 2.3, 2.0, zOf(end - BERTH));
    Y.post.position.set(STN_LOOP_X + 2.3, 1.0, zOf(end - BERTH) - 0.06);
    // The second road: points in the siding 30 m past its turnout, across in 90 m, then to its own buffers.
    const p2 = from + LOOP_TURN + 30;
    Y.pts2.position.set(STN_LOOP_X, 0, zOf(p2));
    Y.turn2.position.set(STN_LOOP_X - 5.5 / 2, 0, zOf(p2 + 45));
    Y.turn2.rotation.y = Math.atan2(5.5, 90);
    const z2a = zOf(p2 + 90);
    const z2b = zOf(end - 20);
    Y.pieces2.forEach((p, k) => {
      const zc = Math.max(z2b + LOOP_PIECE / 2, z2a - LOOP_PIECE / 2 - k * LOOP_PIECE);
      p.visible = z2a - k * LOOP_PIECE > z2b;
      p.position.set(Y.ROAD2, 0, zc);
    });
    Y.buf2.position.set(Y.ROAD2, 0, zOf(end - 20) - 1.0);
    Y.wagons.position.set(Y.ROAD2, 0, zOf(end - 26));
    // Into the siding: the facing points set for it as you come up; the second road's stay lying for the siding.
    const fresh = Y.o.userData.forFrom !== from;
    Y.o.userData.forFrom = from;
    heard(g, Y.pts, throwPoints(Y.pts, routeSet(g, from) || (g.pos > from ? 1 : 0), fresh ? undefined : dt));
    throwPoints(Y.pts2, 0);
  };

  // ---- The engine change: the shed line off your line on the left (facing points, a short turnout, the line
  // running on), and the old engine on it, a train of its own, leaving for the shed.
  const shed = (() => {
    const o = new THREE.Group();
    const tl = Math.hypot(OLD_TURN, OLD_X);
    const slope = -OLD_X / tl;
    const turn = trackPiece(tl, (z) => Math.abs(OLD_X / 2 + slope * z) > 2.7);
    o.add(turn);
    const pieces = Array.from({ length: Math.ceil(OLD_RUN / LOOP_PIECE) }, () => {
      const p = trackPiece(LOOP_PIECE);
      o.add(p);
      return p;
    });
    const pts = pointsSet(-1);
    o.add(pts);
    o.visible = false;
    o.userData.movingParts = true;
    world.add(o);
    return { o, turn, pieces, pts };
  })();
  let oldObj: THREE.Object3D | null = null;
  let oldKey = "";
  const updateShed = (g: LocalGame, dt: number) => {
    const a = g.shedSpur;
    shed.o.visible = a !== null && zOf(a + OLD_TURN + OLD_RUN) < 700 && zOf(a) > -2200;
    if (a !== null && shed.o.visible) {
      shed.turn.position.set(OLD_X / 2, 0, zOf(a + OLD_TURN / 2));
      shed.turn.rotation.y = Math.atan2(-OLD_X, OLD_TURN);
      shed.pts.position.set(0, 0, zOf(a));
      shed.pieces.forEach((p, k) => p.position.set(OLD_X, 0, zOf(a + OLD_TURN + (k + 0.5) * LOOP_PIECE)));
      // Set for the shed line while the old engine goes out over them, then back for your train.
      const o = g.oldLoco;
      const out = !!o && g.oldLocoFront() - LOCOS[o.id].len < a + 10;
      heard(g, shed.pts, throwPoints(shed.pts, out ? 1 : 0, dt));
    }
    const o = g.oldLoco;
    const key = o ? `${o.id}|${o.livery}|${o.from}|${modelsVersion()}` : "";
    if (key !== oldKey) {
      if (oldObj) release(oldObj);
      oldObj = null;
      oldKey = key;
      if (o) {
        oldObj = buildRake({ ...g.rake, loco: o.id, locoLivery: o.livery, coaches: [] }, "", true);
        world.add(oldObj);
      }
    }
    if (!o || !oldObj) return;
    // Its front on the turnout, the body behind following the curve.
    const p = g.oldLocoFront();
    const x = OLD_X * g.oldLocoAcross(p);
    const dxdp = (OLD_X * (g.oldLocoAcross(p) - g.oldLocoAcross(p - 1))) / 1;
    oldObj.position.set(x, 0, zOf(p));
    oldObj.rotation.y = -Math.atan(dxdp);
    oldObj.visible = !g.inTunnel(p);
  };

  // ---- Ghost race (bestrun.ts): your best run of this duty, a see-through engine where it was at this time.
  let rivalObj: THREE.Object3D | null = null;
  let rivalKey = "";
  const updateRival = (g: LocalGame, clock: number) => {
    const r = g.rival;
    const key = r ? `${g.emu ? `emu|${g.fast}` : `${g.rake.loco}|${g.rake.locoLivery}`}|${modelsVersion()}` : "";
    if (key !== rivalKey) {
      if (rivalObj) release(rivalObj);
      rivalObj = null;
      rivalKey = key;
      if (r) {
        rivalObj = g.emu ? buildTrain("", g.fast) : buildRake({ ...g.rake, coaches: [] }, "", true);
        const glass = new THREE.MeshBasicMaterial({ color: 0x7fe3ff, transparent: true, opacity: 0.28, depthWrite: false, fog: true });
        rivalObj.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.material = glass;
          m.castShadow = m.receiveShadow = false;
          m.renderOrder = 5;
        });
        rivalObj.userData.glass = glass;
        world.add(rivalObj);
      }
    }
    if (!r || !rivalObj) return;
    const p = g.rivalPos;
    const gap = Math.abs(g.rivalGap);
    rivalObj.position.set(STN_LOOP_X * g.loopBlend(p), 0, zOf(p));
    rivalObj.visible = gap > 3 && gap < 1500 && !g.inTunnel(p) && g.phase !== "done";
    // A slow shimmer, so it reads as a ghost and not a train.
    // Thinner close ahead of the cab, so it never hides the line and the signals.
    const thin = g.view === "cab" && g.rivalGap > 0 ? Math.min(1, Math.max(0.45, (g.rivalGap - 30) / 400)) : 1;
    (rivalObj.userData.glass as THREE.MeshBasicMaterial).opacity = (0.2 + 0.06 * Math.sin(clock * 3)) * thin;
  };

  // ---- Events on the way (engine.ts LineEvent): cattle or people on your line who go off it when you sound the
  // horn; a fallen tree or boulders, with the trackman and his flag before it and the gang that clears it.
  /** A zebu cow, head to -z: body, legs, the hump, head and horns, the tail. */
  const cow = (col: string) => {
    const c = new THREE.Group();
    const m = mat(col, 0.85);
    mesh(new THREE.BoxGeometry(0.62, 0.62, 1.45), m, c, 0, 1.05, 0);
    for (const [x, z] of [[-0.2, -0.52], [0.2, -0.52], [-0.2, 0.52], [0.2, 0.52]]) mesh(new THREE.BoxGeometry(0.13, 0.8, 0.13), m, c, x, 0.4, z);
    mesh(new THREE.BoxGeometry(0.4, 0.26, 0.36), m, c, 0, 1.42, -0.45);
    mesh(new THREE.BoxGeometry(0.34, 0.36, 0.52), m, c, 0, 1.26, -0.92);
    mesh(new THREE.BoxGeometry(0.56, 0.05, 0.05), mat("#d8d0bc", 0.6), c, 0, 1.5, -0.82);
    mesh(new THREE.BoxGeometry(0.05, 0.6, 0.05), m, c, 0, 0.85, 0.75);
    return mergeStatic(c);
  };
  const COW_COLS = ["#f2efe6", "#8a5a3c", "#3a302a", "#c9b79c", "#e9e4d8"];
  const figure = (top: string, hair: Hair, i: number) =>
    buildRig({ skin: SKINS[i % SKINS.length], top, trunks: PANTS[i % PANTS.length], boots: "#1a1a1a", hair, hairColor: "#16110e", mustache: i % 2 === 0, belly: false, glasses: false, jacket: false, extra: "none", size: 0.95, sleeves: true });
  const walkPose = (ph: number): Pose => {
    const s = Math.sin(ph);
    return { lean: 0.05, armF: [-s * 0.5, 0.3], armB: [s * 0.5, 0.3], legF: [s * 0.45, 0.1 + Math.max(0, -s) * 0.5], legB: [-s * 0.45, 0.1 + Math.max(0, s) * 0.5], drop: 0 };
  };
  /** Faces a figure (local +x forward) or a cow (head to -z) the way of a world direction across (+1 right, -1 left) or back down the line (0). */
  const faceRig = (r: Rig, dir: number) => (r.inner.rotation.y = dir > 0 ? 0 : dir < 0 ? Math.PI : -Math.PI / 2);
  interface EventView {
    g: THREE.Group;
    cows: { o: THREE.Object3D; x0: number; dz: number; delay: number; ry: number }[];
    walkers: { r: Rig; x0: number; dz: number; delay: number }[];
    block: THREE.Group | null;
    flagman: Rig | null;
    flag: THREE.Mesh | null;
    gang: Rig[];
  }
  const eventViews = new Map<LineEvent, EventView>();
  const buildEventView = (e: LineEvent, k: number): EventView => {
    const g = new THREE.Group();
    g.name = `event-${e.kind}`;
    const v: EventView = { g, cows: [], walkers: [], block: null, flagman: null, flag: null, gang: [] };
    if (e.kind === "cattle") {
      for (let i = 0; i < 3; i++) {
        const o = cow(COW_COLS[Math.floor(hash(k, i + 40) * COW_COLS.length)]);
        g.add(o);
        v.cows.push({ o, x0: -0.9 + hash(k, i + 41) * 1.9, dz: (i - 1) * 4.5 + (hash(k, i + 42) - 0.5) * 2, delay: i * 0.6 + hash(k, i + 43) * 0.5, ry: hash(k, i + 44) * Math.PI * 2 });
      }
    } else if (e.kind === "people") {
      for (let i = 0; i < 3; i++) {
        const r = figure(SHIRTS[Math.floor(hash(k, i + 50) * SHIRTS.length)], "short", k + i);
        g.add(r.outer);
        v.walkers.push({ r, x0: -1 + i * 0.9, dz: (i - 1) * 2.2, delay: i * 0.25 });
      }
    } else {
      const block = new THREE.Group();
      if (e.kind === "tree") {
        const bark = mat("#5a3d2b", 0.9);
        const leaf = mat("#3f6b2e", 0.85);
        const trunk = mesh(new THREE.CylinderGeometry(0.3, 0.4, 11, 8), bark, block, 0.8, 0.42, 0);
        trunk.rotation.set(0, 0.35, Math.PI / 2);
        for (let i = 0; i < 6; i++) mesh(new THREE.IcosahedronGeometry(0.9 + hash(k, i + 60) * 0.9, 0), leaf, block, -4.2 - hash(k, i + 61) * 2.5, 0.8 + hash(k, i + 62) * 0.8, (hash(k, i + 63) - 0.5) * 3.5);
        for (let i = 0; i < 3; i++) mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.2, 5), bark, block, -1.5 - i * 1.2, 0.9, (i - 1) * 0.8).rotation.set(0.6 * (i - 1), 0, 0.9);
      } else {
        const rock = new THREE.MeshStandardMaterial({ color: "#7a6c5c", roughness: 0.95, flatShading: true });
        for (let i = 0; i < 7; i++) {
          const r = 0.35 + hash(k, i + 70) * 0.75;
          mesh(new THREE.IcosahedronGeometry(r, 0), rock, block, -2.2 + hash(k, i + 71) * 4.4, r * 0.6, (hash(k, i + 72) - 0.5) * 5).rotation.set(hash(k, i + 73) * 3, hash(k, i + 74) * 3, 0);
        }
      }
      g.add(block);
      v.block = block;
      const fm = figure("#2a4f8a", "cap", k);
      const stick = mesh(new THREE.BoxGeometry(0.03, 0.9, 0.03), mat("#6b4a2b", 0.8), fm.hand, 0, -0.1, 0);
      stick.castShadow = false;
      const flag = mesh(new THREE.PlaneGeometry(0.55, 0.4), new THREE.MeshStandardMaterial({ color: "#d62828", side: THREE.DoubleSide, roughness: 0.7 }), fm.hand, 0, 0.25, 0.3);
      flag.rotation.y = Math.PI / 2;
      g.add(fm.outer);
      v.flagman = fm;
      v.flag = flag;
      for (let i = 0; i < 3; i++) {
        const w = figure("#ff7a1a", "helmet", k + i + 3);
        w.outer.visible = false;
        g.add(w.outer);
        v.gang.push(w);
      }
    }
    world.add(g);
    return v;
  };
  const updateEvents = (g: LocalGame, clock: number) => {
    const live = new Set<LineEvent>();
    g.events.forEach((e, k) => {
      const blocked = e.kind === "tree" || e.kind === "rocks";
      const z = zOf(e.pos);
      const zFlag = zOf(e.pos - FLAG_BACK);
      if (z > 700 || (blocked ? zFlag : z) < -2000) return;
      live.add(e);
      let v = eventViews.get(e);
      if (!v) {
        v = buildEventView(e, k);
        eventViews.set(e, v);
      }
      v.g.position.set(0, 0, 0);
      const across = (x0: number, u: number) => x0 + (e.side * 6.5 - x0) * (u * u * (3 - 2 * u));
      for (const c of v.cows) {
        const t = e.state === "waiting" ? 0 : e.state === "gone" ? 99 : Math.max(0, e.t - c.delay);
        const u = Math.min(1, t / 2.6);
        const moving = u > 0 && u < 1;
        c.o.position.set(across(c.x0, u), moving ? Math.abs(Math.sin(clock * 7 + c.delay * 3)) * 0.05 : 0, z + c.dz);
        // Grazing at an angle on the line; off to the side, then turned to graze there again.
        c.o.rotation.y = moving ? (e.side > 0 ? -Math.PI / 2 : Math.PI / 2) : u >= 1 ? c.ry + 1 : c.ry;
      }
      for (const w of v.walkers) {
        const t = e.state === "waiting" ? 0 : e.state === "gone" ? 99 : Math.max(0, e.t - w.delay);
        const u = Math.min(1, t / 1.6);
        // On the line they dawdle across slowly; the horn sends them off at a trot.
        const x = e.state === "waiting" ? w.x0 + Math.sin(clock * 0.3 + w.delay * 5) * 0.6 : across(w.x0, u);
        w.r.outer.position.set(x, 0, z + w.dz);
        faceRig(w.r, e.state === "waiting" ? (Math.sin(clock * 0.3 + w.delay * 5 + 1.57) > 0 ? 1 : -1) : e.side);
        setPose(w.r, u < 1 ? walkPose(clock * (e.state === "waiting" ? 5 : 11) + w.delay * 3) : standPose(clock));
      }
      if (v.block) {
        const done = e.state === "cleared";
        // Cleared: the tree cut and moved aside, the rocks rolled off, beside the line on the left.
        v.block.position.set(done ? -6.5 : 0, 0, z);
        v.block.scale.setScalar(done ? 0.6 : 1);
        v.block.visible = !(done && z > 30);
      }
      if (v.flagman && v.flag) {
        v.flagman.outer.position.set(-4.4, 0, zFlag);
        faceRig(v.flagman, 0);
        const wave = e.state === "cleared" ? 0 : Math.sin(clock * 3) * 0.35;
        setPose(v.flagman, { lean: 0, armF: [2.2 + wave, 0.2], armB: [-0.1, 0.3], legF: [0.1, 0], legB: [-0.1, 0], drop: 0 });
        (v.flag.material as THREE.MeshStandardMaterial).color.set(e.state === "cleared" ? "#2aa84a" : "#d62828");
      }
      v.gang.forEach((r, i) => {
        r.outer.visible = e.state === "clearing" || e.state === "cleared";
        if (e.state === "clearing") {
          r.outer.position.set(-2 + i * 2, 0, z - 2.5 + i * 1.5);
          faceRig(r, i === 1 ? 0 : i === 0 ? 1 : -1);
          const h = Math.sin(clock * 4 + i * 2);
          setPose(r, { lean: 0.35, armF: [1.2 + h * 0.6, 0.6], armB: [1.0 - h * 0.5, 0.6], legF: [0.35, 0.3], legB: [-0.2, 0.2], drop: 0.12 });
        } else {
          r.outer.position.set(-4.6 - i * 0.9, 0, z + 3 + i * 1.2);
          faceRig(r, 1);
          setPose(r, standPose(clock));
        }
      });
    });
    for (const [e, v] of eventViews) {
      if (live.has(e)) continue;
      release(v.g);
      eventViews.delete(e);
    }
  };

  // ---- The Rajdhani that overtakes you while you stand in a loop (engine.ts overtaker): on the main line beside you.
  let overObj: THREE.Object3D | null = null;
  const updateOvertaker = (g: LocalGame) => {
    const o = g.overtaker;
    if (!o) {
      if (overObj) putTrain(overObj);
      overObj = null;
      return;
    }
    if (!overObj) {
      const preset = PRESETS.find((p) => p.id === o.preset) ?? PRESETS[0];
      overObj = takeTrain(`rake|${o.preset}|overtaker`, () => buildRake(preset.rake, "NEW DELHI"));
    }
    overObj.position.set(0, 0, zOf(o.front));
    overObj.visible = !g.inTunnel(o.front);
  };

  // ---- The light engine crossing over at a big station (engine.ts crossMove): along your line, over the crossover's
  // diagonal and away on the other main line; its body laid along the chord from its rear to its front.
  let crossObj: THREE.Object3D | null = null;
  let crossKey = "";
  const updateCrossing = (g: LocalGame) => {
    const m = g.crossMove;
    const key = m ? `${m.loco}|${m.livery}|${modelsVersion()}` : "";
    if (key !== crossKey) {
      if (crossObj) release(crossObj);
      crossObj = null;
      crossKey = key;
      if (m) {
        crossObj = buildRake({ ...g.rake, loco: m.loco, locoLivery: m.livery, coaches: [] }, "", true);
        world.add(crossObj);
      }
    }
    if (!m || !crossObj) return;
    const f = g.crossAt(m.s);
    const r = g.crossAt(m.s - m.len);
    crossObj.position.set(f.x, 0, zOf(f.p));
    crossObj.rotation.y = -Math.atan2(f.x - r.x, f.p - r.p);
    crossObj.visible = zOf(f.p) < 600 && zOf(f.p) > -2500;
  };

  // ---- A collision (engine.ts collision): your train jolts, the train you ran into is shoved on and tips, a cloud
  // of dust and smoke billows up and debris flies; the camera shakes (below). About 3 s before the incident screen.
  let hitView: THREE.Object3D | null = null;
  let collisionShown = false;
  const debrisMat = mat("#3a3530", 0.85);
  const debris = Array.from({ length: 16 }, () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.4), debrisMat);
    m.visible = false;
    m.userData = { v: new THREE.Vector3(), spin: new THREE.Vector3(), noBend: true };
    scene.add(m);
    return m;
  });
  const updateCollision = (g: LocalGame, dt: number) => {
    const c = g.collision;
    if (!c) {
      if (hitView) hitView.rotation.set(0, 0, 0);
      hitView = null;
      collisionShown = false;
      train.rotation.x = train.rotation.z = 0;
      for (const d of debris) d.visible = false;
      return;
    }
    const sev = Math.min(1, c.kmh / 60);
    const zHit = zOf(c.at);
    if (!collisionShown) {
      collisionShown = true;
      for (let i = 0; i < 28; i++) puff((Math.random() - 0.5) * 3.5, 0.4 + Math.random() * 3, zHit + (Math.random() - 0.5) * 5, 1.6 + Math.random() * 2.6 * (0.5 + sev), 0.4 + Math.random() * 0.25, 0.9, 0.5 + Math.random() * 1.5, 3 + Math.random() * 2.5);
      for (const d of debris) {
        d.position.set((Math.random() - 0.5) * 2.4, 1 + Math.random() * 1.5, zHit + (Math.random() - 0.5) * 2);
        d.userData.v.set((Math.random() - 0.5) * 9 * (0.4 + sev), 3 + Math.random() * 6 * (0.4 + sev), (Math.random() - 0.5) * 7 * (0.4 + sev));
        d.userData.spin.set(Math.random() * 9, Math.random() * 9, Math.random() * 9);
        d.visible = true;
      }
    }
    for (const d of debris) {
      if (!d.visible) continue;
      const v = d.userData.v as THREE.Vector3;
      const spin = d.userData.spin as THREE.Vector3;
      v.y -= 9.8 * dt;
      d.position.addScaledVector(v, dt);
      if (d.position.y < 0.07) {
        // Landing: bounces a little and skids to rest.
        d.position.y = 0.07;
        v.set(v.x * 0.45, Math.abs(v.y) * 0.22, v.z * 0.45);
        spin.multiplyScalar(0.5);
      }
      d.rotation.x += spin.x * dt;
      d.rotation.y += spin.y * dt;
      d.rotation.z += spin.z * dt;
    }
    // Your train: a hard jolt that dies away.
    const jolt = Math.sin(c.t * 14) * Math.exp(-c.t * 2.5) * 0.05 * (0.3 + sev);
    train.rotation.x = -Math.abs(jolt) * 0.8;
    train.rotation.z = jolt * 0.5;
    // The train ahead: shoved on by the blow and tipped.
    hitView = (c.id === -2 ? crossObj : trafficViews.get(c.id)) ?? hitView;
    if (hitView) {
      const u = Math.min(1, c.t / 0.7);
      const e = 1 - (1 - u) * (1 - u);
      // A long train turned about its front would swing its rear far off the line: shoved a little and rocked.
      hitView.position.z -= Math.min(1.8, c.kmh / 40) * e;
      hitView.rotation.z = Math.sin(c.t * 9) * Math.exp(-c.t * 2) * 0.05 * (0.3 + sev);
    }
  };

  /** The Inside view's room, and what it was built for. */
  let insideObj: THREE.Object3D | null = null;
  let insideKey = "";
  let shellsFor = "";

  // ---- Trains ahead on your line, and the loop a freight pulls into.
  const LOOP_X = -7.5;
  const trafficViews = new Map<number, THREE.Object3D>();
  const loopTrack = new THREE.Group();
  {
    const len = 900;
    const bed = new THREE.Mesh(new THREE.PlaneGeometry(3.8, len, 1, len / 5), ballastMat);
    bed.rotation.x = -Math.PI / 2;
    bed.position.set(0, 0.01, -len / 2);
    bed.receiveShadow = true;
    loopTrack.add(bed);
    const loopRail = mergeGeometries([0.072, 0.02, 0.14].map((w, i) => new THREE.BoxGeometry(w, [0.045, 0.1, 0.02][i], len, 1, 1, len / 4).translate(0, [0.1575, 0.085, 0.035][i], -len / 2)), true)!;
    for (const dx of [-GAUGE, GAUGE]) mesh(loopRail, railMat, loopTrack, dx, 0, 0).castShadow = false;
    // The turnout: a short angled length from your line into the loop.
    const turn = new THREE.Group();
    const tl = Math.hypot(140, LOOP_X);
    const tb = new THREE.Mesh(new THREE.PlaneGeometry(3.6, tl), ballastMat);
    tb.rotation.x = -Math.PI / 2;
    // Under the main line's bed, so it never covers your line where it leaves it.
    tb.position.set(0, -0.035, -tl / 2);
    turn.add(tb);
    turn.rotation.y = Math.atan2(LOOP_X, 140);
    turn.position.set(-LOOP_X, 0, 140);
    loopTrack.add(turn);
    loopTrack.visible = false;
    loopTrack.userData.movingParts = true;
    world.add(loopTrack);
  }
  // Parts taken out of the scene this frame: their GPU buffers are freed together at the end of the frame.
  const released: THREE.Object3D[] = [];
  const release = (o: THREE.Object3D) => {
    o.removeFromParent();
    released.push(o);
  };
  // Passing trains are kept and used again, not built afresh each time one comes into view (that was a hitch).
  const trainPool = new Map<string, THREE.Object3D[]>();
  let poolVersion = modelsVersion();
  /**
   * New big parts (a station, a passing train) wait off stage while their shaders compile in the background, then join
   * the world: compiled on first sight, a station's or a train's new materials stalled the frame for 100 ms or more.
   * They are built well ahead (beyond the fog), so they are in place long before you reach them.
   */
  const staging = new THREE.Scene();
  const stage = (o: THREE.Object3D) => {
    // Bent like the rest first, so the shaders compiled are the ones drawn.
    bendTree(o);
    staging.add(o);
    const join = () => {
      if (o.parent === staging) world.add(o);
    };
    renderer.compileAsync(o, camera, scene).then(join, join);
  };
  /**
   * A passing train, built once and merged hard: nothing in it moves or is looked into, so the parts your own train
   * keeps apart (the cab end, the coach rooms) merge too, and plain colours of every car into one mesh per finish. A
   * 12-car local drew in about 400 calls.
   */
  const mergeTrain = (o: THREE.Object3D) => {
    // Its coach blocks' own far copies go (the passing train has a far version of its own, lodTrain).
    const pairs: THREE.Object3D[] = [];
    o.traverse((x) => {
      if (x.userData.lod) pairs.push(x);
    });
    for (const p of pairs) {
      (p.userData.lod as { far: THREE.Object3D }).far.removeFromParent();
      p.removeFromParent();
    }
    o.traverse((x) => {
      delete x.userData.keep;
    });
    return mergeStatic(o, true);
  };
  /**
   * A passing train in two versions: full detail, and one built from the simpler copies of the models (models.ts) for
   * when all of it is more than LOD_FAR away (updateLods: measured to its nearest part, so a long train beside you
   * never shows the simple one).
   */
  const LOD_FAR = 300;
  const lodTrain = (build: () => THREE.Object3D) => {
    const near = mergeTrain(build());
    const far = mergeTrain(withLowDetail(build));
    simplifyFar(far);
    const g = new THREE.Group();
    g.add(near, far);
    const box = new THREE.Box3().setFromObject(near);
    g.userData.lod = { near, far, z0: box.min.z, z1: box.max.z };
    return g;
  };
  const lodCam = new THREE.Vector3();
  const lodA = new THREE.Vector3();
  const lodB = new THREE.Vector3();
  /** Your own train's coach blocks with a far copy (buildRake), found once for each train built. */
  let ownLods: { near: THREE.Object3D; far: THREE.Object3D; z0: number; z1: number }[] = [];
  let ownLodsOf: THREE.Object3D | null = null;
  const updateLods = () => {
    camera.getWorldPosition(lodCam);
    if (ownLodsOf !== train) {
      ownLodsOf = train;
      ownLods = [];
      train.traverse((x) => {
        if (x.userData.lod) ownLods.push(x.userData.lod);
      });
    }
    for (const l of ownLods) {
      // In the train's own space, wherever it stands: the block's ends in the world.
      l.near.parent?.localToWorld(lodA.set(0, 0, l.z0));
      l.near.parent?.localToWorld(lodB.set(0, 0, l.z1));
      const lo = Math.min(lodA.z, lodB.z);
      const hi = Math.max(lodA.z, lodB.z);
      const dz = lodCam.z < lo ? lo - lodCam.z : lodCam.z > hi ? lodCam.z - hi : 0;
      const far = Math.hypot(lodCam.x - lodA.x, dz) > LOD_FAR;
      l.near.visible = !far;
      l.far.visible = far;
    }
    for (const c of world.children) {
      const l = c.userData.lod as { near: THREE.Object3D; far: THREE.Object3D; z0: number; z1: number } | undefined;
      if (!l || !c.visible) continue;
      const k = Math.cos(c.rotation.y);
      const za = c.position.z + k * l.z0;
      const zb = c.position.z + k * l.z1;
      const lo = Math.min(za, zb);
      const hi = Math.max(za, zb);
      const dz = lodCam.z < lo ? lo - lodCam.z : lodCam.z > hi ? lodCam.z - hi : 0;
      const dx = lodCam.x - (world.position.x + c.position.x);
      const far = Math.hypot(dx, dz) > LOD_FAR;
      l.near.visible = !far;
      l.far.visible = far;
    }
  };
  const takeTrain = (key: string, build: () => THREE.Object3D) => {
    if (poolVersion !== modelsVersion()) {
      poolVersion = modelsVersion();
      for (const list of trainPool.values()) list.forEach(release);
      trainPool.clear();
    }
    const pooled = trainPool.get(key)?.pop();
    const o = pooled ?? lodTrain(build);
    lightWindows(o, lampsOn);
    o.userData.poolKey = key;
    o.userData.poolVersion = poolVersion;
    o.rotation.y = 0;
    o.visible = true;
    // A train from the pool has been drawn before; a new one compiles off stage first.
    if (pooled) world.add(o);
    else stage(o);
    return o;
  };
  const putTrain = (o: THREE.Object3D) => {
    const key = o.userData.poolKey as string | undefined;
    const list = key ? (trainPool.get(key) ?? []) : [];
    if (!key || o.userData.poolVersion !== modelsVersion() || list.length >= 2) return release(o);
    world.remove(o);
    list.push(o);
    trainPool.set(key, list);
  };
  const trafficModel = (t: TrafficTrain) =>
    t.kind === "emu"
      ? takeTrain(`emu|${t.dest}|false`, () => buildTrain(t.dest, false))
      : t.kind === "freight"
        ? takeTrain("freight", () => buildFreight(40))
        : takeTrain(`mail-csmt|${t.dest}`, () => buildRake(PRESETS[0].rake, `CSMT - ${t.dest}`));
  const updateTraffic = (g: LocalGame) => {
    const live = new Set<number>();
    let loopShown = false;
    for (const t of g.traffic) {
      if (t.gone) continue;
      const z = zOf(t.front);
      const near = z < 700 && z > -1900;
      if (t.loop) {
        const lz = zOf(t.loop.from);
        if (lz < 900 && lz > -2600) {
          loopTrack.position.set(LOOP_X, 0, lz - 140);
          loopShown = true;
        }
      }
      if (!near) continue;
      live.add(t.id);
      let o = trafficViews.get(t.id);
      if (!o) {
        o = trafficModel(t);
        trafficViews.set(t.id, o);
      }
      // Into the loop: the train swings across over the turnout.
      const across = t.loop ? Math.max(0, Math.min(1, (t.front - t.loop.from) / 140)) : 0;
      o.position.set(LOOP_X * (across * across * (3 - 2 * across)), 0, z);
      o.visible = !g.inTunnel(t.front) && (mainSpan(t) !== null || t.inLoop || across > 0);
    }
    for (const [id, o] of trafficViews) {
      if (live.has(id)) continue;
      putTrain(o);
      trafficViews.delete(id);
    }
    loopTrack.visible = loopShown;
  };

  let skyHills = false;
  const base = { hemi: 1, sun: 2.6, env: 0.6 };
  let skyFlat = false;
  const setSky = (eve: boolean, hillsKind = false, flat = false) => {
    if (evening === eve && skyHills === hillsKind && skyFlat === flat) return;
    const kindChanged = !skyMat.map || skyHills !== hillsKind || skyFlat !== flat;
    evening = eve;
    skyHills = hillsKind;
    skyFlat = flat;
    if (kindChanged) {
      // Both paintings of this kind of skyline; the blend between them follows the sun (lightBySun).
      const wrap = (t: THREE.Texture) => {
        const c = t.clone();
        c.wrapS = THREE.RepeatWrapping;
        c.repeat.set(2, 1);
        c.needsUpdate = true;
        return c;
      };
      skyMat.map?.dispose();
      skyEve.map.value?.dispose();
      skyMat.map = wrap(skylineTex(false, hillsKind, flat));
      skyEve.map.value = wrap(skylineTex(true, hillsKind, flat));
      skyMat.needsUpdate = true;
    }
    scene.background = new THREE.Color(eve ? "#141d45" : "#6fa8dc");
    fog.color.set(eve ? FOG_EVE : hillsKind ? FOG_HILLS : FOG_CITY);
    headBeam.intensity = eve ? 60 : 0;
  };
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  /**
   * The light by the sun's height, smoothly through the day: full sun from about 20 degrees up, dimmer and warmer
   * as it sinks, the blue hour after sunset, and moonlight (by the moon's phase) at night. The fill light takes
   * the sky's colours; the exposure opens a little in the dark, as an eye does.
   */
  const lightBySun = () => {
    const e = sunDir.y;
    const day = smooth(-0.14, 0.28, e);
    const moon = moonDir.y > 0 ? (0.06 + 0.2 * moonLit) * smooth(0, 0.2, moonDir.y) : 0.03;
    base.sun = 2.9 * smooth(-0.02, 0.34, e) + moon * (1 - smooth(-0.1, 0, e));
    base.hemi = 0.2 + 0.55 * day;
    base.env = 0.55 + 0.2 * (1 - day);
    renderer.toneMappingExposure = 1.0 + 0.3 * (1 - day);
    // The skyline turns to its dusk colours from about 5:30 pm, fully by dusk (about 6:20); the reverse at dawn.
    skyEve.mix.value = 1 - smooth(-0.06, 0.22, e);
    // The fill: the sky's own colour (its brightness set by the curve above), paler by day.
    tmpCol.copy(skyTop).lerp(skyHor, 0.4);
    const m = Math.max(tmpCol.r, tmpCol.g, tmpCol.b, 0.001);
    hemi.color.copy(tmpCol.multiplyScalar(1 / m)).lerp(tmpCol.set("#ffffff"), 0.42 + 0.2 * day);
  };

  let devicePixels = 1;
  let lookYaw = 0;
  let lookPitch = 0;
  let lookAlong = 0;
  /** The free camera's distance, as a share of the full one: less while the ground or a tree is in the way. */
  let freeArm = 1;
  const armA = new THREE.Vector3();
  const armB = new THREE.Vector3();
  const armHit = new THREE.Vector3();
  const armC = new THREE.Vector3();
  const armRay = new THREE.Ray();
  const armCaster = new THREE.Raycaster();
  const armBox = new THREE.Box3();
  const armInv = new THREE.Matrix4();
  /**
   * How far the free camera can go from `from` towards `to` (0..1 of the way) before the ground or a tree is in the
   * way (buildings turn see-through instead: fadeBlockers). The shader's bend moves things ahead of the train
   * sideways, so the line is first moved back by the same amount.
   */
  /**
   * How far a camera can go from `from` towards `to` (0..1) with the ground at least 1.2 m below the line of
   * sight: ten samples of the land's height (cheap enough for every frame, unlike a ray through its triangles).
   */
  const groundShare = (from: THREE.Vector3, to: THREE.Vector3) => {
    for (let i = 1; i <= 10; i++) {
      armC.lerpVectors(from, to, i / 10);
      if (armC.y < land.surface(armC.x - bendAt(armC.z), origin - armC.z) + 1.2) return (i - 1) / 10;
    }
    return 1;
  };
  const clearShare = (from: THREE.Vector3, to: THREE.Vector3) => {
    const len = from.distanceTo(to);
    if (len < 1) return 1;
    let near = len;
    // The line in an object's own space (moved only, never turned or scaled), then the nearest box it meets.
    const into = (o: THREE.Object3D) => {
      armInv.copy(o.matrixWorld).invert();
      armA.set(from.x - bendAt(from.z), from.y, from.z).applyMatrix4(armInv);
      armB.set(to.x - bendAt(to.z), to.y, to.z).applyMatrix4(armInv);
      armRay.origin.copy(armA);
      armRay.direction.subVectors(armB, armA).normalize();
    };
    const hit = (box: THREE.Box3) => {
      if (box.containsPoint(armA)) return;
      if (armRay.intersectBox(box, armHit)) near = Math.min(near, armA.distanceTo(armHit));
    };
    // The ground (embankments, cuttings, hills), by its own triangles (a few hundred): the camera stays above it.
    armA.set(from.x - bendAt(from.z), from.y, from.z);
    armB.set(to.x - bendAt(to.z), to.y, to.z);
    armCaster.set(armA, armB.sub(armA).normalize());
    armCaster.far = len;
    const ground = armCaster.intersectObject(land.mesh, false)[0];
    if (ground) near = Math.min(near, Math.max(0, ground.distance - 1.5));
    // Trees, last: only when the camera would end up inside one (a tree between you and the train is fine; in a forest it
    // would otherwise jump at every trunk). The crown's box from the shape, scaled and moved per tree.
    for (const sc of [trees, forest, palmCrowns]) {
      const tm = sc.mesh;
      if (!tm.visible || !tm.count) continue;
      const gb = tm.geometry.boundingBox ?? (tm.geometry.computeBoundingBox(), tm.geometry.boundingBox!);
      const r0 = Math.max(-gb.min.x, gb.max.x, -gb.min.z, gb.max.z);
      into(tm);
      // Where the camera stops now, in the trees' space.
      armC.lerpVectors(armA, armB, Math.min(1, near / len));
      const e = tm.instanceMatrix.array;
      for (let i = 0; i < tm.count; i++) {
        const o = i * 16;
        const x = e[o + 12], y = e[o + 13], z = e[o + 14];
        const sh = Math.max(Math.hypot(e[o], e[o + 1], e[o + 2]), Math.hypot(e[o + 8], e[o + 9], e[o + 10]));
        const r = r0 * sh + 1;
        if (Math.abs(armC.x - x) > r || Math.abs(armC.z - z) > r) continue;
        const sy = Math.hypot(e[o + 4], e[o + 5], e[o + 6]);
        armHitBox.set(armMin.set(x - r, y + gb.min.y * sy - 1, z - r), armMax.set(x + r, y + gb.max.y * sy + 1, z + r));
        if (armHitBox.containsPoint(armC)) hit(armHitBox);
      }
    }
    // A step clear of the wall.
    return near >= len ? 1 : Math.max(0.05, near / len);
  };
  /** How close to the camera's line a building turns see-through, metres. */
  const ARM_PAD = 3;
  /** Town blocks taken out of the town and drawn see-through: their index and real place. */
  const hidden = new Map<number, { mx: THREE.Matrix4; a: number }>();
  let hiddenBuild = -1;
  const fadeWant = new Set<number>();
  const NO_BLOCK = new THREE.Matrix4().makeScale(0, 0, 0);
  const ghostCol = new THREE.Color();
  /** The camera's line, from the train (from) to the camera (to), in an object's own space. */
  const segInto = (o: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) => {
    armInv.copy(o.matrixWorld).invert();
    armA.set(from.x - bendAt(from.z), from.y, from.z).applyMatrix4(armInv);
    armB.set(to.x - bendAt(to.z), to.y, to.z).applyMatrix4(armInv);
    armRay.origin.copy(armA);
    armRay.direction.subVectors(armB, armA).normalize();
    return armA.distanceTo(armB);
  };
  /** Whether a box stands on the line (or round the camera), not beyond the camera. */
  const onLine = (box: THREE.Box3, len: number) => box.containsPoint(armB) || (!box.containsPoint(armA) && !!armRay.intersectBox(box, armHit) && armA.distanceTo(armHit) <= len);
  /**
   * Free camera: the buildings between it and your train turn see-through, so the whole train stays in view.
   * Town blocks and station buildings fade out and back in. from null (any other view): all come back.
   */
  const fadeBlockers = (from: THREE.Vector3 | null, to: THREE.Vector3, dt: number) => {
    const m = buildings.mesh;
    if (hiddenBuild !== cityBuild) {
      // The town was rebuilt: the old indices mean nothing now.
      hidden.clear();
      ghosts.count = 0;
      hiddenBuild = cityBuild;
    }
    fadeWant.clear();
    if (from && m.visible && m.count) {
      const len = segInto(m, from, to);
      const lo = armBox.makeEmpty().expandByPoint(armA).expandByPoint(armB);
      const live = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        // Upright blocks: place and size straight from the matrix (the real one, for a block already hidden).
        const e = hidden.get(i)?.mx.elements ?? live;
        const o = hidden.has(i) ? 0 : i * 16;
        const x = e[o + 12], y = e[o + 13], z = e[o + 14], hx = e[o] / 2 + ARM_PAD, hz = e[o + 10] / 2 + ARM_PAD;
        if (x + hx < lo.min.x || x - hx > lo.max.x || z + hz < lo.min.z || z - hz > lo.max.z || y > lo.max.y) continue;
        if (onLine(armHitBox.set(armMin.set(x - hx, y, z - hz), armMax.set(x + hx, y + e[o + 5] + ARM_PAD, z + hz)), len)) fadeWant.add(i);
      }
    }
    // Blocks newly in the way leave the town for the see-through copy (fully solid at first), then fade out;
    // blocks out of the way fade back in and, once solid, return to the town.
    let changed = false;
    for (const i of fadeWant) {
      if (hidden.has(i) || hidden.size >= ghosts.instanceMatrix.count) continue;
      const mx = new THREE.Matrix4();
      m.getMatrixAt(i, mx);
      hidden.set(i, { mx, a: 1 });
      m.setMatrixAt(i, NO_BLOCK);
      changed = true;
    }
    for (const [i, h] of hidden) {
      const target = fadeWant.has(i) ? 0.18 : 1;
      h.a += (target - h.a) * Math.min(1, dt * 6);
      if (target === 1 && h.a > 0.985) {
        m.setMatrixAt(i, h.mx);
        hidden.delete(i);
        changed = true;
      }
    }
    if (changed) m.instanceMatrix.needsUpdate = true;
    if (hidden.size || ghosts.count) {
      let k = 0;
      for (const [i, h] of hidden) {
        ghosts.setMatrixAt(k, h.mx);
        ghostA.setX(k, h.a);
        if (m.instanceColor) {
          m.getColorAt(i, ghostCol);
          ghosts.setColorAt(k, ghostCol);
        }
        k++;
      }
      ghosts.count = k;
      ghosts.instanceMatrix.needsUpdate = true;
      ghostA.needsUpdate = true;
      if (ghosts.instanceColor) ghosts.instanceColor.needsUpdate = true;
    }
    // Station buildings: a smooth fade to see-through and back.
    for (const sv of stations.values()) {
      if (!sv.solid.length) continue;
      const len = from && sv.group.visible ? segInto(sv.group, from, to) : 0;
      let see = false;
      sv.solid.forEach((b, k) => {
        const target = from && sv.group.visible && onLine(armHitBox.copy(b.box).expandByScalar(ARM_PAD), len) ? 0.18 : 1;
        if (Math.abs(b.fade - target) >= 0.005) {
          b.fade += (target - b.fade) * Math.min(1, dt * 6);
          if (Math.abs(b.fade - target) < 0.01) b.fade = target;
        }
        sv.solidFade.value[k] = b.fade;
        if (b.fade < 0.999) see = true;
      });
      for (const mm of sv.solidMats) {
        if (mm.transparent !== see) {
          mm.transparent = see;
          mm.needsUpdate = true;
        }
      }
    }
  };
  const armHitBox = new THREE.Box3();
  const armMin = new THREE.Vector3();
  const armMax = new THREE.Vector3();
  let qualityCheck = -9;
  // Sharpness first. On High the 3D view is drawn at the screen's full density up to a pixel budget (a phone's
  // 3x screen in full; a big monitor at up to 2x). When frames run slow for a while, the shadows lighten first
  // (lite 1: no tree shadows, a smaller shadow map; lite 2: shadows redrawn every other frame), and only then
  // the resolution, never below 2x on phones and tablets nor below the screen's own pixels elsewhere. It all
  // comes back as frames recover. Not judged in the first seconds, while the models load and shaders compile.
  let resScale = 1;
  let lite = 0;
  let frameAvg = 16;
  let lastFrame = 0;
  let frameNo = 0;
  let statsT = 0;
  let resCheck = performance.now() + 8000;
  // ---- Ultra: post-processing. The scene is drawn into an HDR picture (4x multisampled), then: bloom (glow
  // round lamps, signals and the sun, stronger in the dark), the tone mapping, and a soft vignette with a touch more
  // colour. Built when Ultra is first used; slow frames turn it off (postLite 1) before anything else, and it comes
  // back last. (Screen-space ambient occlusion was tried: in this open scenery it was faint and noisy for 4-5 ms.)
  // Medium and High use a lighter chain when sharpening is on: the same multisampled HDR picture and tone mapping,
  // then only the sharpen (no bloom or grading: full = false). Slow frames drop it first, as on Ultra.
  let post: { composer: EffectComposer; bloom: UnrealBloomPass | null; sharpen: ShaderPass; full: boolean } | null = null;
  let postLite = 0;
  const postSize = new THREE.Vector2();
  const makePost = (full: boolean) => {
    renderer.getDrawingBufferSize(postSize);
    const rt = new THREE.WebGLRenderTarget(postSize.x, postSize.y, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = full ? new UnrealBloomPass(postSize.clone(), 0.3, 0.55, 0.92) : null;
    if (bloom) composer.addPass(bloom);
    composer.addPass(new OutputPass());
    if (full) composer.addPass(new ShaderPass(GRADE_SHADER));
    const sharpen = new ShaderPass(SHARPEN_SHADER);
    composer.addPass(sharpen);
    post = { composer, bloom, sharpen, full };
    sizePost();
  };
  const sizePost = () => {
    if (!post) return;
    post.composer.setPixelRatio(renderer.getPixelRatio());
    post.composer.setSize(view.w, view.h);
    renderer.getDrawingBufferSize(postSize);
    (post.sharpen.uniforms.px.value as THREE.Vector2).set(1 / Math.max(1, postSize.x), 1 / Math.max(1, postSize.y));
  };
  const dropPost = () => {
    if (!post) return;
    post.composer.dispose();
    post.bloom?.dispose();
    post = null;
  };
  /** How hard to sharpen (0 off): by the setting, from Medium graphics up. */
  const sharpAmount = () => {
    const s = Math.round(sharpPref.get());
    return quality < 2 || s <= 0 ? 0 : s === 1 ? 0.35 : 1;
  };
  /** Post-processing in use this frame: Ultra's full chain, or the sharpen chain; slow frames turn either off. */
  const postWanted = () => postLite < 1 && (quality === 4 || sharpAmount() > 0);
  const renderPost = (dt: number) => {
    const full = quality === 4;
    if (post && post.full !== full) dropPost();
    if (!post) makePost(full);
    // Added up in HDR before the tone mapping, the lamps' pools of light came out larger and orange: fainter here.
    lampMats().poolMat.opacity = 0.55;
    const p = post!;
    // Glow: faint by day (the sun, bright metal), stronger at night and in tunnels (lamps, signals, windows).
    const dark = Math.max(1 - smooth(-0.14, 0.28, sunDir.y), tunnelDim);
    if (p.bloom) {
      p.bloom.strength = 0.18 + 0.22 * dark;
      p.bloom.threshold = 0.95 - 0.15 * dark;
    }
    const amount = sharpAmount();
    p.sharpen.enabled = amount > 0;
    p.sharpen.uniforms.amount.value = amount;
    p.composer.render(dt);
  };
  // Each level has a pixel budget: High 3.8 million (a phone's 3x screen in full), Medium 2.4 million (2x on a
  // phone), Low 1.3 million (1.5x on a phone). On a big monitor the budget keeps the level's own ratio; on a small
  // dense screen it keeps the picture sharp (at 1.25x a 3x phone screen looked soft beside the HUD).
  const topRatio = () => {
    const area = Math.max(1, view.w * view.h);
    if (quality >= 3) return Math.min(devicePixels, Math.max(q.ratio, Math.sqrt(3.8e6 / area)));
    const [cap, budget] = quality === 2 ? [2, 2.4e6] : [1.5, 1.3e6];
    return Math.min(devicePixels, Math.max(q.ratio, Math.min(cap, Math.sqrt(budget / area))));
  };
  // Phones keep 2x for sharp text and edges, unless even the lightest level (lite 3) is too slow: then 1.25x.
  const floorRatio = (top: number) => Math.min(top, devicePixels >= 2 ? (lite >= 3 ? 1.25 : 2) : 1);
  const applyRatio = () => {
    const top = topRatio();
    renderer.setPixelRatio(Math.max(floorRatio(top), top * resScale));
    renderer.setSize(view.w, view.h, false);
    sizePost();
  };
  const applyLite = () => {
    const map = lite >= 1 ? Math.min(1024, q.shadowMap) : q.shadowMap;
    if (sun.shadow.mapSize.x !== map) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.set(map, map);
    }
    for (const s of [trees, palmTrunks, palmCrowns]) s.mesh.castShadow = q.treeShadows && lite < 1;
    renderer.shadowMap.autoUpdate = lite < 2;
    // The lightest level: no shadows at all (and, in updateStations, no stations beyond a kilometre ahead).
    const shadows = q.shadows && lite < 3;
    if (sun.castShadow !== shadows) sun.castShadow = shadows;
  };
  const pace = () => {
    const now = performance.now();
    const ft = now - lastFrame;
    lastFrame = now;
    // Skip hidden-tab gaps and one-off stalls; they say nothing about the steady frame rate.
    if (ft <= 0 || ft > 250) return;
    frameAvg += (Math.min(ft, 80) - frameAvg) * 0.05;
    if (now - resCheck < 1500) return;
    resCheck = now;
    const top = topRatio();
    if (frameAvg > 24) {
      // Lighter step by step: the shadows (two steps), the pixels down to their floor, then (on Auto, under about
      // 25 fps) the lightest level: no shadows, nearer stations only, a lower pixel floor on phones.
      if (postWanted()) {
        postLite++;
      } else if (q.shadows && lite < 2) {
        lite++;
        applyLite();
      } else if (top * resScale > floorRatio(top) + 0.01) {
        resScale = Math.max(floorRatio(top) / top, resScale * 0.85);
        applyRatio();
      } else if (lite < 3 && frameAvg > 40 && Math.round(graphicsPref.get()) === 0) {
        // Only a device really struggling (under about 25 fps) and on Auto: a level picked in Settings is kept.
        lite = 3;
        applyLite();
      }
    } else if (frameAvg < 15) {
      // Recover in reverse: the pixels first, then the lightest level, then the shadows.
      if (resScale < 1 && top * resScale < (lite >= 3 ? Math.min(top, devicePixels >= 2 ? 2 : 1) : top) - 0.01) {
        resScale = Math.min(1, resScale * 1.1);
        applyRatio();
      } else if (lite >= 3) {
        lite = q.shadows ? 2 : 0;
        applyLite();
        applyRatio();
      } else if (resScale < 1) {
        resScale = Math.min(1, resScale * 1.1);
        applyRatio();
      } else if (lite > 0) {
        lite--;
        applyLite();
      } else if (postLite > 0) {
        postLite--;
      }
    }
  };
  /** What the renderer is doing, for Settings ("This device: ..."): written every few seconds. */
  const saveStats = (now: number) => {
    if (now - statsT < 4000) return;
    statsT = now;
    try {
      localStorage.setItem(
        "indian-train-yatra:render-stats",
        JSON.stringify({ dpr: devicePixels, ratio: Math.round(renderer.getPixelRatio() * 100) / 100, fps: Math.round(1000 / Math.max(1, frameAvg)), lite, at: Date.now() }),
      );
    } catch {
      // Storage full or blocked: no readout.
    }
  };
  /** Applies a graphics level: resolution, shadows, how much forest, how fine the terrain. */
  const setQuality = (level: 1 | 2 | 3 | 4) => {
    quality = level;
    q = QUALITY[level];
    resScale = 1;
    lite = 0;
    postLite = 0;
    dropPost();
    resCheck = performance.now() + 4000;
    applyRatio();
    sun.castShadow = q.shadows;
    applyLite();
    land.setDetail(q.fineLand);
    // Rebuild the land and the trees with the new detail.
    cityKey = "";
  };

  /** World z of a line position. */
  let origin = 0;
  const zOf = (p: number) => origin - p;

  /**
   * How far behind the engine the scenery is laid out: normally a few hundred metres, but from the last coach looking
   * back (the rear view) the whole train's length and 800 m more, so what you have passed is still there.
   */
  const backReach = (g: LocalGame, normal: number) => (g.view === "rear" ? Math.max(normal, Math.round(g.trainLen + 800)) : normal);
  const updateCity = (g: LocalGame) => {
    const key = `${g.routeDef.id}|${g.up}|${g.duty}|${g.view === "rear"}`;
    if (key === cityKey && Math.abs(g.pos - cityBase) < 40) {
      city.position.z = g.pos - cityBase;
      return;
    }
    cityKey = key;
    cityBase = g.pos;
    cityBuild++;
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
      // Level land on the left for the goods siding, the shed line and every station loop (the loop runs 7.5 m out,
      // where an embankment or cutting would otherwise bury it).
      yards: [...g.loopsP.map(([a, b]) => [a, b] as [number, number]), ...(g.siding ? [[g.siding.from, g.siding.end] as [number, number]] : []), ...(g.shedSpur !== null ? [[g.shedSpur, g.shedSpur + OLD_TURN + OLD_RUN] as [number, number]] : [])],
    };
    const tLand = performance.now();
    land.rebuild(info, pos, backReach(g, 500));
    (window as unknown as { __landMs?: number[] }).__landMs?.push(performance.now() - tLand);
    keepPos = pos;
    const half = g.platformLen / 2;
    keepZones = [
      ...g.loopsP.map(([a, b]) => ({ p0: a - 12, p1: b + 12, x0: -12, x1: -3 })),
      ...stationPs.map((sp) => ({ p0: sp - half - 50, p1: sp + half + 50, x0: -28, x1: -1 })),
      ...stationPs.filter((_, i) => g.route[i].big && i < g.route.length - 1 && !g.emu).map((sp) => ({ p0: sp - half - 90, p1: sp + half + 90, x0: g.routeDef.tracks === 4 ? 25 : 12, x1: g.routeDef.tracks === 4 ? 35 : 52 })),
      ...g.crossings.map((c) => ({ p0: c.pos - 7, p1: c.pos + 7, x0: -90, x1: 100 })),
      // The goods yard: its two tracks and the wagons, on the left.
      ...(g.siding ? [{ p0: g.siding.from - 10, p1: g.siding.end + 25, x0: -19, x1: -3 }] : []),
      // The shed line the old engine leaves by at an engine change.
      ...(g.shedSpur !== null ? [{ p0: g.shedSpur - 5, p1: g.shedSpur + OLD_TURN + OLD_RUN, x0: -12, x1: -3 }] : []),
    ];
    /** Ground height under (x, z) in the town scenery, which starts out at the train. */
    const ground = (x: number, z: number) => land.surface(x, pos - z);
    /** Dry land here: not in a river channel. */
    const dry = (x: number, z: number) => !land.wet(x, pos - z);
    buildings.begin();
    tanks.begin();
    for (let k = Math.floor((pos - backReach(g, 300)) / SLOT); k <= Math.floor((pos + 1500) / SLOT); k++) {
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
          // Now and then a tall tower: in the big cities only, not in a small town.
          if (th === "suburban" && hash(k, row + 77 + side) > 0.93) h = 45 + hash(k, 88) * 70;
          const x = side < 0 ? -(17 + row * 26 + d / 2 + hash(k, 91 + row) * 4) : right0 + 6 + row * 26 + d / 2 + hash(k, 93 + row) * 4;
          const zz = z + (hash(k, 95 + row) - 0.5) * 6;
          // Never in a river: the whole footprint and 10 m round it on dry land (towers stood in the Ganga at Prayagraj).
          const mx = d / 2 + 10;
          const mz = w / 2 + 10;
          if (!dry(x, zz) || !dry(x - mx, zz - mz) || !dry(x + mx, zz - mz) || !dry(x - mx, zz + mz) || !dry(x + mx, zz + mz)) continue;
          const y0 = ground(x, zz) - 0.4;
          const stands = buildings.add(x, y0, zz, d, h, w, BUILD[Math.floor(hash(k, row * 5 + side + 99) * BUILD.length)]);
          if (stands && h < 40 && hash(k, row + 111) > 0.35) tanks.add(x + (hash(k, 3) - 0.5) * d * 0.5, y0 + h, zz + (hash(k, 4) - 0.5) * w * 0.5, 1, 1, 1, hash(k, row + 5) > 0.3 ? "#1d1d1d" : "#2a6fd6");
        }
      }
    }
    buildings.end();
    tanks.end();

    huts.begin();
    tarps.begin();
    walls.begin();
    const H = 7;
    for (let k = Math.floor((pos - backReach(g, 120)) / H); k <= Math.floor((pos + 700) / H); k++) {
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
    for (let k = Math.floor((pos - backReach(g, 150)) / WG); k <= Math.floor((pos + 600) / WG); k++) {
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
    for (let k = Math.floor((pos - backReach(g, 200)) / T); k <= Math.floor((pos + 1200) / T); k++) {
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
        // Red laterite boulders on the banks and in the cuttings (the cuttings themselves are in the land).
        if (hash(k, 720) > 0.55 && !atStation) {
          const r = 1.2 + hash(k, 721) * 2;
          const side = hash(k, 722) > 0.5 ? 1 : -1;
          const x = side < 0 ? -8 - r - hash(k, 726) * 6 : right0 + 8 + r + hash(k, 726) * 6;
          rocks.add(x, ground(x, z) + r * 0.15, z, r, r * (0.8 + hash(k, 723) * 0.6), r * 1.5, LATERITE[Math.floor(hash(k, 724) * LATERITE.length)], hash(k, 725) * 3);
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
        // Rock in the cutting on the hill side of the line (the cutting is in the land): boulders half sunk in its
        // slope, clear of the train, the cameras and the stations.
        const atStation = stationPs.some((sp) => Math.abs(sp - k * T) < g.platformLen / 2 + 40);
        if (hash(k, 610) > 0.35 && !atStation) {
          const r = 1.6 + hash(k, 611) * 2.6;
          const x = -9 - r - hash(k, 615) * 6;
          rocks.add(x, ground(x, z) + r * 0.1, z, r, r * (0.9 + hash(k, 612) * 0.7), r * 1.6, ROCK[Math.floor(hash(k, 613) * ROCK.length)], hash(k, 614) * 3);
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
    const CELL = q.cell;
    const corridorL = -40;
    const corridorR = right0 + 40;
    for (let kp = Math.floor((pos - backReach(g, 150)) / CELL); kp <= Math.floor((pos + 1050) / CELL); kp++) {
      const p = kp * CELL;
      const th = themeAt(p);
      const dense = (th === "ghat" ? 0.62 : th === "konkan" ? 0.4 : th === "plains" ? 0.07 : th === "town" ? 0.04 : 0) * q.forest;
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
    // Grass: thickest close to the track, in patches, out to about 60 m and 260 m ahead (smaller than that it
    // cannot be seen). Weeds between the two lines; none on the platforms and station yards, in rivers or on roads.
    grass.begin();
    const GC = 2.2;
    const four = g.routeDef.tracks === 4;
    if (q.grass > 0) {
      for (let kp = Math.floor((pos - 70) / GC); kp <= Math.floor((pos + 260) / GC); kp++) {
        const p = kp * GC;
        const th = themeAt(p);
        const dens = GRASS_DENSITY[th] * q.grass;
        if (wet(p)) continue;
        const nearSt = stationPs.some((sp) => Math.abs(sp - p) < g.platformLen / 2 + 40);
        const tints = GRASS_TINTS[th];
        for (let kx = Math.floor(-62 / GC); kx <= Math.floor((right0 + 62) / GC); kx++) {
          const x = kx * GC + (hash(kx, kp + 1201) - 0.5) * GC;
          const between = x > -5.5 && x < right0 + 5.5;
          if (between ? nearSt || four || x < 3.2 || x > right0 - 3.2 : nearSt && x > -32 && x < right0 + 32) continue;
          const out = x < 0 ? -5.5 - x : x - right0 - 5.5;
          const want = between ? 0.15 : out < 25 ? 1 : 0.55;
          const patch = hash(Math.floor(kx / 3), Math.floor(kp / 3) + 1207);
          if (hash(kx, kp + 1203) > dens * want * (0.35 + patch)) continue;
          const z = pos - (p + (hash(kx, kp + 1205) - 0.5) * GC);
          if (!dry(x, z)) continue;
          const wide = 0.8 + hash(kx, kp + 1209) * 0.8;
          const tall = (0.45 + hash(kx, kp + 1211) * 0.55) * (th === "plains" ? 1.3 : 1);
          grass.add(x, ground(x, z) - 0.03, z, wide, tall, wide, tints[Math.floor(hash(kx, kp + 1215) * tints.length)], hash(kx, kp + 1213) * 6.28);
        }
      }
    }
    grass.end();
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
    const fest = festNow;
    holiAt = null;
    const haltIdx = new Map(g.halts.map((h, i) => [h.idx, i]));
    const near = new Set<string>();
    route.forEach((st, i) => {
      const z = zOf(g.stationPos(i));
      if (z > backReach(g, 450) || z < (lite >= 3 ? -1000 : -1700)) return;
      const hi = haltIdx.get(i);
      const h = hi !== undefined ? g.halts[hi] : null;
      const left = h ? h.left : hash(i, 13) > 0.5;
      // A freight running through the last station to the goods yard past it: no buffer stops across its line.
      const terminus = i === route.length - 1 && !g.yardPast;
      const stTheme = rangeAt(g.routeDef.themes, st.km, "plains");
      const inLoop = !!h && !(g.siding && hi === g.halts.length - 1) && g.loopBlend(g.stopAt(h)) > 0.5;
      const fourTrack = g.routeDef.tracks === 4;
      const key = `${st.en}|${left}|${terminus}|${g.platformLen}|${g.emu}|${stTheme}|${fest}|${inLoop}|${fourTrack}|${modelsVersion()}`;
      near.add(key);
      let sv = stations.get(key);
      if (!sv) {
        sv = buildStation(st, left, terminus, g.platformLen, g.emu, stTheme, fest, inLoop, fourTrack);
        stations.set(key, sv);
        stage(sv.group);
      }
      sv.group.visible = true;
      // Its small parts and crowd only within about 600 m of the camera (ahead or, from the last coach, behind).
      sv.detail.visible = Math.abs(z - camera.position.z) < 600;
      // A halt your train is routed into the loop for: its platform is beside the loop line.
      // (Not the last halt of a freight: its stop is in the goods siding, off beside or past the platform.)
      sv.group.position.set(inLoop ? STN_LOOP_X : 0, 0, z);
      if (fest === "holi" && z < 90 && z > -260 && (!holiAt || Math.abs(z) < Math.abs(holiAt.z))) holiAt = { x: sv.group.position.x, z, side: sv.side };
      for (const o of sv.fixed) o.position.x = o.userData.baseX - sv.group.position.x;
      // The stop lamp: for the halt you are running into, by the distance to the mark; green while you stand there.
      if (h && hi !== undefined && hi === g.next && g.phase === "run") {
        const togo = g.stopAt(h) - g.pos;
        sv.stopLamp.color.set(togo > 60 ? 0x222222 : togo > 2.5 ? 0xffb020 : togo >= -2.5 ? 0x3ddc84 : 0xff3030);
      } else sv.stopLamp.color.set(h && hi !== undefined && hi === g.next - 1 && g.phase === "dwell" ? 0x3ddc84 : 0x222222);
      // The crowd walks to the doors during your dwell; a few are left waiting once you've gone.
      if (h && hi !== undefined && hi === g.next - 1 && g.phase === "dwell") {
        animateCrowd(sv, z, g, clock);
        sv.lastCount = -2;
        return;
      }
      const gone = h && hi !== undefined && (hi < g.next - 1 || (hi === g.next - 1 && g.phase !== "dwell")) ? 1 : 0;
      // Within sight the people on the move walk every frame; further off the platform stands still.
      const live = Math.abs(z) < 700;
      if (live || gone !== sv.lastCount) {
        sv.lastCount = live ? -3 : gone;
        const list: Person[] = sv.crowd.filter((c) => !gone || c.stay).map((c) => ({ x: c.x, y: PLAT_Y, z: c.z, look: c.look, ry: c.ry }));
        for (const w of sv.walkers) list.push(walkerAt(w, clock));
        sv.people.update(list);
      }
    });
    for (const [key, sv] of stations) {
      if (near.has(key)) continue;
      sv.group.visible = false;
      if (stations.size > 6) {
        release(sv.group);
        stations.delete(key);
      }
    }
  };

  const updateTrackside = (g: LocalGame) => {
    const key = `${g.up}|${g.fast}|${g.duty}|${g.siding?.end}`;
    if (key !== dutyKey) {
      dutyKey = key;
      boardPts = [];
      let prev = g.limitAt(0);
      for (let p = 0; p < Math.max(g.lineEnd, g.siding?.end ?? 0) + 200; p += 10) {
        const lim = g.limitAt(p);
        if (lim !== prev) boardPts.push({ pos: p, lim });
        prev = lim;
      }
    }
    let bi = 0;
    for (const b of boardPts) {
      const z = zOf(b.pos);
      if (z > backReach(g, 60) || z < -1200 || bi >= speedBoards.length) continue;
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
      sv.group.position.set(-2.6 + g.loopBlend(s.pos) * STN_LOOP_X, 0, zOf(s.pos));
      const aspect = g.shownAspect(i);
      showAspect(sv, aspect);
      sv.plate.visible = s.kind === "auto";
      sv.feather.visible = !!s.loop && aspect !== "R";
      sv.callOn.unit.visible = !!s.callOn;
      const lit = !!s.callOnLit && !s.passed;
      sv.callOn.mat.color.set(lit ? 0xffffff : 0x2a2a2a);
      sv.callOn.glow.visible = lit;
    });
    const mbase = Math.floor((g.pos - backReach(g, 300)) / MAST_GAP);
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

  /** Each timetabled train where its timetable has it now, on its own line. */
  const updateOthers = (g: LocalGame) => {
    const live = new Set<number>();
    const laneX = { down: DOWN_X, "fast-same": FAST_X[0], "fast-other": FAST_X[1] } as const;
    for (const tr of g.timetable) {
      const at = otherAt(tr, g.t);
      if (!at) continue;
      const z = zOf(at.p);
      // In view: from beyond the line ahead to a train length behind you.
      if (z < -1900 || z > 700 + tr.len) continue;
      live.add(tr.id);
      let o = otherViews.get(tr.id);
      if (!o) {
        const fast = tr.lane !== "down";
        const preset = tr.kind === "vb" ? VB_INDEX : tr.kind === "passenger" ? MAIL_INDEX : 0;
        o =
          tr.kind === "emu"
            ? takeTrain(`emu|${tr.dest}|${fast}`, () => buildTrain(tr.dest, fast))
            : tr.kind === "freight"
              ? takeTrain("freight", () => buildFreight(40))
              : takeTrain(`rake|${preset}|${tr.dest}`, () => buildRake(PRESETS[preset].rake, `${tr.dest}`));
        if (tr.dir < 0) o.rotation.y = Math.PI;
        otherViews.set(tr.id, o);
      }
      o.position.set(laneX[tr.lane], 0, z);
      o.visible = !g.inTunnel(at.p) && (tr.lane === "down" || g.routeDef.tracks === 4);
    }
    for (const [id, o] of otherViews) {
      if (live.has(id)) continue;
      putTrain(o);
      otherViews.delete(id);
    }
  };


  return {
    // Ready once the 3D models are in (or the wait for them is over): the loading screen can go.
    ready() {
      return !modelsWait();
    },
    resize(w, h, pixelRatio) {
      devicePixels = pixelRatio;
      view.w = w;
      view.h = h;
      applyRatio();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    project(x, y, z) {
      const v = new THREE.Vector3(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * view.w, y: ((1 - v.y) / 2) * view.h, visible: v.z < 1 };
    },
    render(g, clock, dt) {
      // Test pages only (#showroom with window.__prof): time each part of the frame, average and worst.
      const profOn = showroom && !!(window as unknown as { __prof?: boolean }).__prof;
      const prof = ((window as unknown as { __profData?: Record<string, { sum: number; max: number; n: number }> }).__profData ??= {});
      const tm = (name: string, f: () => void) => {
        if (!profOn) return f();
        const t0 = performance.now();
        f();
        const d = performance.now() - t0;
        const e = (prof[name] ??= { sum: 0, max: 0, n: 0 });
        e.sum += d;
        e.max = Math.max(e.max, d);
        e.n++;
      };
      pace();
      saveStats(performance.now());
      // Lightened shadows (lite 2): the shadow map is redrawn every other frame.
      frameNo++;
      if (lite >= 2) renderer.shadowMap.needsUpdate = frameNo % 2 === 0;
      // Graphics (Settings) changed: apply it now.
      if (clock - qualityCheck > 0.5 || clock < qualityCheck) {
        qualityCheck = clock;
        const level = graphicsLevel();
        if (level !== quality) setQuality(level);
      }
      // Screenshot scripts (#showroom in the address) reach the game to set up a shot.
      if (showroom) Object.assign(window, { localRenderer: renderer, localGame: g, localScene: scene, localCamera: camera, localRes: { resScale, lite, postLite, frameAvg: Math.round(frameAvg), ratio: renderer.getPixelRatio() } });
      const portrait = view.w < view.h;
      origin = g.pos;
      const theme = rangeAt(g.routeDef.themes, g.kmAt(g.pos), "plains");
      // The hour of the train's clock: evening colours at dusk and dawn and through the night.
      const hour = (g.skyClock / 3600) % 24;
      setWeather(g);
      // Evening (the platform lamps, lit windows, the headlight by default) by the sun: from about 5:50 pm, when it is
      // low, to about 6:30 am.
      setSky(bodyDir(hour, 6.1, 12.1, 1.2, tmpDir).y < 0.1, theme !== "suburban", theme === "plains" || (theme === "town" && g.routeDef.id === "agra"));
      applyWeatherSky(g);
      // Dusk to dawn: the platform lamps and the coach windows come on.
      const lit = !!evening;
      if (lit !== lampsOn) {
        lampsOn = lit;
        setStationLamps(lit);
        lightWindows(scene, lit);
        for (const list of trainPool.values()) for (const o of list) lightWindows(o, lit);
      }

      const dest = g.route[g.route.length - 1].en.toUpperCase();
      const id = g.identity;
      const tk = `${dest}|${g.fast}|${JSON.stringify(g.rake)}|${modelsVersion()}|${id.no}`;
      if (tk !== trainKey) {
        trainKey = tk;
        release(train);
        train = g.emu ? buildTrain(dest, g.fast) : buildRake(g.rake, `${g.route[0].en.toUpperCase()} - ${dest}`, true, { en: `${id.no} ${id.en}`.trim(), hi: id.hi });
        followPoints(train);
        lightWindows(train, lampsOn);
        scene.add(train);
        pantos = [];
        train.traverse((o) => {
          if (o.userData.pantoPose) pantos.push({ pose: o.userData.pantoPose, active: !!o.userData.pantoActive, t: -1 });
        });
      }
      // Pantographs: the raised one climbs to the wire over about 2.5 s and folds down in about 1.5 s.
      for (const p of pantos) {
        const target = p.active && g.panto && !g.diesel ? 1 : 0;
        const t = p.t < 0 ? target : target > p.t ? Math.min(target, p.t + dt / 2.5) : Math.max(target, p.t - dt / 1.5);
        if (t !== p.t) p.pose(t);
        p.t = t;
      }
      const waiting = modelsWait();
      train.visible = !waiting;
      // Coupling up: the coaches stand back by the gap while the engine backs on.
      const rakePart = train.userData.rake as THREE.Object3D | undefined;
      if (rakePart) rakePart.position.z = g.coupleGap;
      // The Inside view: the room of the coach you stand in (built for it; the local has its own), and the coaches'
      // see-through-the-window shells taken away meanwhile.
      const ic = g.view === "inside" && g.phase !== "done" && !g.ghost ? g.insideCoach : null;
      const roomKey = ic && ic.id !== "emu" ? `${trainKey}|${ic.z}` : "";
      if (roomKey !== insideKey) {
        if (insideObj) release(insideObj);
        insideObj = null;
        insideKey = roomKey;
        if (ic && roomKey) {
          insideObj = insideRoom(ic.len, ic.id, ic.label, ic.floor);
          insideObj.position.z = ic.z;
          (rakePart ?? train).add(insideObj);
          followPoints(insideObj);
        }
      }
      const shellKey = `${trainKey}|${!!ic}`;
      if (shellKey !== shellsFor) {
        shellsFor = shellKey;
        train.traverse((o) => {
          if (o.userData.insideShell) o.visible = !ic;
        });
      }
      // The driver's seat: in the EMU's cab, the electric's cab behind its nose, or the diesel's cab behind the short hood.
      const eye = g.emu ? { y: BODY_Y0 + 1.9, z: 2.1 } : eyeOf(g);
      const cabSet = g.emu ? emuCab : locoCabs[cabOf(g)];
      // Light bounced off the ground takes its colour: red laterite in the Konkan, green in the ghats.
      hemi.groundColor.set(theme === "konkan" ? "#8a5a40" : theme === "ghat" ? "#5f6a45" : theme === "plains" ? "#8f8762" : "#7d7262");
      lightBySun();
      // In fog the light is grey and comes from all round.
      if (g.weather === "fog") hemi.color.set("#dfe4ea");
      skyLight(hour, g.weather, hemi.groundColor);
      hemi.groundColor.lerp(tmpCol.set("#3a3040"), 1 - smooth(-0.14, 0.28, sunDir.y));
      windTime.value = clock;
      if (waterMat.normalMap) {
        waterMat.normalMap.offset.x = (clock * 0.004) % 1;
        waterMat.normalMap.offset.y = (clock * 0.011) % 1;
      }
      if (bigFalls.visible) fallsTex.offset.y = (fallsTex.offset.y + dt * 0.55) % 1;
      // Tunnels: dark inside, the headlight on.
      const inside = g.inTunnel(g.pos - 2);
      tunnelDim += ((inside ? 1 : 0) - tunnelDim) * Math.min(1, dt * 5);
      hemi.intensity = base.hemi * wx.hemi * (1 - 0.88 * tunnelDim);
      sun.intensity = base.sun * wx.sun * (1 - 0.95 * tunnelDim);
      scene.environmentIntensity = base.env * wx.env * (1 - 0.85 * tunnelDim);
      // The headlight: its beam lights the line in the dark (and in tunnels) when HEAD is on.
      const dark = !!evening || g.weather !== "clear" || tunnelDim > 0.2;
      headBeam.intensity = g.headlight ? (dark ? (wx.night ? 110 : 60) : 0) + tunnelDim * 90 : 0;
      const lampY = g.emu ? BODY_Y0 + BODY_H * (1 - 293 / 464) : eyeOf(g).lampY;
      const lampZ = g.emu ? 0.05 : eyeOf(g).lampZ;
      // Where the front of your train is across: shifted into a loop line with the rest of it.
      const noseX = trainShift.value[0];
      const lamps = eyeOf(g);
      engineGlow.forEach((s, i) => {
        // The lamps glow only in the dark (dusk, night, rain, tunnels): in daylight they were white blobs.
        const lower = i >= 2;
        s.visible = !g.emu && g.headlight && dark && (!lower || lamps.lowX > 0);
        s.material.opacity = 1;
        const side = i % 2 ? 1 : -1;
        if (lower) s.position.set(noseX + side * lamps.lowX, lamps.lowY, lamps.lowZ);
        else s.position.set(noseX + side * (cabOf(g) === "t18" ? 0.36 : 0.26), lampY, lampZ);
      });
      // The local's lamps are part of the train: the same rule, found once per train built.
      if (g.emu) {
        if (emuGlowsOf !== train) {
          emuGlowsOf = train;
          emuGlows = [];
          train.traverse((o) => {
            if (o.userData.headGlow) emuGlows.push(o);
          });
        }
        for (const o of emuGlows) o.visible = g.headlight && dark;
      }
      updateSmoke(g, dt, dark);
      // The wheels turn with the distance run: once round for every 2 pi r metres.
      if (wheelsOf !== train) {
        wheelsOf = train;
        wheels = [];
        coachWheelSets = [];
        train.traverse((o) => {
          if (o.name === "coachWheels") coachWheelSets.push(o as THREE.InstancedMesh);
          // "wheel", or numbered by the model loader (wheel_1...).
          if (/^wheel/.test(o.name)) {
            let p: THREE.Object3D | null = o;
            while (p && !p.userData.isRake) p = p.parent;
            o.userData.inRake = !!p;
            wheels.push(o);
          }
        });
      }
      // The coaches' wheels stay still while they stand, waiting for the engine.
      for (const w of wheels) w.rotation.x = -(w.userData.inRake ? g.pos - g.coupleGap : g.pos) / ((w.userData.r as number) || 0.55);
      // The coaches' wheelsets: each turned by the distance run over its own radius (they stand while the coaches wait).
      for (const im of coachWheelSets) {
        if (!im.parent?.visible) continue;
        const spots = im.userData.wheelSpots as { x: number; y: number; z: number; d: number }[];
        const scales = im.userData.wheelScale as THREE.Vector3[];
        const run = g.pos - g.coupleGap;
        for (let k = 0; k < spots.length; k++) {
          const w = spots[k];
          wheelQ.setFromAxisAngle(xAxis, -run / (w.d / 2));
          im.setMatrixAt(k, wheelM.compose(wheelP.set(w.x, w.y, w.z), wheelQ, scales[k]));
        }
        im.instanceMatrix.needsUpdate = true;
      }
      headBeam.position.x = noseX;
      headBeam.target.position.x = noseX;
      ballastTex.offset.y = (g.pos / SLEEPER_TILE) % 1;
      for (const p of ballastPhotos) p.offset.y = (g.pos / PHOTO_TILE) % 1;
      // The sleepers slide with the train, one spacing at a time.
      for (const sg of sleeperGroups) sg.position.z = ((g.pos % SLEEPER) + SLEEPER) % SLEEPER;

      // Real curves (routes with track geometry): set the bend for this spot, and teach new materials to bend.
      bender.update(g);
      if (clock - bendScan > 1 || clock < bendScan) {
        bendScan = clock;
        tm("bendTree", () => bendTree(scene));
      }
      tm("city", () => updateCity(g));
      tm("stations", () => updateStations(g, clock));
      tm("crossings", () => updateCrossings(g, dt));
      tm("works", () => updateWorks(g));
      tm("trackside", () => updateTrackside(g));
      if (othersVersion !== modelsVersion()) {
        othersVersion = modelsVersion();
        otherViews.forEach(release);
        otherViews.clear();
      }
      if (!waiting) {
        tm("others", () => updateOthers(g));
        tm("traffic", () => updateTraffic(g));
      }
      updateStationLoops(g, dt);
      updateGoodsYard(g, dt);
      updateShed(g, dt);
      updateRival(g, clock);
      updateFestival(g, dt);
      updateEvents(g, clock);
      updateOvertaker(g);
      updateCrossing(g);
      updateCollision(g, dt);
      // Through the points into a loop and back: the world slides across under the train.
      const front = g.loopBlend(g.pos);
      world.position.x = -STN_LOOP_X * front;
      // ...and every vehicle behind follows the points as it reaches them.
      trainShiftStep.value = Math.max(1, (g.trainLen + 20) / (SHIFT_N - 1));
      for (let i = 0; i < SHIFT_N; i++) trainShift.value[i] = STN_LOOP_X * (g.loopBlend(g.pos - i * trainShiftStep.value) - front);
      // Wipers sweep in the rain (the loco cabs).
      // The wipers sweep while the WIPER switch is on (the flasher blinks on the nose, amber).
      const wiping = g.wipers;
      flasher.visible = g.flasher && !g.emu && Math.floor(clock * 2.4) % 2 === 0 && g.view !== "cab";
      flasher.position.set(0, (g.emu ? BODY_Y0 + BODY_H * 0.92 : eyeOf(g).lampY + 0.42), g.emu ? 0.05 : eyeOf(g).lampZ);
      // Tail lamps blink red, about once a second, on every train.
      const tailOn = Math.floor(clock * 1.6) % 2 === 0;
      TAIL_LENS.color.set(tailOn ? 0xff2a1a : 0x3a0a08);
      TAIL_GLOW.opacity = tailOn ? (evening ? 1 : 0.45) : 0;
      for (const c of Object.values(locoCabs)) {
        c.cab.traverse((o) => {
          if (o.name !== "wiper") return;
          const sweep = wiping ? 0.55 - 1.5 * Math.abs(Math.sin(clock * 1.6)) : 0.55;
          o.rotation.set(-(o.userData.lean as number), 0, sweep);
        });
      }

      // The live desk in the loco cab: a few repaints a second while you look at it.
      if (g.view === "cab" && g.phase !== "done" && !g.ghost && !g.emu && clock - deskT > 0.2) {
        deskT = clock;
        const spec = LOCOS[g.rake.loco];
        const sig = g.nextSignal;
        const gauges = g.brakeGauges;
        const h = g.nextHalt;
        const kv = g.kavach;
        drawDesk(
          locoCabs[cabOf(g)].desk,
          {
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
            head: g.headlight,
            flash: g.flasher,
            horn: g.hornHeld,
            sigAspect: sig && sig.dist < 1600 ? sig.aspect : null,
            sigName: sig && sig.dist < 1600 ? sig.s.name : "",
            sigDist: sig ? sig.dist : 0,
            clock: fmtClock(g.clock).slice(0, 8),
            cls: spec.cls,
            number: g.freight ? "GOODS TRAIN" : `TRAIN ${g.identity.no}`,
            diesel: g.diesel,
            kavachOn: kv.on,
            kavachState: kv.state,
            permitted: kv.permitted,
            target: kv.target ? `${kv.target.kmh} km/h in ${kv.target.dist} m` : "",
            nextHalt: h ? g.route[h.idx].en : "End of line",
            haltDist: h ? g.stopAt(h) - g.pos : 0,
            message: g.banner?.text ?? "",
          },
          clock,
        );
      }
      if (g.emu) {
        cabSet.power.rotation.x = -Math.max(0, g.notch) * 0.18;
        cabSet.brake.rotation.y = Math.min(0, g.notch) * 0.22;
      } else poseDesk(locoCabs[cabOf(g)].desk, g.notch, g.locoBrakeApplied);
      // Sunlight from the sun's place in the sky (warm when it is low); moonlight, pale blue, at night. Never
      // lower than about 13 degrees, so the shadows stay readable: long at sunrise and sunset, short at noon.
      const byDay = sunDir.y > -0.03;
      const lightDir = tmpDir.copy(byDay ? sunDir : moonDir);
      lightDir.y = Math.max(lightDir.y, 0.22);
      lightDir.normalize();
      sun.target.position.set(0, 0, -30);
      sun.position.copy(lightDir).multiplyScalar(100).add(sun.target.position);
      if (byDay) sun.color.set("#ff7a3a").lerp(tmpCol.set("#ffd29a"), smooth(0, 0.18, sunDir.y)).lerp(tmpCol.set("#fff4e2"), smooth(0.15, 0.5, sunDir.y));
      else sun.color.set("#a9bcff");

      // Camera: cab, chase or side view; an orbit for the menu, the end of a duty and the hub preview.
      const mode = g.phase === "done" || g.ghost ? "orbit" : g.view;
      const snap = mode !== lastMode;
      lastMode = mode;
      cab.visible = mode === "cab" && g.emu;
      for (const k of ["wap7", "wdm3a", "t18"] as const) locoCabs[k].cab.visible = mode === "cab" && !g.emu && cabOf(g) === k;
      // The EMD diesels use the WDM-3A cab set, moved to their own cab right at the front.
      // Each cab set, moved to where this engine's driver sits (the diesels, the WAG-12B).
      const de = eyeOf(g);
      for (const k of ["wap7", "wdm3a"] as const) {
        locoCabs[k].cab.position.y = cabOf(g) === k ? de.y - EYE[k].y : 0;
        locoCabs[k].cab.position.z = cabOf(g) === k ? de.z - EYE[k].z : 0;
      }
      // The look-around eases after the finger or mouse, so a drag glides instead of stepping.
      const ease = 1 - Math.exp(-Math.min(0.1, dt || 0.016) * 14);
      lookYaw += (g.camYaw - lookYaw) * ease;
      lookAlong += (g.camAlong - lookAlong) * ease;
      lookPitch += (g.camPitch - lookPitch) * ease;
      const shake = Math.min(1, g.kmh / 100);
      const want = new THREE.Vector3();
      const look = new THREE.Vector3();
      const z = g.zoom;
      let fov = 55;
      if (mode === "cab") {
        const sway = Math.sin(clock * 9.3) * 0.012 * shake + Math.sin(clock * 2.1) * 0.02 * shake;
        const bob = Math.abs(Math.sin(clock * 11)) * 0.012 * shake;
        want.set(-0.7 + sway, eye.y + bob, eye.z);
        const yaw = lookYaw;
        const pitch = (g.emu ? -0.04 : -0.1) + lookPitch;
        look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(20).add(want);
        // Zoom in the cab narrows the lens (binoculars for distant signals).
        fov = (portrait ? 82 : 68) / z;
      } else if (mode === "chase") {
        const a = 0.28 + lookYaw;
        const D = (portrait ? 30 : 24) / z;
        want.set(-Math.sin(a) * D, (9 + lookPitch * 14) / Math.sqrt(z), Math.cos(a) * D - 4);
        look.set(Math.sin(a) * 30, 1.5, -Math.cos(a) * 30 - 10);
        fov = portrait ? 72 : 58;
      } else if (mode === "side") {
        const a = Math.PI * 0.8 + lookYaw;
        const D = (portrait ? 22 : 17) / z;
        look.set(0, 2.6, 8);
        want.set(-Math.sin(a) * D, 1.2 + lookPitch * 10, Math.cos(a) * D).add(look);
        fov = portrait ? 72 : 55;
      } else if (mode === "top") {
        // Drone: high above, looking down the line. (In every view the scene follows the drag.)
        const a = -lookYaw;
        const H = (portrait ? 70 : 55) / z;
        look.set(-Math.sin(a) * 30, 0, -Math.cos(a) * 30 + 10);
        want.set(Math.sin(a) * H * 0.5 - 8, H, Math.cos(a) * H * 0.5 + 40);
        fov = portrait ? 70 : 55;
      } else if (mode === "front") {
        // Ahead of the cab, looking back at the yellow nose and the rake behind it.
        const a = -lookYaw;
        const D = (portrait ? 18 : 14) / z;
        look.set(0, 2.4, 6);
        // Nearly over the rails: 3 m out it stood on the line of overhead masts, a pole in front of the lens.
        want.set(-Math.sin(a) * D - 0.8, 2.4 + lookPitch * 10, -Math.cos(a) * D - 4);
        fov = portrait ? 72 : 55;
      } else if (mode === "window") {
        // A window seat a few coaches back, looking out and a little ahead (the HUD draws the window and its bars).
        const zc = (g.emu ? CAR_LEN * 2.5 : Math.min(g.trainLen * 0.4, LOCOS[g.rake.loco].len + 30)) + g.coupleGap;
        want.set(-(BODY_W / 2 - 0.35), BODY_Y0 + 1.55, zc);
        const yaw = Math.PI / 2 - 0.3 + lookYaw;
        const pitch = -0.06 + lookPitch;
        look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(20).add(want);
        fov = (portrait ? 78 : 62) / z;
      } else if (mode === "inside" && g.insideCoach) {
        // Standing at the front end of a coach, looking down the aisle at the passengers (drag to look round; the
        // slider picks the coach). It goes with the train through the points.
        const c = g.insideCoach;
        // Past the vestibule partition (2-3.5 m in on the LHB coaches), in the saloon.
        const along = c.z + 4.0 + (g.emu || g.trainset ? 0 : g.coupleGap);
        const si = Math.min(SHIFT_N - 1, along / trainShiftStep.value);
        const i0 = Math.floor(si);
        const sx = trainShift.value[i0] + (trainShift.value[Math.min(SHIFT_N - 1, i0 + 1)] - trainShift.value[i0]) * (si - i0);
        want.set(sx, c.floor + 1.6, along);
        const yaw = Math.PI + lookYaw;
        const pitch = -0.12 + lookPitch;
        look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(10).add(want);
        fov = (portrait ? 84 : 72) / z;
      } else if (mode === "rear") {
        // From the last coach, watching the line run away behind.
        const tail = g.trainLen + 1.2 + g.coupleGap;
        want.set(-0.4, 3.3, tail);
        const yaw = lookYaw;
        look.set(Math.sin(yaw) * 30, 1.4 + lookPitch * 20, tail + Math.cos(yaw) * 30);
        fov = (portrait ? 78 : 60) / z;
      } else if (mode === "track") {
        // A camera on a post by the line: the train runs past it, then it jumps ahead again.
        // The post goes on dry land beside the line (never on a bridge, in a tunnel or over a river), near enough
        // to see the train coming (closer when it is slow or standing); it turns to follow the train.
        if (trackCam === null || trackCam < g.pos - g.trainLen - 30 || trackCam > g.pos + 700) {
          let p = g.pos + 70 + g.v * 7;
          for (let tries = 0; tries < 20; tries++) {
            const blocked = g.bridgesP.some(([a, b]) => p > a - 40 && p < b + 40) || g.tunnelsP.some(([a, b]) => p > a - 40 && p < b + 40);
            if (!blocked) break;
            p += 60;
          }
          trackCam = p;
        }
        const camZ = zOf(trackCam);
        want.set(-7.5, 2.4, camZ);
        // Looks at the train: its front while it comes, the coaches as they pass.
        look.set(0, 2.2, Math.max(camZ + 12, Math.min(g.trainLen * 0.5, 2)));
        fov = (portrait ? 70 : 50) / z;
      } else if (mode === "free") {
        // Free camera: round the train at any angle and from any height; drag to turn it, pinch or wheel to zoom.
        const a = lookYaw;
        const e = Math.max(0.04, Math.min(1.35, 0.3 + lookPitch));
        const D = (portrait ? 34 : 26) / z;
        // The slider carries it along the train; in a loop the coaches stand to one side, so it follows them there.
        const along = 8 + lookAlong * Math.max(0, g.trainLen - 16);
        const si = Math.min(SHIFT_N - 1, along / trainShiftStep.value);
        const i0 = Math.floor(si);
        const sx = trainShift.value[i0] + (trainShift.value[Math.min(SHIFT_N - 1, i0 + 1)] - trainShift.value[i0]) * (si - i0);
        look.set(sx, 2.4, along);
        want.set(-Math.sin(a) * Math.cos(e) * D, Math.sin(e) * D + 1.5, Math.cos(a) * Math.cos(e) * D).add(look);
        // Never inside the ground or a tree: with one in the way it slides in to just this side of it quickly (about
        // a tenth of a second, so a drag does not jump), and goes back out gently once the way is clear. Buildings in
        // the way turn see-through instead (below).
        const share = clearShare(look, want);
        freeArm += (share - freeArm) * Math.min(1, dt * (share < freeArm ? 14 : 2.5));
        want.lerpVectors(look, want, freeArm);
        fov = portrait ? 70 : 55;
      } else if (g.ghost && menuCamera.showroom) {
        // Showroom (the menu's train picker): close in on the engine and walk slowly round its front.
        const a = Math.PI * 0.82 + Math.sin(clock * 0.22) * 0.45;
        const D = portrait ? 22 : 17;
        look.set(0, 2.2, 5);
        want.set(-Math.sin(a) * D, 2.6, Math.cos(a) * D * 0.8).add(look);
        fov = portrait ? 68 : 46;
      } else {
        const a = Math.PI * 0.72 + Math.sin(clock * 0.15) * 0.55 + lookYaw;
        const D = (portrait ? 26 : 20) / z;
        look.set(0, 2.4, 10);
        want.set(-Math.sin(a) * D, 3.2 + lookPitch * 10, Math.cos(a) * D).add(look);
        fov = portrait ? 70 : 55;
      }
      // In a cutting or beside a hill the chase, side and drone cameras come in, like the free one, rather than
      // look at the train through the ground; and no outside camera ever sinks into the land.
      if (mode === "chase" || mode === "side" || mode === "top") {
        const share = Math.max(0.35, groundShare(look, want));
        freeArm += (share - freeArm) * Math.min(1, snap ? 1 : dt * (share < freeArm ? 14 : 2.5));
        want.lerpVectors(look, want, freeArm);
      }
      if (mode !== "cab" && mode !== "window" && mode !== "rear" && mode !== "inside") want.y = Math.max(want.y, land.surface(want.x - bendAt(want.z), origin - want.z) + 1.4);
      camera.fov = Math.max(14, Math.min(100, fov));
      // From the driver's seat the electric's nose is hidden: the cab interior frames the windscreen.
      const nose = train.getObjectByName("nose");
      if (nose) nose.visible = mode !== "cab";
      if (mode !== "track") trackCam = null;
      // Title screen on a wide screen: frame the train to the right of the main menu.
      fadeBlockers(mode === "free" ? look : null, want, dt);
      // In the showroom (full-screen Garage), frame it in the see-through space on the right.
      if (g.ghost && !portrait && view.w > 820) camera.setViewOffset(view.w, view.h, menuCamera.showroom ? -view.w * 0.3 : -view.w * 0.2, 0, view.w, view.h);
      else if (camera.view) camera.clearViewOffset();
      const k = snap || mode === "cab" || mode === "track" || mode === "window" || mode === "inside" || mode === "rear" || mode === "free" ? 1 : Math.min(1, dt * 4);
      camPos.lerp(want, k);
      camLook.lerp(look, k);
      camera.updateProjectionMatrix();
      camera.position.copy(camPos);
      // The camera shakes with a collision, the harder the faster it was.
      if (g.collision) {
        const sh = Math.max(0, 1 - g.collision.t / 1.6) * Math.min(1, 0.25 + g.collision.kmh / 60) * 0.45;
        camera.position.x += (Math.random() - 0.5) * sh;
        camera.position.y += (Math.random() - 0.5) * sh;
      }
      camera.lookAt(camLook);
      // An outside camera inside a tunnel's hill sees a cutaway: that hill and the lining are hidden.
      for (const tn of tunnels) {
        if (!tn.t.visible) continue;
        const half = tn.lining.scale.z / 2 + 40;
        const inHill = mode !== "cab" && mode !== "window" && mode !== "inside" && mode !== "rear" && Math.abs(camPos.z - tn.t.position.z) < half && camPos.x > -60 && camPos.x < DOWN_X + 60;
        // The free camera can swing round anywhere: inside the hill's cone itself, it goes too.
        const hp = tn.hill.getWorldPosition(armHit);
        const hs = tn.hill.scale;
        const across = Math.hypot((camPos.x - bendAt(camPos.z) - hp.x) / hs.x, (camPos.z - hp.z) / hs.z);
        const inCone = mode === "free" && across < 1 && camPos.y - hp.y < hs.y * (1 - across) + 2;
        tn.hill.visible = !inHill && !inCone;
        tn.lining.visible = !inHill;
        for (const p of tn.portals) p.visible = !inHill;
      }
      // Keep the skyline's horizon level with the eye.
      sky.position.set(camPos.x, SKY_H / 2 - SKY_H / 4 + camPos.y * 0.5, camPos.z);
      // Rain: streaks falling round the camera, slanted by the train's speed; none in tunnels or inside the cab.
      if (rain.visible) {
        const tunnel = g.inTunnel(g.pos);
        const cabView = g.view === "cab";
        const slant = Math.atan2(g.v, 9);
        for (let i = 0; i < RAIN; i++) {
          const d = drops[i];
          d.y -= 9 * dt;
          d.z += g.v * dt;
          if (d.y < 0) d.y += 22;
          if (d.z > 10) d.z -= 75;
          const hide = tunnel || (cabView && d.z > -3.5 && Math.abs(d.x) < 3);
          dropM.position.set(camPos.x + d.x, camPos.y - 6 + d.y, camPos.z + d.z);
          dropM.rotation.set(-slant, 0, 0);
          dropM.scale.setScalar(hide ? 0 : 1);
          dropM.updateMatrix();
          rain.setMatrixAt(i, dropM.matrix);
        }
        rain.instanceMatrix.needsUpdate = true;
      }
      // The sky goes with the camera: it is always at the same distance. The clouds drift with the wind (faster in
      // the monsoon), and also slide past as the train runs.
      heavens.position.copy(camera.position);
      const wind = g.weather === "rain" ? 0.006 : 0.0025;
      cloudMap.offset.x = (cloudMap.offset.x + dt * wind) % 1;
      cloudMap.offset.y = ((g.pos / 3600) * cloudMap.repeat.y) % 1;
      // Lightning: a new strike draws its bolt; the sky, clouds and land flash and flicker for a moment.
      if (g.lightning.at !== boltAt) {
        boltAt = g.lightning.at;
        const a = g.lightning.az;
        const d = Math.min(1100, g.lightning.dist);
        const pts: THREE.Vector3[] = [];
        let x = -Math.sin(a) * d;
        let z = -Math.cos(a) * d;
        for (let y = 300; y > -camera.position.y; y -= 18 + Math.random() * 22) {
          pts.push(new THREE.Vector3(x, y, z));
          x += (Math.random() - 0.5) * 26;
          z += (Math.random() - 0.5) * 26;
        }
        bolt.geometry.dispose();
        bolt.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        boltGlow.position.set(-Math.sin(a) * d, 200, -Math.cos(a) * d);
      }
      const since = g.skyT - g.lightning.at;
      const flash = g.weather !== "rain" || since < 0 || since > 0.9 ? 0 : since < 0.07 ? 1 : since < 0.13 ? 0.25 : since < 0.2 ? 0.85 : Math.exp(-(since - 0.2) * 7) * 0.6;
      bolt.visible = flash > 0.3 && since < 0.32;
      boltGlow.visible = flash > 0.02;
      boltGlow.material.opacity = flash;
      if (flash > 0) {
        domeU.top.value.lerp(tmpCol.set("#c9d4ff"), flash * 0.55);
        domeU.hor.value.lerp(tmpCol.set("#c9d4ff"), flash * 0.45);
        cloudMat.color.lerp(tmpCol.set("#e3e8ff"), flash * 0.8);
        hemi.intensity += flash * 1.6;
      }
      if (released.length) {
        releaseTree(released, [scene, ...[...trainPool.values()].flat()]);
        released.length = 0;
      }
      // Where the camera hears the train from: the engine (the first stretch of the train) and the nearest part of
      // the whole train, the engine's side on screen, and how fast it closes on the camera (the Doppler shift).
      {
        camera.updateMatrixWorld();
        const len = g.trainLen + g.coupleGap;
        const locoLen = g.emu ? CAR_LEN : g.trainset ? 24 : LOCOS[g.rake.loco].len;
        const nx = trainShift.value[0];
        const cp = camera.position;
        const at = (z0: number, z1: number) => Math.hypot(cp.x - nx, cp.y - 2.5, cp.z - Math.max(z0, Math.min(z1, cp.z)));
        const dist = at(0, locoLen);
        listenAt.set(nx, 2.5, Math.max(0, Math.min(locoLen, cp.z))).sub(cp).applyQuaternion(listenQ.copy(camera.quaternion).invert());
        const pan = Math.max(-1, Math.min(1, listenAt.x / Math.max(4, listenAt.length()))) * 0.85;
        const raw = dt > 0 && listenLast >= 0 && !snap ? (listenLast - dist) / dt : 0;
        listenClose += (Math.max(-80, Math.min(80, raw)) - listenClose) * Math.min(1, dt * 6);
        listenLast = dist;
        g.listen = mode === "cab" ? null : { dist, trainDist: at(0, len), pan, closing: listenClose };
      }
      // Wholly inside the fog in this view: not drawn (stations, passing trains and signals kilometres off). Measured
      // along the view direction, as the fog is, with room for the curves' sideways bend.
      const fogged: THREE.Object3D[] = [];
      if (scene.fog instanceof THREE.Fog) {
        camera.getWorldDirection(fogDir);
        const limit = scene.fog.far + 150;
        for (const c of world.children) {
          // Groups whose parts are moved about each frame (the loop, siding and shed tracks): the bounds measured once
          // would stay where the parts first were, and a loop first seen 2 km ahead was never drawn under the train.
          if (!c.visible || c.userData.movingParts) continue;
          const b = fogBounds(c);
          if (!b) continue;
          fogAt.setFromMatrixPosition(c.matrixWorld).add(b.center).sub(camera.position);
          if (fogAt.dot(fogDir) - b.radius > limit) {
            c.visible = false;
            fogged.push(c);
          }
        }
      }
      if (profOn) {
        renderer.info.autoReset = false;
        renderer.info.reset();
      }
      const progs0 = profOn ? renderer.info.programs?.length ?? 0 : 0;
      const geos0 = profOn ? renderer.info.memory.geometries : 0;
      const tex0 = profOn ? renderer.info.memory.textures : 0;
      const tr0 = profOn ? performance.now() : 0;
      updateLods();
      tm("render", () => {
        if (postWanted()) renderPost(dt);
        else {
          lampMats().poolMat.opacity = 1;
          renderer.render(scene, camera);
        }
      });
      if (profOn && performance.now() - tr0 > 40) {
        const w = window as unknown as { __spikes?: string[] };
        const seen = ((window as unknown as { __seen?: Set<number> }).__seen ??= new Set());
        const fresh: string[] = [];
        scene.traverse((o) => {
          if (!seen.has(o.id) && (o as THREE.Mesh).isMesh && o.parent) fresh.push(`${o.parent.name || o.parent.type}>${(o as THREE.Mesh).material && ((o as THREE.Mesh).material as THREE.Material).type}`);
        });
        const was = ((window as unknown as { __vis?: Map<number, boolean> }).__vis ??= new Map());
        const shown: string[] = [];
        const eff = (o: THREE.Object3D) => { let q: THREE.Object3D | null = o; while (q) { if (!q.visible) return false; q = q.parent; } return true; };
        for (const c of world.children) if (eff(c) && was.get(c.id) === false) shown.push(`${c.userData.poolKey ?? c.name ?? ""}|${c.type}(${c.children.length})@${Math.round(c.position.z)}`);
        (w.__spikes ??= []).push(`t=${Math.round(performance.now())} fresh=${fresh.length} shown=${shown.join(";")}`);
        (w.__spikes ??= []).push(`${Math.round(performance.now() - tr0)}ms progs+${(renderer.info.programs?.length ?? 0) - progs0} geos+${renderer.info.memory.geometries - geos0} tex+${renderer.info.memory.textures - tex0}`);
      }
      if (profOn) {
        const seen = ((window as unknown as { __seen?: Set<number> }).__seen ??= new Set());
        scene.traverse((o) => void seen.add(o.id));
        const was = ((window as unknown as { __vis?: Map<number, boolean> }).__vis ??= new Map());
        for (const c of world.children) { let v = true; let q: THREE.Object3D | null = c; while (q) { if (!q.visible) v = false; q = q.parent; } was.set(c.id, v); }
      }
      if (profOn) {
        const e = (prof.calls ??= { sum: 0, max: 0, n: 0 });
        e.sum += renderer.info.render.calls;
        e.max = Math.max(e.max, renderer.info.render.calls);
        e.n++;
        const t = (prof.ktris ??= { sum: 0, max: 0, n: 0 });
        t.sum += renderer.info.render.triangles / 1000;
        t.max = Math.max(t.max, renderer.info.render.triangles / 1000);
        t.n++;
      }
      for (const c of fogged) c.visible = true;
    },
    dispose() {
      dropPost();
      envTarget?.dispose();
      pmrem.dispose();
      disposeTree(scene);
      renderer.dispose();
      // Free the GPU context now when the page is gone (otherwise each visit to the hub and back leaves one
      // alive until GC). Not while the canvas is still mounted: React dev mode remounts and reuses it.
      if (!renderer.domElement.isConnected) renderer.forceContextLoss();
    },
  };
}
