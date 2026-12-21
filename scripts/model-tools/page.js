/**
 * Runs in a headless browser (see scripts/convert-models.mjs): loads an FBX with three.js, cleans it up for the
 * game, and returns a GLB. Steps, all driven by the model's entry in convert-models.mjs:
 *   - drop unwanted parts (by mesh name) and triangles with broken (NaN) positions,
 *   - bake a skinned character into its pose (arms lowered from the T-pose),
 *   - simplify very heavy parts (meshoptimizer),
 *   - keep wheelsets (cfg.wheels) as their own nodes named "wheel", at their axles, so the game can turn them,
 *   - give every material a game colour by its name, and merge the parts material by material,
 *   - scale to the real length, stand it on y = 0, centre it across, start it at z = 0 and run it along +z.
 */
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptSimplifier } from "meshoptimizer";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const finite = (a) => {
  for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false;
  return true;
};

/** Triangles with a NaN corner dropped (broken parts of a model). */
function dropBroken(g) {
  const p = g.attributes.position.array;
  if (finite(p)) return g;
  const keep = [];
  for (let t = 0; t < p.length; t += 9) if (finite(p.subarray(t, t + 9))) keep.push(t / 9);
  const out = new THREE.BufferGeometry();
  for (const [k, attr] of Object.entries(g.attributes)) {
    const size = attr.itemSize;
    const arr = new Float32Array(keep.length * 3 * size);
    keep.forEach((tri, j) => arr.set(attr.array.subarray(tri * 3 * size, tri * 3 * size + 3 * size), j * 3 * size));
    out.setAttribute(k, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

/** World-space triangles of a mesh as a plain geometry (position, normal, maybe uv). */
function bakeMesh(o, keepUv) {
  let g = o.geometry;
  if (o.isSkinnedMesh) {
    // Pose the vertices with the skeleton as it stands now.
    const src = g.attributes.position;
    const pos = new Float32Array(src.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < src.count; i++) {
      v.fromBufferAttribute(src, i);
      o.applyBoneTransform(i, v);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    g = g.clone();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  } else g = g.clone();
  g = g.index ? g.toNonIndexed() : g;
  g.applyMatrix4(o.matrixWorld);
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && !(keepUv && k === "uv")) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/** Fewer triangles (about ratio of them), the shape kept: meshoptimizer, fast enough for a million triangles. */
async function simplify(g, ratio, maxError = 0.02) {
  await MeshoptSimplifier.ready;
  let s = g.clone();
  for (const k of Object.keys(s.attributes)) if (k !== "position") s.deleteAttribute(k);
  s = mergeVertices(s, 1e-4);
  const pos = s.attributes.position.array;
  const idx = new Uint32Array(s.index.array);
  const target = Math.max(3, Math.floor((idx.length * Math.min(1, ratio)) / 3) * 3);
  // Error as a share of the part's size (2 % unless asked); when that keeps too much, the part's borders are let go
  // and twice the error allowed.
  let [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, maxError, ["LockBorder"]);
  if (out.length > target * 1.5) [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, maxError * 2, []);
  s.setIndex(new THREE.BufferAttribute(out, 1));
  s = s.toNonIndexed();
  s.computeVertexNormals();
  return s;
}

async function texturesReady(root, ms = 8000) {
  const t0 = performance.now();
  for (;;) {
    let pending = 0;
    root.traverse((o) => {
      for (const m of [o.material].flat()) if (m?.map && !(m.map.image && (m.map.image.complete ?? true) && m.map.image.width)) pending++;
    });
    if (!pending || performance.now() - t0 > ms) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

window.convertModel = async (cfg) => {
  const log = [];
  const root = await new FBXLoader().loadAsync(cfg.url);
  if (cfg.textures) await texturesReady(root);
  // Pose: rotate named bones (degrees about x, y, z), e.g. lower the arms from a T-pose.
  if (cfg.pose) {
    root.traverse((o) => {
      const r = o.isBone && cfg.pose[o.name];
      if (r) o.rotation.set(o.rotation.x + THREE.MathUtils.degToRad(r[0]), o.rotation.y + THREE.MathUtils.degToRad(r[1]), o.rotation.z + THREE.MathUtils.degToRad(r[2]));
    });
  }
  root.updateMatrixWorld(true);
  root.traverse((o) => o.isSkinnedMesh && o.skeleton.update());
  const byMat = new Map();
  const wheels = [];
  let trisIn = 0;
  // (A plain loop: simplifying is asynchronous.)
  const meshes = [];
  root.traverse((o) => o.isMesh && meshes.push(o));
  // cfg.budget: about that many triangles in all, every part above 300 cut by the same share (but kept to at least
  // cfg.partFloor triangles, 100 unless set).
  let share = 1;
  const small = [0, 0];
  if (cfg.budget) {
    let all = 0;
    for (const o of meshes) if (!cfg.remove?.includes(o.name) && !cfg.wheels?.includes(o.name)) all += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    share = Math.min(1, cfg.budget / all);
  }
  for (const o of meshes) {
    if (cfg.remove?.includes(o.name)) {
      log.push(`removed ${o.name}`);
      continue;
    }
    // cfg.keepInside: only the parts wholly inside this box (model units), e.g. what stands on a platform.
    if (cfg.keepInside) {
      const b = new THREE.Box3().setFromObject(o);
      const [lo, hi] = cfg.keepInside;
      if (b.min.x < lo[0] || b.min.y < lo[1] || b.min.z < lo[2] || b.max.x > hi[0] || b.max.y > hi[1] || b.max.z > hi[2]) continue;
    }
    const mats = [o.material].flat();
    let g = bakeMesh(o, !!cfg.textures);
    const tris = g.attributes.position.count / 3;
    trisIn += tris;
    if (cfg.wheels?.includes(o.name)) {
      // A wheelset: its own mesh (simplified to about 900 triangles), turned about its axle in the game.
      wheels.push(tris > 1200 ? await simplify(g, 900 / tris) : g);
      continue;
    }
    const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    // Split by material group (non-indexed: group start/count are in vertices of the indexed original; with toNonIndexed
    // the order of triangles is kept, so index ranges map one to one).
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0];
      // cfg.byMesh: a whole mesh under a material of its own (to paint, say, the bogies apart from the body).
      const name = cfg.byMesh?.[o.name] ?? (m?.name || "default");
      if (cfg.removeMaterials?.includes(name)) continue;
      const start = Math.min(gr.start, g.attributes.position.count);
      const count = Math.min(gr.count === Infinity ? g.attributes.position.count : gr.count, g.attributes.position.count - start);
      if (count <= 0) continue;
      let part = new THREE.BufferGeometry();
      for (const [k, attr] of Object.entries(g.attributes)) part.setAttribute(k, new THREE.BufferAttribute(attr.array.slice(start * attr.itemSize, (start + count) * attr.itemSize), attr.itemSize));
      part = dropBroken(part);
      // Lettering modelled as a mirror copy on the far side reads backwards there. Turn that side's triangles end
      // for end about the middle of the model (as real locos are lettered: one side is the other turned round).
      if (cfg.unmirror?.includes(name)) {
        const cz = cfg.unmirrorZ ?? 0;
        const p = part.attributes.position.array;
        const n = part.attributes.normal?.array;
        let flipped = 0;
        for (let i = 0; i < p.length; i += 9) {
          if (p[i] + p[i + 3] + p[i + 6] >= 0) continue;
          flipped++;
          for (let k = 0; k < 3; k++) p[i + k * 3 + 2] = 2 * cz - p[i + k * 3 + 2];
          // Mirroring turns triangles inside out: swap two corners.
          for (const arr of [p, n].filter(Boolean)) for (let k = 0; k < 3; k++) [arr[i + 3 + k], arr[i + 6 + k]] = [arr[i + 6 + k], arr[i + 3 + k]];
          if (n) for (let k = 0; k < 3; k++) n[i + k * 3 + 2] = -n[i + k * 3 + 2];
        }
        if (flipped) log.push(`unmirrored ${flipped} triangles of ${o.name}/${name}`);
      }
      if (!part.attributes.position.count) continue;
      const ptris = part.attributes.position.count / 3;
      // Parts above 300 triangles are cut (above twice cfg.partFloor when that is set).
      const minPart = cfg.partFloor ? cfg.partFloor * 2 : 300;
      if (share < 1) small[ptris > minPart ? 1 : 0] += ptris;
      if (share < 1 && ptris > minPart && !cfg.noSimplify?.includes(name)) {
        part = await simplify(part, Math.max(share, (cfg.partFloor ?? 100) / ptris), cfg.simplifyError ?? 0.05);
      } else if (cfg.simplifyOver && ptris > cfg.simplifyOver && !cfg.textures && !cfg.noSimplify?.includes(name)) {
        const ratio = Math.max(cfg.simplifyMin ?? 0.08, (cfg.simplifyTarget ?? 6000) / ptris);
        const t0 = performance.now();
        part = await simplify(part, ratio);
        log.push(`simplified ${o.name}/${name} ${Math.round(ptris)} -> ${part.attributes.position.count / 3} in ${Math.round(performance.now() - t0)} ms`);
      }
      if (!byMat.has(name)) byMat.set(name, { geos: [], source: m });
      byMat.get(name).geos.push(part);
    }
  }
  // One mesh per material; every part keeps the same attributes so they merge.
  const group = new THREE.Group();
  let trisOut = 0;
  for (const [name, { geos, source }] of byMat) {
    const keepUv = !!cfg.textures && geos.every((g) => g.attributes.uv);
    for (const g of geos) for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && !(keepUv && k === "uv")) g.deleteAttribute(k);
    // Shared corners stored once: about a third of the size of separate triangles.
    const joined = mergeGeometries(geos);
    const merged = joined && mergeVertices(joined, 1e-5);
    if (!merged) {
      log.push(`could not merge ${name}`);
      continue;
    }
    const spec = cfg.materials?.[name] ?? cfg.materials?.["*"] ?? {};
    const mat = new THREE.MeshStandardMaterial({
      name: spec.name ?? name,
      color: spec.color ?? (source?.color ? `#${source.color.getHexString()}` : "#888888"),
      roughness: spec.rough ?? 0.6,
      metalness: spec.metal ?? 0.1,
    });
    if (spec.emissive) {
      mat.emissive = new THREE.Color(spec.color);
      mat.emissiveIntensity = spec.emissive;
    }
    if (keepUv && source?.map?.image) {
      mat.map = source.map;
      mat.map.userData.mimeType = "image/jpeg";
      if (!spec.color) mat.color.set("#ffffff");
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = spec.name ?? name;
    group.add(mesh);
    trisOut += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
  }
  if (wheels.length) {
    const spec = cfg.materials?.wheel ?? { color: "#2a2c30", rough: 0.5, metal: 0.7 };
    const mat = new THREE.MeshStandardMaterial({ name: "wheel", color: spec.color, roughness: spec.rough ?? 0.5, metalness: spec.metal ?? 0.7 });
    for (const w of wheels) {
      for (const k of Object.keys(w.attributes)) if (k !== "position" && k !== "normal") w.deleteAttribute(k);
      const mesh = new THREE.Mesh(mergeVertices(w, 1e-5), mat);
      mesh.name = "wheel";
      group.add(mesh);
      trisOut += mesh.geometry.index.count / 3;
    }
    log.push(`${wheels.length} wheelsets kept apart`);
    log.push(`budget: ${Math.round(small[0])} triangles left in parts too small to simplify, ${Math.round(small[1])} in the rest`);
  }
  // Size and place: length along z (the longest horizontal side), standing on y = 0, from z = 0 forward.
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  if (size.x > size.z && cfg.length) group.rotation.y = Math.PI / 2;
  group.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(group);
  const s2 = b2.getSize(new THREE.Vector3());
  const scale = cfg.length ? cfg.length / s2.z : (cfg.scale ?? 1);
  const wrap = new THREE.Group();
  wrap.add(group);
  group.scale.setScalar(scale);
  group.position.set(-((b2.min.x + b2.max.x) / 2) * scale, -b2.min.y * scale, cfg.length ? -b2.min.z * scale : -((b2.min.z + b2.max.z) / 2) * scale);
  if (cfg.flip) {
    wrap.rotation.y = Math.PI;
    wrap.position.z = s2.z * scale;
  }
  wrap.updateMatrixWorld(true);
  const fin = new THREE.Box3().setFromObject(wrap);
  const dims = fin.getSize(new THREE.Vector3());
  // Bake the placement into the geometry so the GLB has a clean hierarchy.
  const out = new THREE.Group();
  out.name = cfg.id;
  for (const m of group.children) {
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    const mm = new THREE.Mesh(g, m.material);
    mm.name = m.name;
    // A wheelset sits at its axle (its middle), so turning it about x turns the wheels.
    if (m.name === "wheel") {
      g.computeBoundingBox();
      const c = g.boundingBox.getCenter(new THREE.Vector3());
      g.translate(-c.x, -c.y, -c.z);
      mm.position.copy(c);
    }
    out.add(mm);
  }
  out.userData = { length: +dims.z.toFixed(3), width: +dims.x.toFixed(3), height: +dims.y.toFixed(3) };
  const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: cfg.maxTexture ?? 512 });
  const bytes = new Uint8Array(glb);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { glb: btoa(bin), trisIn: Math.round(trisIn), trisOut: Math.round(trisOut), dims: out.userData, materials: [...byMat.keys()], log };
};

/** Every mesh of a model, for writing its settings: name, material(s), triangles and bounds (model units). */
window.inspectModel = async (url) => {
  const root = await new FBXLoader().loadAsync(url);
  root.updateMatrixWorld(true);
  const all = new THREE.Box3().setFromObject(root);
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    const r = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
    const g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    meshes.push({ name: o.name, mats: [o.material].flat().map((m) => m?.name), tris: Math.round(tris), min: r(b.min), max: r(b.max) });
  });
  const r = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
  return { min: r(all.min), max: r(all.max), meshes };
};

/** Bone names of a skinned model, for the pose settings. */
window.boneNames = async (url) => {
  const root = await new FBXLoader().loadAsync(url);
  const names = [];
  root.traverse((o) => o.isBone && names.push(o.name));
  return names;
};

/** Pictures of a converted GLB (front three-quarter, side, top), as PNG data URLs: to check a conversion by eye. */
window.previewModel = async (url) => {
  const gltf = await new GLTFLoader().loadAsync(url);
  // A shrunk model (quantize.mjs): positions back into metres, as the game does on loading.
  gltf.scene.traverse((o) => {
    const q = o.isMesh && o.geometry.userData.q;
    if (!q || o.geometry.userData.restored) return;
    o.geometry.userData.restored = true;
    const p = o.geometry.attributes.position;
    const pos = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) for (let c = 0; c < 3; c++) pos[i * 3 + c] = p.getComponent(i, c) * q.half[c] + q.mid[c];
    o.geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    o.geometry.computeBoundingBox();
    o.geometry.computeBoundingSphere();
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#b8c4cf");
  scene.add(new THREE.HemisphereLight("#ffffff", "#666655", 1.6));
  const sun = new THREE.DirectionalLight("#ffffff", 1.8);
  sun.position.set(-5, 10, -6);
  scene.add(sun, gltf.scene);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(900, 500);
  const cam = new THREE.PerspectiveCamera(35, 900 / 500, 0.1, 1000);
  const shots = [];
  for (const d of [[-0.9, 0.45, -1.1], [-1.6, 0.25, 0.001], [0.001, 1.8, 0.2], [0.9, 0.45, 1.1]]) {
    cam.position.set(c.x + d[0] * r * 1.6, c.y + d[1] * r * 1.6, c.z + d[2] * r * 1.6);
    cam.lookAt(c);
    renderer.render(scene, cam);
    shots.push(renderer.domElement.toDataURL("image/png"));
  }
  renderer.dispose();
  return shots;
};
