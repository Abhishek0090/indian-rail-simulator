import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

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
        version++;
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
  const src = ready.get(id);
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
