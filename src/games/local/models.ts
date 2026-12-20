import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * 3D models made from the FBX files in 3models/ by scripts/convert-models.mjs (public/models/*.glb). They
 * load in the background; until one arrives, or if it fails, the game uses its own models built in code.
 * Paths are relative to the game page, so they also work beside index.html in the games-platform bundles.
 */

export type ModelId = "wag9" | "lhb" | "dd" | "building1" | "building2" | "building3" | "building4" | "person";

export const ALL_MODELS: ModelId[] = ["wag9", "lhb", "dd", "building1", "building2", "building3", "building4", "person"];

const ready = new Map<ModelId, THREE.Object3D>();
const asked = new Set<ModelId>();
let version = 0;

/** Bumps each time a model arrives, so the scene can rebuild trains and stations with it. */
export function modelsVersion() {
  return version;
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
        ready.set(id, gltf.scene);
        version++;
      },
      undefined,
      () => {
        // Missing or broken file: keep the built-in model.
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

/** Repaints the parts of a model copy whose material is called `name` (each copy gets its own material). */
export function paint(g: THREE.Object3D, name: string, color: string) {
  g.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!m || m.name !== name) return;
    const c = m.clone();
    c.color.set(color);
    (o as THREE.Mesh).material = c;
  });
}
