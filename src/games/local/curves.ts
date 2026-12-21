import * as THREE from "three";

import type { LocalGame } from "./engine";
import { GEOMETRY } from "./geometry";

/**
 * Curves from real track geometry (OpenStreetMap, see geometry.ts). The world is built straight along z; a
 * shader bends every vertex ahead of the train sideways by how far the real track curves away from the line the
 * train is on now, so the line ahead sweeps left and right; the train and the world behind it stay straight.
 */

/** Sideways offsets are sampled at N points between Z0 (ahead) and Z1 (behind, over the train). */
const N = 128;
const Z0 = -1900;
const Z1 = 620;
const DZ = (Z1 - Z0) / (N - 1);
/** Heading samples along the game line, metres apart. */
const STEP = 10;
/** Tightest curve the shortened line may have, metres: long real stretches are squeezed into a short game line. */
const R_MIN = 450;

export const bendUniforms = {
  railBend: { value: new Float32Array(N) },
  railBendOn: { value: 0 },
};

const GLSL_FN = `
uniform float railBend[${N}];
uniform float railBendOn;
float railBendAt(float z) {
  if (railBendOn < 0.5) return 0.0;
  float u = clamp((z - (${Z0.toFixed(1)})) / ${DZ.toFixed(4)}, 0.0, ${(N - 1.001).toFixed(3)});
  int i = int(floor(u));
  float f = u - float(i);
  // Catmull-Rom through the samples: a smooth curve with no kinks at the sample points.
  float p0 = railBend[max(i - 1, 0)];
  float p1 = railBend[i];
  float p2 = railBend[min(i + 1, ${N - 1})];
  float p3 = railBend[min(i + 2, ${N - 1})];
  float v = 0.5 * (2.0 * p1 + (p2 - p0) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f * f + (3.0 * p1 - p0 - 3.0 * p2 + p3) * f * f * f);
  // Faded out over the last 40 m before the front of the train: the cab and the engine never move.
  return v * (1.0 - smoothstep(-40.0, -6.0, z));
}
`;

const MESH_PROJECT = `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
vec4 railWorld = modelMatrix * mvPosition;
railWorld.x += railBendAt( railWorld.z );
mvPosition = viewMatrix * railWorld;
gl_Position = projectionMatrix * mvPosition;
`;

const patched = new WeakSet<THREE.Material>();

function patch(m: THREE.Material) {
  if (patched.has(m)) return;
  patched.add(m);
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before?.call(m, shader, renderer);
    shader.uniforms.railBend = bendUniforms.railBend;
    shader.uniforms.railBendOn = bendUniforms.railBendOn;
    let vs = shader.vertexShader.replace("#include <common>", `#include <common>\n${GLSL_FN}`);
    if (vs.includes("#include <project_vertex>")) vs = vs.replace("#include <project_vertex>", MESH_PROJECT);
    // Sprites (lamp glows): bend the sprite's centre.
    else vs = vs.replace("vec4 mvPosition = modelViewMatrix[ 3 ];", "vec4 railWorld = modelMatrix[ 3 ];\n\trailWorld.x += railBendAt( railWorld.z );\n\tvec4 mvPosition = viewMatrix * railWorld;");
    shader.vertexShader = vs;
  };
  const key = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${key ? key() : ""}|railbend`;
  m.needsUpdate = true;
}

/** How far sideways the shader moves a point at z (the same bend, read on the CPU: for the camera's checks). */
export function bendAt(z: number) {
  if (bendUniforms.railBendOn.value < 0.5) return 0;
  const b = bendUniforms.railBend.value;
  const u = Math.max(0, Math.min(N - 1.001, (z - Z0) / DZ));
  const i = Math.floor(u);
  const v = b[i] + (b[i + 1] - b[i]) * (u - i);
  const t = Math.max(0, Math.min(1, (z + 40) / 34));
  return v * (1 - t * t * (3 - 2 * t));
}

/** Makes every material in the tree bend with the track (objects marked userData.noBend are left alone). */
export function bendTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o.userData.noBend) return;
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    if (Array.isArray(m)) m.forEach(patch);
    else patch(m);
  });
}

/** Per duty: the track heading every STEP metres along the game line, eased to the tightest allowed curve. */
export class TrackBender {
  private key = "";
  private head: Float32Array | null = null;
  private start = 0;

  private build(g: LocalGame) {
    const geo = GEOMETRY[g.routeDef.id];
    this.head = null;
    if (!geo) return;
    this.start = -2000;
    const end = g.lineEnd + 2000;
    const n = Math.ceil((end - this.start) / STEP) + 1;
    const head = new Float32Array(n);
    const span = geo.toKm - geo.fromKm;
    const bearingAt = (km: number) => {
      const d = ((km - geo.fromKm) / span) * geo.lengthM;
      const f = Math.max(0, Math.min(geo.bearings.length - 1.001, d / geo.step));
      const i = Math.floor(f);
      let a = geo.bearings[i];
      let b = geo.bearings[i + 1];
      if (b - a > 180) b -= 360;
      else if (a - b > 180) a -= 360;
      return ((a + (b - a) * (f - i)) * Math.PI) / 180;
    };
    const clampP = (p: number) => Math.max(0, Math.min(g.lineEnd, p));
    const maxTurn = STEP / R_MIN;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const p = this.start + i * STEP;
      const pc = clampP(p);
      // Travel direction: the way the chainage runs along this duty.
      const back = g.kmAt(clampP(pc + 20)) < g.kmAt(clampP(pc - 20));
      let target = bearingAt(g.kmAt(pc)) + (back ? Math.PI : 0);
      if (i === 0) {
        head[0] = target;
        prev = target;
        continue;
      }
      while (target - prev > Math.PI) target -= 2 * Math.PI;
      while (prev - target > Math.PI) target += 2 * Math.PI;
      const h = prev + Math.max(-maxTurn, Math.min(maxTurn, target - prev));
      head[i] = h;
      prev = h;
    }
    this.head = head;
  }

  /** Sets the shader offsets for the train at g.pos. Returns false when this route has no geometry. */
  update(g: LocalGame) {
    const key = `${g.routeDef.id}|${g.up}|${g.duty}|${g.lineEnd}`;
    if (key !== this.key) {
      this.key = key;
      this.build(g);
    }
    const out = bendUniforms.railBend.value;
    const head = this.head;
    if (!head) {
      bendUniforms.railBendOn.value = 0;
      return false;
    }
    bendUniforms.railBendOn.value = 1;
    const idx = (p: number) => Math.max(0, Math.min(head.length - 1, (p - this.start) / STEP));
    const hAt = (p: number) => {
      const f = idx(p);
      const i = Math.min(head.length - 2, Math.floor(f));
      return head[i] + (head[i + 1] - head[i]) * (f - i);
    };
    const h0 = hAt(g.pos);
    // Ahead (z < 0) and behind (z > 0): sideways drift of the real line from the straight line of travel now.
    const steps = Math.ceil(-Z0 / STEP);
    const ahead = new Float32Array(steps + 1);
    for (let k = 1; k <= steps; k++) ahead[k] = ahead[k - 1] + Math.sin(hAt(g.pos + k * STEP - STEP / 2) - h0) * STEP;
    // Behind the front of the train the world stays straight: the train itself never bends out of shape, and
    // from the cab the line behind is out of sight.
    const behind = new Float32Array(Math.ceil(Z1 / STEP) + 1);
    for (let j = 0; j < N; j++) {
      const z = Z0 + j * DZ;
      const s = Math.abs(z) / STEP;
      const arr = z < 0 ? ahead : behind;
      const i = Math.min(arr.length - 2, Math.floor(s));
      out[j] = arr[i] + (arr[i + 1] - arr[i]) * (s - i);
    }
    return true;
  }
}
