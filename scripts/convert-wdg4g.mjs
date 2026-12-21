#!/usr/bin/env node
/**
 * Turns the detailed WDG-4G diesel model (a Blender export: 80 parts, about 256,000 triangles, every material white)
 * into public/models/wdg4g.glb, light enough for phones:
 *
 * - the parts nobody sees from outside are left out (wiring, cables, breakers, switches, the cab instruments);
 * - the heavy parts are simplified with meshoptimizer (the bogies, wheels, vents, couplers...);
 * - every material gets a colour by its name (the game repaints the body in each engine's livery);
 * - the model has wheelsets only under the front bogie: they are copied, mirrored, under the rear one, and every
 *   wheelset is its own node named "wheel" at its axle, so the game can spin them.
 *
 *   node scripts/convert-wdg4g.mjs "path/to/WDG 4G.glb"
 *
 * Only Node is needed (meshoptimizer comes with the project's dependencies).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MeshoptSimplifier } from "meshoptimizer";

import { quantizeGlb } from "./model-tools/quantize.mjs";

const src = process.argv[2];
if (!src) {
  console.error('usage: node scripts/convert-wdg4g.mjs "path/to/WDG 4G.glb"');
  process.exit(1);
}
const out = join("public", "models", "wdg4g.glb");

// ---- read the GLB ----------------------------------------------------------------------------------------------
const buf = readFileSync(src);
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
const binStart = 20 + jsonLen + 8;
const bin = buf.subarray(binStart, binStart + buf.readUInt32LE(20 + jsonLen));
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const TYPED = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

function readAccessor(i) {
  const a = gltf.accessors[i];
  const bv = gltf.bufferViews[a.bufferView];
  const T = TYPED[a.componentType];
  const n = COMPONENTS[a.type];
  const stride = bv.byteStride ?? n * T.BYTES_PER_ELEMENT;
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const outArr = new T(a.count * n);
  for (let k = 0; k < a.count; k++) {
    const off = bin.byteOffset + base + k * stride;
    const row = new T(bin.buffer.slice(off, off + n * T.BYTES_PER_ELEMENT));
    outArr.set(row, k * n);
  }
  return outArr;
}

// ---- what to keep, and how much to simplify --------------------------------------------------------------------
/** Parts left out: inside the body, under the frame, or too small to see from the lineside. */
const DROP = new Set([
  "Electrical Wiring", "Electrical Cable", "Circuit Breaker", "Air Break Compressor", "Air Pressure Connector",
  "Audio Alarm Panel", "Body CBC Connector Holder", "Bogie Brake Hose", "Bogie Chain", "Control Compartment Light Switch",
  "Engine Control Switch", "Engine Control Switch Label", "Engine Start/Stop Switch", "Engine Start Stop Switch",
  "Front Electric Socket", "Fuel Cap", "Fuel Level Indicator", "Sander Pipe", "CBC Coupler Unlocker", "Cabin Light",
  "AC Cabin Control Box", "AC Cabin Controls", "Air Guage Pressure", "Alerter", "ALP Instrument Display 01",
  "ALP Instrument Display 02", "Brake Handle", "Circuit Breaker Control Box", "Electronic Brake Valve Control Box",
  "Engine Circuit Breaker", "Guage Light Dimmer", "Guage Light Label", "Headlight Control", "Horn & Sand Switch",
  "Instrument Cluster", "Lead Axle Sander Switch", "LP Instrument Display 01", "LP Instrument Display 02",
  "Master Control Box", "MU Engine Start/Stop", "Power Handle", "Reverser Handle", "Hand Support Pipe Holder",
]);

/** Colours by material name (sRGB hex); the game paints the body parts in the livery. */
const COLOURS = [
  [/^(Body|Outer Cabin|Cabin Door)$/, "#1f4f9c", 0.45, 0.25],
  [/Glass Grill/, "#1c1f23", 0.5, 0.5],
  [/Glass/, "#1b2733", 0.1, 0.4],
  [/Sun Shade/, "#202326", 0.6, 0.3],
  [/^Wheel/, "#4a4d52", 0.45, 0.8],
  [/Head Lights|Classification Light|Flasher/, "#e9e5dc", 0.3, 0.2],
  [/Horn/, "#9aa1a8", 0.35, 0.8],
  [/Handbar|Hand Support|Loco Stair/, "#e8e8e2", 0.5, 0.3],
  [/Interior Cabin/, "#7f949e", 0.75, 0.1],
  [/Cabin Desk/, "#2a2f36", 0.7, 0.2],
  [/Loco Chair/, "#3b3f46", 0.8, 0.1],
  [/Radiator|AC Vent|Air Filter/, "#3a3d42", 0.6, 0.5],
  [/Bogie|Frame|Shield|Buffer|Coupler|Fuel Tank|Suspension|Shock/, "#2b2e33", 0.7, 0.4],
];
const colourOf = (name) => COLOURS.find(([re]) => re.test(name)) ?? [null, "#3a3d42", 0.6, 0.4];
const linear = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** How many triangles to keep: big parts much fewer, small ones as they are. */
function target(tris, name) {
  if (/^Wheel/.test(name)) return Math.min(tris, 900);
  if (tris > 20000) return Math.round(tris * 0.1);
  if (tris > 8000) return Math.round(tris * 0.16);
  if (tris > 3000) return Math.round(tris * 0.3);
  if (tris > 1200) return Math.round(tris * 0.55);
  return tris;
}

// ---- rebuild -----------------------------------------------------------------------------------------------------
await MeshoptSimplifier.ready;
const chunks = [];
let offset = 0;
const newViews = [];
const newAccessors = [];
function pushData(typed, target) {
  const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (offset % 4)) % 4;
  if (pad) {
    chunks.push(new Uint8Array(pad));
    offset += pad;
  }
  chunks.push(bytes);
  newViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
  offset += bytes.byteLength;
  return newViews.length - 1;
}
function addAccessor(typed, type, componentType, target, withBounds) {
  const view = pushData(typed, target);
  const n = COMPONENTS[type];
  const acc = { bufferView: view, componentType, count: typed.length / n, type };
  if (withBounds) {
    const min = Array(n).fill(Infinity);
    const max = Array(n).fill(-Infinity);
    for (let i = 0; i < typed.length; i++) {
      min[i % n] = Math.min(min[i % n], typed[i]);
      max[i % n] = Math.max(max[i % n], typed[i]);
    }
    acc.min = min;
    acc.max = max;
  }
  newAccessors.push(acc);
  return newAccessors.length - 1;
}

const materials = [];
const materialIndex = new Map();
function material(name) {
  if (materialIndex.has(name)) return materialIndex.get(name);
  const [, hex, rough, metal] = colourOf(name);
  materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [...linear(hex), 1], roughnessFactor: rough, metallicFactor: metal } });
  materialIndex.set(name, materials.length - 1);
  return materials.length - 1;
}

const meshes = [];
const nodes = [];
let before = 0;
let after = 0;
for (const node of gltf.nodes) {
  if (node.mesh === undefined || DROP.has(node.name)) continue;
  const prims = [];
  for (const p of gltf.meshes[node.mesh].primitives) {
    const pos = readAccessor(p.attributes.POSITION);
    const nor = p.attributes.NORMAL !== undefined ? readAccessor(p.attributes.NORMAL) : null;
    let idx = p.indices !== undefined ? new Uint32Array(readAccessor(p.indices)) : Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
    const name = p.material !== undefined ? gltf.materials[p.material].name : node.name;
    const tris = idx.length / 3;
    before += tris;
    const want = target(tris, name);
    if (want < tris) {
      const [simple] = MeshoptSimplifier.simplify(idx, pos, 3, want * 3, 0.05, []);
      if (simple.length >= 3) idx = simple;
    }
    after += idx.length / 3;
    // Only the vertices still used.
    const remap = new Map();
    const used = [];
    const newIdx = new Uint32Array(idx.length);
    for (let i = 0; i < idx.length; i++) {
      let r = remap.get(idx[i]);
      if (r === undefined) {
        r = used.length;
        remap.set(idx[i], r);
        used.push(idx[i]);
      }
      newIdx[i] = r;
    }
    const P = new Float32Array(used.length * 3);
    const N = nor ? new Float32Array(used.length * 3) : null;
    used.forEach((v, i) => {
      P.set(pos.subarray(v * 3, v * 3 + 3), i * 3);
      if (N) N.set(nor.subarray(v * 3, v * 3 + 3), i * 3);
    });
    const attributes = { POSITION: addAccessor(P, "VEC3", 5126, 34962, true) };
    if (N) attributes.NORMAL = addAccessor(N, "VEC3", 5126, 34962, false);
    const small = used.length < 65536;
    const indices = addAccessor(small ? Uint16Array.from(newIdx) : newIdx, "SCALAR", small ? 5123 : 5125, 34963, false);
    prims.push({ attributes, indices, material: material(name) });
  }
  meshes.push({ name: node.name, primitives: prims });
  const n = { name: /^Wheel/.test(node.name) ? "wheel" : node.name, mesh: meshes.length - 1 };
  for (const k of ["translation", "rotation", "scale"]) if (node[k]) n[k] = node[k];
  nodes.push(n);
  // The rear bogie has no wheelsets in the model: the same wheelset again, mirrored along the loco.
  if (/^Wheel/.test(node.name) && node.translation) nodes.push({ name: "wheel", mesh: meshes.length - 1, translation: [node.translation[0], node.translation[1], -node.translation[2]] });
}

const binOut = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
const json = {
  asset: { version: "2.0", generator: "indian-train-yatra convert-wdg4g.mjs (from a Blender export)" },
  scene: 0,
  scenes: [{ name: "WDG-4G", nodes: nodes.map((_, i) => i) }],
  nodes,
  meshes,
  materials,
  accessors: newAccessors,
  bufferViews: newViews,
  buffers: [{ byteLength: binOut.length }],
};
const jsonBuf = Buffer.from(JSON.stringify(json));
const jsonPad = Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20);
const binPad = Buffer.alloc((4 - (binOut.length % 4)) % 4, 0);
const jsonChunk = Buffer.concat([jsonBuf, jsonPad]);
const binChunk = Buffer.concat([binOut, binPad]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);
const jh = Buffer.alloc(8);
jh.writeUInt32LE(jsonChunk.length, 0);
jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8);
bh.writeUInt32LE(binChunk.length, 0);
bh.writeUInt32LE(0x004e4942, 4);
// Shrunk (positions and normals as small integers, scripts/model-tools/quantize.mjs): about half the size.
writeFileSync(out, quantizeGlb(Buffer.concat([header, jh, jsonChunk, bh, binChunk])));
console.log(`${out}: ${nodes.length} parts, ${Math.round(before)} -> ${Math.round(after)} triangles (wheels copied to the rear bogie), ${(binOut.length / 1024 / 1024).toFixed(2)} MB of geometry`);
