import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { cachedTexture, centreText, mat, mesh } from "../shared/rig3d";

import { type CoachId, coachLen, type CoachLivery, coachLabels, LOCOS, type Rake, WAGON } from "./trains";
import { coachWheelset, isLowDetail, model, modelBare, paint, simplifyFar, type WheelSpot, withLowDetail } from "./models";

/**
 * Indian Rail Simulator rolling stock in 3D: a WAP-7 style electric, a WDM-3A style diesel, LHB and ICF coaches and freight
 * wagons. Original low-poly models built to the real dimensions and liveries. Each vehicle has its front at local
 * z = 0 and runs towards +z; y = 0 is the rail top.
 */

export const WIRE_Y = 5.55;

/**
 * Bakes every single-material mesh under root into one mesh per material, so a train draws in a couple of dozen
 * calls instead of hundreds. Multi-material meshes, sprites and instanced meshes are left alone, as is anything
 * tagged userData.keep.
 */
/**
 * flat: also bake the colour of any other untextured, opaque material that never changes while running (not a
 * window, not marked live) into the vertices, so parts that only differ in colour merge too (cab interiors, stations).
 */
function flattenable(mt: THREE.Material) {
  const m = mt as THREE.MeshStandardMaterial;
  return !m.map && !m.vertexColors && !m.transparent && m.fog !== false && !m.userData.window && !m.userData.live && !m.alphaMap && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.aoMap && !m.lightMap && m.alphaTest === 0;
}

/**
 * Materials that look the same merge as one, not only the very same material object: a station made a fresh
 * material for each board, marker and lamp, and kept about a hundred draw calls apart. Anything changed while
 * playing (lamps, windows, the passengers' light, fading buildings) or with its own shader keeps its own.
 */
const sameLook = new Map<string, THREE.Material>();
function lookAlike(mt: THREE.Material): THREE.Material {
  const m = mt as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
  const u = m.userData ?? {};
  if (u.live || u.window || u.pax || u.solid || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return mt;
  if (m.type !== "MeshStandardMaterial" && m.type !== "MeshBasicMaterial") return mt;
  const tex = (t: THREE.Texture | null | undefined) => (t ? `${t.source?.uuid ?? t.uuid}:${t.repeat.x},${t.repeat.y}:${t.offset.x},${t.offset.y}:${t.rotation}` : "-");
  const key = [
    m.type,
    m.color?.getHexString(),
    m.roughness,
    m.metalness,
    m.emissive?.getHexString(),
    m.emissiveIntensity,
    tex(m.map),
    tex(m.normalMap),
    tex(m.emissiveMap),
    tex(m.alphaMap),
    tex(m.roughnessMap),
    m.transparent,
    m.opacity,
    m.side,
    m.alphaTest,
    m.depthWrite,
    m.depthTest,
    m.vertexColors,
    m.toneMapped,
    m.fog,
    m.flatShading,
    m.polygonOffset,
    m.polygonOffsetFactor,
    m.polygonOffsetUnits,
    m.blending,
    m.name,
  ].join("|");
  let same = sameLook.get(key);
  if (!same) sameLook.set(key, (same = mt));
  return same;
}

export function mergeStatic<T extends THREE.Object3D>(root: T, flat = false): T {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  // Plain colours (mat(): no texture, nothing switched at runtime) of the same finish merge into one mesh, each part
  // keeping its colour per vertex: a station of fifty colours draws in a handful of calls.
  const byFinish = new Map<string, { geos: THREE.BufferGeometry[]; cast: boolean }>();
  const gone: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || m.userData.keep) return;
    let parent = m.parent;
    while (parent && parent !== root) {
      if (parent.userData.keep) return;
      parent = parent.parent;
    }
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    // Painted in its vertices (the Vande Bharat's bodies): the colours stay; anything else extra goes.
    const painted = !!(m.material as THREE.MeshStandardMaterial).vertexColors && !!geo.attributes.color;
    for (const name of Object.keys(geo.attributes)) if (name !== "position" && name !== "normal" && name !== "uv" && !(painted && name === "color")) geo.deleteAttribute(name);
    // The 3D models (models.ts) have no texture coordinates: give them blank ones so they merge with the rest.
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const mt = m.material as THREE.MeshStandardMaterial;
    const basic = flat && mt.type === "MeshBasicMaterial" && mt.toneMapped && flattenable(mt);
    if ((mt.isMeshStandardMaterial && (mt.userData.plain || (flat && mt.type === "MeshStandardMaterial" && flattenable(mt)))) || basic) {
      const c = mt.color;
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const key = basic ? `basic|${mt.side}` : `${mt.roughness}|${mt.metalness}|${mt.side}|${mt.flatShading}|${mt.emissive.getHexString()}|${mt.emissiveIntensity}`;
      const entry = byFinish.get(key) ?? { geos: [], cast: false };
      entry.geos.push(geo);
      entry.cast ||= m.castShadow;
      byFinish.set(key, entry);
      gone.push(m);
      return;
    }
    // Look-alike materials merge only in the flattening merge (stations, passing trains), where everything changed
    // while playing is marked; a signal's lamps are changed one by one and stay their own.
    const look = flat ? lookAlike(m.material) : m.material;
    const entry = byMat.get(look) ?? { geos: [], cast: false };
    entry.geos.push(geo);
    entry.cast ||= m.castShadow;
    byMat.set(look, entry);
    gone.push(m);
  });
  for (const m of gone) {
    m.removeFromParent();
    m.geometry.dispose();
  }
  for (const [material, { geos, cast }] of byMat) {
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mm = new THREE.Mesh(merged, material);
    mm.castShadow = cast;
    mm.receiveShadow = true;
    root.add(mm);
  }
  for (const [key, { geos, cast }] of byFinish) {
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mm = new THREE.Mesh(merged, finishMaterial(key));
    mm.castShadow = cast;
    mm.receiveShadow = true;
    root.add(mm);
  }
  return root;
}

/** One vertex-coloured material per finish (roughness, metalness, side, flat shading), shared by every merge. */
const FINISHES = new Map<string, THREE.MeshStandardMaterial>();
function finishMaterial(key: string) {
  let m = FINISHES.get(key);
  if (!m) {
    const [rough, metal, side, flat, emissive = "000000", ei = "1"] = key.split("|");
    m =
      rough === "basic"
        ? (new THREE.MeshBasicMaterial({ vertexColors: true, side: Number(metal) as THREE.Side }) as unknown as THREE.MeshStandardMaterial)
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: Number(rough), metalness: Number(metal), side: Number(side) as THREE.Side, flatShading: flat === "true", emissive: `#${emissive}`, emissiveIntensity: Number(ei) });
    FINISHES.set(key, m);
  }
  return m;
}

// ---- shared parts -----------------------------------------------------------------------------

const DARK = () => mat("#23262b", 0.8, 0.3);
const STEEL = () => mat("#7b8088", 0.45, 0.7);
const WHEEL = () => mat("#3a3d42", 0.5, 0.8);
const LAMP = () => new THREE.MeshBasicMaterial({ color: 0xfff4cf, toneMapped: false });

/** A wheelset: two wheels on an axle, across the track. */
function axle(parent: THREE.Object3D, z: number, r: number, wheel: THREE.Material, spin = false) {
  // A wheelset that turns (engines): its own part at the axle, named "wheel" for the scene to spin, with a dark
  // counterweight on each wheel face so the turning shows. Otherwise merged with the rest.
  const at = spin ? new THREE.Group() : parent;
  if (spin) {
    at.name = "wheel";
    at.userData.keep = true;
    at.userData.r = r;
    at.position.set(0, r, z);
    parent.add(at);
  }
  const y = spin ? 0 : r;
  const z0 = spin ? 0 : z;
  const a = mesh(new THREE.CylinderGeometry(r, r, 1.86, 16), wheel, at, 0, y, z0);
  a.rotation.z = Math.PI / 2;
  // Wheel faces show as discs outside the frames.
  for (const x of [-0.84, 0.84]) {
    const w = mesh(new THREE.CylinderGeometry(r, r, 0.14, 18), wheel, at, x, y, z0);
    w.rotation.z = Math.PI / 2;
    if (spin) mesh(new THREE.BoxGeometry(0.03, r * 0.55, r * 0.7), mat("#1a1c1f", 0.6, 0.4), at, x * 1.1, y + r * 0.45, z0);
  }
}

/** A bogie: side frames, springs and wheelsets. `axles` is 2 (coaches) or 3 (Co-Co locos). */
function bogie(parent: THREE.Object3D, z: number, axles: number, spacing: number, r: number, frame: THREE.Material, spring: THREE.Material, spin = axles === 3) {
  const wheel = WHEEL();
  const span = (axles - 1) * spacing;
  const steel = STEEL();
  // Six-axle (Co-Co) engine bogies have wheels that turn (and any asked to: the WAG-12B's); coaches keep theirs
  // merged (a hundred more parts otherwise).
  for (let i = 0; i < axles; i++) axle(parent, z - span / 2 + i * spacing, r, wheel, spin);
  for (const x of [-1.02, 1.02]) {
    // Side frame with a dropped middle, axle boxes over each wheel and a coil spring nest on each.
    mesh(new THREE.BoxGeometry(0.16, 0.3, span + 1.3), frame, parent, x, r + 0.22, z);
    mesh(new THREE.BoxGeometry(0.18, 0.18, span + 0.4), frame, parent, x, r - 0.02, z);
    for (let i = 0; i < axles; i++) {
      const az = z - span / 2 + i * spacing;
      mesh(new THREE.BoxGeometry(0.26, 0.3, 0.42), frame, parent, x * 1.03, r, az);
      for (const dz of [-0.16, 0.16]) mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.34, 10), spring, parent, x * 1.05, r + 0.42, az + dz);
    }
    // Dampers between the frame and the body.
    const d = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), steel, parent, x * 1.08, r + 0.55, z + span / 2 + 0.3);
    d.rotation.x = 0.5;
  }
  mesh(new THREE.BoxGeometry(2.0, 0.2, span + 0.6), frame, parent, 0, r + 0.6, z);
  if (axles === 3) {
    // Co-Co loco bogie: a traction motor beside each axle, sand boxes at the ends.
    for (let i = 0; i < axles; i++) mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.1, 14), mat("#2c2f34", 0.6, 0.5), parent, 0, r + 0.05, z - span / 2 + i * spacing + 0.62).rotation.z = Math.PI / 2;
    for (const e of [-1, 1]) for (const x of [-0.9, 0.9]) mesh(new THREE.BoxGeometry(0.28, 0.34, 0.3), frame, parent, x, r + 0.35, z + e * (span / 2 + 0.75));
  } else {
    // Coach bogie: brake discs on the axles, yaw dampers.
    for (let i = 0; i < axles; i++) for (const x of [-0.35, 0.35]) mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 16), steel, parent, x, r, z - span / 2 + i * spacing).rotation.z = Math.PI / 2;
  }
}

/** Rounded roof shoulders along a body: two quarter-round edges and the roof between them. */
function roofShoulders(parent: THREE.Object3D, w: number, top: number, r: number, z0: number, z1: number, roof: THREE.Material) {
  const len = z1 - z0;
  for (const x of [-w / 2 + r, w / 2 - r]) {
    // Quarter of a cylinder lying along z: theta runs from up-and-out on each side.
    const c = mesh(new THREE.CylinderGeometry(r, r, len, 12, 1, false, x < 0 ? Math.PI : Math.PI / 2, Math.PI / 2), roof, parent, x, top - r, (z0 + z1) / 2);
    c.rotation.x = Math.PI / 2;
  }
  mesh(new THREE.BoxGeometry(w - 2 * r, 0.04, len), roof, parent, 0, top - 0.02, (z0 + z1) / 2);
}

/** Side buffers and the centre coupler at one end (dir -1 front, +1 rear). */
function bufferBeam(parent: THREE.Object3D, z: number, dir: number, y: number, width: number, beam: THREE.Material) {
  mesh(new THREE.BoxGeometry(width, 0.42, 0.2), beam, parent, 0, y, z);
  const steel = STEEL();
  for (const x of [-0.95, 0.95]) {
    const b = mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.42, 12), steel, parent, x, y, z + dir * 0.3);
    b.rotation.x = Math.PI / 2;
    const head = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 16), steel, parent, x, y, z + dir * 0.52);
    head.rotation.x = Math.PI / 2;
  }
  mesh(new THREE.BoxGeometry(0.34, 0.3, 0.55), mat("#2b2e33", 0.5, 0.6), parent, 0, y - 0.05, z + dir * 0.35);
}

/**
 * Pantograph on the roof at height y: a single-arm unit (as on the WAP-7) on its insulated base frame. The lower
 * arm rises from its hinge to the knee, the upper arm runs from the knee to the collector head, held level under
 * the wire. Both arms keep their length, so the knee swings back as the head comes down: folded flat on the roof
 * at 0, pressing on the contact wire at 1. userData.pantoPose(t) sets the pose (scene3d.ts animates the train's
 * own pantographs); userData.pantoActive marks those raised with the PANTO switch.
 */
export function pantograph(parent: THREE.Object3D, z: number, y: number, active: boolean) {
  const steel = STEEL();
  const p = new THREE.Group();
  // Kept whole by mergeStatic: the arms move.
  p.userData.keep = true;
  mesh(new THREE.BoxGeometry(1.4, 0.1, 1.2), mat("#3b3f45", 0.6, 0.5), p, 0, 0.05, 0);
  for (const x of [-0.5, 0.5]) for (const zz of [-0.45, 0.45]) mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.22, 10), mat("#e9e3d0", 0.4), p, x, -0.06, zz);
  const L = 0.95;
  // The head rides straight above the hinge, so the arms fold flat along the base.
  const hinge = { y: 0.14, z: 0.4 };
  const headZ = hinge.z;
  const lower = mesh(new THREE.BoxGeometry(0.08, 0.08, L), steel, p, 0, 0, 0);
  const upper = mesh(new THREE.BoxGeometry(0.05, 0.05, L), steel, p, 0, 0, 0);
  // The thin guide rod alongside the upper arm, and the spring box at the hinge.
  const guide = mesh(new THREE.BoxGeometry(0.025, 0.025, L), steel, p, 0.12, 0, 0);
  mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), mat("#2b2e33", 0.5, 0.6), p, 0, 0.14, hinge.z + 0.12);
  const head = new THREE.Group();
  mesh(new THREE.BoxGeometry(1.5, 0.05, 0.12), mat("#3a3a3a", 0.4, 0.7), head, 0, 0.04, 0);
  for (const x of [-0.85, 0.85]) {
    const horn = mesh(new THREE.BoxGeometry(0.28, 0.04, 0.1), mat("#3a3a3a", 0.4, 0.7), head, x, -0.01, 0);
    horn.rotation.z = x > 0 ? -0.45 : 0.45;
  }
  mesh(new THREE.BoxGeometry(0.08, 0.06, 0.08), steel, head, 0, -0.01, 0);
  p.add(head);
  // Head height over the base: just under the wire when up, a little over the hinge when folded.
  const top = WIRE_Y - y - 0.08;
  const low = hinge.y + 0.12;
  const seg = (m: THREE.Object3D, ay: number, az: number, by: number, bz: number) => {
    m.position.set(m.position.x, (ay + by) / 2, (az + bz) / 2);
    m.rotation.x = Math.atan2(-(by - ay), bz - az);
  };
  const pose = (t: number) => {
    const e = t * t * (3 - 2 * t);
    const hy = low + (top - low) * e;
    const dy = hy - hinge.y;
    const dz = headZ - hinge.z;
    const d = Math.hypot(dy, dz);
    const a = Math.sqrt(Math.max(0, L * L - (d / 2) ** 2));
    // The knee: level between hinge and head, swung back along the base (arms of fixed length).
    const ky = (hinge.y + hy) / 2 + (dz / d) * a;
    const kz = (hinge.z + headZ) / 2 - (dy / d) * a;
    seg(lower, hinge.y, hinge.z, ky, kz);
    seg(upper, ky, kz, hy, headZ);
    seg(guide, ky + 0.05, kz, hy - 0.02, headZ);
    head.position.set(0, hy, headZ);
  };
  pose(active ? 1 : 0);
  p.userData.pantoPose = pose;
  p.userData.pantoActive = active;
  p.position.set(0, y, z);
  parent.add(p);
  return p;
}

/** A flat plate with a canvas picture on it, facing +x (side 1) or -x (side -1). */
/** One material per plate picture, so a coach's four code plates (and a train's destination boards) merge into one draw. */
const PLATE_MATS = new WeakMap<THREE.Texture, THREE.MeshStandardMaterial>();
function plateMat(tex: THREE.Texture) {
  let m = PLATE_MATS.get(tex);
  if (!m) PLATE_MATS.set(tex, (m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })));
  return m;
}

function sidePlate(parent: THREE.Object3D, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, side: number) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), plateMat(tex));
  m.position.set(x, y, z);
  m.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
  m.castShadow = false;
  parent.add(m);
  return m;
}

// ---- WAP-7 style electric ----------------------------------------------------------------------

const WAP7 = { w: 3.15, len: 20.6, y0: 1.32, roof: 4.08, nose: 0.55, screenTop: 3.78, cabLen: 2.6 };

/** Numbers and colours of the electric: the WAP-7 (passenger) and the WAG-9 (freight) share one body. */
const ELECTRIC = {
  wap7: { cls: "WAP-7", no: "30281", len: 20.6, nose: "raked", axles: 3 },
  wag9: { cls: "WAG-9", no: "31447", len: 20.6, nose: "raked", axles: 3 },
  // WAP-5: short Bo-Bo body behind a long sloping nose.
  wap5: { cls: "WAP-5", no: "30012", len: 18.16, nose: "aero", axles: 2 },
  // WAP-4 and WAG-7: the older flat-fronted cab, Co-Co.
  wap4: { cls: "WAP-4", no: "22610", len: 18.8, nose: "flat", axles: 3 },
  wag7: { cls: "WAG-7", no: "27341", len: 20.4, nose: "flat", axles: 3 },
  // WAG-12B: one of the two Bo-Bo sections.
  wag12: { cls: "WAG-12B", no: "60041", len: 17.5, nose: "raked", axles: 2 },
} as const;
type Electric = keyof typeof ELECTRIC;

function wap7Colors(livery: string) {
  // The new livery: white, a red band low along the side turning orange towards the cab, a grey skirt.
  if (livery === "white") return { main: "#f2f2ee", band: "#f2f2ee", stripe: "#d32f2f", lower: "#6f757c" };
  if (livery === "prima") return { main: "#30394a", band: "#e9e5dc", stripe: "#f2c200", lower: "#232a36" };
  if (livery === "blue-wag") return { main: "#2b4f86", band: "#efe3c2", stripe: "#efe3c2", lower: "#223f6c" };
  return livery === "blue" ? { main: "#1d4f9b", band: "#f4f4f2", stripe: "#c1272d", lower: "#1d4f9b" } : { main: "#b51f2a", band: "#f1e6c8", stripe: "#f1e6c8", lower: "#8f1820" };
}

/** Body side of the electric: cab door and window at the front end, louvred filter panels, livery bands. */
function wap7SideTex(livery: string, frontLeft: boolean, kind: Electric) {
  return cachedTexture(`wap7-side|${livery}|${frontLeft}|${kind}`, 1024, 150, (c) => {
    const col = wap7Colors(livery);
    const X = (x: number, w: number) => (frontLeft ? x : 1024 - x - w);
    c.fillStyle = col.main;
    c.fillRect(0, 0, 1024, 150);
    // Light band at window height, a thin stripe under it, darker skirt.
    c.fillStyle = col.band;
    c.fillRect(0, 30, 1024, 34);
    c.fillStyle = col.stripe;
    c.fillRect(0, 70, 1024, 5);
    if (livery === "white") {
      // A broad red band, running into orange towards the cab end.
      const g = c.createLinearGradient(frontLeft ? 0 : 1024, 0, frontLeft ? 1024 : 0, 0);
      g.addColorStop(0, "#f06a1c");
      g.addColorStop(0.22, "#e2471f");
      g.addColorStop(0.4, "#d32f2f");
      g.addColorStop(1, "#d32f2f");
      c.fillStyle = g;
      c.fillRect(0, 70, 1024, 18);
    }
    c.fillStyle = col.lower;
    c.fillRect(0, 128, 1024, 22);
    // Cab door and side window behind the nose.
    c.fillStyle = "rgba(0,0,0,0.35)";
    c.fillRect(X(34, 44), 28, 44, 98);
    c.fillStyle = "#1a2430";
    c.fillRect(X(38, 36), 34, 36, 26);
    c.fillRect(X(90, 40), 34, 40, 26);
    c.fillStyle = "#c8ccd2";
    c.fillRect(X(84, 3), 30, 3, 96);
    // Machine room: rows of louvred filter panels and small windows.
    for (let i = 0; i < 9; i++) {
      const x = X(160 + i * 92, 74);
      c.fillStyle = "rgba(20,20,24,0.55)";
      c.fillRect(x, 32, 74, 30);
      c.strokeStyle = "rgba(255,255,255,0.25)";
      c.lineWidth = 1.5;
      for (let y = 36; y < 60; y += 4) {
        c.beginPath();
        c.moveTo(x + 3, y);
        c.lineTo(x + 71, y);
        c.stroke();
      }
      c.strokeStyle = "rgba(0,0,0,0.25)";
      c.strokeRect(x - 6, 26, 86, 100);
    }
    // Number and class.
    c.font = "900 18px system-ui, sans-serif";
    c.fillStyle = livery === "white" ? "#1b1b1b" : col.band;
    c.textBaseline = "middle";
    c.textAlign = "center";
    c.fillText(`${ELECTRIC[kind].cls}  ${ELECTRIC[kind].no}`, X(560, 0), 100);
    c.font = "800 12px system-ui, sans-serif";
    c.fillText("25 kV AC", X(830, 0), 100);
  });
}

/** The windscreen panel: two big windows with a centre pillar, the body colour round them. */
function wap7ScreenTex(livery: string) {
  return cachedTexture(`wap7-screen|${livery}`, 256, 128, (c) => {
    const col = wap7Colors(livery);
    c.fillStyle = col.band;
    c.fillRect(0, 0, 256, 128);
    for (const x of [14, 134]) {
      c.fillStyle = "#111";
      c.beginPath();
      c.roundRect(x - 4, 12, 116, 100, 10);
      c.fill();
      // Tinted glass you can see the cab through, a little darker at the bottom.
      c.clearRect(x, 16, 108, 92);
      const g = c.createLinearGradient(x, 16, x + 100, 108);
      g.addColorStop(0, "rgba(88,113,138,0.45)");
      g.addColorStop(0.5, "rgba(22,32,43,0.3)");
      g.addColorStop(1, "rgba(42,58,74,0.45)");
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(x, 16, 108, 92, 8);
      c.fill();
    }
  });
}

/** Lower nose: marker lamps, the loco number, the livery stripe. */
function wap7NoseTex(livery: string, kind: Electric = "wap7") {
  return cachedTexture(`wap7-nose|${livery}|${kind}`, 256, 128, (c) => {
    const col = wap7Colors(livery);
    c.fillStyle = col.main;
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = col.stripe;
    c.fillRect(0, 14, 256, 8);
    c.fillStyle = col.band;
    c.fillRect(70, 40, 116, 30);
    centreText(c, ELECTRIC[kind].no, 128, 56, 22, "#111", 110);
    for (const x of [28, 228]) {
      c.fillStyle = "#222";
      c.beginPath();
      c.arc(x, 90, 14, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff6d8";
      c.beginPath();
      c.arc(x, 90, 8, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#ff3b30";
      c.beginPath();
      c.arc(x + (x < 128 ? 26 : -26), 90, 6, 0, Math.PI * 2);
      c.fill();
    }
  });
}

/** WAP-7 style electric: single cab, raked windscreen, twin roof headlights, two pantographs, Co-Co bogies. */
export function buildWap7(livery0: string, panto: boolean, kind: Electric = "wap7", crew = true) {
  const E = ELECTRIC[kind];
  // Each class: its length, and the WAP-5's long nose pushes the cab back.
  const S = { ...WAP7, len: E.len, nose: E.nose === "aero" ? 1.6 : WAP7.nose };
  /** How far the windscreen leans back: the old flat cab hardly at all, the WAP-5 a lot. */
  const lean = E.nose === "flat" ? 0.14 : E.nose === "aero" ? 0.8 : 0.5;
  const g = new THREE.Group();
  // The freight blue is a deeper blue with cream bands.
  const livery = (kind === "wag9" || kind === "wag7") && livery0 === "blue" ? "blue-wag" : livery0;
  const col = wap7Colors(livery);
  const body = mat(col.main, 0.45, 0.25);
  const roof = mat("#5f646b", 0.6, 0.4);
  const frame = DARK();
  const sideL = new THREE.MeshStandardMaterial({ map: wap7SideTex(livery, true, kind), roughness: 0.45, metalness: 0.2 });
  const sideR = new THREE.MeshStandardMaterial({ map: wap7SideTex(livery, false, kind), roughness: 0.45, metalness: 0.2 });
  const rear = new THREE.MeshStandardMaterial({ map: wap7NoseTex(livery, kind), roughness: 0.5 });
  const zA = S.nose;
  const zB = S.len - 0.5;
  const bodyLen = zB - zA;
  // Main body: faces +x, -x, +y, -y, +z (rear end), -z (front, behind the nose).
  // Body up to the shoulders, then the rounded roof edges.
  const R = 0.34;
  // The front face is never seen (the nose, windscreen, cheeks and cap cover it): left open, so the cab room
  // inside shows through the windscreen.
  mesh(new THREE.BoxGeometry(S.w, S.roof - R - S.y0, bodyLen), [sideR, sideL, roof, frame, rear, NO_FACE], g, 0, (S.roof - R + S.y0) / 2, (zA + zB) / 2);
  roofShoulders(g, S.w, S.roof, R, zA, zB, roof);
  mesh(new THREE.BoxGeometry(S.w - 2 * R, R, bodyLen), roof, g, 0, S.roof - R / 2, (zA + zB) / 2);
  // Nose: lower front, then the windscreen leaning back up to the roof. Kept apart (not merged) so the cab view
  // can hide it: from the driver's seat the cab interior frames the windscreen instead.
  const nose = new THREE.Group();
  nose.userData.keep = true;
  nose.name = "nose";
  g.add(nose);
  const noseTop = 2.62;
  mesh(new THREE.BoxGeometry(S.w, noseTop - S.y0, 0.5), [body, body, body, frame, body, new THREE.MeshStandardMaterial({ map: wap7NoseTex(livery, kind), roughness: 0.5 })], nose, 0, (noseTop + S.y0) / 2, zA - 0.25);
  const screenH = Math.hypot(S.screenTop - noseTop, lean);
  const screen = mesh(new THREE.PlaneGeometry(S.w, screenH), new THREE.MeshStandardMaterial({ map: wap7ScreenTex(livery), roughness: 0.2, metalness: 0.3, transparent: true }), nose, 0, (S.screenTop + noseTop) / 2, zA - 0.25);
  // The cab behind the windscreen, inside the body.
  cabRoom(nose, { front: zA + 0.03, dir: -1, width: S.w - 0.2, floor: noseTop - 0.8, top: S.roof - R - 0.04, depth: 2.2, deskTop: noseTop - 0.04, crewFloor: noseTop - 0.9, manned: crew });
  // Facing forward (-z) and leaning back towards the cab.
  screen.rotation.set(-Math.atan2(lean, S.screenTop - noseTop), Math.PI, 0, "YXZ");
  // WAP-5: the long sloping nose from the buffer beam up to the windscreen.
  if (E.nose === "aero") {
    const profile = new THREE.Shape([new THREE.Vector2(0.15, S.y0), new THREE.Vector2(zA - 0.5, S.y0), new THREE.Vector2(zA - 0.5, noseTop + 0.25)]);
    const wedge = new THREE.ExtrudeGeometry(profile, { depth: S.w, bevelEnabled: false });
    wedge.rotateY(-Math.PI / 2);
    wedge.translate(S.w / 2, 0, 0);
    const w = new THREE.Mesh(wedge, body);
    w.castShadow = true;
    nose.add(w);
  }
  // Cheeks either side of the windscreen, and the roof cap over it.
  for (const x of [-S.w / 2 + 0.04, S.w / 2 - 0.04]) {
    mesh(new THREE.BoxGeometry(0.08, S.screenTop - noseTop, 0.5), body, nose, x, (S.screenTop + noseTop) / 2, zA - 0.25);
  }
  // Cab roof over the windscreen, rounded at the corners like the body behind it.
  mesh(new THREE.BoxGeometry(S.w, S.roof - R - S.screenTop, 0.5), body, nose, 0, (S.roof - R + S.screenTop) / 2, zA - 0.25);
  roofShoulders(nose, S.w, S.roof, R, zA - 0.5, zA, body);
  mesh(new THREE.BoxGeometry(S.w - 2 * R, R, 0.5), body, nose, 0, S.roof - R / 2, zA - 0.25);
  // Sun visor over the windscreen, wipers, and the twin horns on the cab roof.
  const visor = mesh(new THREE.BoxGeometry(S.w - 0.3, 0.06, 0.34), mat("#1c1f24", 0.6, 0.3), nose, 0, S.screenTop + 0.03, zA - 0.62);
  visor.rotation.x = -0.12;
  for (const x of [-0.75, 0.75]) {
    const wp = mesh(new THREE.BoxGeometry(0.035, 0.8, 0.03), mat("#111", 0.5, 0.4), nose, x, (S.screenTop + noseTop) / 2 - 0.15, zA - 0.48);
    wp.rotation.set(-Math.atan2(0.5, S.screenTop - noseTop), 0, x < 0 ? 0.5 : -0.5);
  }
  for (const x of [-0.9, 0.9]) {
    const horn = mesh(new THREE.CylinderGeometry(0.07, 0.03, 0.42, 10), STEEL(), g, x, S.roof + 0.1, zA + 0.5);
    horn.rotation.x = -Math.PI / 2;
  }
  // Marker lamps standing proud of the lower nose (white and red), handrails and footsteps on the front.
  for (const x of [-1.15, 1.15]) {
    for (const [dx, c] of [
      [0, 0xfff4cf],
      [x < 0 ? 0.3 : -0.3, 0xff3b30],
    ] as [number, number][]) {
      const m = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 14), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }), nose, x + dx, 1.62, zA - 0.53);
      m.rotation.x = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14), mat("#1a1a1a", 0.6), nose, x + dx, 1.62, zA - 0.5).rotation.x = Math.PI / 2;
    }
  }
  mesh(new THREE.BoxGeometry(S.w - 0.5, 0.04, 0.04), mat("#d9dcdf", 0.3, 0.8), nose, 0, 2.45, zA - 0.56);
  for (const x of [-0.6, 0.6]) mesh(new THREE.BoxGeometry(0.5, 0.05, 0.22), mat("#2b2e33", 0.6, 0.5), g, x, 0.86, zA - 0.62);
  // Twin headlights on the cab roof, marker lamps below the screen.
  const lamp = LAMP();
  const hood = mesh(new THREE.BoxGeometry(1.1, 0.34, 0.5), body, g, 0, S.roof + 0.12, zA + 0.1);
  hood.castShadow = false;
  for (const x of [-0.26, 0.26]) {
    const l = mesh(new THREE.CircleGeometry(0.13, 16), lamp, g, x, S.roof + 0.12, zA - 0.16);
    l.rotation.y = Math.PI;
    l.userData.lamp = true;
  }
  // Roof: curved edges, equipment, two pantographs (the rear one up), the roof bus bar.
  // A shallow curve over the roof: a cylinder along the body, squashed flat, its lower half inside the body.
  // Both pantographs rise to the wire together and fold down together.
  pantograph(g, zA + 3.2, S.roof + 0.15, panto);
  pantograph(g, zB - 3.0, S.roof + 0.15, panto);
  mesh(new THREE.CylinderGeometry(0.05, 0.05, bodyLen - 7, 8), mat("#c9ccd1", 0.3, 0.8), g, 0.3, S.roof + 0.45, (zA + zB) / 2).rotation.x = Math.PI / 2;
  const k = S.len / 20.6;
  for (const z of [7, 10.5, 13]) mesh(new THREE.BoxGeometry(1.6, 0.3, 1.8), mat("#8b9097", 0.5, 0.5), g, 0, S.roof + 0.15, z * k);
  for (const z of [8.6, 11.8]) for (const x of [-0.5, 0.5]) mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 8), mat("#e9e3d0", 0.4), g, x, S.roof + 0.4, z * k);
  // Underframe, bogies, tanks, buffers and the cattle guard.
  mesh(new THREE.BoxGeometry(S.w - 0.1, 0.3, bodyLen + 0.4), frame, g, 0, S.y0 - 0.12, (zA + zB) / 2);
  const spring = mat("#d9b53a", 0.5, 0.3);
  // Co-Co (three axles a bogie) or Bo-Bo (two).
  const spacing = E.axles === 2 ? 2.6 : 1.85;
  bogie(g, S.len * 0.21, E.axles, spacing, 0.54, frame, spring);
  bogie(g, S.len * 0.79, E.axles, spacing, 0.54, frame, spring);
  mesh(new THREE.BoxGeometry(2.2, 0.6, 4.6 * k), frame, g, 0, 0.85, S.len / 2);
  bufferBeam(g, 0.12, -1, 1.06, S.w - 0.2, mat(col.main, 0.5));
  bufferBeam(g, S.len - 0.12, 1, 1.06, S.w - 0.2, mat(col.main, 0.5));
  // Pilot (cattle guard): two plates meeting in a shallow V under the buffer beam.
  for (const s of [-1, 1]) {
    const p = mesh(new THREE.BoxGeometry(1.45, 0.55, 0.08), mat("#2b2e33", 0.6, 0.5), g, s * 0.68, 0.45, -0.12);
    p.rotation.set(0.45, s * 0.28, 0);
  }
  // Handrails by the cab doors.
  for (const x of [-S.w / 2 - 0.04, S.w / 2 + 0.04]) mesh(new THREE.BoxGeometry(0.04, 1.4, 0.04), mat("#d9dcdf", 0.3, 0.8), g, x, 2.1, zA + 0.9);
  return g;
}

// ---- WDM-3A style diesel -------------------------------------------------------------------------

function wdmColors(livery: string) {
  return livery === "blue" ? { main: "#23458f", band: "#efe3c2", line: "#efe3c2" } : { main: "#a5242d", band: "#efe3c2", line: "#f2c200" };
}

/** Hood side: access doors, radiator grilles at the far end, the livery band. */
function hoodSideTex(livery: string, kind: "long" | "short") {
  return cachedTexture(`wdm-hood|${livery}|${kind}`, 512, 128, (c) => {
    const col = wdmColors(livery);
    c.fillStyle = col.main;
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = col.band;
    c.fillRect(0, 40, 512, 26);
    c.fillStyle = col.line;
    c.fillRect(0, 72, 512, 4);
    const doors = kind === "long" ? 8 : 2;
    for (let i = 0; i < doors; i++) {
      const x = 12 + (i * 496) / doors;
      c.strokeStyle = "rgba(0,0,0,0.35)";
      c.lineWidth = 2;
      c.strokeRect(x, 10, 496 / doors - 10, 108);
      c.fillStyle = "rgba(0,0,0,0.3)";
      c.fillRect(x + 496 / doors - 26, 60, 6, 10);
    }
    if (kind === "long") {
      // Radiator grilles at the far end.
      c.fillStyle = "#1c1c1f";
      c.fillRect(380, 14, 120, 60);
      c.strokeStyle = "rgba(255,255,255,0.22)";
      for (let x = 384; x < 498; x += 6) {
        c.beginPath();
        c.moveTo(x, 16);
        c.lineTo(x, 72);
        c.stroke();
      }
      c.font = "900 16px system-ui, sans-serif";
      c.fillStyle = col.band;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("WDM-3A  14096", 190, 96);
    }
  });
}

function wdmFrontTex(livery: string) {
  return cachedTexture(`wdm-front|${livery}`, 256, 192, (c) => {
    const col = wdmColors(livery);
    c.fillStyle = col.main;
    c.fillRect(0, 0, 256, 192);
    c.fillStyle = col.band;
    c.fillRect(0, 70, 256, 34);
    for (const x of [96, 160]) {
      c.fillStyle = "#222";
      c.beginPath();
      c.arc(x, 26, 18, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff6d8";
      c.beginPath();
      c.arc(x, 26, 11, 0, Math.PI * 2);
      c.fill();
    }
    centreText(c, "14096", 128, 87, 22, "#111", 120);
    for (const x of [30, 226]) {
      c.fillStyle = "#ff3b30";
      c.beginPath();
      c.arc(x, 150, 9, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#fff6d8";
      c.beginPath();
      c.arc(x + (x < 128 ? 26 : -26), 150, 9, 0, Math.PI * 2);
      c.fill();
    }
  });
}

function cabTex(livery: string, side: boolean) {
  return cachedTexture(`wdm-cab|${livery}|${side}`, 256, 192, (c) => {
    const col = wdmColors(livery);
    c.fillStyle = col.main;
    c.fillRect(0, 0, 256, 192);
    c.fillStyle = col.band;
    c.fillRect(0, 34, 256, 70);
    const wins = side ? [[30, 44, 80, 50], [150, 44, 76, 50]] : [[18, 40, 100, 58], [138, 40, 100, 58]];
    for (const [x, y, w, h] of wins) {
      c.fillStyle = "#111";
      c.fillRect(x - 3, y - 3, w + 6, h + 6);
      // Tinted glass: the cab shows through.
      c.clearRect(x, y, w, h);
      const gr = c.createLinearGradient(x, y, x + w, y + h);
      gr.addColorStop(0, "rgba(90,113,137,0.45)");
      gr.addColorStop(1, "rgba(24,34,45,0.35)");
      c.fillStyle = gr;
      c.fillRect(x, y, w, h);
    }
    if (side) {
      c.strokeStyle = "rgba(0,0,0,0.4)";
      c.lineWidth = 3;
      c.strokeRect(120, 30, 26, 150);
    }
  });
}

/** WDM-3A style diesel: short hood ahead of the cab, long hood behind with the exhaust and radiator fan, walkways and handrails. */
export function buildWdm3a(livery: string) {
  const g = new THREE.Group();
  const col = wdmColors(livery);
  const body = mat(col.main, 0.5, 0.2);
  const frame = DARK();
  const deckY = 1.42;
  const len = LOCOS.wdm3a.len;
  // Walkway deck with a yellow edge, the full length.
  mesh(new THREE.BoxGeometry(2.9, 0.22, len - 1.2), frame, g, 0, deckY - 0.11, len / 2);
  for (const x of [-1.44, 1.44]) mesh(new THREE.BoxGeometry(0.04, 0.12, len - 1.2), mat("#f2c200", 0.5), g, x, deckY - 0.1, len / 2);
  const shortSide = new THREE.MeshStandardMaterial({ map: hoodSideTex(livery, "short"), roughness: 0.5 });
  const longSide = new THREE.MeshStandardMaterial({ map: hoodSideTex(livery, "long"), roughness: 0.5 });
  const front = new THREE.MeshStandardMaterial({ map: wdmFrontTex(livery), roughness: 0.5 });
  const top = mat(col.main, 0.6, 0.2);
  // Short hood (front), cab, long hood.
  const sh = { z0: 0.9, z1: 3.5, h: 3.0 };
  mesh(new THREE.BoxGeometry(2.1, sh.h - deckY, sh.z1 - sh.z0), [shortSide, shortSide, top, frame, body, front], g, 0, (sh.h + deckY) / 2, (sh.z0 + sh.z1) / 2);
  const cab = { z0: 3.5, z1: 6.2, h: 4.12 };
  const cabFront = new THREE.MeshStandardMaterial({ map: cabTex(livery, false), roughness: 0.4, transparent: true });
  const cabSide = new THREE.MeshStandardMaterial({ map: cabTex(livery, true), roughness: 0.45, transparent: true });
  // The cab inside: the crew sit high, looking out over the short hood.
  const room = cabRoom(g, { front: cab.z0 + 0.03, dir: -1, width: 2.7, floor: deckY + 0.02, top: cab.h - 0.08, depth: cab.z1 - cab.z0 - 0.08, deskTop: 2.68, crewFloor: deckY + 0.48, manned: true });
  // Hidden from the driver's seat (the cab view has its own interior), so named like the electrics' nose.
  room.name = "nose";
  room.userData.keep = true;
  mesh(new THREE.BoxGeometry(2.86, cab.h - deckY, cab.z1 - cab.z0), [cabSide, cabSide, mat("#4b4f55", 0.6), frame, body, cabFront], g, 0, (cab.h + deckY) / 2, (cab.z0 + cab.z1) / 2);
  mesh(new THREE.BoxGeometry(3.0, 0.1, cab.z1 - cab.z0 + 0.3), mat("#4b4f55", 0.6), g, 0, cab.h + 0.04, (cab.z0 + cab.z1) / 2);
  const lh = { z0: 6.2, z1: len - 0.9, h: 3.55 };
  mesh(new THREE.BoxGeometry(2.1, lh.h - deckY, lh.z1 - lh.z0), [longSide, longSide, top, frame, front, body], g, 0, (lh.h + deckY) / 2, (lh.z0 + lh.z1) / 2);
  // Exhaust stack, the big radiator fan, the dynamic brake hatch.
  mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.35, 12), mat("#1a1a1a", 0.8), g, 0, lh.h + 0.17, 8.3);
  const fan = mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.12, 20), mat("#2a2a2c", 0.7, 0.3), g, 0, lh.h + 0.06, len - 2.4);
  fan.castShadow = false;
  mesh(new THREE.BoxGeometry(1.7, 0.12, 2.4), mat("#3a3c40", 0.7), g, 0, lh.h + 0.06, 11.6);
  // Headlights on the short hood, marker lamps; the rear lamps on the long hood end.
  const lamp = LAMP();
  for (const x of [-0.26, 0.26]) {
    const l = mesh(new THREE.CircleGeometry(0.12, 14), lamp, g, x, sh.h - 0.2, sh.z0 - 0.01);
    l.rotation.y = Math.PI;
    l.userData.lamp = true;
  }
  // Handrails along both walkways, on stanchions.
  const rail = mat("#e9e9e4", 0.4, 0.6);
  for (const x of [-1.38, 1.38]) {
    mesh(new THREE.CylinderGeometry(0.03, 0.03, len - 2, 6), rail, g, x, deckY + 0.95, len / 2).rotation.x = Math.PI / 2;
    for (let z = 1.4; z < len - 0.8; z += 1.6) mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6), rail, g, x, deckY + 0.47, z);
  }
  // Fuel tank, Co-Co bogies, buffers, the cattle guard.
  mesh(new THREE.BoxGeometry(2.3, 0.62, 5.4), mat("#2e3136", 0.7, 0.3), g, 0, 0.92, 8.6);
  const spring = mat("#55595f", 0.6, 0.5);
  bogie(g, 3.1, 3, 1.9, 0.54, frame, spring);
  bogie(g, len - 3.1, 3, 1.9, 0.54, frame, spring);
  bufferBeam(g, 0.35, -1, 1.06, 2.8, mat(col.main, 0.5));
  bufferBeam(g, len - 0.35, 1, 1.06, 2.8, mat(col.main, 0.5));
  const guard = mesh(new THREE.BoxGeometry(2.5, 0.5, 0.1), mat("#2b2e33", 0.6, 0.5), g, 0, 0.42, 0.15);
  guard.rotation.x = 0.5;
  return g;
}

// ---- WAG-12B (twin section) and the EMD diesels (WDP-4D, WDG-4) ------------------------------------

/**
 * The WAG-12B's section (an Alstom Prima twin-section freight loco), right half from the middle of the underside to
 * the middle of the roof: the dark frame, the low line, the body colour, the cream band, the upper side with its
 * cooling grilles, the chamfered roof edge and the roof.
 */
type W12Class = "frame" | "line" | "main" | "band" | "upper" | "roof";
const W12_SECTION: [number, number, W12Class][] = [
  [0, 1.15, "frame"],
  [1.5, 1.15, "frame"],
  [1.55, 1.2, "frame"],
  [1.55, 1.5, "line"],
  [1.55, 1.62, "main"],
  [1.55, 2.35, "band"],
  [1.55, 2.6, "upper"],
  [1.55, 3.55, "roof"],
  [1.47, 3.8, "roof"],
  [1.25, 3.98, "roof"],
  [0.7, 4.04, "roof"],
  [0, 4.06, "roof"],
];
const W12_HALF = W12_SECTION.length;
const W12_W = 1.55;
const W12_Y0 = 1.15;
const W12_Y1 = 4.06;
/** One section's length, and how far back the raked cab front reaches its full section. */
const W12_LEN = 17.5;
const W12_NOSE = 1.25;
/** The front along its depth (u: 0 at the buffer beam face, 1 at the full section): top, half width. */
const W12_U = [0, 0.28, 0.75, 1];
const W12_TOP = [2.35, 2.62, 3.62, W12_Y1];
const W12_SIDE = [1.42, 1.48, 1.53, W12_W];
const W12_SCREEN: [number, number] = [0.3, 0.82];

function w12Colors(livery: string) {
  return livery === "red"
    ? { main: "#b51f2a", band: "#f1e6c8", line: "#f1e6c8", frame: "#8f1820", roof: "#8b9097", front: "#f1e6c8" }
    : { main: "#30394a", band: "#e9e5dc", line: "#f2c200", frame: "#232a36", roof: "#8b9097", front: "#f2c200" };
}

/** A section ring at depth u of the cab front (1: the full section): its top and width eased in. */
function w12Ring(u: number): [number, number][] {
  const top = vbCurve(W12_U, W12_TOP, u);
  const half = vbCurve(W12_U, W12_SIDE, u);
  const right = W12_SECTION.map(([x, y]) => [(x * half) / W12_W, W12_Y0 + ((y - W12_Y0) / (W12_Y1 - W12_Y0)) * (top - W12_Y0)] as [number, number]);
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}
function w12Class(j: number): W12Class {
  return W12_SECTION[j < W12_HALF - 1 ? j : 2 * W12_HALF - 3 - j][2];
}

/** The cooling grilles: vertical louvres in a dark frame. */
function w12GrilleTex() {
  return cachedTexture("w12-grille", 256, 128, (c) => {
    c.fillStyle = "#2a2f36";
    c.fillRect(0, 0, 256, 128);
    for (let x = 6; x < 250; x += 9) {
      const gr = c.createLinearGradient(x, 0, x + 7, 0);
      gr.addColorStop(0, "#5d646d");
      gr.addColorStop(0.5, "#9aa1a9");
      gr.addColorStop(1, "#3b4148");
      c.fillStyle = gr;
      c.fillRect(x, 6, 6, 116);
    }
    c.strokeStyle = "#15181c";
    c.lineWidth = 6;
    c.strokeRect(0, 0, 256, 128);
  });
}

const w12Geos = new Map<string, ReturnType<typeof vbSweep> & { caps: THREE.BufferGeometry[] }>();

/** One section's body: the raked cab front lofted into the section, the cab side window cut in. Built once a livery. */
function w12Body(livery: string) {
  const hit = w12Geos.get(livery);
  if (hit) return hit;
  const col = w12Colors(livery);
  const us = [0, 0.1, 0.2, 0.3, 0.42, 0.54, 0.66, 0.78, 0.88, 1];
  const stations = [W12_NOSE, 1.55, 2.45, W12_LEN - 0.08];
  const rings = [...us.map((u) => ({ z: u * W12_NOSE, pts: w12Ring(u) })), ...stations.slice(1).map((z) => ({ z, pts: w12Ring(1) }))];
  const made = vbSweep(
    rings,
    (i, j, cx, _cy, cz) => {
      const k = w12Class(j);
      const u = i < us.length - 1 ? (us[i] + us[i + 1]) / 2 : 1;
      const half = vbCurve(W12_U, W12_SIDE, u);
      // The windscreen over the raked front, in its black frame.
      if (u >= W12_SCREEN[0] && u <= W12_SCREEN[1] && k === "roof") return Math.abs(cx) < 0.8 * half ? "screen" : "#111418";
      // The cab side window.
      if (k === "upper" && cz > 1.55 && cz < 2.45) return "hole";
      return k === "frame" ? col.frame : k === "line" ? col.line : k === "band" ? col.band : k === "roof" ? col.roof : col.main;
    },
    W12_HALF,
  );
  const out = { ...made, caps: [vbCap(rings[0].pts, 0, -0.06, col.front, W12_HALF), vbCap(w12Ring(1), W12_LEN - 0.08, W12_LEN - 0.04, col.frame, W12_HALF)] };
  w12Geos.set(livery, out);
  return out;
}

/** One section of the WAG-12B, its cab at z = 0. */
function w12Section(livery: string, panto: boolean, manned: boolean) {
  const g = new THREE.Group();
  const col = w12Colors(livery);
  const b = w12Body(livery);
  const cab = new THREE.Group();
  cab.name = "nose";
  cab.userData.keep = true;
  g.add(cab);
  for (const geo of [b.body, ...b.caps]) {
    const o = new THREE.Mesh(geo, VB_PAINT);
    o.castShadow = true;
    o.receiveShadow = true;
    g.add(o);
  }
  const screen = new THREE.Mesh(b.screen, VB_SCREEN_GLASS);
  cab.add(screen);
  // The cab: walls, the desk and the crew behind the windscreen; the cab door and its window on each side.
  cabRoom(cab, { front: 0.95, dir: -1, width: 2.5, floor: 2.0, top: 3.55, depth: 1.6, deskTop: 2.72, crewFloor: 2.0, manned });
  const glass = EMD_GLASS;
  const doorMat = mat(col.main, 0.45, 0.25);
  for (const s of [-1, 1]) {
    const gl = mesh(new THREE.PlaneGeometry(0.9, 0.95), glass, cab, s * (W12_W - 0.03), 3.07, 2.0);
    gl.rotation.y = s * (Math.PI / 2);
    gl.castShadow = false;
    // The cab door behind the window, its outline and handrails.
    mesh(new THREE.BoxGeometry(0.03, 1.95, 0.85), doorMat, g, s * (W12_W + 0.01), 2.1, 3.0);
    mesh(new THREE.BoxGeometry(0.035, 0.45, 0.55), glass, g, s * (W12_W + 0.02), 2.75, 3.0);
    for (const dz of [-0.48, 0.48]) mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.4, 6), mat("#d9dcdf", 0.35, 0.7), g, s * (W12_W + 0.07), 2.05, 3.0 + dz);
    // Three cooling grilles along the upper side.
    for (const z of [5.6, 9.0, 12.4]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.82), new THREE.MeshStandardMaterial({ map: w12GrilleTex(), roughness: 0.6, metalness: 0.4 }));
      p.position.set(s * (W12_W + 0.012), 3.06, z);
      p.rotation.y = s * (Math.PI / 2);
      g.add(p);
    }
  }
  // Class and number on the cream band.
  for (const s of [-1, 1]) {
    const plate = cachedTexture(`w12-plate|${livery}`, 256, 48, (c) => {
      c.fillStyle = col.band;
      c.fillRect(0, 0, 256, 48);
      centreText(c, `${ELECTRIC.wag12.cls}  ${ELECTRIC.wag12.no}`, 128, 26, 24, "#1b1d21", 240);
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.32), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }));
    p.position.set(s * (W12_W + 0.013), 2.475, 8.6);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
  }
  // The front: headlights in a pair high on the cab and a pair low on the nose, marker lamps, the buffer beam.
  const lampHousing = mat("#15181c", 0.5, 0.3);
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.42, 0.18, 0.08), lampHousing, cab, s * 0.95, 1.92, -0.05);
    for (const dx of [-0.1, 0.1]) {
      const l = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 14), LAMP(), cab, s * 0.95 + dx, 1.92, -0.1);
      l.rotation.x = Math.PI / 2;
      l.userData.lamp = true;
    }
    mesh(new THREE.BoxGeometry(0.12, 0.08, 0.04), mat("#d11a1a", 0.4), cab, s * 1.25, 2.12, -0.08);
  }
  mesh(new THREE.BoxGeometry(0.62, 0.14, 0.1), lampHousing, cab, 0, 3.72, 1.02);
  for (const dx of [-0.16, 0.16]) {
    const l = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 14), LAMP(), cab, dx, 3.72, 0.96);
    l.rotation.x = Math.PI / 2 + 0.5;
    l.userData.lamp = true;
  }
  const beam = mat("#2b2f35", 0.6, 0.4);
  mesh(new THREE.BoxGeometry(3.0, 0.45, 0.3), beam, g, 0, 1.15, -0.02);
  for (const x of [-1.15, 1.15]) {
    mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.42, 14), beam, g, x, 1.12, -0.32).rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.05, 16), mat("#d9dcdf", 0.4, 0.6), g, x, 1.12, -0.54).rotation.x = Math.PI / 2;
  }
  mesh(new THREE.BoxGeometry(0.36, 0.3, 0.6), mat("#33373c", 0.5, 0.6), g, 0, 1.05, -0.3);
  // A cowcatcher under the buffer beam.
  mesh(new THREE.BoxGeometry(2.6, 0.35, 0.12), beam, g, 0, 0.62, -0.12);
  // The roof: the pantograph over the cab end, hatches, insulators and the busbar running to the other section.
  const roofKit = mat("#6f757c", 0.5, 0.5);
  pantograph(g, 3.4, W12_Y1 + 0.08, panto);
  for (const z of [7.2, 10.8]) mesh(new THREE.BoxGeometry(2.2, 0.16, 3.0), roofKit, g, 0, W12_Y1 + 0.02, z);
  const insulator = mat("#7a4a2a", 0.4, 0.2);
  for (const z of [5.2, 14.6]) mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.32, 8), insulator, g, 0.4, W12_Y1 + 0.18, z);
  const bus = mesh(new THREE.CylinderGeometry(0.035, 0.035, 9.4, 6), mat("#c9a24a", 0.3, 0.8), g, 0.4, W12_Y1 + 0.34, 9.9);
  bus.rotation.x = Math.PI / 2;
  // Underneath: two Bo-Bo bogies (their wheels turn), the transformer tank, the frame skirt.
  const frame = DARK();
  for (const z of [4.1, W12_LEN - 4.1]) bogie(g, z, 2, 2.6, 0.55, frame, frame, true);
  mesh(new THREE.BoxGeometry(2.5, 0.7, 4.6), mat("#20242a", 0.7, 0.3), g, 0, 0.82, W12_LEN / 2);
  return g;
}

/**
 * WAG-12B: two sections coupled back to back with the bellows between them, a cab at each outer end (the second
 * section turned round). Only the leading section's pantograph is raised and its cab crewed; only its nose is hidden
 * in the cab view.
 */
export function buildWag12(livery: string, panto: boolean) {
  const g = new THREE.Group();
  const a = w12Section(livery, panto, true);
  const b = w12Section(livery, false, false);
  b.rotation.y = Math.PI;
  b.position.z = 2 * W12_LEN;
  b.traverse((o) => {
    if (o.name === "nose") o.name = "rear-nose";
  });
  g.add(a, b);
  mesh(new THREE.BoxGeometry(2.4, 2.6, 0.5), mat("#1a1d21", 0.9), g, 0, 2.55, W12_LEN);
  coupling(g, W12_LEN, false);
  return g;
}

function emdColors(livery: string) {
  // The WDM-3A on the diesel model: orange with a black stripe (and black underframe shields).
  if (livery === "wdm3a") return { main: "#e2661f", band: "#17181a", lower: "#1d1e20" };
  if (livery === "red") return { main: "#a3202b", band: "#f1e6c8", lower: "#7f1820" };
  if (livery === "brown") return { main: "#5a2a1e", band: "#e9c46a", lower: "#3e1c14" };
  return { main: "#1d4f9b", band: "#f2c200", lower: "#163d78" };
}

/**
 * The WDP-4D and WDG-4 from the WDG-4G model (public/models/wdg4g.glb, made by scripts/convert-wdg4g.mjs): its body
 * in the class's livery with the band along the sides, scaled to the class length, the cab glass see-through with
 * the loco pilot and assistant seated in the leading cab, and twelve wheelsets that turn. Null until it has loaded.
 */
function modelDiesel(livery: string, kind: "wdp4d" | "wdg4" | "wdm3a") {
  const m = model("wdg4g");
  if (!m) return null;
  const col = emdColors(kind === "wdm3a" ? "wdm3a" : livery);
  for (const part of ["Body", "Outer Cabin", "Cabin Door"]) paint(m, part, col.main);
  paint(m, "Bottom Frame Shield", col.lower);
  paint(m, "Bottom Frame Shield.001", col.lower);
  // See-through cab glass (front and side windows).
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && /^(Front Glass|Side Glass|Glass)$/.test(mesh.material.name)) mesh.material = EMD_GLASS;
  });
  // The headlight lenses: a warm white that shows as a lamp (the glow sprite in scene3d adds the bloom at night).
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === "Front Head Lights") mesh.material = HEAD_LENS;
  });
  const size = m.userData.size as THREE.Vector3;
  const len = LOCOS[kind].len;
  const k = len / size.z;
  // The model is centred and 22.6 m long: shortened to the class length, its front cab at z = 0.
  const g = new THREE.Group();
  m.scale.z = k;
  m.position.z = len / 2;
  g.add(m);
  // Its wheels turn with the distance run (12 wheelsets of 0.54 m radius).
  m.traverse((o) => {
    // The loader numbers repeated names (wheel, wheel_1...).
    if (/^wheel/.test(o.name)) o.userData.r = 0.54;
  });
  // The livery band along the body sides (the model has none), and the class on a plate.
  const band = mat(col.band, 0.45, 0.2);
  const z0 = (11.28 - 8.6) * k;
  const z1 = (11.28 + 8.6) * k;
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.02, kind === "wdm3a" ? 0.32 : 0.22, z1 - z0), band, g, s * 1.395, 2.38, (z0 + z1) / 2).castShadow = false;
    const plate = cachedTexture(`wdg4g-plate|${kind}|${livery}`, 256, 64, (c) => {
      c.fillStyle = "#f4f1e6";
      c.fillRect(0, 0, 256, 64);
      centreText(c, LOCOS[kind].cls, 128, 34, 30, "#111", 240);
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }));
    p.position.set(s * 1.4, 3.05, (z0 + z1) / 2);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
  }
  // The exhaust stack on the roof behind the cab (the model has none): a casing with a black mouth and a lip, where
  // the smoke comes out (scene3d updateSmoke).
  const stackZ = 7.0;
  mesh(new THREE.BoxGeometry(0.62, 0.34, 0.9), mat("#2b2e33", 0.7, 0.4), g, 0, 4.25, stackZ);
  mesh(new THREE.BoxGeometry(0.7, 0.05, 0.98), mat("#1d1f22", 0.6, 0.5), g, 0, 4.43, stackZ);
  mesh(new THREE.BoxGeometry(0.46, 0.02, 0.72), mat("#050505", 0.95), g, 0, 4.46, stackZ).castShadow = false;
  // The crew in the leading cab, on the model's chairs (about 9.6 m from its middle, 1.76 m up).
  for (const [x, shirt] of [
    [-0.62, "#8fb3d9"],
    [0.62, "#b9cfe6"],
  ] as const) {
    const c = seatedCrew(shirt);
    c.position.set(x, 1.72, (11.28 - 9.55) * k);
    g.add(c);
  }
  // The cab sits in the body's own shadow: its inside and the crew take none, so they show through the glass.
  g.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    if (/^(Interior Cabin|Cabin Desk|Loco Chair)$/.test(mesh.material.name) || mesh.parent?.parent === g) mesh.receiveShadow = false;
  });
  // Kept whole and named "nose", so the cab view hides it (the cab set takes over).
  g.name = "nose";
  g.userData.keep = true;
  return g;
}

/**
 * A diesel from a converted model (scripts/convert-models.mjs): the WDM-3A from the ALCO road switcher (orange, a
 * black stripe), the WDP-4D from the GE Evolution (in its livery). Painted, the windows see-through, the crew seated
 * in the leading cab, the wheelsets (the ALCO's) turning, the livery band and a class plate along each side.
 * Null until the model has loaded.
 */
function modelLoco(kind: "wdm3a" | "wdp4d", livery: string) {
  const alco = kind === "wdm3a";
  const m = model(alco ? "alco" : "gevo");
  if (!m) return null;
  const col = emdColors(alco ? "wdm3a" : livery);
  for (const part of alco ? ["body", "doors"] : ["body", "cab"]) paint(m, part, col.main);
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    // The window panes see-through (the ALCO's "window", the dark glass of both).
    if (mesh.material.name === "window" || (mesh.material as THREE.MeshStandardMaterial).color?.getHexString() === "1b2733") mesh.material = EMD_GLASS;
    if (/^wheel/.test(o.name)) o.userData.r = 0.59;
    // The ALCO's simplified body has a few triangles turned inside out: drawn from both sides, it shows no gaps.
    if (alco && mesh.material !== EMD_GLASS) mesh.material.side = THREE.DoubleSide;
  });
  const g = new THREE.Group();
  g.add(m);
  const len = LOCOS[kind].len;
  // The band along each side (the ALCO's black stripe), and the class plate above it.
  const band = mat(col.band, 0.45, 0.2);
  const [bandY, bandH, halfW] = alco ? [2.05, 0.34, 1.53] : [2.55, 0.22, 1.58];
  const plate = cachedTexture(`loco-plate|${kind}`, 256, 64, (c) => {
    c.fillStyle = "#f4f1e6";
    c.fillRect(0, 0, 256, 64);
    centreText(c, LOCOS[kind].cls, 128, 34, 30, "#111", 240);
  });
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.02, bandH, len - 1.6), band, g, s * halfW, bandY, len / 2).castShadow = false;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }));
    p.position.set(s * (halfW + 0.01), bandY + bandH / 2 + 0.25, len / 2);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
  }
  // The crew in the leading cab (the ALCO's behind the short hood, the Gevo's at the front), out of the body's shadow.
  for (const [x, shirt] of [
    [-0.6, "#8fb3d9"],
    [0.6, "#b9cfe6"],
  ] as const) {
    const c = seatedCrew(shirt);
    c.position.set(x, alco ? 1.95 : 2.2, alco ? 5.2 : 3.6);
    c.traverse((o) => (o.receiveShadow = false));
    g.add(c);
  }
  // Kept whole and named "nose", so the cab view hides it (the cab set takes over).
  g.name = "nose";
  g.userData.keep = true;
  return g;
}

/** The headlight lenses on the diesel model. */
const HEAD_LENS = new THREE.MeshStandardMaterial({ color: "#fff4d6", emissive: "#fff1c8", emissiveIntensity: 0.9, roughness: 0.2 });

/** See-through windscreen glass of the EMD cabs. */
const EMD_GLASS = new THREE.MeshStandardMaterial({ color: "#1b2733", roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.4, depthWrite: false });

/** The EMD cab front as a mask: solid, with the two windscreen openings (1.15 x 0.85 m at +-0.72, 0.75 m below the roof). */
function emdFrontHoles() {
  return cachedTexture("emd-front-holes", 305, 270, (c) => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 305, 270);
    // Face 3.05 m wide and 2.7 m high: 100 px a metre.
    for (const x of [-0.72, 0.72]) c.clearRect(Math.round((x + 1.525 - 0.575) * 100), Math.round((0.75 - 0.425) * 100), 115, 85);
  });
}

/** A full-width EMD cab: windscreen of two big panes, side windows, a roof with the headlights over the screen. */
function emdCab(parent: THREE.Object3D, z0: number, z1: number, facing: number, body: THREE.Material, deckY: number, livery: string, cls: string) {
  const w = 3.05;
  const h = 4.15;
  const glass = EMD_GLASS;
  // The cab front with the two windscreen openings cut out (the panes in front are see-through), the room behind.
  const bm = body as THREE.MeshStandardMaterial;
  const holed = new THREE.MeshStandardMaterial({ color: bm.color, roughness: bm.roughness, metalness: bm.metalness, map: emdFrontHoles(), alphaTest: 0.5 });
  mesh(new THREE.BoxGeometry(w, h - deckY, z1 - z0), [body, body, body, body, facing > 0 ? holed : body, facing < 0 ? holed : body], parent, 0, (h + deckY) / 2, (z0 + z1) / 2);
  const front = facing < 0 ? z0 : z1;
  const room = cabRoom(parent, { front: front - facing * 0.03, dir: facing < 0 ? -1 : 1, width: w - 0.2, floor: deckY + 0.02, top: h - 0.08, depth: z1 - z0 - 0.1, deskTop: h - 1.2, crewFloor: deckY + 0.62, manned: facing < 0 });
  // The leading cab's room is hidden from the driver's seat (the cab view has its own interior).
  if (facing < 0) {
    room.name = "nose";
    room.userData.keep = true;
  }
  // Windscreen panes and the centre pillar, on the end face.
  for (const x of [-0.72, 0.72]) mesh(new THREE.BoxGeometry(1.15, 0.85, 0.04), glass, parent, x, h - 0.75, front + facing * 0.01);
  // Side windows and the cab door.
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.04, 0.7, 1.0), glass, parent, s * (w / 2 + 0.01), h - 0.85, front - facing * 0.8);
    mesh(new THREE.BoxGeometry(0.03, 1.9, 0.75), mat("#2b2e33", 0.6), parent, s * (w / 2 + 0.01), deckY + 1.15, front - facing * 1.9);
  }
  // Number plate under the windscreen, and the roof lip with the twin headlights.
  const plate = cachedTexture(`emd-plate|${cls}|${livery}`, 256, 64, (c) => {
    c.fillStyle = "#f4f1e6";
    c.fillRect(0, 0, 256, 64);
    centreText(c, cls, 128, 34, 30, "#111", 240);
  });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }));
  p.position.set(0, h - 1.4, front + facing * 0.02);
  if (facing < 0) p.rotation.y = Math.PI;
  parent.add(p);
  mesh(new THREE.BoxGeometry(w + 0.1, 0.1, z1 - z0 + 0.2), mat("#4b4f55", 0.6), parent, 0, h + 0.04, (z0 + z1) / 2);
  const lamp = LAMP();
  for (const x of [-0.3, 0.3]) {
    const l = mesh(new THREE.CircleGeometry(0.12, 14), lamp, parent, x, h - 0.15, front + facing * 0.02);
    if (facing < 0) l.rotation.y = Math.PI;
    l.userData.lamp = true;
  }
}

/** EMD diesel-electric: WDP-4D (cabs at both ends, passenger) or WDG-4 (one cab, freight). */
export function buildEmd(livery: string, passenger: boolean) {
  const g = new THREE.Group();
  const col = emdColors(livery);
  const body = mat(col.main, 0.5, 0.2);
  const band = mat(col.band, 0.5, 0.2);
  const frame = DARK();
  const deckY = 1.45;
  const len = passenger ? LOCOS.wdp4d.len : LOCOS.wdg4.len;
  const cls = passenger ? "WDP-4D" : "WDG-4";
  mesh(new THREE.BoxGeometry(3.0, 0.24, len - 0.9), frame, g, 0, deckY - 0.12, len / 2);
  for (const x of [-1.49, 1.49]) mesh(new THREE.BoxGeometry(0.04, 0.12, len - 0.9), mat("#f2c200", 0.5), g, x, deckY - 0.1, len / 2);
  // Cab(s) and the long hood between.
  const cabLen = 3.0;
  emdCab(g, 0.5, 0.5 + cabLen, -1, body, deckY, livery, cls);
  if (passenger) emdCab(g, len - 0.5 - cabLen, len - 0.5, 1, body, deckY, livery, cls);
  const h0 = 0.5 + cabLen;
  const h1 = passenger ? len - 0.5 - cabLen : len - 0.6;
  const hoodH = 3.85;
  mesh(new THREE.BoxGeometry(2.55, hoodH - deckY, h1 - h0), body, g, 0, (hoodH + deckY) / 2, (h0 + h1) / 2);
  // Livery band along the hood and cabs, the lower skirt.
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.02, 0.28, h1 - h0), band, g, s * 1.285, deckY + 1.1, (h0 + h1) / 2).castShadow = false;
    mesh(new THREE.BoxGeometry(0.02, 0.28, len - 1.2), band, g, s * 1.535, deckY + 0.35, len / 2).castShadow = false;
  }
  // Radiator section with its side louvres and three roof fans, the exhaust stack, the dynamic brake grids.
  const radZ = passenger ? h1 - 3.2 : len - 3.4;
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.03, 1.4, 4.2), mat("#1c1f23", 0.7, 0.3), g, s * 1.29, hoodH - 0.9, radZ);
  for (const dz of [-1.4, 0, 1.4]) mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 18), mat("#25282c", 0.7, 0.3), g, 0, hoodH + 0.06, radZ + dz).castShadow = false;
  mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.45, 12), mat("#1a1a1a", 0.8), g, 0.4, hoodH + 0.22, h0 + 3.6);
  mesh(new THREE.BoxGeometry(1.8, 0.16, 3.0), mat("#3a3c40", 0.7), g, 0, hoodH + 0.08, h0 + 6.4);
  // Rear end of the single-cab WDG-4: tail lamps.
  if (!passenger) {
    const lamp = LAMP();
    for (const x of [-0.3, 0.3]) {
      const l = mesh(new THREE.CircleGeometry(0.1, 12), lamp, g, x, hoodH - 0.3, len - 0.58);
      l.userData.lamp = true;
    }
  }
  // Handrails, fuel tank, bogies, buffers, the pilot.
  const rail = mat("#e9e9e4", 0.4, 0.6);
  for (const x of [-1.42, 1.42]) {
    mesh(new THREE.CylinderGeometry(0.03, 0.03, h1 - h0, 6), rail, g, x, deckY + 0.95, (h0 + h1) / 2).rotation.x = Math.PI / 2;
    for (let z = h0 + 0.4; z < h1; z += 1.6) mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.95, 6), rail, g, x, deckY + 0.47, z);
  }
  mesh(new THREE.BoxGeometry(2.4, 0.7, 6.0), mat("#2e3136", 0.7, 0.3), g, 0, 0.95, len / 2);
  const spring = mat("#55595f", 0.6, 0.5);
  bogie(g, 3.4, 3, 1.95, 0.54, frame, spring);
  bogie(g, len - 3.4, 3, 1.95, 0.54, frame, spring);
  bufferBeam(g, 0.35, -1, 1.06, 2.9, mat(col.main, 0.5));
  bufferBeam(g, len - 0.35, 1, 1.06, 2.9, mat(col.main, 0.5));
  for (const s of [-1, 1]) {
    const p = mesh(new THREE.BoxGeometry(1.45, 0.55, 0.08), mat("#2b2e33", 0.6, 0.5), g, s * 0.68, 0.45, 0.1);
    p.rotation.set(0.45, s * 0.28, 0);
  }
  return g;
}

// ---- coaches -------------------------------------------------------------------------------------

const LIVERY_COLORS: Record<CoachLivery, { body: string; band: string; low: string; line: string }> = {
  red: { body: "#c4c9ce", band: "#a3202b", low: "#a3202b", line: "#e9ecef" },
  blue: { body: "#c4c9ce", band: "#1f4f9c", low: "#1f4f9c", line: "#e9ecef" },
  icf: { body: "#203a7c", band: "#203a7c", low: "#1a2f63", line: "#e8e2cf" },
  rajdhani: { body: "#8f1d2c", band: "#8f1d2c", low: "#6f1420", line: "#e3bf5a" },
};

/** Window layout per coach type: count, and whether they are sealed (AC) or barred. */
const WINDOWS: Record<CoachId, { n: number; ac: boolean }> = {
  eog: { n: 2, ac: false },
  gs: { n: 12, ac: false },
  sl: { n: 10, ac: false },
  "3a": { n: 8, ac: true },
  "2a": { n: 6, ac: true },
  "1a": { n: 5, ac: true },
  pc: { n: 4, ac: true },
  cc: { n: 13, ac: true },
  bcn: { n: 0, ac: false },
  dd: { n: 12, ac: true },
};

/**
 * The coach side's lights after dark: the same windows as coachSideTex (and the door windows) in warm light on
 * black, used as the side's emissive map; scene3d.ts turns the emissive on at dusk (userData.window).
 */
function coachLightsTex(id: CoachId) {
  return cachedTexture(`coach-lights|${id}`, 1024, 160, (c) => {
    c.fillStyle = "#000";
    c.fillRect(0, 0, 1024, 160);
    const lamp = c.createLinearGradient(0, 36, 0, 88);
    lamp.addColorStop(0, "#fff3d6");
    lamp.addColorStop(1, "#ffc978");
    c.fillStyle = lamp;
    for (const x of [22, 962]) c.fillRect(x + 8, 34, 24, 34);
    const w = WINDOWS[id];
    if (id === "eog") {
      c.fillRect(700, 40, 34, 30);
      c.fillRect(760, 40, 34, 30);
      return;
    }
    const x0 = 90;
    const x1 = 934;
    const gap = (x1 - x0) / Math.max(1, w.n);
    const ww = w.ac ? gap * 0.82 : gap * 0.7;
    for (let i = 0; i < w.n; i++) {
      c.beginPath();
      c.roundRect(x0 + i * gap + (gap - ww) / 2, 36, ww, 52, w.ac ? 6 : 2);
      c.fill();
    }
  });
}

/**
 * One coach side: the livery, doors at both ends, the windows of its type (tinted and sealed on AC coaches,
 * barred on sleeper and general), the power car's louvres.
 */
function coachSideTex(id: CoachId, livery: CoachLivery) {
  return cachedTexture(`coach-side|${id}|${livery}`, 1024, 160, (c) => {
    const L = LIVERY_COLORS[livery];
    const icf = livery === "icf";
    if (icf) {
      c.fillStyle = L.body;
      c.fillRect(0, 0, 1024, 160);
      c.fillStyle = L.line;
      c.fillRect(0, 26, 1024, 4);
      c.fillRect(0, 96, 1024, 4);
    } else {
      // Stainless steel with the colour band through the window line and a coloured lower body.
      const steel = c.createLinearGradient(0, 0, 0, 160);
      steel.addColorStop(0, "#dfe3e7");
      steel.addColorStop(1, "#aeb4ba");
      c.fillStyle = steel;
      c.fillRect(0, 0, 1024, 160);
      c.fillStyle = L.band;
      c.fillRect(0, 30, 1024, 62);
      c.fillStyle = L.line;
      c.fillRect(0, 96, 1024, 4);
      c.fillStyle = L.low;
      c.fillRect(0, 104, 1024, 34);
      c.strokeStyle = "rgba(0,0,0,0.06)";
      for (let x = 0; x < 1024; x += 8) {
        c.beginPath();
        c.moveTo(x, 100);
        c.lineTo(x, 160);
        c.stroke();
      }
    }
    c.fillStyle = icf ? "#141a2c" : "#4a4f56";
    c.fillRect(0, 140, 1024, 20);
    // Doors near both ends.
    for (const x of [22, 962]) {
      c.fillStyle = icf ? "#1a2f63" : "#9aa1a8";
      c.fillRect(x, 24, 40, 116);
      c.strokeStyle = "rgba(0,0,0,0.45)";
      c.lineWidth = 2;
      c.strokeRect(x, 24, 40, 116);
      c.fillStyle = "#1b2430";
      c.fillRect(x + 8, 34, 24, 34);
      c.fillStyle = "#d9dcdf";
      c.fillRect(x + 31, 80, 4, 14);
    }
    const w = WINDOWS[id];
    if (id === "eog") {
      // Power car: generator louvres and the brake-van door.
      c.fillStyle = "rgba(20,22,26,0.7)";
      for (const x of [140, 300, 460]) {
        c.fillRect(x, 36, 120, 54);
        c.strokeStyle = "rgba(255,255,255,0.25)";
        for (let y = 40; y < 88; y += 5) {
          c.beginPath();
          c.moveTo(x + 4, y);
          c.lineTo(x + 116, y);
          c.stroke();
        }
      }
      c.fillStyle = "#1b2430";
      c.fillRect(700, 40, 34, 30);
      c.fillRect(760, 40, 34, 30);
      c.strokeStyle = "rgba(0,0,0,0.45)";
      c.strokeRect(840, 26, 80, 112);
    } else {
      const x0 = 90;
      const x1 = 934;
      const gap = (x1 - x0) / w.n;
      const ww = w.ac ? gap * 0.82 : gap * 0.7;
      for (let i = 0; i < w.n; i++) {
        const x = x0 + i * gap + (gap - ww) / 2;
        c.fillStyle = "#0c0f14";
        c.beginPath();
        c.roundRect(x - 2, 34, ww + 4, 56, w.ac ? 8 : 3);
        c.fill();
        const gl = c.createLinearGradient(0, 36, 0, 88);
        gl.addColorStop(0, w.ac ? "#3d5266" : "#5d6f80");
        gl.addColorStop(1, w.ac ? "#0f161e" : "#243140");
        c.fillStyle = gl;
        c.beginPath();
        c.roundRect(x, 36, ww, 52, w.ac ? 6 : 2);
        c.fill();
        if (!w.ac) {
          // Horizontal window bars.
          c.strokeStyle = "rgba(225,228,232,0.85)";
          c.lineWidth = 2;
          for (let y = 44; y < 88; y += 8) {
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(x + ww, y);
            c.stroke();
          }
        }
      }
      if (id === "pc") {
        c.fillStyle = "rgba(20,22,26,0.6)";
        c.fillRect(560, 40, 300, 40);
      }
    }
  });
}

/** Coach code and class written on the side (S3 / SLEEPER), on a small plate of its own. */
function destTex(dest: string) {
  return cachedTexture(`coach-dest|${dest}`, 256, 40, (c) => {
    c.fillStyle = "#f4f1e6";
    c.fillRect(0, 0, 256, 40);
    c.strokeStyle = "#333";
    c.strokeRect(1, 1, 254, 38);
    centreText(c, dest, 128, 21, 16, "#111", 240);
  });
}

const CLASS_NAME: Record<CoachId, string> = { eog: "POWER CAR", gs: "GENERAL", sl: "SLEEPER", "3a": "AC 3 TIER", pc: "PANTRY", cc: "AC CHAIR CAR", bcn: "WAGON", dd: "AC DOUBLE DECKER", "2a": "AC 2 TIER", "1a": "AC FIRST CLASS" };

/** A coach: body with its livery sides, curved roof (AC roof units on AC coaches), gangway ends, FIAT or ICF bogies. */
export function buildCoach(id: CoachId, livery: CoachLivery, label: string, dest: string) {
  const g = new THREE.Group();
  const icf = livery === "icf";
  const len = coachLen(id, icf ? "icf" : "lhb");
  const bodyLen = len - 0.5;
  const w = 3.24;
  const y0 = icf ? 1.05 : 0.98;
  const y1 = 3.78;
  const side = new THREE.MeshStandardMaterial({ map: coachSideTex(id, livery), roughness: icf ? 0.55 : 0.3, metalness: icf ? 0.1 : 0.45, emissiveMap: coachLightsTex(id), emissive: 0x000000 });
  // Lit windows after dark (scene3d.ts lightWindows).
  side.userData.window = true;
  const roofMat = mat(icf ? "#5a5f66" : "#b7bcc2", 0.45, icf ? 0.2 : 0.6);
  const end = mat(icf ? "#203a7c" : "#a9afb5", 0.5, 0.3);
  const under = DARK();
  const RR = 0.42;
  const top = y1 - 0.2;
  mesh(new THREE.BoxGeometry(w, top - y0, bodyLen), [side, side, roofMat, under, end, end], g, 0, (y0 + top) / 2, len / 2);
  // Rounded roof: shoulders on the body sides and a shallow crown between them, as on LHB and ICF shells.
  roofShoulders(g, w, top + RR, RR, 0.25, len - 0.25, roofMat);
  mesh(new THREE.BoxGeometry(w - 2 * RR, RR, bodyLen), roofMat, g, 0, top + RR / 2, len / 2);
  const crown = mesh(new THREE.CylinderGeometry(w / 2 - RR, w / 2 - RR, bodyLen, 16), roofMat, g, 0, top + RR, len / 2);
  crown.rotation.x = Math.PI / 2;
  crown.scale.z = 0.12;
  // Rain gutter along each side above the windows.
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.05, 0.05, bodyLen), roofMat, g, s * (w / 2 + 0.02), top - 0.02, len / 2);
  if (WINDOWS[id].ac) for (const z of [3.2, len - 3.2]) mesh(new THREE.BoxGeometry(1.9, 0.32, 2.6), mat("#d6d9dc", 0.5, 0.4), g, 0, top + RR + 0.26, z);
  // Roof ventilators on non-AC coaches.
  else if (id !== "eog") for (let z = 2.5; z < len - 2; z += 2.4) mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.18, 10), roofMat, g, 0, top + RR + 0.18, z);
  // Gangway bellows at both ends (they meet the next coach's).
  for (const z of [0.12, len - 0.12]) mesh(new THREE.BoxGeometry(1.1, 2.3, 0.26), mat("#16171a", 0.9), g, 0, y0 + 1.5, z);
  // Underframe equipment and bogies.
  mesh(new THREE.BoxGeometry(2.4, 0.55, bodyLen * 0.45), under, g, 0, y0 - 0.25, len / 2);
  // Water tanks and battery boxes slung under the floor; steps under each door.
  for (const x of [-0.75, 0.75]) mesh(new THREE.CylinderGeometry(0.32, 0.32, 3.2, 12), mat("#4a4e55", 0.6, 0.4), g, x, y0 - 0.45, len / 2 + 3.6).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) for (const z of [1.0, len - 1.0]) mesh(new THREE.BoxGeometry(0.3, 0.06, 0.9), mat("#2f3237", 0.6, 0.5), g, s * (w / 2 - 0.05), y0 - 0.35, z);
  const frame = mat(icf ? "#2a2c30" : "#3b3f45", 0.7, 0.4);
  const spring = mat(icf ? "#2a2c30" : "#a3a7ad", 0.5, 0.5);
  const centres = icf ? 14.8 : 14.9;
  for (const z of [len / 2 - centres / 2, len / 2 + centres / 2]) bogie(g, z, 2, 2.56, 0.45, frame, spring);
  // The destination board, on both sides.
  const board = destTex(dest);
  for (const s of [-1, 1]) if (id !== "eog") sidePlate(g, board, 1.6, 0.25, s * (w / 2 + 0.01), top - 0.3, len / 2, s);
  return g;
}

/** A covered freight wagon (BCNA-style box wagon): brown, ribbed, on two bogies. */
// ---- Shared: bodies swept from a section --------------------------------------------------------------------------

/** A closed ring from a section's right half, scaled across, and above `from` pulled down by k (rounded ends). */
function sectionRing<C extends string>(sec: [number, number, C][], sx = 1, from = 99, k = 1): [number, number][] {
  const right = sec.map(([x, y]) => [x * sx, y > from ? from + (y - from) * k : y] as [number, number]);
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}
/** The class of strip j of a full ring made by sectionRing. */
function sectionClass<C extends string>(sec: [number, number, C][], j: number): C {
  const n = sec.length;
  return sec[j < n - 1 ? j : 2 * n - 3 - j][2];
}
const inRanges = (z: number, list: [number, number][]) => list.some(([a, b]) => z > a && z < b);

// ---- WAP-4 and WAG-7: the flat-fronted box-cab electrics -------------------------------------------------------

type BcClass = "frame" | "main" | "line" | "band" | "win" | "roof";
const BC_SECTION: [number, number, BcClass][] = [
  [0, 1.1, "frame"],
  [1.5, 1.1, "frame"],
  [1.58, 1.18, "frame"],
  [1.58, 1.5, "main"],
  [1.58, 1.58, "line"],
  [1.58, 1.66, "main"],
  [1.58, 1.98, "band"],
  [1.58, 2.32, "main"],
  [1.58, 2.7, "win"],
  [1.58, 3.35, "main"],
  [1.58, 3.6, "roof"],
  [1.46, 3.86, "roof"],
  [1.2, 4.02, "roof"],
  [0.62, 4.1, "roof"],
  [0, 4.12, "roof"],
];
const BC_W = 1.58;
const BC_ROOF = 4.12;

function bcColors(livery: string) {
  if (livery === "blue-wag") return { main: "#2b4f86", band: "#efe3c2", line: "#efe3c2", frame: "#22262b", roof: "#6f747b" };
  if (livery === "blue") return { main: "#1d4f9b", band: "#efe3c2", line: "#efe3c2", frame: "#22262b", roof: "#6f747b" };
  return { main: "#a8222b", band: "#f1e6c8", line: "#f1e6c8", frame: "#2a1b1d", roof: "#6f747b" };
}

const bcGeos = new Map<string, ReturnType<typeof vbSweep>>();

/** The body: rounded at both ends into the cab faces, cab side windows cut in at both ends. */
function bcBody(livery: string, len: number) {
  const key = `${livery}|${len}`;
  const hit = bcGeos.get(key);
  if (hit) return hit;
  const col = bcColors(livery);
  const win: [number, number][] = [
    [0.75, 1.55],
    [len - 1.55, len - 0.75],
  ];
  const full = sectionRing(BC_SECTION);
  const ends = [
    { z: 0.04, pts: sectionRing(BC_SECTION, 0.965, 3.6, 0.55) },
    { z: 0.2, pts: sectionRing(BC_SECTION, 0.985, 3.6, 0.82) },
  ];
  const stations = [0.45, ...win.flat(), len - 0.45];
  const rings = [...ends, ...stations.map((z) => ({ z, pts: full })), ...ends.map((e) => ({ z: len - e.z, pts: e.pts })).reverse()];
  const made = vbSweep(
    rings,
    (_i, j, _cx, _cy, cz) => {
      const k = sectionClass(BC_SECTION, j);
      if (k === "win" && inRanges(cz, win)) return "glass";
      return k === "frame" ? col.frame : k === "line" ? col.line : k === "band" ? col.band : k === "roof" ? col.roof : col.main;
    },
    BC_SECTION.length,
  );
  bcGeos.set(key, made);
  return made;
}

/**
 * A cab end of the box-cab (face at z = 0.04, looking -z): the flat face with two windscreens and the centre pillar,
 * the livery band and line across it, the number, the sun visor and wipers, the twin headlight pod on the roof edge,
 * marker lamps (white and red) low down, handrails and footsteps, and the cab behind (crewed or empty).
 */
function bcCabEnd(end: THREE.Group, livery: string, kind: "wap4" | "wag7", manned: boolean) {
  const col = bcColors(livery);
  const outline = sectionRing(BC_SECTION, 0.965, 3.6, 0.55);
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const x0 of [-1.4, 0.12]) {
    const hole = new THREE.Path();
    hole.moveTo(x0, 2.62);
    hole.lineTo(x0 + 1.28, 2.62);
    hole.lineTo(x0 + 1.28, 3.5);
    hole.lineTo(x0, 3.5);
    hole.lineTo(x0, 2.62);
    shape.holes.push(hole);
  }
  const face = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(col.main, 0.45, 0.25));
  face.position.z = 0.04;
  face.rotation.y = Math.PI;
  face.castShadow = true;
  end.add(face);
  // The band and line carried across the face, and the number on the band.
  mesh(new THREE.BoxGeometry(3.05, 0.34, 0.03), mat(col.band, 0.45), end, 0, 2.15, 0.02);
  mesh(new THREE.BoxGeometry(3.05, 0.08, 0.03), mat(col.line, 0.45), end, 0, 1.54, 0.02);
  const no = cachedTexture(`bc-no|${kind}|${livery}`, 128, 40, (c) => {
    c.fillStyle = col.band;
    c.fillRect(0, 0, 128, 40);
    centreText(c, ELECTRIC[kind].no, 64, 22, 26, "#1b1d21", 120);
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.22), new THREE.MeshStandardMaterial({ map: no, roughness: 0.5 }));
  plate.position.set(0, 2.15, 0.0);
  plate.rotation.y = Math.PI;
  end.add(plate);
  // Windscreens, frames, the centre pillar, the sun visor, the wipers.
  const black = mat("#15171a", 0.6, 0.3);
  for (const x of [-0.76, 0.76]) {
    const gl = mesh(new THREE.PlaneGeometry(1.28, 0.88), EMD_GLASS, end, x, 3.06, 0.1);
    gl.rotation.y = Math.PI;
    gl.castShadow = false;
    const wp = mesh(new THREE.BoxGeometry(0.03, 0.72, 0.02), mat("#111", 0.5, 0.4), end, x - 0.28, 2.95, 0.02);
    wp.rotation.z = x < 0 ? 0.45 : -0.45;
  }
  mesh(new THREE.BoxGeometry(0.16, 0.9, 0.04), black, end, 0, 3.06, 0.02);
  mesh(new THREE.BoxGeometry(2.95, 0.06, 0.04), black, end, 0, 2.59, 0.02);
  mesh(new THREE.BoxGeometry(2.95, 0.06, 0.04), black, end, 0, 3.53, 0.02);
  const visor = mesh(new THREE.BoxGeometry(2.9, 0.05, 0.3), black, end, 0, 3.6, -0.12);
  visor.rotation.x = -0.12;
  // The twin headlight pod on the roof edge.
  mesh(new THREE.BoxGeometry(0.82, 0.3, 0.42), mat(col.main, 0.45), end, 0, 3.92, 0.12);
  for (const x of [-0.18, 0.18]) {
    mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 16), black, end, x, 3.92, -0.1).rotation.x = Math.PI / 2;
    const l = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 16), LAMP(), end, x, 3.92, -0.13);
    l.rotation.x = Math.PI / 2;
    l.userData.lamp = true;
  }
  // Marker lamps: white outboard, red inboard, each in a black ring.
  for (const s of [-1, 1]) {
    for (const [dx, c] of [
      [0, 0xfff4cf],
      [-0.3, 0xff3b30],
    ] as [number, number][]) {
      const x = s * (1.15 + dx);
      mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 14), black, end, x, 1.82, 0.0).rotation.x = Math.PI / 2;
      mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 14), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }), end, x, 1.82, -0.03).rotation.x = Math.PI / 2;
    }
  }
  // Handrails beside the windscreens and across the front, footsteps under the buffer beam.
  const rail = mat("#d9dcdf", 0.3, 0.8);
  for (const x of [-1.5, 1.5]) mesh(new THREE.BoxGeometry(0.035, 1.0, 0.035), rail, end, x, 2.9, -0.08);
  mesh(new THREE.BoxGeometry(2.4, 0.035, 0.035), rail, end, 0, 2.47, -0.08);
  for (const x of [-0.6, 0.6]) mesh(new THREE.BoxGeometry(0.5, 0.05, 0.22), mat("#2b2e33", 0.6, 0.5), end, x, 0.86, -0.5);
  // The cab: the desk under the windscreens, the crew (or two empty seats).
  cabRoom(end, { front: 0.1, dir: -1, width: 2.9, floor: 1.85, top: 3.6, depth: 1.8, deskTop: 2.55, crewFloor: 1.85, manned });
  // Twin horns on the cab roof.
  for (const x of [-0.9, 0.9]) mesh(new THREE.CylinderGeometry(0.07, 0.03, 0.42, 10), STEEL(), end, x, BC_ROOF + 0.06, 0.6).rotation.x = -Math.PI / 2;
}

/**
 * WAP-4 / WAG-7, built in code: the box body rounded into a flat cab face at each end, the cream band and line, cab
 * side windows, louvred grilles along the machine room, two pantographs with the roof gear between them, Co-Co
 * bogies whose wheels turn, the frame, transformer tank, buffers and cattle guards. The front cab is the "nose".
 */
export function buildBoxCab(livery0: string, panto: boolean, kind: "wap4" | "wag7", crew = true) {
  const livery = kind === "wag7" && livery0 === "blue" ? "blue-wag" : livery0;
  const col = bcColors(livery);
  const len = ELECTRIC[kind].len;
  const g = new THREE.Group();
  const b = bcBody(livery, len);
  for (const [geo, m] of [
    [b.body, VB_PAINT],
    [b.glass, EMD_GLASS],
  ] as const) {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = m === VB_PAINT;
    o.receiveShadow = m === VB_PAINT;
    g.add(o);
  }
  const front = new THREE.Group();
  front.name = "nose";
  front.userData.keep = true;
  bcCabEnd(front, livery, kind, crew);
  g.add(front);
  const rear = new THREE.Group();
  rear.name = "rear-nose";
  bcCabEnd(rear, livery, kind, false);
  rear.rotation.y = Math.PI;
  rear.position.z = len;
  g.add(rear);
  // Along the sides: louvred grilles over the machine room, the class plate on the band, cab door handrails.
  const grilles = 4;
  const span = len - 5.2;
  for (const s of [-1, 1]) {
    for (let k = 0; k < grilles; k++) {
      const z = 2.6 + ((k + 0.5) * span) / grilles;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(span / grilles - 0.35, 0.62), new THREE.MeshStandardMaterial({ map: w12GrilleTex(), roughness: 0.6, metalness: 0.4 }));
      p.position.set(s * (BC_W + 0.012), 3.02, z);
      p.rotation.y = s * (Math.PI / 2);
      g.add(p);
    }
    const plate = cachedTexture(`bc-plate|${kind}|${livery}`, 256, 48, (c) => {
      c.fillStyle = col.band;
      c.fillRect(0, 0, 256, 48);
      centreText(c, `${ELECTRIC[kind].cls}  ${ELECTRIC[kind].no}`, 128, 26, 24, "#1b1d21", 240);
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.3), new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 }));
    p.position.set(s * (BC_W + 0.013), 2.15, len / 2);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
    for (const z of [1.95, len - 1.95]) mesh(new THREE.BoxGeometry(0.04, 1.4, 0.04), mat("#d9dcdf", 0.3, 0.8), g, s * (BC_W + 0.05), 2.1, z);
  }
  // Roof: the two pantographs, the circuit breaker and insulators, the busbar between them.
  pantograph(g, len * 0.22, BC_ROOF + 0.06, panto);
  pantograph(g, len * 0.78, BC_ROOF + 0.06, panto);
  for (const z of [len * 0.42, len * 0.58]) mesh(new THREE.BoxGeometry(1.5, 0.28, 1.7), mat("#8b9097", 0.5, 0.5), g, 0, BC_ROOF + 0.1, z);
  for (const z of [len * 0.36, len * 0.64]) for (const x of [-0.5, 0.5]) mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.4, 8), mat("#7a4a2a", 0.4, 0.2), g, x, BC_ROOF + 0.24, z);
  mesh(new THREE.CylinderGeometry(0.045, 0.045, len * 0.5, 8), mat("#c9a24a", 0.3, 0.8), g, 0.3, BC_ROOF + 0.42, len / 2).rotation.x = Math.PI / 2;
  // Underneath: the frame, the transformer tank, the Co-Co bogies, buffer beams and cattle guards.
  const frame = DARK();
  mesh(new THREE.BoxGeometry(3.0, 0.28, len - 0.6), frame, g, 0, 1.0, len / 2);
  mesh(new THREE.BoxGeometry(2.3, 0.62, 4.6), mat("#20242a", 0.7, 0.3), g, 0, 0.78, len / 2);
  const spring = mat("#d9b53a", 0.5, 0.3);
  bogie(g, len * 0.21, 3, 1.85, 0.54, frame, spring);
  bogie(g, len * 0.79, 3, 1.85, 0.54, frame, spring);
  bufferBeam(g, -0.05, -1, 1.06, 3.0, mat(col.main, 0.5));
  bufferBeam(g, len + 0.05, 1, 1.06, 3.0, mat(col.main, 0.5));
  for (const [z, dir] of [
    [-0.25, -1],
    [len + 0.25, 1],
  ] as const) {
    for (const s of [-1, 1]) {
      const pl = mesh(new THREE.BoxGeometry(1.45, 0.55, 0.08), mat("#2b2e33", 0.6, 0.5), g, s * 0.68, 0.45, z);
      pl.rotation.set(dir * -0.45, s * dir * -0.28, 0);
    }
  }
  return g;
}

// ---- EOG power car (generator car) ------------------------------------------------------------------------------

type PcClass = "under" | "low" | "line" | "body" | "win" | "roof";
const PC_SECTION: [number, number, PcClass][] = [
  [0, 1.0, "under"],
  [1.55, 1.0, "under"],
  [1.62, 1.1, "low"],
  [1.62, 1.55, "line"],
  [1.62, 1.65, "body"],
  [1.62, 2.0, "win"],
  [1.62, 2.75, "body"],
  [1.6, 3.3, "roof"],
  [1.5, 3.55, "roof"],
  [1.25, 3.75, "roof"],
  [0.7, 3.86, "roof"],
  [0, 3.9, "roof"],
];
const PC_W = 1.62;
const PC_ROOF = 3.9;

function pcColors(livery: CoachLivery) {
  const L = LIVERY_COLORS[livery];
  if (livery === "icf") return { body: L.body, line: L.line, low: L.low, roof: "#8f959b", under: "#2b2e33", door: "#2a4686", letters: "#f1e7c8" };
  // Rajdhani red: the model coaches show a cream panel along the bottom too, under a gold line.
  if (livery === "rajdhani") return { body: L.band, line: L.line, low: "#e7e1d1", roof: "#c3c7cc", under: "#2b2e33", door: L.band, letters: "#e3bf5a" };
  // The LHB coaches (the model) in red or blue: the colour above, a cream panel along the bottom: the power car the same.
  return { body: L.band, line: L.band, low: "#e7e1d1", roof: "#c3c7cc", under: "#2b2e33", door: L.band, letters: "#f4ecd6" };
}

/** The generator room's louvred grilles: light steel slats in a frame, each slat's shadow under it. */
function pcGrilleTex() {
  return cachedTexture("pc-grille", 256, 128, (c) => {
    c.fillStyle = "#5f656c";
    c.fillRect(0, 0, 256, 128);
    for (let y = 10; y < 120; y += 8) {
      const gr = c.createLinearGradient(0, y, 0, y + 7);
      gr.addColorStop(0, "#c9ced3");
      gr.addColorStop(0.6, "#9aa0a7");
      gr.addColorStop(1, "#3c4147");
      c.fillStyle = gr;
      c.fillRect(8, y, 240, 6);
    }
    c.strokeStyle = "#8c9198";
    c.lineWidth = 8;
    c.strokeRect(0, 0, 256, 128);
  });
}

const pcGeos = new Map<string, ReturnType<typeof vbSweep> & { caps: THREE.BufferGeometry[] }>();
/** The power car's windows: tinted and solid (there is no passenger saloon to see into). */
const PC_GLASS = new THREE.MeshStandardMaterial({ color: "#1b2733", roughness: 0.12, metalness: 0.5 });

/**
 * The power car (EOG: end-on generation), built in code: the coach section in the rake's livery, the guard and
 * luggage compartment at one end (double luggage door, small windows), the generator room behind big louvred
 * grilles, the vestibule door at the far end; on the roof the two exhaust stacks and the radiator fans; underneath
 * the fuel tank. len: the family's coach length.
 */
export function buildPowerCar(livery: CoachLivery, label: string, len: number, name?: TrainName) {
  const col = pcColors(livery);
  const key = `${livery}|${len}`;
  let geo = pcGeos.get(key);
  if (!geo) {
    const wins: [number, number][] = [
      [1.0, 1.7],
      [4.6, 5.3],
    ];
    const full = sectionRing(PC_SECTION);
    const stations = [0.25, ...wins.flat(), len - 0.25];
    const made = vbSweep(
      stations.map((z) => ({ z, pts: full })),
      (_i, j, _cx, _cy, cz) => {
        const k = sectionClass(PC_SECTION, j);
        if (k === "win" && inRanges(cz, wins)) return "glass";
        return k === "under" ? col.under : k === "low" ? col.low : k === "line" ? col.line : k === "roof" ? col.roof : col.body;
      },
      PC_SECTION.length,
    );
    geo = { ...made, caps: [vbCap(full, 0.25, 0.22, col.body, PC_SECTION.length), vbCap(full, len - 0.25, len - 0.22, col.body, PC_SECTION.length)] };
    pcGeos.set(key, geo);
  }
  const g = new THREE.Group();
  for (const [gm, m] of [
    [geo.body, VB_PAINT],
    [geo.glass, PC_GLASS],
    ...geo.caps.map((c) => [c, VB_PAINT] as const),
  ] as const) {
    const o = new THREE.Mesh(gm, m);
    o.castShadow = m === VB_PAINT;
    o.receiveShadow = m === VB_PAINT;
    g.add(o);
  }
  const steel = mat("#c9cdd1", 0.3, 0.8);
  const seam = mat("#1b1d21", 0.7);
  for (const s of [-1, 1]) {
    const x = s * (PC_W + 0.01);
    // The luggage compartment's double sliding door: two leaves, their seams, the handles and the guide rail.
    mesh(new THREE.BoxGeometry(0.03, 2.05, 1.9), mat(col.door, 0.45, 0.25), g, x, 2.15, 3.15);
    mesh(new THREE.BoxGeometry(0.035, 2.05, 0.03), seam, g, x + s * 0.005, 2.15, 3.15);
    for (const dz of [-0.95, 0.95]) mesh(new THREE.BoxGeometry(0.035, 2.07, 0.03), seam, g, x + s * 0.005, 2.15, 3.15 + dz);
    for (const dz of [-0.12, 0.12]) mesh(new THREE.BoxGeometry(0.05, 0.3, 0.04), steel, g, x + s * 0.02, 2.1, 3.15 + dz);
    mesh(new THREE.BoxGeometry(0.06, 0.05, 2.3), steel, g, x + s * 0.02, 3.22, 3.15);
    // The generator room: three louvred grilles in light steel, each in a raised frame.
    const grille = new THREE.MeshStandardMaterial({ map: pcGrilleTex(), roughness: 0.45, metalness: 0.55 });
    const frameMat = mat("#9ba1a8", 0.4, 0.6);
    for (let k = 0; k < 3; k++) {
      const z = 7.4 + k * ((len - 10.4) / 2);
      const w = Math.min(3.4, (len - 10.4) / 2 - 0.6);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.0), grille);
      p.position.set(s * (PC_W + 0.02), 2.25, z);
      p.rotation.y = s * (Math.PI / 2);
      g.add(p);
      for (const dy of [-0.53, 0.53]) mesh(new THREE.BoxGeometry(0.05, 0.06, w + 0.12), frameMat, g, s * (PC_W + 0.02), 2.25 + dy, z);
      for (const dz of [-(w / 2 + 0.03), w / 2 + 0.03]) mesh(new THREE.BoxGeometry(0.05, 1.12, 0.06), frameMat, g, s * (PC_W + 0.02), 2.25, z + dz);
    }
    // The vestibule door at the far end, with its window.
    mesh(new THREE.BoxGeometry(0.03, 2.0, 0.85), mat(col.door, 0.45, 0.25), g, x, 2.1, len - 1.2);
    mesh(new THREE.BoxGeometry(0.035, 0.45, 0.45), PC_GLASS, g, x + s * 0.005, 2.55, len - 1.2);
  }
  // The train's name painted along the side above the grilles, Hindi then English, in the livery's lettering colour
  // (as on the power cars of named trains: painted on, not a board).
  if (name) {
    const letters = cachedTexture(`pc-letters|${name.en}|${name.hi}|${col.letters}`, 1024, 96, (c) => {
      c.clearRect(0, 0, 1024, 96);
      c.font = "700 44px 'Segoe UI', 'Nirmala UI', 'Noto Sans Devanagari', sans-serif";
      const text = `${name.hi}   ${name.en.toUpperCase()}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.save();
      c.translate(512, 50);
      c.scale(Math.min(1, 1000 / Math.max(1, c.measureText(text).width)), 1);
      c.lineWidth = 5;
      c.strokeStyle = "rgba(0,0,0,0.35)";
      c.strokeText(text, 0, 0);
      c.fillStyle = col.letters;
      c.fillText(text, 0, 0);
      c.restore();
    });
    const bw = Math.min(9, len - 8);
    const lm = new THREE.MeshStandardMaterial({ map: letters, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(bw, bw / 10.7), lm);
      pl.position.set(s * (PC_W + 0.025), 3.0, 7.2 + (len - 10.4) / 2);
      pl.rotation.y = s * (Math.PI / 2);
      pl.castShadow = false;
      g.add(pl);
    }
  }
  // Roof: the exhaust stacks over the generators, the radiator fans in their wells.
  const black = mat("#141517", 0.8);
  for (const z of [8.2, len - 6.2]) {
    mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.5, 12), black, g, 0.55, PC_ROOF + 0.18, z);
    mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12), mat("#3a3c40", 0.6, 0.5), g, 0.55, PC_ROOF + 0.44, z);
  }
  for (const z of [len * 0.5 - 1.4, len * 0.5 + 1.4]) {
    mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.08, 20), mat("#2a2c30", 0.7, 0.3), g, -0.2, PC_ROOF - 0.01, z);
    const blade = mesh(new THREE.BoxGeometry(1.3, 0.03, 0.14), mat("#55595f", 0.5, 0.6), g, -0.2, PC_ROOF + 0.04, z);
    blade.rotation.y = 0.6;
  }
  // Underneath: the fuel tank and the equipment, the two bogies.
  mesh(new THREE.BoxGeometry(2.4, 0.7, 5.5), mat("#2a2d31", 0.7, 0.3), g, 0, 0.78, len / 2);
  mesh(new THREE.BoxGeometry(2.0, 0.45, 2.4), mat("#3a3d42", 0.7, 0.3), g, 0, 0.82, len / 2 + 4.6);
  const frame = DARK();
  for (const z of [3.2, len - 3.2]) bogie(g, z, 2, 2.5, 0.46, frame, frame);
  return g;
}

// ---- BCN covered goods wagon ---------------------------------------------------------------------------------

type WgClass = "frame" | "side" | "roof";
const WG_SECTION: [number, number, WgClass][] = [
  [0, 1.25, "frame"],
  [1.5, 1.25, "frame"],
  [1.55, 1.32, "side"],
  [1.55, 3.78, "roof"],
  [1.45, 3.92, "roof"],
  [1.1, 4.02, "roof"],
  [0, 4.07, "roof"],
];
let wagonGeo: (ReturnType<typeof vbSweep> & { caps: THREE.BufferGeometry[] }) | null = null;

/**
 * The BCN covered wagon (10.7 m over the couplers), built in code: the box body with its curved roof, vertical ribs
 * along the sides, two sliding doors a side on their top rail with the lock bars, ribbed ends, the hand brake wheel,
 * the lettering, the centre sill, the centre buffer couplers and two freight bogies.
 */
export function buildWagon() {
  const len = WAGON.len;
  const z0 = 0.35;
  const z1 = len - 0.35;
  if (!wagonGeo) {
    const full = sectionRing(WG_SECTION);
    const made = vbSweep(
      [z0, z1].map((z) => ({ z, pts: full })),
      (_i, j) => {
        const k = sectionClass(WG_SECTION, j);
        return k === "frame" ? "#2a2c30" : k === "roof" ? "#4e2a1c" : "#6b3a26";
      },
      WG_SECTION.length,
    );
    wagonGeo = { ...made, caps: [vbCap(full, z0, z0 - 0.01, "#5c3020", WG_SECTION.length), vbCap(full, z1, z1 + 0.01, "#5c3020", WG_SECTION.length)] };
  }
  const g = new THREE.Group();
  for (const gm of [wagonGeo.body, ...wagonGeo.caps]) {
    const o = new THREE.Mesh(gm, VB_PAINT);
    o.castShadow = true;
    o.receiveShadow = true;
    g.add(o);
  }
  const rib = mat("#4e2a1c", 0.8);
  const door = mat("#74402a", 0.8);
  const steel = mat("#3a3d42", 0.6, 0.5);
  const doors: [number, number][] = [
    [2.0, 3.9],
    [6.8, 8.7],
  ];
  for (const s of [-1, 1]) {
    const x = s * 1.55;
    // Vertical ribs between the doors.
    for (let z = z0 + 0.25; z < z1 - 0.1; z += 0.62) if (!inRanges(z, doors.map(([a, b]) => [a - 0.1, b + 0.1] as [number, number]))) mesh(new THREE.BoxGeometry(0.08, 2.4, 0.1), rib, g, x + s * 0.04, 2.55, z);
    // The doors: a panel standing proud, its ribs, the top rail and the lock bars.
    for (const [a, b] of doors) {
      const mid = (a + b) / 2;
      mesh(new THREE.BoxGeometry(0.06, 2.3, b - a), door, g, x + s * 0.05, 2.5, mid);
      for (const dz of [-0.6, 0, 0.6]) mesh(new THREE.BoxGeometry(0.05, 2.25, 0.08), rib, g, x + s * 0.09, 2.5, mid + dz);
      mesh(new THREE.BoxGeometry(0.1, 0.08, b - a + 1.2), steel, g, x + s * 0.06, 3.7, mid);
      mesh(new THREE.BoxGeometry(0.1, 0.06, b - a + 0.6), steel, g, x + s * 0.06, 1.38, mid);
      mesh(new THREE.BoxGeometry(0.05, 1.6, 0.05), mat("#c9cdd1", 0.4, 0.7), g, x + s * 0.12, 2.5, b - 0.15);
    }
    // The lettering, low on the left of each side.
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 0.36),
      new THREE.MeshStandardMaterial({
        map: cachedTexture("bcna-letters", 256, 48, (c) => {
          c.fillStyle = "#6b3a26";
          c.fillRect(0, 0, 256, 48);
          c.fillStyle = "#f2f2f2";
          c.font = "800 22px system-ui, sans-serif";
          c.textBaseline = "middle";
          c.fillText("BCNA  CR 24081", 10, 25);
        }),
        roughness: 0.8,
      }),
    );
    p.position.set(x + s * 0.012, 1.75, 1.3);
    p.rotation.y = s * (Math.PI / 2);
    g.add(p);
  }
  // The ends: horizontal ribs, and the hand brake wheel on one.
  for (const z of [z0 - 0.04, z1 + 0.04]) for (let y = 1.6; y < 3.7; y += 0.42) mesh(new THREE.BoxGeometry(2.9, 0.08, 0.06), rib, g, 0, y, z);
  const wheel = mesh(new THREE.TorusGeometry(0.24, 0.025, 6, 18), mat("#1b1d21", 0.6, 0.5), g, 0.95, 2.2, z1 + 0.12);
  wheel.castShadow = false;
  mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), mat("#1b1d21", 0.6, 0.5), g, 0.95, 2.2, z1 + 0.05).rotation.x = Math.PI / 2;
  // The centre sill, the centre buffer couplers, the bogies.
  mesh(new THREE.BoxGeometry(0.5, 0.42, len - 0.4), DARK(), g, 0, 1.05, len / 2);
  for (const [z, dir] of [
    [z0, -1],
    [z1, 1],
  ] as const)
    mesh(new THREE.BoxGeometry(0.34, 0.28, 0.5), steel, g, 0, 1.0, z + dir * 0.25);
  for (const z of [1.9, 8.8]) bogie(g, z, 2, 2.0, 0.45, DARK(), DARK());
  return g;
}

// ---- Train 18 semi-high-speed set (Vande Bharat) ---------------------------------------------------------------

/** The two liveries: white with blue lines, orange with black lines. The window band is black on both. */
function t18Colors(livery: string) {
  return livery === "saffron"
    ? { body: "#f2741c", band: "#15171a", line: "#15171a", skirt: "#2a2d31", roof: "#d3d6d9", door: "#e0661a", glassBand: "#0c0f12" }
    : { body: "#fbfbfc", band: "#1f4fa8", line: "#1f4fa8", skirt: "#2a2d31", roof: "#e9ebee", door: "#eceef0", glassBand: "#0c0f12" };
}

function t18Label(label: string, livery: string) {
  return cachedTexture(`t18-code|${label}|${livery}`, 128, 48, (c) => {
    c.fillStyle = t18Colors(livery).band;
    c.fillRect(0, 0, 128, 48);
    centreText(c, label, 64, 26, 26, "#ffffff", 120);
  });
}

/**
 * The carbody section, right half from the middle of the underside round to the middle of the roof: the skirt, the
 * flat side with the lower line, the black window band, the upper line, the curved shoulder and the roof. Each
 * point's class is the paint of the strip from it to the next point.
 */
type VbClass = "skirt" | "low" | "stripe" | "mid" | "band" | "line" | "upper" | "roof";
const VB_SECTION: [number, number, VbClass][] = [
  [0, 0.62, "skirt"],
  [1.42, 0.62, "skirt"],
  [1.57, 0.7, "skirt"],
  [1.62, 0.86, "skirt"],
  [1.62, 1.05, "low"],
  [1.62, 1.5, "stripe"],
  [1.62, 1.74, "mid"],
  [1.62, 1.96, "band"],
  [1.612, 2.8, "line"],
  [1.6, 2.9, "upper"],
  [1.56, 3.25, "upper"],
  [1.47, 3.55, "roof"],
  [1.3, 3.8, "roof"],
  [1.02, 3.95, "roof"],
  [0.62, 4.03, "roof"],
  [0, 4.07, "roof"],
];
const VB_W = 1.62;
const VB_Y0 = 0.62;
const VB_Y1 = 4.07;
/** The nose's length, tip to full section. */
const VB_NOSE = 4.8;
/** The nose's shape along its length (u: 0 at the tip, 1 at the full section): top, half width. */
const VB_U = [0, 0.12, 0.3, 0.55, 0.8, 1];
const VB_TOP = [1.42, 1.95, 2.5, 3.2, 3.85, VB_Y1];
const VB_HALF = [0.62, 1.05, 1.38, 1.55, 1.61, VB_W];
/** The windscreen runs over the top of the nose between these points (u). */
const VB_SCREEN: [number, number] = [0.42, 0.8];

/** A smooth curve through a table (Catmull-Rom). */
function vbCurve(xs: number[], ys: number[], x: number) {
  let k = 0;
  while (k < xs.length - 2 && x > xs[k + 1]) k++;
  const t = Math.max(0, Math.min(1, (x - xs[k]) / (xs[k + 1] - xs[k])));
  const p0 = ys[Math.max(0, k - 1)];
  const p1 = ys[k];
  const p2 = ys[k + 1];
  const p3 = ys[Math.min(ys.length - 1, k + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/** The full section at the nose position u (1: the car's own section), as a closed ring of points. */
function vbRing(u: number): [number, number][] {
  const top = vbCurve(VB_U, VB_TOP, u);
  const half = vbCurve(VB_U, VB_HALF, u);
  // The underside rises towards the tip.
  const bottom = VB_Y0 + 0.38 * Math.pow(1 - u, 3);
  const right = VB_SECTION.map(([x, y]) => [(x * half) / VB_W, bottom + ((y - VB_Y0) / (VB_Y1 - VB_Y0)) * (top - bottom)] as [number, number]);
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}

/** The class of strip j of a full ring. */
function vbClass(j: number): VbClass {
  const n = VB_SECTION.length;
  return VB_SECTION[j < n - 1 ? j : 2 * n - 3 - j][2];
}

type VbPaint = string | "glass" | "screen" | "hole";

/**
 * A surface swept through rings (one per z), painted strip by strip: smooth normals, a flat colour per cell, and the
 * cells that are glass (windows) or windscreen gathered into geometries of their own, set in by 3 cm; "hole" cells
 * are left open. half: the points in the section's right half (its first and last are the middles of the underside
 * and the roof). Shared by the Vande Bharat and the Mumbai local.
 */
function vbSweep(rings: { z: number; pts: [number, number][] }[], paint: (i: number, j: number, cx: number, cy: number, cz: number) => VbPaint, half = VB_SECTION.length) {
  const R = rings.length;
  const M = rings[0].pts.length;
  const P = (i: number, j: number) => new THREE.Vector3(rings[i].pts[j][0], rings[i].pts[j][1], rings[i].z);
  // Smooth normals: across the ring and along the sweep, pointing away from the section's middle.
  const N: THREE.Vector3[][] = [];
  for (let i = 0; i < R; i++) {
    N.push([]);
    const midY = (rings[i].pts[0][1] + rings[i].pts[half - 1][1]) / 2;
    for (let j = 0; j < M; j++) {
      const a = P(i, Math.max(0, j - 1));
      const b = P(i, Math.min(M - 1, j + 1));
      const c = P(Math.max(0, i - 1), j);
      const d = P(Math.min(R - 1, i + 1), j);
      const n = new THREE.Vector3().crossVectors(b.sub(a), d.sub(c)).normalize();
      const p = P(i, j);
      if (n.x * p.x + n.y * (p.y - midY) < 0) n.negate();
      N[i].push(n);
    }
  }
  const out = { body: { p: [] as number[], n: [] as number[], c: [] as number[] }, glass: { p: [] as number[], n: [] as number[] }, screen: { p: [] as number[], n: [] as number[] } };
  const col = new THREE.Color();
  for (let i = 0; i < R - 1; i++)
    for (let j = 0; j < M - 1; j++) {
      const q = [
        [i, j],
        [i, j + 1],
        [i + 1, j + 1],
        [i + 1, j],
      ];
      const pts = q.map(([a, b]) => P(a, b));
      const ns = q.map(([a, b]) => N[a][b]);
      const cx = (pts[0].x + pts[2].x) / 2;
      const cy = (pts[0].y + pts[2].y) / 2;
      const cz = (pts[0].z + pts[2].z) / 2;
      const what = paint(i, j, cx, cy, cz);
      if (what === "hole") continue;
      // Two triangles, wound to face outwards.
      const face = new THREE.Vector3().crossVectors(pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[0]));
      const order = face.dot(ns[0]) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      const set = what === "glass" || what === "screen" ? out[what] : out.body;
      if (what !== "glass" && what !== "screen") col.set(what);
      for (const k of order) {
        const inset = set === out.body ? 0 : -0.03;
        set.p.push(pts[k].x + ns[k].x * inset, pts[k].y + ns[k].y * inset, pts[k].z + ns[k].z * inset);
        set.n.push(ns[k].x, ns[k].y, ns[k].z);
        if (set === out.body) out.body.c.push(col.r, col.g, col.b);
      }
    }
  const geo = (s: { p: number[]; n: number[]; c?: number[] }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(s.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(s.n, 3));
    if (s.c) g.setAttribute("color", new THREE.Float32BufferAttribute(s.c, 3));
    g.userData.shared = true;
    return g;
  };
  return { body: geo(out.body), glass: geo(out.glass), screen: geo(out.screen) };
}

/** A ring closed by a shallow cone to a point ahead of (or behind) it: the nose tip, the car ends. */
function vbCap(pts: [number, number][], z: number, tipZ: number, color: string, half = VB_SECTION.length) {
  const midY = (pts[0][1] + pts[half - 1][1]) / 2;
  const p: number[] = [];
  const c: number[] = [];
  const col = new THREE.Color(color);
  for (let j = 0; j < pts.length - 1; j++) {
    const tri = [
      [0, midY, tipZ],
      [pts[j][0], pts[j][1], z],
      [pts[j + 1][0], pts[j + 1][1], z],
    ];
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...tri[1]).sub(new THREE.Vector3(...tri[0])), new THREE.Vector3(...tri[2]).sub(new THREE.Vector3(...tri[0])));
    if (n.z * (tipZ - z) < 0) [tri[1], tri[2]] = [tri[2], tri[1]];
    for (const v of tri) {
      p.push(...v);
      c.push(col.r, col.g, col.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  g.userData.shared = true;
  return g;
}

/** Painted car bodies: one material for every car of every set (the colours are in the vertices). */
const VB_PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.3 });
const VB_SCREEN_GLASS = new THREE.MeshStandardMaterial({ color: "#0b131b", roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide });
const vbGeos = new Map<string, ReturnType<typeof vbSweep> & { caps: THREE.BufferGeometry[] }>();

/** Windows (z from, z to) and doors along a car body running from z0 to z1. */
function vbOpenings(z0: number, z1: number, driving: boolean) {
  const doors: [number, number][] = driving ? [[z0 + 0.25, z0 + 1.05], [z1 - 1.45, z1 - 0.35]] : [[z0 + 0.35, z0 + 1.45], [z1 - 1.45, z1 - 0.35]];
  const from = doors[0][1] + 0.6;
  const to = doors[1][0] - 0.6;
  const n = Math.floor((to - from + 0.38) / 1.93);
  const start = to - (n * 1.55 + (n - 1) * 0.38);
  const windows: [number, number][] = [];
  for (let k = 0; k < n; k++) windows.push([start + k * 1.93, start + k * 1.93 + 1.55]);
  return { doors, windows };
}

/** The body of one car (and, for a driving car, its nose), built once per livery and kind. */
function vbBody(livery: string, driving: boolean) {
  const key = `${livery}|${driving}`;
  const hit = vbGeos.get(key);
  if (hit) return hit;
  const col = t18Colors(livery);
  const z0 = driving ? VB_NOSE : 0.2;
  const z1 = 23.8;
  const { doors, windows } = vbOpenings(z0, z1, driving);
  const stations = [...new Set([z0, z1, ...doors.flat(), ...windows.flat()])].sort((a, b) => a - b);
  const section = vbRing(1);
  const inAny = (z: number, list: [number, number][]) => list.some(([a, b]) => z > a && z < b);
  const body = vbSweep(
    stations.map((z) => ({ z, pts: section })),
    (_i, j, _cx, _cy, cz) => {
      const k = vbClass(j);
      const door = inAny(cz, doors);
      if (k === "band") return inAny(cz, windows) ? "glass" : col.glassBand;
      if (door && (k === "low" || k === "mid" || k === "upper")) return col.door;
      return k === "skirt" ? col.skirt : k === "stripe" || k === "line" ? col.line : k === "roof" ? col.roof : col.body;
    },
  );
  const caps = [vbCap(section, z1, z1 + 0.05, col.door)];
  if (!driving) caps.push(vbCap(section, z0, z0 - 0.05, col.door));
  const made = { ...body, caps };
  vbGeos.set(key, made);
  return made;
}

/** The nose: lofted through 28 sections from the tip to the full section, the windscreen over its top. */
function vbNose(livery: string) {
  const key = `${livery}|nose`;
  const hit = vbGeos.get(key);
  if (hit) return hit;
  const col = t18Colors(livery);
  const us = Array.from({ length: 28 }, (_, k) => Math.pow(k / 27, 1.25));
  const rings = us.map((u) => ({ z: u * VB_NOSE, pts: vbRing(u) }));
  const made = vbSweep(rings, (i, j, cx) => {
    const u = (us[i] + us[i + 1]) / 2;
    const half = vbCurve(VB_U, VB_HALF, u);
    const screen = u >= VB_SCREEN[0] && u <= VB_SCREEN[1];
    switch (vbClass(j)) {
      case "skirt":
        return col.skirt;
      // The livery colour sweeps down over the lower nose; the black surround wraps the windscreen.
      case "low":
        return u < 0.62 ? col.line : col.body;
      case "stripe":
        return col.line;
      case "mid":
        return u < 0.38 ? col.line : col.body;
      case "band":
        return u < 0.3 ? col.body : col.glassBand;
      case "line":
        return u < 0.92 ? col.glassBand : col.line;
      case "upper":
        return screen ? col.glassBand : col.body;
      case "roof":
        if (screen) return Math.abs(cx) < 0.66 * half ? "screen" : col.glassBand;
        return u < VB_SCREEN[0] ? col.body : col.roof;
    }
  });
  const nose = { ...made, caps: [vbCap(rings[0].pts, 0, -0.14, col.line)] };
  vbGeos.set(key, nose);
  return nose;
}

/**
 * One car of the set, front at z = 0, built from the carbody section: the black window band with the windows cut
 * in (tinted glass, passengers inside), plug doors at the ends, the lines below and above the windows, the skirt,
 * the roof with its air-conditioning fairings, a sealed gangway to the next car. Driving cars carry the lofted nose
 * with the wraparound windscreen, the cab behind it (crewed in the leading car), the LED headlights.
 */
function buildT18Car(livery: string, driving: boolean, label: string, panto: boolean, crew = true) {
  const g = new THREE.Group();
  const col = t18Colors(livery);
  const len = 24;
  const z0 = driving ? VB_NOSE : 0.2;
  const b = vbBody(livery, driving);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = g) => {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = m === VB_PAINT;
    o.receiveShadow = m === VB_PAINT;
    parent.add(o);
    return o;
  };
  add(b.body, VB_PAINT);
  add(b.glass, COACH_GLASS);
  for (const c of b.caps) add(c, VB_PAINT);
  // The sealed gangway, the roof fairings and the bogies.
  mesh(new THREE.BoxGeometry(2.5, 3.0, 0.42), mat("#1a1d21", 0.9), g, 0, 2.3, len);
  const roof = mat(col.roof, 0.4, 0.4);
  for (const z of driving ? [9, 18.5] : [5.5, 18.5]) mesh(new THREE.BoxGeometry(2.1, 0.22, 3.4), roof, g, 0, VB_Y1 + 0.08, z);
  const frame = DARK();
  for (const z of [3.6, len - 3.6]) bogie(g, z, 2, 2.6, 0.46, frame, frame);
  if (panto) pantograph(g, 12, VB_Y1 + 0.12, true);
  for (const s of [-1, 1]) sidePlate(g, t18Label(label, livery), 0.9, 0.3, s * (VB_W + 0.012), 3.12, driving ? 7.4 : len - 3, s);
  // The passengers, seated by the windows (the inside raised to the set's higher floor).
  const inside = new THREE.Group();
  inside.position.set(0, 0.22, driving ? z0 + 1.2 : 0);
  coachInside(inside, driving ? len - z0 - 1.4 : len, "cc", `${label}|${livery}`);
  g.add(inside);
  if (driving) {
    // The nose: kept whole and named, so the cab view hides it.
    const nose = new THREE.Group();
    nose.userData.keep = true;
    nose.name = "nose";
    g.add(nose);
    const n = vbNose(livery);
    add(n.body, VB_PAINT, nose);
    add(n.screen, VB_SCREEN_GLASS, nose).castShadow = false;
    for (const c of n.caps) add(c, VB_PAINT, nose);
    // The cab behind the windscreen: its front wall under the glass, the desk, the crew.
    cabRoom(nose, { front: 2.9, dir: -1, width: 2.2, floor: 1.65, top: 3.28, depth: VB_NOSE - 2.95, deskTop: 2.6, crewFloor: 1.65, manned: crew });
    // LED headlights on the nose tip, the coupler cover's grille between them.
    for (const s of [-1, 1]) {
      const lamp = mesh(new THREE.BoxGeometry(0.3, 0.06, 0.04), LAMP(), nose, s * 0.36, 1.3, -0.06);
      lamp.rotation.y = s * 0.25;
      lamp.userData.lamp = true;
    }
    mesh(new THREE.BoxGeometry(0.7, 0.06, 0.04), mat("#0c0f12", 0.6), nose, 0, 1.1, -0.1);
  }
  return g;
}

/** The 16-car set: driving cars at both ends (the rear one turned round), pantographs on two cars. */
export function buildTrainset(livery: string) {
  const g = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const driving = i === 0 || i === 15;
    const label = driving ? "DTC" : `C${i}`;
    // Crew in the leading cab only; the far driving car's cab is empty.
    const car = buildT18Car(livery, driving, label, i === 2 || i === 13, i === 0);
    if (i === 15) {
      car.rotation.y = Math.PI;
      car.position.z = 16 * 24;
      car.getObjectByName("nose")!.name = "nose-rear";
    } else car.position.z = i * 24;
    g.add(car);
  }
  return mergeStatic(g);
}

// ---- Mumbai local (EMU) ------------------------------------------------------------------------------------------

/**
 * The suburban car's section, right half from the middle of the underside to the middle of the roof: the
 * underframe edge, the maroon line along the bottom, the coloured band under the windows, the window band, the
 * upper side, the shoulder and the roof. Each point's class paints the strip from it to the next point.
 */
type EmuClass = "under" | "maroon" | "low" | "band" | "mid" | "win" | "upper" | "roof";
const EMU_SECTION: [number, number, EmuClass][] = [
  [0, 1.0, "under"],
  [1.74, 1.0, "under"],
  [1.83, 1.08, "maroon"],
  [1.83, 1.24, "low"],
  [1.83, 1.44, "band"],
  [1.83, 1.74, "mid"],
  [1.83, 1.92, "win"],
  [1.826, 2.78, "upper"],
  [1.82, 3.4, "upper"],
  [1.78, 3.68, "roof"],
  [1.62, 3.95, "roof"],
  [1.3, 4.14, "roof"],
  [0.75, 4.26, "roof"],
  [0, 4.3, "roof"],
];
const EMU_HALF = EMU_SECTION.length;
/** The window band in the side (the "win" stretch of the section): the openings cut through the body and the room. */
const EMU_WIN_LO = 1.92;
const EMU_WIN_HI = 2.78;
const EMU_W = 1.83;
const EMU_ROOF = 4.3;
/** The doorway tops and the floor (the doorways are open, as on every Mumbai local). */
const EMU_DOOR_TOP = 3.4;
const EMU_FLOOR = 1.2;

/** Band colours by the kind of car: purple, green for the ladies' cars, gold for first class. */
const EMU_BAND: Record<string, string> = { general: "#6e2a6a", motor: "#6e2a6a", ladies: "#2f8f4e", first: "#c8961e" };
const EMU_BODY = "#ebe8e1";
const EMU_ROOF_C = "#a9adb2";
const EMU_UNDER = "#25272c";
const EMU_MAROON = "#5a1f2a";

/** A section ring scaled across and, above the shoulder, pulled down (the rounded edge of the cab front). */
function emuRing(sx: number, roofK: number): [number, number][] {
  const right = EMU_SECTION.map(([x, y]) => [x * sx, y > 3.4 ? 3.4 + (y - 3.4) * roofK : y] as [number, number]);
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
}
function emuClass(j: number): EmuClass {
  return EMU_SECTION[j < EMU_HALF - 1 ? j : 2 * EMU_HALF - 3 - j][2];
}

/** Doorways (three a side) and windows along a car of length len; a driving car keeps its first 2.4 m for the cab. */
function emuOpenings(len: number, driving: boolean) {
  const doors = [0.83, 0.5, 0.17].map((u) => 0.3 + (len - 0.6) * (1 - u)).map((z) => [z - 0.65, z + 0.65] as [number, number]);
  const windows: [number, number][] = [];
  const gaps: [number, number][] = [
    [driving ? 2.5 : 0.5, doors[0][0]],
    [doors[0][1], doors[1][0]],
    [doors[1][1], doors[2][0]],
    [doors[2][1], len - 0.5],
  ];
  for (const [a, b] of gaps) {
    const room = b - a - 0.5;
    const n = Math.max(1, Math.floor((room + 0.3) / 1.35));
    const w = Math.min(1.05, (room - (n - 1) * 0.3) / n);
    const start = (a + b) / 2 - (n * w + (n - 1) * 0.3) / 2;
    for (let k = 0; k < n; k++) windows.push([start + k * (w + 0.3), start + k * (w + 0.3) + w]);
  }
  // The motorman's side window.
  if (driving) windows.push([0.95, 1.85]);
  return { doors, windows };
}

const emuGeos = new Map<string, ReturnType<typeof vbSweep> & { caps: THREE.BufferGeometry[] }>();

/** One car's body: open doorways and barred windows cut in, the livery in its vertices. Built once per kind. */
function emuBody(kind: string, driving: boolean, len: number) {
  const key = `${kind}|${driving}|${len}`;
  const hit = emuGeos.get(key);
  if (hit) return hit;
  const z0 = driving ? 0.9 : 0.06;
  const z1 = len - 0.06;
  const { doors, windows } = emuOpenings(len, driving);
  const inAny = (z: number, list: [number, number][]) => list.some(([a, b]) => z > a && z < b);
  const ring = emuRing(1, 1);
  const stations = [...new Set([z0, z1, ...doors.flat(), ...windows.flat()].filter((z) => z >= z0 && z <= z1))].sort((a, b) => a - b);
  // The driving car's front: four rings easing the section in towards the cab face.
  const front = driving
    ? [
        { z: 0.06, pts: emuRing(0.95, 0.55) },
        { z: 0.25, pts: emuRing(0.975, 0.75) },
        { z: 0.5, pts: emuRing(0.992, 0.9) },
      ]
    : [];
  const rings = [...front, ...stations.map((z) => ({ z, pts: ring }))];
  const made = vbSweep(
    rings,
    (_i, j, _cx, _cy, cz) => {
      const k = emuClass(j);
      if (inAny(cz, doors) && k !== "under" && k !== "maroon" && k !== "roof") return "hole";
      if (k === "win" && inAny(cz, windows)) return "hole";
      return k === "under" ? EMU_UNDER : k === "maroon" ? EMU_MAROON : k === "band" ? EMU_BAND[kind] ?? EMU_BAND.general : k === "roof" ? EMU_ROOF_C : EMU_BODY;
    },
    EMU_HALF,
  );
  const caps = [vbCap(ring, z1, z1 + 0.02, "#c9cdd1", EMU_HALF)];
  if (!driving) caps.push(vbCap(ring, z0, z0 - 0.02, "#c9cdd1", EMU_HALF));
  const out = { ...made, caps };
  emuGeos.set(key, out);
  return out;
}

/**
 * The Mumbai local, built in code: cars of len metres from the leading cab (front at z = 0), each with its suburban
 * section, three open doorways a side with the door frames, the step and a grab pole, barred open windows, the
 * passengers seated and standing inside, roof ventilators, pantographs on the motor cars, bogies and underframe
 * boxes. The driving cars at both ends carry the cab front: split windscreens with the cab behind (crewed at the
 * front), the destination board, the yellow lower front with its headlights, buffers and coupler. The leading car
 * is the "nose", hidden from the driver's seat.
 */
export function buildEmuSet(kinds: string[], len: number, board: THREE.Texture) {
  const g = new THREE.Group();
  const frameMat = mat("#d9d6cf", 0.5, 0.2);
  const steel = mat("#c9cdd1", 0.3, 0.8);
  const dark = mat("#1b1d21", 0.9);
  const ceiling = mat("#d6d0c2", 0.8);
  const stepMat = new THREE.MeshStandardMaterial({ color: "#cfc6b0", roughness: 0.9, emissive: "#5c5546" });
  const vent = mat("#8f949a", 0.5, 0.5);
  const under = mat(EMU_UNDER, 0.8, 0.3);
  kinds.forEach((kind, i) => {
    const driving = i === 0 || i === kinds.length - 1;
    const car = new THREE.Group();
    const b = emuBody(kind, driving, len);
    for (const geo of [b.body, ...b.caps]) {
      const o = new THREE.Mesh(geo, EMU_PAINT);
      o.castShadow = true;
      o.receiveShadow = true;
      car.add(o);
    }
    const { doors, windows } = emuOpenings(len, driving);
    for (const s of [-1, 1]) {
      const x = s * EMU_W;
      // The doorways: frame posts and header, the step at the floor, the grab pole in the middle. All stop a little
      // inside the body's skin: flush with it (the maroon strip under the doorway, the skin round the opening) the two
      // surfaces fought over the same pixels and the step flickered in stripes as the train moved.
      for (const [a, z] of doors) {
        const mid = (a + z) / 2;
        for (const e of [a, z]) mesh(new THREE.BoxGeometry(0.47, EMU_DOOR_TOP - EMU_FLOOR, 0.06), frameMat, car, s * (EMU_W - 0.255), (EMU_DOOR_TOP + EMU_FLOOR) / 2, e);
        mesh(new THREE.BoxGeometry(0.47, 0.1, z - a), frameMat, car, s * (EMU_W - 0.255), EMU_DOOR_TOP, mid);
        // The step: the floor carried out to the doorway, in the inside's colour, its edge 3 cm inside the skin.
        const step = mesh(new THREE.BoxGeometry(0.47, 0.06, z - a), stepMat, car, s * (EMU_W - 0.265), EMU_FLOOR - 0.04, mid);
        step.receiveShadow = false;
        step.castShadow = false;
        step.userData.keep = true;
        mesh(new THREE.CylinderGeometry(0.025, 0.025, EMU_DOOR_TOP - EMU_FLOOR - 0.1, 6), steel, car, x - s * 0.08, (EMU_DOOR_TOP + EMU_FLOOR) / 2, mid);
      }
      // The windows: open, with two horizontal bars and a dark frame round each.
      for (const [a, z] of windows) {
        const w = z - a;
        for (const y of [2.18, 2.48]) mesh(new THREE.BoxGeometry(0.03, 0.03, w), steel, car, x - s * 0.02, y, (a + z) / 2);
        mesh(new THREE.BoxGeometry(0.02, 0.05, w + 0.08), dark, car, x + s * 0.005, 2.8, (a + z) / 2);
      }
    }
    // Inside: the passengers (seated by the windows, standing in the aisle and the doorways) under a ceiling.
    const inside = new THREE.Group();
    inside.position.z = driving ? 2.4 : 0;
    // Open across at the doorways, so you see out of the doorway opposite.
    const off = inside.position.z;
    coachInside(
      inside,
      driving ? len - 2.4 : len,
      "emu",
      `emu${i}|${kind}`,
      doors.map(([a, b]) => [a - off - 0.05, b - off + 0.05] as [number, number]),
      windows.filter(([a]) => a - off > 0.7).map(([a, b]) => [a - off, b - off] as [number, number]),
    );
    car.add(inside);
    mesh(new THREE.BoxGeometry(3.3, 0.12, len - (driving ? 2.6 : 0.6)), ceiling, car, 0, 3.05, driving ? (len + 2.5) / 2 : len / 2);
    // A solid floor the whole length, wall to wall: the end doorways stand over the bogies, and without it the wheels
    // showed black through the floor there.
    const floor = mesh(new THREE.BoxGeometry(3.56, 0.08, len - (driving ? 2.4 : 0.3)), stepMat, car, 0, 1.13, driving ? (len + 2.3) / 2 : len / 2);
    floor.castShadow = false;
    floor.receiveShadow = false;
    floor.userData.keep = true;
    // Roof ventilators, and the pantograph on the motor cars.
    for (const z of [len * 0.2, len * 0.4, len * 0.6, len * 0.8]) {
      if (kind === "motor" && Math.abs(z - 5) < 2) continue;
      mesh(new THREE.BoxGeometry(0.8, 0.16, 1.1), vent, car, 0, EMU_ROOF + 0.06, z);
    }
    if (kind === "motor") {
      mesh(new THREE.BoxGeometry(2.0, 0.12, 2.6), vent, car, 0, EMU_ROOF - 0.02, 5);
      pantograph(car, 5, EMU_ROOF + 0.05, true);
    }
    // Bogies and the underframe: traction gear under the motor cars, tanks and boxes under the rest.
    const frame = DARK();
    for (const z of [2.8, len - 2.8]) bogie(car, z, 2, 2.5, 0.46, frame, frame);
    mesh(new THREE.BoxGeometry(2.6, 0.55, kind === "motor" ? 8.5 : 6), under, car, 0, 0.72, len / 2);
    if (i > 0) coupling(g, i * len, true);
    if (driving) {
      const end = new THREE.Group();
      emuCabFront(end, board, i === 0, EMU_BAND[kind] ?? EMU_BAND.general);
      car.add(end);
    }
    if (i === kinds.length - 1 && i > 0) {
      // The rear driving car is turned round.
      car.rotation.y = Math.PI;
      car.position.z = (i + 1) * len;
    } else car.position.z = i * len;
    if (i === 0) {
      // Kept apart as one group (the cab view hides it), but merged inside: about 200 draw calls otherwise. The
      // pantograph, the floor and the rooms stay their own (kept).
      car.name = "nose";
      mergeStatic(car);
      car.userData.keep = true;
    }
    g.add(car);
  });
  return mergeStatic(g);
}

/** The local's bodies, painted in their vertices and drawn from both sides: seen up through an open doorway or a
 * window, the inside of the walls and roof shows (one-sided, they let the outside show straight through). */
const EMU_PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3, side: THREE.DoubleSide });

/**
 * The cab front of a driving car (its face at z = 0.06), as on today's Mumbai locals: two big windscreens in a black
 * glazing surround that runs up to the LED destination board, the single headlight in its pod on the roof edge,
 * white and red marker lamps at the corners, the yellow lower front crossed by the car's band and the maroon line,
 * grab rails and footsteps, the anti-climber, the centre coupler (no side buffers) and the skirt below.
 */
function emuCabFront(g: THREE.Group, board: THREE.Texture, leading: boolean, band: string) {
  const manned = leading;
  // The face, with the two windscreens cut out of it.
  const outline = emuRing(0.95, 0.55);
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const s of [-1, 1]) {
    const hole = new THREE.Path();
    const x0 = s < 0 ? -1.5 : 0.07;
    hole.moveTo(x0, 2.4);
    hole.lineTo(x0 + 1.43, 2.4);
    hole.lineTo(x0 + 1.43, 3.35);
    hole.lineTo(x0, 3.35);
    hole.lineTo(x0, 2.4);
    shape.holes.push(hole);
  }
  const face = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(EMU_BODY, 0.45, 0.25));
  face.position.z = 0.06;
  // The outline is symmetric: turned round, it faces forward.
  face.rotation.y = Math.PI;
  g.add(face);
  const black = mat("#0d0f12", 0.35, 0.4);
  // The glass, and the black glazing surround: the band above (with the destination board), the strip below, the
  // centre pillar and the sides.
  for (const s of [-1, 1]) {
    const gl = mesh(new THREE.PlaneGeometry(1.43, 0.95), EMD_GLASS, g, s * 0.785, 2.875, 0.12);
    gl.rotation.y = Math.PI;
    gl.castShadow = false;
    const wiper = mesh(new THREE.BoxGeometry(0.03, 0.75, 0.02), mat("#111", 0.6), g, s * 0.785 - 0.3, 2.75, 0.03);
    wiper.rotation.z = s * 0.5;
    mesh(new THREE.BoxGeometry(0.12, 1.05, 0.04), black, g, s * 1.55, 2.875, 0.035);
  }
  mesh(new THREE.BoxGeometry(0.14, 1.0, 0.04), black, g, 0, 2.875, 0.035);
  mesh(new THREE.BoxGeometry(3.22, 0.62, 0.04), black, g, 0, 3.66, 0.035);
  mesh(new THREE.BoxGeometry(3.22, 0.08, 0.04), black, g, 0, 2.36, 0.035);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.34), new THREE.MeshStandardMaterial({ map: board, roughness: 0.5, emissive: "#ff8c1a", emissiveIntensity: 0.15, emissiveMap: board }));
  b.position.set(0, 3.68, 0.005);
  b.rotation.y = Math.PI;
  g.add(b);
  cabRoom(g, { front: 0.2, dir: -1, width: 3.0, floor: 1.35, top: 3.45, depth: 2.1, deskTop: 2.3, crewFloor: 1.3, manned });
  // The headlight in its pod on the roof edge, and the horn beside it.
  mesh(new THREE.BoxGeometry(0.62, 0.26, 0.34), black, g, 0, 4.02, 0.12);
  mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 18), mat("#2a2c30", 0.4, 0.6), g, 0, 4.02, -0.06).rotation.x = Math.PI / 2;
  const head = mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.04, 18), LAMP(), g, 0, 4.02, -0.08);
  head.rotation.x = Math.PI / 2;
  head.userData.lamp = true;
  mesh(new THREE.CylinderGeometry(0.06, 0.025, 0.38, 10), STEEL(), g, 0.62, 4.06, 0.3).rotation.x = -Math.PI / 2;
  if (leading) {
    const hg = new THREE.Sprite(new THREE.SpriteMaterial({ map: TAIL_GLOW.map, color: 0xfff2c0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    hg.scale.set(1.2, 1.2, 1);
    hg.position.set(0, 4.02, -0.25);
    // Lit only in the dark with HEAD on (the scene's headlight update finds it by this flag).
    hg.userData.headGlow = true;
    g.add(hg);
  }
  // The lower front: yellow, crossed by the car's band and the maroon line, the marker lamps at the corners.
  mesh(new THREE.BoxGeometry(3.3, 0.57, 0.045), mat("#f2c200", 0.45, 0.2), g, 0, 2.045, 0.035);
  mesh(new THREE.BoxGeometry(3.3, 0.3, 0.045), mat(band, 0.45, 0.2), g, 0, 1.6, 0.035);
  mesh(new THREE.BoxGeometry(3.3, 0.16, 0.045), mat(EMU_MAROON, 0.5, 0.2), g, 0, 1.16, 0.035);
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(0.5, 0.2, 0.05), black, g, s * 1.25, 2.05, 0.0);
    for (const [dx, c] of [
      [0.12, 0xfff4cf],
      [-0.12, 0xff3b30],
    ] as [number, number][]) {
      const m = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.04, 14), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }), g, s * (1.25 + dx), 2.05, -0.04);
      m.rotation.x = Math.PI / 2;
    }
    // Grab rails beside the windscreens, footsteps under the front.
    mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.2, 6), mat("#d9dcdf", 0.3, 0.8), g, s * 1.67, 2.8, -0.05);
    mesh(new THREE.BoxGeometry(0.42, 0.05, 0.22), mat("#2b2e33", 0.6, 0.5), g, s * 1.2, 0.82, -0.12);
  }
  // The anti-climber, the centre coupler, the skirt.
  const steel = mat("#3a3d42", 0.5, 0.6);
  mesh(new THREE.BoxGeometry(2.4, 0.36, 0.22), steel, g, 0, 1.0, -0.05);
  for (const y of [0.92, 1.0, 1.08]) mesh(new THREE.BoxGeometry(2.3, 0.03, 0.05), mat("#55595f", 0.5, 0.6), g, 0, y, -0.18);
  mesh(new THREE.BoxGeometry(0.34, 0.26, 0.55), steel, g, 0, 0.84, -0.3);
  mesh(new THREE.BoxGeometry(0.5, 0.36, 0.14), mat("#1b1d21", 0.5, 0.6), g, 0, 0.84, -0.6);
  mesh(new THREE.BoxGeometry(2.9, 0.34, 0.06), mat("#2b2e33", 0.6, 0.5), g, 0, 0.6, -0.02);
}

/** The roof headlights and lamps of a loco, so the scene can light them at night or in tunnels. */
export function lampMeshes(o: THREE.Object3D) {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => {
    if (m.userData.lamp) out.push(m as THREE.Mesh);
  });
  return out;
}

/**
 * A locomotive-hauled train from a rake: the engine at the front (local z = 0), the coaches behind it.
 * dest is written on the coach boards.
 */
// The WAP-7 model's own pantographs are part of its roof geometry and cannot move: everything above ROOF_CUT is
// cut off (once per model geometry, shared by every copy) and two animated pantographs go where they were.
const ROOF_CUT = 4.3;
const cutGeos = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
let modelPantoZ: [number, number] | null = null;

function cutRoof(geo: THREE.BufferGeometry, toModel: THREE.Matrix4, zs: number[]) {
  const pos = geo.attributes.position;
  const index = geo.index ? Array.from(geo.index.array as ArrayLike<number>) : Array.from({ length: pos.count }, (_, i) => i);
  const v = new THREE.Vector3();
  const ys = new Float32Array(pos.count);
  const zz = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
    ys[i] = v.y;
    zz[i] = v.z;
  }
  const kept: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    if (tri.some((i) => ys[i] > ROOF_CUT)) {
      for (const i of tri) if (ys[i] > ROOF_CUT) zs.push(zz[i]);
    } else kept.push(...tri);
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) out.setAttribute(name, attr);
  out.setIndex(kept);
  out.userData.shared = true;
  return out;
}

function swapPantographs(m: THREE.Object3D, len: number) {
  m.updateMatrixWorld(true);
  const inv = m.matrixWorld.clone().invert();
  const zs: number[] = [];
  m.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    let cut = cutGeos.get(me.geometry);
    if (!cut) {
      cut = cutRoof(me.geometry, new THREE.Matrix4().multiplyMatrices(inv, me.matrixWorld), zs);
      cutGeos.set(me.geometry, cut);
    }
    me.geometry = cut;
  });
  if (!modelPantoZ) {
    const mean = (list: number[], fallback: number) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : fallback);
    modelPantoZ = [mean(zs.filter((z) => z < len / 2), 3.6), mean(zs.filter((z) => z >= len / 2), len - 3.6)];
  }
  // Both rise to the wire together and fold down together.
  pantograph(m, modelPantoZ[0], WAP7.roof + 0.06, true);
  pantograph(m, modelPantoZ[1], WAP7.roof + 0.06, true);
}

const CAB_WALL = new THREE.MeshStandardMaterial({ color: "#59616b", roughness: 0.85, side: THREE.BackSide });
const CAB_DESK = new THREE.MeshStandardMaterial({ color: "#2a2f36", roughness: 0.7 });
const CAB_PANEL = new THREE.MeshStandardMaterial({ color: "#6d7782", roughness: 0.6 });
const CAB_LAMPS = ["#38d26b", "#ffcf33", "#ff4b4b", "#4cc3ff"].map((c) => new THREE.MeshBasicMaterial({ color: c }));

const CAB_SEAT = new THREE.MeshStandardMaterial({ color: "#3b3f46", roughness: 0.8 });
const CREW_TROUSERS = new THREE.MeshStandardMaterial({ color: "#1f2a3a", roughness: 0.85 });
const CREW_SKIN = new THREE.MeshStandardMaterial({ color: "#a5694f", roughness: 0.7 });
const CREW_HAIR = new THREE.MeshStandardMaterial({ color: "#1a1410", roughness: 0.9 });

/**
 * A driver's seat with a crew member sitting at the desk (the person model only stands, so the seated figure is
 * built from simple parts): uniform shirt, dark trousers, hands forward on the controls. The floor is at y = 0,
 * the figure faces -z.
 */
function seatedCrew(shirt: string) {
  const g = new THREE.Group();
  const top = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.8 });
  // The seat: cushion, backrest, pedestal.
  mesh(new THREE.BoxGeometry(0.52, 0.1, 0.5), CAB_SEAT, g, 0, 0.5, 0);
  mesh(new THREE.BoxGeometry(0.5, 0.62, 0.08), CAB_SEAT, g, 0, 0.86, 0.26);
  mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.45, 8), CAB_SEAT, g, 0, 0.23, 0);
  // Sitting: thighs along the seat, shins down to the floor, the body upright, the head above.
  for (const x of [-0.1, 0.1]) {
    mesh(new THREE.BoxGeometry(0.15, 0.15, 0.46), CREW_TROUSERS, g, x, 0.62, -0.08);
    mesh(new THREE.BoxGeometry(0.13, 0.5, 0.14), CREW_TROUSERS, g, x, 0.32, -0.3);
  }
  mesh(new THREE.BoxGeometry(0.4, 0.58, 0.24), top, g, 0, 0.98, 0.08);
  mesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), CREW_SKIN, g, 0, 1.31, 0.08);
  const head = mesh(new THREE.SphereGeometry(0.115, 14, 10), CREW_SKIN, g, 0, 1.45, 0.06);
  head.scale.set(1, 1.12, 1);
  mesh(new THREE.SphereGeometry(0.12, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), CREW_HAIR, g, 0, 1.48, 0.08);
  // Arms: upper arms down the sides, forearms reaching forward to the desk, hands on the controls.
  for (const x of [-0.25, 0.25]) {
    mesh(new THREE.BoxGeometry(0.1, 0.34, 0.11), top, g, x, 1.06, 0.08);
    mesh(new THREE.BoxGeometry(0.09, 0.09, 0.4), top, g, x, 0.9, -0.15);
    mesh(new THREE.BoxGeometry(0.08, 0.07, 0.09), CREW_SKIN, g, x * 0.9, 0.9, -0.38);
  }
  return g;
}

/**
 * A cab room for an engine built in code (WAP-5, WAP-4, WAG-7, WAG-12B, WDM-3A, the EMD diesels): walls, floor and
 * ceiling facing inwards, the desk under the windows with its lamps, two seats, and in a leading cab the crew seated
 * at the controls. front: z of the cab's front wall inside; dir -1: the cab faces -z, 1: +z. Merged into a few draws.
 */
function cabRoom(parent: THREE.Object3D, o: { front: number; dir: -1 | 1; width: number; floor: number; top: number; depth: number; deskTop: number; crewFloor: number; manned: boolean }) {
  const g = new THREE.Group();
  g.position.z = o.front;
  if (o.dir > 0) g.rotation.y = Math.PI;
  // Local +z runs into the cab, away from the windows.
  const shell = new THREE.Mesh(new THREE.BoxGeometry(o.width, o.top - o.floor, o.depth), CAB_WALL);
  shell.position.set(0, (o.top + o.floor) / 2, o.depth / 2);
  g.add(shell);
  mesh(new THREE.BoxGeometry(o.width - 0.2, o.deskTop - o.floor, 0.42), CAB_DESK, g, 0, (o.deskTop + o.floor) / 2, 0.27);
  const panel = mesh(new THREE.BoxGeometry(o.width - 0.2, 0.06, 0.38), CAB_PANEL, g, 0, o.deskTop + 0.02, 0.3);
  panel.rotation.x = 0.35;
  CAB_LAMPS.forEach((lm, i) => {
    for (const side of [-1, 1]) mesh(new THREE.BoxGeometry(0.06, 0.03, 0.05), lm, g, side * (0.3 + i * 0.11), o.deskTop + 0.06, 0.25);
  });
  const x = Math.min(0.62, o.width / 2 - 0.4);
  for (const [cx, shirt] of [
    [-x, "#8fb3d9"],
    [x, "#b9cfe6"],
  ] as const) {
    if (o.manned) {
      // The figure faces -z: in a cab turned round (dir 1) the group's turn faces it the right way too.
      const p = seatedCrew(shirt);
      p.position.set(cx, o.crewFloor, 0.85);
      g.add(p);
    } else {
      mesh(new THREE.BoxGeometry(0.52, 0.1, 0.5), CAB_SEAT, g, cx, o.crewFloor + 0.5, 0.85);
      mesh(new THREE.BoxGeometry(0.5, 0.62, 0.08), CAB_SEAT, g, cx, o.crewFloor + 0.86, 1.11);
    }
  }
  parent.add(mergeStatic(g));
  return g;
}

/** A material that draws nothing: the face of a body box behind see-through cab windows. */
const NO_FACE = new THREE.MeshBasicMaterial({ visible: false });

/**
 * The inside of a cab of the WAG-9 body, so the windscreens no longer show straight through: walls, floor and
 * ceiling facing inwards, the control desk under the windscreens with its lamps, and (in the leading cab) the loco
 * pilot seated at the controls on the left with the assistant on the right, looking ahead. dir -1: a cab facing -z with
 * its nose at z = at; 1: a cab facing +z (the far end). Measurements from the model: windscreens 2.5-3.25 m up,
 * the sloping nose about 1.4 m deep, the body about 2.6 m wide inside.
 */
export function cabInterior(m: THREE.Object3D, at: number, dir: -1 | 1, manned: boolean) {
  const g = new THREE.Group();
  g.position.z = at;
  if (dir > 0) g.rotation.y = Math.PI;
  // The shell: front wall just behind the windscreens, back wall at the cab bulkhead.
  const shell = new THREE.Mesh(new THREE.BoxGeometry(2.56, 1.6, 2.05), CAB_WALL);
  shell.position.set(0, 2.58, 2.48);
  g.add(shell);
  // The desk across the front, its sloping panel with gauges and lamps.
  mesh(new THREE.BoxGeometry(2.3, 0.62, 0.42), CAB_DESK, g, 0, 2.11, 1.72);
  const panel = mesh(new THREE.BoxGeometry(2.3, 0.06, 0.38), CAB_PANEL, g, 0, 2.45, 1.75);
  panel.rotation.x = 0.35;
  CAB_LAMPS.forEach((lm, i) => {
    for (const side of [-1, 1]) mesh(new THREE.BoxGeometry(0.06, 0.03, 0.05), lm, g, side * (0.35 + i * 0.12), 2.5, 1.7);
  });
  // The two seats at the desk: the loco pilot on the left (as on Indian Railways), the assistant on the right;
  // crewed in the leading cab, empty at the far end.
  for (const [x, shirt] of [
    [-0.62, "#8fb3d9"],
    [0.62, "#b9cfe6"],
  ] as const) {
    if (manned) {
      const p = seatedCrew(shirt);
      p.position.set(x, 1.68, 2.3);
      g.add(p);
    } else {
      mesh(new THREE.BoxGeometry(0.52, 0.1, 0.5), CAB_SEAT, g, x, 2.3, 2.3);
      mesh(new THREE.BoxGeometry(0.5, 0.62, 0.08), CAB_SEAT, g, x, 2.66, 2.56);
    }
  }
  // A few dozen small parts: their colours baked in, merged into a couple of draws.
  m.add(mergeStatic(g, true));
}

/** A tail lamp switched off: dark red glass. */
const UNLIT_TAIL = new THREE.MeshStandardMaterial({ name: "tail-lamp", color: "#3a0806", roughness: 0.25, metalness: 0.1 });

/** The WAP-7 / WAG-9 (and the WAP-5, shortened) from the 3D model (3models/), in the rake's livery; null until it has loaded. */
function modelElectric(livery0: string, kind: Electric) {
  const m = model("wag9");
  if (!m) return null;
  // The model is the WAG-9 body, 20.6 m: built at that length, then (the WAP-5) shortened to the class.
  const full = LOCOS.wag9.len;
  swapPantographs(m, full);
  const livery = kind === "wag9" && livery0 === "blue" ? "blue-wag" : livery0;
  const col = wap7Colors(livery);
  paint(m, "body", col.main);
  paint(m, "stripe", livery === "red" ? col.band : livery === "white" ? col.stripe : "#f2c200");
  // On the white livery the lettering (भारतीय रेल, the number) is black.
  if (livery === "white") paint(m, "lettering", "#151515");
  // The model's red tail lamps glowed at both ends, so the leading cab showed red at night: unlit here (the
  // train's tail lamp is on its last vehicle, see tailLamp).
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === "tail-lamp") mesh.material = UNLIT_TAIL;
  });
  // Inside the cabs: the leading one crewed, the far one empty.
  cabInterior(m, 0, -1, true);
  cabInterior(m, full, 1, false);
  if (LOCOS[kind].len !== full) m.scale.z = LOCOS[kind].len / full;
  // Kept whole and named like the built-in nose, so the cab view hides it (the cab interior takes over).
  m.name = "nose";
  m.userData.keep = true;
  return m;
}

/** See-through tinted window glass for the coach model (its own glass is solid dark). */
const COACH_GLASS = new THREE.MeshStandardMaterial({ color: "#1b2733", roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.42, depthWrite: false });
/**
 * The inside of a coach: walls facing inwards, with the cabin lights on (as they are by day too). It is inside the
 * coach's own shadow, so it takes no shadows and carries its own soft light.
 */
const COACH_INSIDE = new THREE.MeshStandardMaterial({ color: "#cfc6b0", roughness: 0.9, side: THREE.BackSide, emissive: "#5c5546" });
/** The same, for an inside built from panels that face into the room. */
const COACH_INSIDE_FACE = new THREE.MeshStandardMaterial({ color: "#cfc6b0", roughness: 0.9, emissive: "#5c5546" });
/** The seats and passengers, merged into one vertex-coloured mesh per coach, lit softly by the cabin lights. */
const PAX_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, emissive: "#3a3a3a" });
// Brighter in the coach lights after dark (scene3d.ts lightWindows).
PAX_MAT.userData.pax = true;
const PAX_SHIRTS = ["#9cc3e6", "#f1f1f1", "#f7c9d0", "#cfe8d0", "#e9d8a6", "#b8c6db", "#ff9f43", "#5c6b7a", "#c1272d", "#2a9d8f", "#e63946", "#9b5de5", "#f4a261", "#00bbf9"];
const PAX_SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#a5694f", "#8d5524"];

/** The coach model's window glass made see-through, door and side windows (merged into one draw for the train). */
export function seeThroughGlass(m: THREE.Object3D) {
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    // The door glass is named; the side windows are unnamed parts in the same dark glass colour.
    const mt = mesh.material as THREE.MeshStandardMaterial;
    if (mt.name === "glass" || mt.color?.getHexString() === "1b2733") mesh.material = COACH_GLASS;
  });
}

/** The LHB model's own interior (dark berths, 1.8-2.6 m up, in its "lambert1" part with the underframe), without the underframe. */
const noInterior = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Takes the model's dark interior out of a coach copy: behind the windows on one side it showed black, hiding the
 * passengers (coachInside builds the inside instead). Its underframe, below 1.3 m, stays.
 */
function dropModelInterior(m: THREE.Object3D) {
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.name !== "lambert1") return;
    let geo = noInterior.get(mesh.geometry);
    if (!geo) {
      const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const pos = src.getAttribute("position");
      const keep: number[] = [];
      for (let t = 0; t < pos.count; t += 3) if ((pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3 < 1.3) keep.push(t, t + 1, t + 2);
      geo = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(src.attributes)) {
        const a = attr as THREE.BufferAttribute;
        const out = new Float32Array(keep.length * a.itemSize);
        keep.forEach((v, i) => {
          for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(v, c);
        });
        geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
      }
      noInterior.set(mesh.geometry, geo);
    }
    mesh.geometry = geo;
  });
}

/**
 * The inside of a coach, seen through its windows (1.76-2.51 m up): the walls, rows of seat backs, and passengers
 * seated by the windows (a general coach fuller, sleeper and AC ones quieter; on the Mumbai local, standing in the
 * aisle too). Plain colours throughout, so a whole train's interiors merge into a few draws; nothing casts shadows.
 * seed: the coach's label, so each coach keeps its own passengers. gaps: stretches (z from, z to) left open from side to
 * side, with no walls, seats or people (the Mumbai local's doorways, which face each other: looking in at one door,
 * you see out of the one opposite). wins: the window openings (z from, z to) cut through the side walls between
 * WIN_LO and WIN_HI, so from inside you see out through the body's open windows.
 */
export function coachInside(g: THREE.Object3D, len: number, id: CoachId | "emu", seed: string, gaps: [number, number][] = [], wins: [number, number][] = []) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  if (!gaps.length) {
    const shell = new THREE.Mesh(new THREE.BoxGeometry(2.72, 1.8, len - 1.4), COACH_INSIDE);
    shell.position.set(0, 2.05, len / 2);
    shell.userData.keep = true;
    shell.userData.insideShell = true;
    g.add(shell);
  } else {
    // The same room from panels facing inwards: floor, ceiling and the end walls whole, the side walls stopping at
    // each gap.
    const room = new THREE.Group();
    room.userData.keep = true;
    const panel = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), COACH_INSIDE_FACE);
      p.position.set(x, y, z);
      p.rotation.set(rx, ry, 0, "YXZ");
      room.add(p);
    };
    const z0 = 0.7;
    const z1 = len - 0.7;
    panel(2.72, z1 - z0, 0, 1.15, len / 2, -Math.PI / 2, 0);
    panel(2.72, z1 - z0, 0, 2.95, len / 2, Math.PI / 2, 0);
    panel(2.72, 1.8, 0, 2.05, z0, 0, 0);
    panel(2.72, 1.8, 0, 2.05, z1, 0, Math.PI);
    const cuts = [...gaps].sort((a, b) => a[0] - b[0]);
    const holes = [...wins].sort((a, b) => a[0] - b[0]);
    // A stretch of side wall: whole below and above the window band, and in the band only between the windows. Each
    // window has its sill, head and jambs carried out to the body's skin, so it reads as a hole in a thick wall.
    const FL = 1.15;
    const TOP = 2.95;
    const lo = Math.max(FL, EMU_WIN_LO);
    const hi = Math.min(TOP, EMU_WIN_HI);
    const reveal = 1.83 - 1.36;
    const wall = (from: number, to: number) => {
      for (const sx of [-1, 1]) {
        const ry = -sx * (Math.PI / 2);
        const x = sx * 1.36;
        if (!holes.length) {
          panel(to - from, TOP - FL, x, (FL + TOP) / 2, (from + to) / 2, 0, ry);
          continue;
        }
        panel(to - from, lo - FL, x, (FL + lo) / 2, (from + to) / 2, 0, ry);
        panel(to - from, TOP - hi, x, (hi + TOP) / 2, (from + to) / 2, 0, ry);
        let at = from;
        for (const [a, b] of holes) {
          if (b <= from || a >= to) continue;
          const wa = Math.max(a, from);
          const wb = Math.min(b, to);
          if (wa - at > 0.02) panel(wa - at, hi - lo, x, (lo + hi) / 2, (at + wa) / 2, 0, ry);
          const xr = sx * (1.36 + reveal / 2);
          for (const y of [lo, hi]) mesh(new THREE.BoxGeometry(reveal, 0.02, wb - wa), COACH_INSIDE_FACE, room, xr, y, (wa + wb) / 2);
          for (const z of [wa, wb]) mesh(new THREE.BoxGeometry(reveal, hi - lo, 0.02), COACH_INSIDE_FACE, room, xr, (lo + hi) / 2, z);
          at = wb;
        }
        if (to - at > 0.02) panel(to - at, hi - lo, x, (lo + hi) / 2, (at + to) / 2, 0, ry);
      }
    };
    let from = z0;
    for (const [a, b] of [...cuts, [z1, z1] as [number, number]]) {
      const to = Math.min(a, z1);
      if (to - from > 0.05) wall(from, to);
      from = Math.max(from, b);
    }
    // In the coach's own light, out of its shadow (the merge would have the floor catch the roof's shadow: black).
    mergeStatic(room).traverse((o) => {
      o.castShadow = false;
      o.receiveShadow = false;
    });
    g.add(room);
  }
  const inGap = (z: number) => gaps.some(([a, b]) => z > a - 0.3 && z < b + 0.3);
  // Seats and people in their own group, merged on their own (not with the coach's outside) so they can skip shadows.
  const inner = new THREE.Group();
  const ac = id === "3a" || id === "2a" || id === "1a" || id === "cc";
  const seatC = ac ? mat("#2f4a7a", 0.8) : id === "emu" ? mat("#8a8f96", 0.6, 0.3) : mat("#6b2a2a", 0.8);
  const fill = id === "gs" || id === "emu" ? 0.85 : id === "pc" ? 0.15 : ac ? 0.5 : 0.6;
  const parts: THREE.Mesh[] = [];
  const person = (x: number, z: number, seated: boolean) => {
    const top = mat(PAX_SHIRTS[Math.floor(rnd() * PAX_SHIRTS.length)], 0.8);
    const skin = mat(PAX_SKINS[Math.floor(rnd() * PAX_SKINS.length)], 0.7);
    const k = 0.92 + rnd() * 0.16;
    const y = seated ? 1.62 : 1.78;
    parts.push(mesh(new THREE.BoxGeometry(0.4 * k, (seated ? 0.5 : 0.62) * k, 0.24), top, inner, x, y + 0.25 * k, z));
    parts.push(mesh(new THREE.SphereGeometry(0.11 * k, 8, 6), skin, inner, x, y + (seated ? 0.62 : 0.7) * k, z));
    parts.push(mesh(new THREE.SphereGeometry(0.115 * k, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat(rnd() < 0.2 ? "#7a7a7a" : "#16110e", 0.9), inner, x, y + (seated ? 0.65 : 0.73) * k, z));
  };
  for (let z = 2.2; z < len - 2; z += id === "emu" ? 1.5 : 1.35) {
    if (inGap(z) || inGap(z + 0.32)) continue;
    for (const s of [-1, 1]) {
      parts.push(mesh(new THREE.BoxGeometry(0.95, 0.72, 0.1), seatC, inner, s * 0.82, 1.72, z + 0.32));
      for (const x of [0.95, 0.5]) if (rnd() < fill) person(s * x, z, true);
    }
    // The local: people standing in the aisle and by the doors as well.
    if (id === "emu" && !inGap(z + 0.7)) for (const x of [-0.15, 0.2]) if (rnd() < 0.7) person(x + (rnd() - 0.5) * 0.2, z + 0.7, false);
  }
  // One mesh of vertex colours for the whole interior, in the cabin light and out of the shadows.
  mergeStatic(inner);
  inner.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = PAX_MAT;
    m.castShadow = false;
    m.receiveShadow = false;
  });
  inner.userData.keep = true;
  g.add(inner);
}

/**
 * The room you stand in for the Inside view, in the coach's own length (z from its front end) and floor height:
 * light panelled walls with a row of windows each side (the world goes by outside), the ceiling with its light
 * strips, and by the class: upper berths over the seats in the sleepers and the AC sleepers, luggage racks in the
 * rest. The coach's code and class on the far end wall. The seats and passengers are the coach's own (coachInside).
 */
export function insideRoom(len: number, id: string, label: string, floor: number) {
  const g = new THREE.Group();
  const ac = id === "3a" || id === "2a" || id === "1a" || id === "cc";
  const wall = new THREE.MeshStandardMaterial({ color: ac ? "#dcdcd6" : "#d6ccb4", roughness: 0.85, emissive: ac ? "#47474a" : "#4a4434" });
  const dark = mat("#2b2d31", 0.6, 0.3);
  const F = floor;
  const H = 2.3;
  const W = 1.45;
  const z0 = 0.3;
  const z1 = len - 0.3;
  const panel = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, m: THREE.Material = wall) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.set(x, y, z);
    p.rotation.set(rx, ry, 0, "YXZ");
    p.castShadow = false;
    g.add(p);
    return p;
  };
  panel(W * 2, z1 - z0, 0, F, (z0 + z1) / 2, -Math.PI / 2, 0, mat(ac ? "#8a8f96" : "#7d6f5c", 0.9));
  // The ceiling faces away from the daylight: lit by its own lamps instead.
  panel(W * 2, z1 - z0, 0, F + H, (z0 + z1) / 2, Math.PI / 2, 0, new THREE.MeshStandardMaterial({ color: "#e9e7e0", roughness: 0.8, emissive: "#9a978e" }));
  panel(W * 2, H, 0, F + H / 2, z0, 0, 0);
  // The far end, with the coach's code and class.
  panel(W * 2, H, 0, F + H / 2, z1, 0, Math.PI);
  const sign = cachedTexture(`inside-sign|${label}|${id}`, 256, 96, (c) => {
    c.fillStyle = "#1f2a44";
    c.fillRect(0, 0, 256, 96);
    centreText(c, label || "LOCAL", 128, 40, 44, "#ffffff", 236);
    centreText(c, CLASS_NAME[id as CoachId] ?? "SUBURBAN", 128, 78, 17, "#e9c46a", 236);
  });
  panel(0.9, 0.34, 0, F + 1.95, z1 - 0.02, 0, Math.PI, new THREE.MeshBasicMaterial({ map: sign }));
  // Side walls: solid below and above the window band, pillars between the windows.
  const winLo = F + 0.85;
  const winHi = F + 1.6;
  const pitch = 2.0;
  const winW = 1.25;
  for (const s of [-1, 1]) {
    const ry = -s * (Math.PI / 2);
    panel(z1 - z0, winLo - F, s * W, (F + winLo) / 2, (z0 + z1) / 2, 0, ry);
    panel(z1 - z0, F + H - winHi, s * W, (winHi + F + H) / 2, (z0 + z1) / 2, 0, ry);
    let from = z0;
    for (let z = 1.4; z + winW < z1 - 0.8; z += pitch) {
      if (z - from > 0.02) panel(z - from, winHi - winLo, s * W, (winLo + winHi) / 2, (from + z) / 2, 0, ry);
      // The dark rubber frame round each window.
      mesh(new THREE.BoxGeometry(0.04, 0.05, winW), dark, g, s * (W - 0.01), winLo, z + winW / 2).castShadow = false;
      mesh(new THREE.BoxGeometry(0.04, 0.05, winW), dark, g, s * (W - 0.01), winHi, z + winW / 2).castShadow = false;
      from = z + winW;
    }
    if (z1 - from > 0.02) panel(z1 - from, winHi - winLo, s * W, (winLo + winHi) / 2, (from + z1) / 2, 0, ry);
    // Berths over the seats (sleeper classes), or a luggage rack along the wall.
    if (id === "sl" || id === "3a" || id === "2a") {
      const berth = mat(id === "sl" ? "#7a2e2e" : "#2f4a7a", 0.8);
      for (let z = 2.2; z < len - 2; z += 1.35) mesh(new THREE.BoxGeometry(0.85, 0.07, 1.0), berth, g, s * 0.9, F + 1.5, z + 0.75).castShadow = false;
    } else mesh(new THREE.BoxGeometry(0.4, 0.04, z1 - z0 - 1), mat("#9aa0a6", 0.4, 0.6), g, s * (W - 0.22), F + 1.78, (z0 + z1) / 2).castShadow = false;
  }
  // Light strips along the ceiling.
  for (const x of [-0.55, 0.55]) mesh(new THREE.BoxGeometry(0.12, 0.03, z1 - z0 - 1), new THREE.MeshBasicMaterial({ color: "#fff4dc" }), g, x, F + H - 0.02, (z0 + z1) / 2).castShadow = false;
  g.traverse((o) => {
    o.receiveShadow = false;
    o.userData.keep = true;
  });
  return g;
}

/**
 * The coaches' insides (walls, and the seats with their passengers) are kept out of the merge so they skip shadows;
 * every coach uses the same two materials, so a whole train's insides merge here into two meshes, not two a coach.
 */
function mergeInteriors(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const gone: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m.material !== COACH_INSIDE && m.material !== PAX_MAT)) return;
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(geo.attributes)) if (name !== "position" && name !== "normal" && !(m.material === PAX_MAT && name === "color")) geo.deleteAttribute(name);
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const list = by.get(m.material) ?? [];
    list.push(geo);
    by.set(m.material, list);
    gone.push(m);
  });
  if (gone.length < 3) {
    for (const list of by.values()) for (const g of list) g.dispose();
    return;
  }
  for (const m of gone) {
    m.removeFromParent();
    m.geometry.dispose();
  }
  for (const [material, geos] of by) {
    const merged = mergeGeometries(geos);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mm = new THREE.Mesh(merged, material);
    mm.castShadow = false;
    mm.receiveShadow = false;
    mm.userData.keep = true;
    if (material === COACH_INSIDE) mm.userData.insideShell = true;
    root.add(mm);
  }
}

/** A coach from its 3D model: the LHB coach or the double-decker, painted, with its code plates and boards. */
function modelCoach(id: CoachId, livery: CoachLivery, label: string, dest: string) {
  // ICF coaches use the LHB model too, in the ICF blue with its cream line (the power car is still built in code).
  // With the ALCO's wheelset to hand (and not a far copy): the model without its own wheelsets, the ALCO's put on its
  // axles (buildRake, turning with the train).
  const kind = id === "dd" ? "dd" : "lhb";
  const m = id === "eog" ? null : (!isLowDetail() && coachWheelset() && modelBare(kind)) || model(kind);
  if (!m) return null;
  const size = m.userData.size as THREE.Vector3;
  if (id !== "dd") paint(m, "body", LIVERY_COLORS[livery].band);
  // Rajdhani: red doors too, and the gold line along the side.
  if (livery === "icf" && id !== "dd") {
    paint(m, "doors", LIVERY_COLORS.icf.band);
    paint(m, "trim", LIVERY_COLORS.icf.line);
  }
  if (livery === "rajdhani" && id !== "dd") {
    paint(m, "doors", LIVERY_COLORS.rajdhani.band);
    paint(m, "trim", LIVERY_COLORS.rajdhani.line);
  }
  // The model fills the coach's length (it is a little shorter, which left a gap at each joint): only the
  // couplers and gangway bellows sit between coaches.
  const g = new THREE.Group();
  const slot = coachLen(id, livery === "icf" ? "icf" : "lhb");
  m.scale.z = (slot - 0.12) / size.z;
  m.position.z = 0.06;
  g.add(m);
  const spots = m.userData.wheelSpots as WheelSpot[] | undefined;
  if (spots) g.userData.wheelSpots = spots.map((w) => ({ x: w.x, y: w.y, z: w.z * m.scale.z + 0.06, d: w.d }));
  // Windows you can see into, and the coach full of passengers (not the double-decker: two floors of windows).
  if (id !== "dd") {
    seeThroughGlass(m);
    dropModelInterior(m);
    coachInside(g, slot, id, label + dest);
  }
  const board = destTex(dest);
  for (const s of [-1, 1]) sidePlate(g, board, 1.6, 0.25, s * (size.x / 2 + 0.02), size.y - 0.75, slot / 2, s);
  return g;
}

/** The joint between two vehicles at z: the couplers meeting, and the gangway bellows between passenger coaches. */
export function coupling(g: THREE.Object3D, z: number, gangway: boolean) {
  mesh(new THREE.BoxGeometry(0.32, 0.26, 1.1), mat("#2a2d31", 0.6, 0.5), g, 0, 1.02, z);
  if (gangway) mesh(new THREE.BoxGeometry(1.3, 2.35, 0.9), mat("#18191c", 0.95), g, 0, 2.38, z);
}

/** The tail lamp's lens and glow: shared, so one switch blinks every train's (scene3d.ts). */
export const TAIL_LENS = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
export const TAIL_GLOW = new THREE.SpriteMaterial({
  map: cachedTexture("tail-glow", 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.6)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }),
  color: 0xff3020,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  transparent: true,
  fog: false,
});

/** The blinking red tail lamp every Indian train carries on the back of its last vehicle (rear at local z). */
export function tailLamp(g: THREE.Object3D, z: number, y = 1.45) {
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), TAIL_LENS);
  lens.position.set(0.55, y, z + 0.03);
  lens.castShadow = false;
  g.add(lens);
  mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 14), mat("#222", 0.6), g, 0.55, y, z - 0.03).rotation.x = Math.PI / 2;
  const glowS = new THREE.Sprite(TAIL_GLOW);
  glowS.scale.set(1.1, 1.1, 1);
  glowS.position.set(0.55, y, z + 0.15);
  g.add(glowS);
}

/** A train's name for its boards: e.g. 12123 Deccan Queen, and in Hindi. */
export interface TrainName {
  en: string;
  hi: string;
}

/**
 * The engine's class and fleet number with its home shed (WAP-7 30285 GZB), on both sides near each cab, painted
 * in white on a dark ground as on Indian Railways engines. The engine from your WAG-9 model has a number painted on
 * its sides (32008, whatever the class): that is painted over with this engine's own (renumber), and the plates
 * carry the class and shed.
 */
const LOCO_NUMBERS: Partial<Record<string, [number, string]>> = {
  wap7: [30285, "GZB"],
  wag9: [31123, "GMO"],
  wap5: [30012, "GZB"],
  wap4: [22541, "ED"],
  wag7: [27843, "BIA"],
  wag12: [60034, "SBI"],
  wdm3a: [18742, "KJM"],
  wdp4d: [40139, "SGUJ"],
  wdg4: [12514, "HBL"],
};
/**
 * Paints over the number on the WAG-9 model's sides with another: found in its lettering (the lower line, under
 * भारतीय रेल, on each side face), covered by a patch in the body's colour with the new number in the lettering's.
 */
function renumber(loco: THREE.Object3D, number: string) {
  const letters = loco.getObjectByName("lettering") as THREE.Mesh | undefined;
  if (!letters?.isMesh) return;
  let body: THREE.MeshStandardMaterial | null = null;
  loco.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!body && m && !Array.isArray(m) && m.name === "body") body = m;
  });
  const bodyMat = body as THREE.MeshStandardMaterial | null;
  if (!bodyMat) return;
  loco.updateMatrixWorld(true);
  const toLoco = new THREE.Matrix4().copy(loco.matrixWorld).invert().multiply(letters.matrixWorld);
  const pos = letters.geometry.getAttribute("position");
  const v = new THREE.Vector3();
  const textCol = `#${(letters.material as THREE.MeshStandardMaterial).color.getHexString()}`;
  for (const s of [-1, 1]) {
    // This side's face (well out from the middle), split by height into the two lines: the number is the lower.
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toLoco);
      if (v.x * s > 1.25) pts.push(v.clone());
    }
    if (pts.length < 20) continue;
    pts.sort((a, b) => a.y - b.y);
    let gap = 0;
    let split = 0;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].y - pts[i - 1].y > gap) {
        gap = pts[i].y - pts[i - 1].y;
        split = (pts[i].y + pts[i - 1].y) / 2;
      }
    }
    const low = pts.filter((p) => p.y < split);
    if (gap < 0.2 || low.length < 10) continue;
    const box = new THREE.Box3().setFromPoints(low);
    const w = box.max.z - box.min.z + 0.2;
    const h = box.max.y - box.min.y + 0.12;
    const tex = cachedTexture(`renumber|${number}|${bodyMat.color.getHexString()}|${textCol}`, 320, Math.round((320 * h) / w), (c) => {
      const H = Math.round((320 * h) / w);
      c.fillStyle = `#${bodyMat.color.getHexString()}`;
      c.fillRect(0, 0, 320, H);
      centreText(c, number, 160, H / 2 + 2, Math.round(H * 0.78), textCol, 300);
    });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: bodyMat.roughness, metalness: bodyMat.metalness }));
    patch.position.set(s * (Math.abs(s > 0 ? box.max.x : box.min.x) + 0.008), (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2);
    patch.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    patch.castShadow = false;
    loco.add(patch);
  }
}

/** The engine from the WAG-9 model: the number painted on its sides made this engine's own (renumber). */
function locoNumber(loco: THREE.Object3D, id: string) {
  const num = LOCO_NUMBERS[id];
  if (num && loco.getObjectByName("lettering")) renumber(loco, String(num[0]));
}

/**
 * A block's coach wheelsets in one draw: the ALCO's wheelset at every axle spot, sized to the coach's own wheels (its
 * diameter) and the track (1.9 m across). Named "coachWheels": the scene turns each one with the train
 * (userData.wheelSpots, and the scale in userData.wheelScale).
 */
function coachWheels(ws: { geo: THREE.BufferGeometry; size: THREE.Vector3; material: THREE.Material }, spots: WheelSpot[]) {
  const im = new THREE.InstancedMesh(ws.geo, ws.material, spots.length);
  im.name = "coachWheels";
  im.userData.keep = true;
  im.userData.wheelSpots = spots;
  im.userData.wheelScale = spots.map((w) => new THREE.Vector3(1.9 / ws.size.x, w.d / ws.size.y, w.d / ws.size.z));
  const m4 = new THREE.Matrix4();
  spots.forEach((w, k) => im.setMatrixAt(k, m4.compose(new THREE.Vector3(w.x, w.y, w.z), new THREE.Quaternion(), im.userData.wheelScale[k])));
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/** A coach built from a model file (models.ts), so its block gets a far copy from the simpler model. */
function markModel(o: THREE.Group | null) {
  if (o) o.userData.fromModel = true;
  return o;
}

export function buildRake(r: Rake, dest: string, pantoUp = true, name?: TrainName) {
  const g = new THREE.Group();
  if (r.loco === "t18") return buildTrainset(r.locoLivery);
  const loco =
    r.loco === "wdm3a"
      ? (modelLoco("wdm3a", r.locoLivery) ?? modelDiesel(r.locoLivery, "wdm3a") ?? buildWdm3a(r.locoLivery))
      : r.loco === "wdp4d"
        ? (modelLoco("wdp4d", r.locoLivery) ?? modelDiesel(r.locoLivery, "wdp4d") ?? buildEmd(r.locoLivery, true))
        : r.loco === "wdg4"
          ? (modelDiesel(r.locoLivery, "wdg4") ?? buildEmd(r.locoLivery, false))
        : r.loco === "wag12"
          ? buildWag12(r.locoLivery, pantoUp)
          : r.loco === "wap7" || r.loco === "wag9" || r.loco === "wap5"
            ? (modelElectric(r.locoLivery, r.loco) ?? buildWap7(r.locoLivery, pantoUp, r.loco))
            : r.loco === "wap4" || r.loco === "wag7"
              ? buildBoxCab(r.locoLivery, pantoUp, r.loco)
              : buildWap7(r.locoLivery, pantoUp, r.loco as Electric);
  // The engine and the coaches merge apart, so the coaches can stand back from it while it couples up.
  const front = new THREE.Group();
  locoNumber(loco, r.loco);
  front.add(loco);
  const rest = new THREE.Group();
  rest.userData.isRake = true;
  let z = LOCOS[r.loco === "emu" ? "wap7" : r.loco].len;
  const labels = coachLabels(r.coaches);
  // The coaches in blocks of three, each merged on its own: blocks out of view are left out of the drawing, and a block
  // all of whose coaches are far from the camera shows a copy built from the simpler models (models.ts; the scene picks,
  // see userData.lod). Merged in one piece, the whole 18-coach train (some 400,000 triangles) was drawn every frame.
  const BLOCK = 3;
  const build = (id: string, i: number) =>
    id === "bcn" ? buildWagon() : id === "eog" ? buildPowerCar(r.livery, labels[i], coachLen(id as CoachId, r.family), name) : (markModel(modelCoach(id as CoachId, r.livery, labels[i], dest)) ?? buildCoach(id as CoachId, r.livery, labels[i], dest));
  const blocks: { near: THREE.Group; ids: [string, number, number][]; model: boolean; wheels: WheelSpot[] }[] = [];
  r.coaches.forEach((id, i) => {
    if (i % BLOCK === 0) {
      const near = new THREE.Group();
      rest.add(near);
      blocks.push({ near, ids: [], model: false, wheels: [] });
    }
    const b = blocks[blocks.length - 1];
    // The joint ahead of this vehicle: coupled to the one in front, and between two passenger coaches the
    // rubber gangway bellows that join them.
    const prev = i === 0 ? "loco" : r.coaches[i - 1];
    coupling(b.near, z, prev !== "loco" && prev !== "bcn" && id !== "bcn");
    const c = build(id, i);
    if (id !== "bcn" && id !== "eog" && c.userData.fromModel) b.model = true;
    c.position.z = z;
    b.near.add(c);
    for (const w of (c.userData.wheelSpots as WheelSpot[] | undefined) ?? []) b.wheels.push({ ...w, z: w.z + z });
    b.ids.push([id, i, z]);
    z += coachLen(id, r.family);
  });
  if (r.coaches.length) tailLamp(rest, z - 0.05);
  mergeInteriors(rest);
  for (const b of blocks) {
    mergeStatic(b.near);
    b.near.userData.keep = true;
    const ws = coachWheelset();
    if (ws && b.wheels.length) b.near.add(coachWheels(ws, b.wheels));
    if (!b.model) continue;
    // The far copy: the same coaches from the simpler models, without their insides (unseen from that far).
    const far = new THREE.Group();
    withLowDetail(() => {
      for (const [id, i, cz] of b.ids) {
        const c = build(id, i);
        c.position.z = cz;
        far.add(c);
      }
    });
    const gone: THREE.Object3D[] = [];
    far.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.userData.keep || m.material === COACH_INSIDE || m.material === COACH_INSIDE_FACE || m.material === PAX_MAT)) gone.push(m);
      else if (o !== far && o.userData.keep) gone.push(o);
    });
    for (const o of gone) o.removeFromParent();
    mergeStatic(far);
    simplifyFar(far);
    far.userData.keep = true;
    far.visible = false;
    rest.add(far);
    const box = new THREE.Box3().setFromObject(b.near);
    const pair = new THREE.Group();
    rest.add(pair);
    pair.userData.keep = true;
    pair.userData.lod = { near: b.near, far, z0: box.min.z, z1: box.max.z };
  }
  g.add(mergeStatic(front), mergeStatic(rest));
  g.userData.rake = rest;
  return g;
}

/** A freight train: a diesel (or electric) and a string of box wagons. */
export function buildFreight(wagons: number) {
  const g = new THREE.Group();
  g.add(buildWdm3a("blue"));
  let z = LOCOS.wdm3a.len;
  for (let i = 0; i < wagons; i++) {
    coupling(g, z, false);
    const w = buildWagon();
    w.position.z = z;
    g.add(w);
    z += 10.7;
  }
  tailLamp(g, z - 0.05, 1.3);
  return mergeStatic(g);
}
