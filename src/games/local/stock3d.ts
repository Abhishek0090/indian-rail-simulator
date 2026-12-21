import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { cachedTexture, centreText, mat, mesh } from "../shared/rig3d";

import { type CoachId, coachLen, type CoachLivery, coachLabels, LOCOS, type Rake } from "./trains";
import { model, paint } from "./models";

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
export function mergeStatic<T extends THREE.Object3D>(root: T): T {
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
    for (const name of Object.keys(geo.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") geo.deleteAttribute(name);
    // The 3D models (models.ts) have no texture coordinates: give them blank ones so they merge with the rest.
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    const mt = m.material as THREE.MeshStandardMaterial;
    if (mt.userData.plain && mt.isMeshStandardMaterial) {
      const c = mt.color;
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const key = `${mt.roughness}|${mt.metalness}|${mt.side}|${mt.flatShading}`;
      const entry = byFinish.get(key) ?? { geos: [], cast: false };
      entry.geos.push(geo);
      entry.cast ||= m.castShadow;
      byFinish.set(key, entry);
      gone.push(m);
      return;
    }
    const entry = byMat.get(m.material) ?? { geos: [], cast: false };
    entry.geos.push(geo);
    entry.cast ||= m.castShadow;
    byMat.set(m.material, entry);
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
    const [rough, metal, side, flat] = key.split("|");
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: Number(rough), metalness: Number(metal), side: Number(side) as THREE.Side, flatShading: flat === "true" });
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
function bogie(parent: THREE.Object3D, z: number, axles: number, spacing: number, r: number, frame: THREE.Material, spring: THREE.Material) {
  const wheel = WHEEL();
  const span = (axles - 1) * spacing;
  const steel = STEEL();
  // Six-axle (Co-Co) engine bogies have wheels that turn; coaches keep theirs merged (a hundred more parts otherwise).
  for (let i = 0; i < axles; i++) axle(parent, z - span / 2 + i * spacing, r, wheel, axles === 3);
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
function sidePlate(parent: THREE.Object3D, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, side: number) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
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

/** WAG-12B: two Bo-Bo sections coupled back to back, a cab at each outer end. */
export function buildWag12(livery: string, panto: boolean) {
  const g = new THREE.Group();
  const a = buildWap7(livery, panto, "wag12");
  const b = buildWap7(livery, false, "wag12", false);
  // The second section is turned round, its cab at the far end. Only the leading nose is hidden in the cab view.
  b.rotation.y = Math.PI;
  b.position.z = 2 * ELECTRIC.wag12.len;
  b.traverse((o) => {
    if (o.name === "nose") o.name = "rear-nose";
  });
  g.add(a, b);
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
function codeTex(label: string, cls: string, livery: CoachLivery) {
  return cachedTexture(`coach-code|${label}|${cls}|${livery}`, 192, 64, (c) => {
    c.clearRect(0, 0, 192, 64);
    c.fillStyle = livery === "icf" ? "rgba(32,58,124,1)" : LIVERY_COLORS[livery].low;
    c.fillRect(0, 0, 192, 64);
    centreText(c, label, 96, 24, 30, "#ffffff", 180);
    centreText(c, cls, 96, 52, 13, "#f2f2f2", 180);
  });
}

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
  // Coach code plates near both ends, and the destination board, on both sides.
  const code = codeTex(label, CLASS_NAME[id], livery);
  const board = destTex(dest);
  for (const s of [-1, 1]) {
    for (const z of [2.6, len - 2.6]) sidePlate(g, code, 1.05, 0.35, s * (w / 2 + 0.01), y0 + 0.6, z, s);
    if (id !== "eog") sidePlate(g, board, 1.6, 0.25, s * (w / 2 + 0.01), top - 0.3, len / 2, s);
  }
  return g;
}

/** A covered freight wagon (BCNA-style box wagon): brown, ribbed, on two bogies. */
export function buildWagon() {
  const g = new THREE.Group();
  const tex = cachedTexture("wagon-side", 256, 96, (c) => {
    c.fillStyle = "#6b3a26";
    c.fillRect(0, 0, 256, 96);
    c.fillStyle = "rgba(0,0,0,0.25)";
    for (let x = 8; x < 256; x += 22) c.fillRect(x, 0, 5, 96);
    c.fillStyle = "#f2f2f2";
    c.font = "800 11px system-ui";
    c.fillText("BCNA  CR 24081", 12, 86);
  });
  const side = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
  const brown = mat("#5c3020", 0.8);
  mesh(new THREE.BoxGeometry(3.1, 2.8, 10.0), [side, side, brown, brown, brown, brown], g, 0, 2.6, 5.35);
  mesh(new THREE.BoxGeometry(2.4, 0.3, 10.4), DARK(), g, 0, 1.1, 5.35);
  for (const z of [1.9, 8.8]) bogie(g, z, 2, 2.0, 0.45, DARK(), DARK());
  return g;
}

// ---- Train 18 semi-high-speed set ------------------------------------------------------------------

function t18Colors(livery: string) {
  return livery === "saffron" ? { body: "#a7adb4", band: "#f28c28", skirt: "#2b3036", roof: "#c9ced3" } : { body: "#f3f5f7", band: "#1f4fa8", skirt: "#2b3036", roof: "#dfe3e7" };
}

/** Car side: a continuous tinted window band, plug doors at both ends, the colour stripe, the dark skirt. */
function t18SideTex(livery: string, driving: boolean) {
  return cachedTexture(`t18-side|${livery}|${driving}`, 1024, 160, (c) => {
    const col = t18Colors(livery);
    c.fillStyle = col.body;
    c.fillRect(0, 0, 1024, 160);
    c.fillStyle = "#11161c";
    c.fillRect(driving ? 40 : 70, 38, driving ? 880 : 884, 46);
    c.strokeStyle = "rgba(255,255,255,0.18)";
    c.lineWidth = 2;
    for (let x = 110; x < 960; x += 64) {
      c.beginPath();
      c.moveTo(x, 38);
      c.lineTo(x, 84);
      c.stroke();
    }
    c.fillStyle = col.band;
    c.fillRect(0, 96, 1024, 10);
    c.fillRect(0, 26, 1024, 4);
    for (const x of driving ? [940] : [16, 966]) {
      c.strokeStyle = "rgba(0,0,0,0.4)";
      c.lineWidth = 2;
      c.strokeRect(x, 30, 42, 100);
      c.fillStyle = "#11161c";
      c.fillRect(x + 8, 40, 26, 34);
    }
    c.fillStyle = col.skirt;
    c.fillRect(0, 132, 1024, 28);
  });
}

function t18Label(label: string, livery: string) {
  return cachedTexture(`t18-code|${label}|${livery}`, 128, 48, (c) => {
    c.fillStyle = t18Colors(livery).band;
    c.fillRect(0, 0, 128, 48);
    centreText(c, label, 64, 26, 26, "#ffffff", 120);
  });
}

/** The aerodynamic nose, from the side: [ahead of the body (m), height (m)], tip first. */
const T18_NOSE: [number, number][] = [
  [0.0, 0.78],
  [0.0, 1.18],
  [0.35, 1.58],
  [1.3, 2.26],
  [2.3, 2.86],
  [3.6, 3.7],
  [4.35, 3.92],
  [4.35, 0.78],
];

/** One car of the set, front at z = 0. Driving cars carry the nose (and the cab). */
function buildT18Car(livery: string, driving: boolean, label: string, panto: boolean, crew = true) {
  const g = new THREE.Group();
  const col = t18Colors(livery);
  const w = 3.24;
  const y0 = 0.8;
  const y1 = 3.92;
  const len = 24;
  const z0 = driving ? 4.35 : 0.2;
  const body = mat(col.body, 0.25, 0.35);
  const side = new THREE.MeshStandardMaterial({ map: t18SideTex(livery, driving), roughness: 0.3, metalness: 0.3 });
  const roof = mat(col.roof, 0.4, 0.4);
  mesh(new THREE.BoxGeometry(w, y1 - y0, len - 0.2 - z0), [side, side, roof, DARK(), body, body], g, 0, (y0 + y1) / 2, (z0 + len - 0.2) / 2);
  const r = mesh(new THREE.CylinderGeometry(w / 2, w / 2, len - 0.2 - z0, 18), roof, g, 0, y1 - 0.02, (z0 + len - 0.2) / 2);
  r.rotation.x = Math.PI / 2;
  r.scale.z = 0.09;
  // Skirt covering the underframe, sealed gangway to the next car.
  mesh(new THREE.BoxGeometry(w - 0.06, 0.42, len - 0.2 - z0), mat(col.skirt, 0.6, 0.3), g, 0, 0.62, (z0 + len - 0.2) / 2);
  mesh(new THREE.BoxGeometry(w - 0.1, y1 - y0 - 0.2, 0.42), body, g, 0, (y0 + y1) / 2, len - 0.05);
  const frame = DARK();
  for (const z of [3.6, len - 3.6]) bogie(g, z, 2, 2.6, 0.46, frame, frame);
  if (panto) pantograph(g, 12, y1 + 0.12, true);
  for (const s of [-1, 1]) sidePlate(g, t18Label(label, livery), 0.9, 0.34, s * (w / 2 + 0.01), 3.3, driving ? 6 : len - 3, s);
  if (driving) {
    // The nose: a side profile extruded across the car with rounded edges; it is hidden from the cab.
    const nose = new THREE.Group();
    nose.userData.keep = true;
    nose.name = "nose";
    g.add(nose);
    const bevel = 0.28;
    const shape = new THREE.Shape(T18_NOSE.map(([z, y]) => new THREE.Vector2(-z, y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: w - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.6, bevelSegments: 4, curveSegments: 6 });
    geo.translate(0, 0, -(w - bevel * 2) / 2);
    geo.rotateY(Math.PI / 2);
    // Taper towards the tip (a pointed nose, not a flat front) and paint the lower nose in the livery colour.
    const pos = geo.attributes.position;
    const colors: number[] = [];
    const bodyC = new THREE.Color(col.body);
    const bandC = new THREE.Color(col.band);
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const y = pos.getY(i);
      const t = Math.min(1, Math.max(0, z / 4.35));
      pos.setX(i, pos.getX(i) * (0.62 + 0.38 * Math.sqrt(t)));
      const c = y < 1.72 - z * 0.12 ? bandC : bodyC;
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    // The windscreen opening: the flat panel of the slope between profile points 4 and 5 is left out (the rounded
    // corners stay), so the cab behind shows through the glass.
    const [wa, wb] = [T18_NOSE[4], T18_NOSE[5]];
    const open = (() => {
      const flat = geo.index ? geo.toNonIndexed() : geo;
      const p = flat.attributes.position;
      const keep: number[] = [];
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const c = new THREE.Vector3();
      const n = new THREE.Vector3();
      const dz = wb[0] - wa[0];
      const dy = wb[1] - wa[1];
      const L = Math.hypot(dz, dy);
      for (let t = 0; t < p.count / 3; t++) {
        a.fromBufferAttribute(p, t * 3);
        b.fromBufferAttribute(p, t * 3 + 1);
        c.fromBufferAttribute(p, t * 3 + 2);
        n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
        const cz = (a.z + b.z + c.z) / 3;
        const cy = (a.y + b.y + c.y) / 3;
        // Distance of the centre from the slope line, and how far along it.
        const off = Math.abs((cz - wa[0]) * dy - (cy - wa[1]) * dz) / L;
        const along = ((cz - wa[0]) * dz + (cy - wa[1]) * dy) / (L * L);
        // The rounded edges push the flat panels about 0.17 m out from the profile line; the panel faces the way the
        // slope does (up and forward).
        const facing = n.z * (-dy / L) + n.y * (dz / L);
        if (!(off < 0.3 && along > 0.02 && along < 0.98 && facing > 0.9 && Math.abs(n.x) < 0.2)) keep.push(t);
      }
      const out = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(flat.attributes)) {
        const src = attr as THREE.BufferAttribute;
        const arr = new Float32Array(keep.length * 3 * src.itemSize);
        let k = 0;
        for (const t of keep) for (let v = 0; v < 3; v++) for (let i = 0; i < src.itemSize; i++) arr[k++] = src.array[(t * 3 + v) * src.itemSize + i];
        out.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize));
      }
      return out;
    })();
    const nm = new THREE.Mesh(open, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.35, side: THREE.DoubleSide }));
    nm.castShadow = true;
    nose.add(nm);
    // Windscreen on the slope, a colour band round the nose, the headlights and the coupler cover.
    const [za, ya] = T18_NOSE[4];
    const [zb, yb] = T18_NOSE[5];
    const slope = Math.atan2(zb - za, yb - ya);
    // Tinted glass over the opening, a little wider than it, and the cab behind (the car's front wall is its back).
    const glass = mesh(new THREE.PlaneGeometry(2.7, Math.hypot(zb - za, yb - ya) + 0.06), new THREE.MeshStandardMaterial({ color: "#0d1620", roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.38, depthWrite: false }), nose, 0, (ya + yb) / 2 + 0.12, (za + zb) / 2 - 0.2);
    glass.rotation.set(-slope, Math.PI, 0, "YXZ");
    glass.castShadow = false;
    cabRoom(nose, { front: za + 0.08, dir: -1, width: 2.3, floor: 2.02, top: y1 - 0.06, depth: z0 - za - 0.1, deskTop: ya + 0.05, crewFloor: 1.98, manned: crew });
    const band = mat(col.band, 0.35, 0.3);
    for (const s of [-1, 1]) {
      const lamp = mesh(new THREE.BoxGeometry(0.45, 0.09, 0.06), LAMP(), nose, s * 0.72, 1.85, 0.62);
      lamp.rotation.x = -0.6;
      lamp.userData.lamp = true;
    }
    mesh(new THREE.BoxGeometry(1.4, 0.36, 0.3), band, nose, 0, 0.95, 0.05);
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
  // A few dozen small parts: merged into one draw per material (about a dozen), for slower phones.
  m.add(mergeStatic(g));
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

/**
 * A Mumbai local's driving car from the WAG-9 model: the same body and pantographs, in the suburban colours (light
 * grey with the purple band), stretched to the car's length. Its nose is at z = 0, facing -z. Null until loaded.
 */
export function emuCabModel(len: number) {
  const m = model("wag9");
  if (!m) return null;
  swapPantographs(m, LOCOS.wag9.len);
  paint(m, "body", "#e4e1da");
  paint(m, "stripe", "#6e2a6a");
  paint(m, "roof", "#a9adb2");
  paint(m, "lettering", "#6e2a6a");
  yellowFront(m);
  // The motorman and the guard's mate in the leading cab (the rear car is the same body turned round).
  cabInterior(m, 0, -1, true);
  cabInterior(m, LOCOS.wag9.len, 1, false);
  const size = m.userData.size as THREE.Vector3;
  m.scale.z = (len - 0.12) / size.z;
  return m;
}

const EMU_YELLOW = new THREE.MeshStandardMaterial({ color: "#f7d117", roughness: 0.45, metalness: 0.2 });

/**
 * The local's yellow front, on the model itself: the body and roof faces of the nose that look forward (towards
 * -z, in the front 2.2 m, above the buffer beam) are split off into a yellow material, so the colour follows the cab's real shape.
 */
function yellowFront(m: THREE.Object3D) {
  m.updateMatrixWorld(true);
  const inv = m.matrixWorld.clone().invert();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || !["body", "roof"].includes(mesh.material.name)) return;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const toM = inv.clone().multiply(mesh.matrixWorld);
    const pos = geo.attributes.position;
    const keep: number[] = [];
    const front: number[] = [];
    for (let t = 0; t < pos.count / 3; t++) {
      a.fromBufferAttribute(pos, t * 3).applyMatrix4(toM);
      b.fromBufferAttribute(pos, t * 3 + 1).applyMatrix4(toM);
      c.fromBufferAttribute(pos, t * 3 + 2).applyMatrix4(toM);
      n.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
      const zc = (a.z + b.z + c.z) / 3;
      // Above the buffer beam (the buffers face forward too, and stay grey).
      const yc = (a.y + b.y + c.y) / 3;
      (zc < 2.2 && yc > 1.5 && n.z < -0.3 ? front : keep).push(t);
    }
    if (!front.length) return;
    // Triangles reordered: the rest first, then the front, as two groups with their own materials.
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(geo.attributes)) {
      const src = attr as THREE.BufferAttribute;
      const arr = new (src.array.constructor as Float32ArrayConstructor)(src.array.length);
      let k = 0;
      for (const t of [...keep, ...front]) for (let v = 0; v < 3; v++) for (let i = 0; i < src.itemSize; i++) arr[k++] = src.array[(t * 3 + v) * src.itemSize + i];
      out.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize, src.normalized));
    }
    out.addGroup(0, keep.length * 3, 0);
    out.addGroup(keep.length * 3, front.length * 3, 1);
    mesh.geometry = out;
    mesh.material = [mesh.material, EMU_YELLOW];
  });
}

/** See-through tinted window glass for the coach model (its own glass is solid dark). */
const COACH_GLASS = new THREE.MeshStandardMaterial({ color: "#1b2733", roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.42, depthWrite: false });
/**
 * The inside of a coach: walls facing inwards, with the cabin lights on (as they are by day too). It is inside the
 * coach's own shadow, so it takes no shadows and carries its own soft light.
 */
const COACH_INSIDE = new THREE.MeshStandardMaterial({ color: "#cfc6b0", roughness: 0.9, side: THREE.BackSide, emissive: "#5c5546" });
/** The seats and passengers, merged into one vertex-coloured mesh per coach, lit softly by the cabin lights. */
const PAX_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, emissive: "#3a3a3a" });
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
 * seed: the coach's label, so each coach keeps its own passengers.
 */
export function coachInside(g: THREE.Object3D, len: number, id: CoachId | "emu", seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
  const shell = new THREE.Mesh(new THREE.BoxGeometry(2.72, 1.8, len - 1.4), COACH_INSIDE);
  shell.position.set(0, 2.05, len / 2);
  shell.userData.keep = true;
  g.add(shell);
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
    for (const s of [-1, 1]) {
      parts.push(mesh(new THREE.BoxGeometry(0.95, 0.72, 0.1), seatC, inner, s * 0.82, 1.72, z + 0.32));
      for (const x of [0.95, 0.5]) if (rnd() < fill) person(s * x, z, true);
    }
    // The local: people standing in the aisle and by the doors as well.
    if (id === "emu") for (const x of [-0.15, 0.2]) if (rnd() < 0.7) person(x + (rnd() - 0.5) * 0.2, z + 0.7, false);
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

/** A coach from its 3D model: the LHB coach or the double-decker, painted, with its code plates and boards. */
function modelCoach(id: CoachId, livery: CoachLivery, label: string, dest: string) {
  // ICF coaches use the LHB model too, in the ICF blue with its cream line (the power car is still built in code).
  const m = id === "dd" ? model("dd") : id === "eog" ? null : model("lhb");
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
  // Windows you can see into, and the coach full of passengers (not the double-decker: two floors of windows).
  if (id !== "dd") {
    seeThroughGlass(m);
    dropModelInterior(m);
    coachInside(g, slot, id, label + dest);
  }
  const code = codeTex(label, CLASS_NAME[id], livery);
  const board = destTex(dest);
  const len = slot;
  for (const s of [-1, 1]) {
    for (const z of [2.8, len - 2.8]) sidePlate(g, code, 1.05, 0.35, s * (size.x / 2 + 0.02), 1.75, z, s);
    sidePlate(g, board, 1.6, 0.25, s * (size.x / 2 + 0.02), size.y - 0.75, len / 2, s);
  }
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

export function buildRake(r: Rake, dest: string, pantoUp = true) {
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
            : buildWap7(r.locoLivery, pantoUp, r.loco as Electric);
  g.add(loco);
  let z = LOCOS[r.loco === "emu" ? "wap7" : r.loco].len;
  const labels = coachLabels(r.coaches);
  r.coaches.forEach((id, i) => {
    // The joint ahead of this vehicle: coupled to the one in front, and between two passenger coaches the
    // rubber gangway bellows that join them.
    const prev = i === 0 ? "loco" : r.coaches[i - 1];
    coupling(g, z, prev !== "loco" && prev !== "bcn" && id !== "bcn");
    const c = id === "bcn" ? buildWagon() : (modelCoach(id, r.livery, labels[i], dest) ?? buildCoach(id, r.livery, labels[i], dest));
    c.position.z = z;
    g.add(c);
    z += coachLen(id, r.family);
  });
  if (r.coaches.length) tailLamp(g, z - 0.05);
  return mergeStatic(g);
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
