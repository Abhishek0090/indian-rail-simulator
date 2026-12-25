import { MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * 3D models made from the FBX files in 3models/ by scripts/convert-models.mjs (public/models/*.glb). They
 * load in the background; until one arrives, or if it fails, the game uses its own models built in code.
 * Paths are relative to the game page, so they also work beside index.html in the games-platform bundles.
 */

export type ModelId = "wag9" | "lhb" | "dd" | "building1" | "building2" | "building3" | "building4" | "person" | "wdg4g" | "alco" | "gevo" | "platform";

export const ALL_MODELS: ModelId[] = ["wag9", "lhb", "dd", "building1", "building2", "building3", "building4", "person", "wdg4g", "alco", "gevo", "platform"];

const ready = new Map<ModelId, THREE.Object3D>();
const asked = new Set<ModelId>();
const failed = new Set<ModelId>();
let version = 0;

/**
 * Simpler copies of the train models, for trains seen from afar (more than about 300 m): each part cut to about 30%
 * of its triangles (meshoptimizer), its shape kept within about 1% of the model's size. Made once, as each model
 * arrives, and only for the vehicles; the files themselves are not changed.
 */
const LOW_DETAIL: ModelId[] = ["wag9", "lhb", "dd", "wdg4g", "alco", "gevo"];
const low = new Map<ModelId, THREE.Object3D>();
let lowMode = false;

/** Builds something with the simpler copies of the models (where there is one). */
export function withLowDetail<T>(build: () => T): T {
  lowMode = true;
  try {
    return build();
  } finally {
    lowMode = false;
  }
}

let simplifierReady = false;
if (MeshoptSimplifier.supported)
  MeshoptSimplifier.ready
    .then(() => {
      simplifierReady = true;
    })
    .catch(() => {});

/**
 * A far copy, after it has been merged (a block of coaches, a passing train): each mesh simplified as a whole to about
 * a tenth, its surface kept within `metres` of the real one: unseen from 300 m away. Casts no shadow (the shadows reach
 * nowhere near that far).
 */
export function simplifyFar(root: THREE.Object3D, metres = 0.25) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    m.castShadow = false;
    if (!simplifierReady) return;
    // Welded by position (and colour), so the merged parts' edges can be simplified across; texture coordinates kept
    // only where there is a texture; the shading worked out again afterwards.
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    const g = m.geometry.clone();
    g.deleteAttribute("normal");
    if (!mat.map) g.deleteAttribute("uv");
    const out = simplifyGeometry(g, 0.1, metres);
    if (out === g) return;
    out.computeVertexNormals();
    m.geometry = out;
  });
}

function simplifyGeometry(geo: THREE.BufferGeometry, ratio = 0.3, metres = 0): THREE.BufferGeometry {
  const tris = (geo.index ? geo.index.count : geo.getAttribute("position").count) / 3;
  if (tris < 150) return geo;
  const g = geo.clone();
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv" && name !== "color") g.deleteAttribute(name);
  const welded = g.index ? g : mergeVertices(g, 1e-4);
  const index = welded.index;
  const pos = welded.getAttribute("position");
  if (!index || !(pos.array instanceof Float32Array) || (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return geo;
  const idx = new Uint32Array(index.array);
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
  const [out] = metres > 0 ? MeshoptSimplifier.simplify(idx, pos.array, 3, target, metres, ["ErrorAbsolute"]) : MeshoptSimplifier.simplify(idx, pos.array, 3, target, 0.01);
  if (out.length >= idx.length * 0.9) return geo;
  const result = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(welded.attributes)) result.setAttribute(name, attr);
  result.setIndex(new THREE.BufferAttribute(out, 1));
  result.computeBoundingBox();
  result.computeBoundingSphere();
  result.userData.shared = true;
  return result;
}

function makeLow(id: ModelId, src: THREE.Object3D) {
  const copy = src.clone(true);
  const done = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  copy.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let lowGeo = done.get(m.geometry);
    if (!lowGeo) done.set(m.geometry, (lowGeo = simplifyGeometry(m.geometry)));
    m.geometry = lowGeo;
  });
  low.set(id, copy);
}

/** Whether a build is under way with the simpler copies (withLowDetail). */
export function isLowDetail() {
  return lowMode;
}

// ---- Coach wheels that turn: the ALCO's wheelset on the coach models ---------------------------------------------

/** A wheelset's place on a coach model (its centre, in the model's own space) and its diameter. */
export interface WheelSpot {
  x: number;
  y: number;
  z: number;
  d: number;
}
/** The ALCO model's wheelset (its first "wheel" part), centred on its axle, and its size. */
let alcoWheel: { geo: THREE.BufferGeometry; size: THREE.Vector3; material: THREE.Material } | null = null;
/** The coach models without their own wheelsets, and where those were. */
const bare = new Map<ModelId, { scene: THREE.Object3D; spots: WheelSpot[] }>();

/** The wheelset the coaches turn: the ALCO's, once it has loaded. */
export function coachWheelset() {
  return alcoWheel;
}

function takeAlcoWheel(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  let found: THREE.Mesh | null = null;
  scene.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh && /^wheel/.test(o.name)) found = o as THREE.Mesh;
  });
  const m = found as THREE.Mesh | null;
  if (!m) return;
  const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const c = box.getCenter(new THREE.Vector3());
  geo.translate(-c.x, -c.y, -c.z);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  alcoWheel = { geo, size: box.getSize(new THREE.Vector3()), material: Array.isArray(m.material) ? m.material[0] : m.material };
}

/**
 * A coach model without its wheelsets: each part split into its connected pieces, and the round pieces standing on the
 * rail across the track (as tall as they are long, 0.75-1.25 m) taken out; their centres kept as the axle spots.
 */
function makeBare(id: ModelId, src: THREE.Object3D) {
  src.updateMatrixWorld(true);
  const copy = src.clone(true);
  copy.updateMatrixWorld(true);
  const spots: WheelSpot[] = [];
  const done = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry;
    if (done.has(geo)) {
      mesh.geometry = done.get(geo)!;
      return;
    }
    const pos = geo.getAttribute("position");
    const index = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const w = new THREE.Vector3();
    const P: number[][] = [];
    for (let i = 0; i < pos.count; i++) {
      w.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      P.push([w.x, w.y, w.z]);
    }
    // Weld by position (to the millimetre), then join triangles that share a corner.
    const ids = new Map<string, number>();
    const weld = P.map((a) => {
      const k = `${Math.round(a[0] * 1000)},${Math.round(a[1] * 1000)},${Math.round(a[2] * 1000)}`;
      let n = ids.get(k);
      if (n === undefined) ids.set(k, (n = ids.size));
      return n;
    });
    const parent = Array.from({ length: ids.size }, (_, i) => i);
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
    for (let t = 0; t < index.length; t += 3) {
      const a = find(weld[index[t]]);
      parent[find(weld[index[t + 1]])] = a;
      parent[find(weld[index[t + 2]])] = a;
    }
    const comps = new Map<number, { mn: number[]; mx: number[] }>();
    for (let t = 0; t < index.length; t += 3) {
      const r = find(weld[index[t]]);
      let c = comps.get(r);
      if (!c) comps.set(r, (c = { mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9] }));
      for (const k of [index[t], index[t + 1], index[t + 2]])
        for (let d = 0; d < 3; d++) {
          c.mn[d] = Math.min(c.mn[d], P[k][d]);
          c.mx[d] = Math.max(c.mx[d], P[k][d]);
        }
    }
    const wheelRoots = new Set<number>();
    for (const [r, c] of comps) {
      const sx = c.mx[0] - c.mn[0];
      const sy = c.mx[1] - c.mn[1];
      const sz = c.mx[2] - c.mn[2];
      if (sx > 1.5 && sy > 0.75 && sy < 1.25 && Math.abs(sy - sz) < 0.12 && c.mn[1] < 0.15) {
        wheelRoots.add(r);
        spots.push({ x: (c.mn[0] + c.mx[0]) / 2, y: (c.mn[1] + c.mx[1]) / 2, z: (c.mn[2] + c.mx[2]) / 2, d: (sy + sz) / 2 });
      }
    }
    if (!wheelRoots.size) {
      done.set(geo, geo);
      return;
    }
    const keep: number[] = [];
    for (let t = 0; t < index.length; t += 3) if (!wheelRoots.has(find(weld[index[t]]))) keep.push(index[t], index[t + 1], index[t + 2]);
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) out.setAttribute(name, attr);
    out.setIndex(keep);
    out.computeBoundingBox();
    out.computeBoundingSphere();
    out.userData.shared = true;
    done.set(geo, out);
    mesh.geometry = out;
  });
  if (spots.length) bare.set(id, { scene: copy, spots: spots.sort((a, b) => a.z - b.z) });
}

/** A copy of a coach model without its own wheelsets, with their spots in userData.wheelSpots; null if not ready. */
export function modelBare(id: ModelId): THREE.Group | null {
  const b = bare.get(id);
  if (!b || !alcoWheel || !ready.has(id)) return null;
  const g = new THREE.Group();
  g.add(b.scene.clone(true));
  const box = new THREE.Box3().setFromObject(ready.get(id)!);
  g.userData.size = box.getSize(new THREE.Vector3());
  g.userData.wheelSpots = b.spots;
  return g;
}

/** Bumps each time a model arrives, so the scene can rebuild trains and stations with it. */
export function modelsVersion() {
  return version;
}

/** True once every model asked for has arrived or failed, so the scene never shows a built-in stand-in first. */
export function modelsSettled() {
  for (const id of asked) if (!ready.has(id) && !failed.has(id)) return false;
  return true;
}

/**
 * Positions and normals of a shrunk model (scripts/model-tools/quantize.mjs: 16-bit positions in each part's box,
 * stored in geometry.userData.q, and 8-bit normals) turned back into ordinary floats in metres, so everything that
 * reads, merges or moves a model's geometry works on it as on any other. The download is about half the size.
 */
function dequantize(root: THREE.Object3D) {
  const seen = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry;
    if (!(o as THREE.Mesh).isMesh || seen.has(g)) return;
    seen.add(g);
    const q = g.userData.q as { mid: number[]; half: number[] } | undefined;
    if (!q) return;
    const p = g.getAttribute("position");
    const pos = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      pos[i * 3] = p.getX(i) * q.half[0] + q.mid[0];
      pos[i * 3 + 1] = p.getY(i) * q.half[1] + q.mid[1];
      pos[i * 3 + 2] = p.getZ(i) * q.half[2] + q.mid[2];
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const n = g.getAttribute("normal");
    if (n) {
      const nrm = new Float32Array(n.count * 3);
      for (let i = 0; i < n.count; i++) {
        const x = n.getX(i);
        const y = n.getY(i);
        const z = n.getZ(i);
        const l = Math.hypot(x, y, z) || 1;
        nrm[i * 3] = x / l;
        nrm[i * 3 + 1] = y / l;
        nrm[i * 3 + 2] = z / l;
      }
      g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    }
    delete g.userData.q;
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
}

/** Starts loading the models (once). */
export function loadModels(ids: ModelId[] = ALL_MODELS) {
  const loader = new GLTFLoader();
  for (const id of ids) {
    if (asked.has(id)) continue;
    asked.add(id);
    loader.load(
      `models/${id}.glb`,
      (gltf) => {
        dequantize(gltf.scene);
        // Copies share these: releaseTree must leave them for the next copy.
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.userData.shared = true;
          // Coach window glass (the LHB's "glass", the double-decker's dark "Sea_Green"): lit after dark.
          for (const mm of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if ((id === "lhb" && mm.name === "glass") || (id === "dd" && mm.name === "Sea_Green")) mm.userData.window = true;
          }
          for (const mm of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            for (const v of Object.values(mm)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).userData.shared = true;
          }
        });
        ready.set(id, gltf.scene);
        if (id === "alco") takeAlcoWheel(gltf.scene);
        if (id === "lhb" || id === "dd") makeBare(id, gltf.scene);
        version++;
        if (LOW_DETAIL.includes(id) && MeshoptSimplifier.supported) {
          MeshoptSimplifier.ready
            .then(() => {
              makeLow(id, gltf.scene);
              version++;
            })
            .catch(() => {
              // No simplifier: far trains keep the full models.
            });
        }
      },
      undefined,
      () => {
        // Missing or broken file: keep the built-in model.
        failed.add(id);
      },
    );
  }
}

/** A copy of a loaded model, sharing its geometry; null until it has loaded. Its size is in userData.size. */
export function model(id: ModelId): THREE.Group | null {
  const src = (lowMode && low.get(id)) || ready.get(id);
  if (!src) return null;
  const g = new THREE.Group();
  g.add(src.clone(true));
  const box = new THREE.Box3().setFromObject(g);
  g.userData.size = box.getSize(new THREE.Vector3());
  return g;
}

// One repainted material per model material and colour, shared by every copy: copies painted alike can then be
// merged into one draw (mergeStatic), instead of a separate one for each part of each coach.
const painted = new Map<THREE.Material, Map<string, THREE.Material>>();

/** Repaints the parts of a model copy whose material is called `name`. */
export function paint(g: THREE.Object3D, name: string, color: string) {
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || m.name !== name) return;
    let byColor = painted.get(m);
    if (!byColor) painted.set(m, (byColor = new Map()));
    let c = byColor.get(color);
    if (!c) {
      const p = m.clone();
      p.color.set(color);
      byColor.set(color, (c = p));
    }
    (o as THREE.Mesh).material = c;
  });
}
