/**
 * Shrinks a GLB to about half: positions as 16-bit integers scaled into each part's own box, normals as 8-bit
 * integers, indices as 16-bit where they fit (KHR_mesh_quantization, so three.js's GLTFLoader reads the integers).
 * A vertex goes from 24 bytes to 12. The detail lost is under a 65,000th of a part's size: a millimetre on a
 * locomotive.
 *
 * The box (its middle and half size) is stored on each part as `extras.q`, which GLTFLoader puts in the geometry's
 * userData; the game turns the integers back into metres as a model loads (src/games/local/models.ts, dequantize),
 * so the nodes, their transforms and every geometry the game reads stay exactly as before. A quantized file is
 * therefore for this game: a plain glTF viewer would show each part squeezed into a 2 m box.
 *
 * Works on any layout (parts sharing a mesh, rotated nodes, several parts to a mesh); not on textured models.
 */

const FLOAT = 5126;
const SHORT = 5122;
const BYTE = 5120;
const USHORT = 5123;
const UINT = 5125;
const UBYTE = 5121;
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SIZE = { [FLOAT]: 4, [UINT]: 4, [USHORT]: 2, [UBYTE]: 1, [SHORT]: 2, [BYTE]: 1 };

/** True if the GLB was already shrunk by quantizeGlb. */
export function isQuantized(glb) {
  const jsonLen = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
  return !!gltf.extensionsUsed?.includes("KHR_mesh_quantization");
}

/** @param {Buffer} glb @returns {Buffer} */
export function quantizeGlb(glb) {
  const jsonLen = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
  if (gltf.extensionsUsed?.includes("KHR_mesh_quantization")) throw new Error("quantize: already quantized");
  if (gltf.images?.length) throw new Error("quantize: models with textures are not handled");
  if (gltf.animations?.length || gltf.skins?.length) throw new Error("quantize: animations and skins are not handled");
  const binStart = 20 + jsonLen + 8;
  const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));

  /** An accessor's values as plain numbers (any component type, any stride). */
  const read = (i) => {
    const a = gltf.accessors[i];
    const bv = gltf.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type];
    const sz = SIZE[a.componentType];
    const stride = bv.byteStride ?? n * sz;
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const t = a.componentType;
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < n; c++) {
        const off = base + k * stride + c * sz;
        out[k * n + c] = t === FLOAT ? bin.readFloatLE(off) : t === UINT ? bin.readUInt32LE(off) : t === USHORT ? bin.readUInt16LE(off) : t === UBYTE ? bin[off] : t === SHORT ? bin.readInt16LE(off) : bin.readInt8(off);
      }
    return out;
  };

  // The new binary chunk, view by view (each 4-byte aligned).
  const chunks = [];
  let length = 0;
  const views = [];
  const addView = (buf, stride, target) => {
    const pad = (4 - (length % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      length += pad;
    }
    views.push({ buffer: 0, byteOffset: length, byteLength: buf.length, ...(stride ? { byteStride: stride } : {}), ...(target ? { target } : {}) });
    chunks.push(buf);
    length += buf.length;
    return views.length - 1;
  };
  const accessors = [];
  const add = (a) => accessors.push(a) - 1;

  /** Positions: 16-bit, normalised to -1..1 across their own box (stride 8: glTF wants 4-byte steps). */
  const positions = (i) => {
    const vals = read(i);
    const count = vals.length / 3;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < vals.length; k++) {
      lo[k % 3] = Math.min(lo[k % 3], vals[k]);
      hi[k % 3] = Math.max(hi[k % 3], vals[k]);
    }
    const mid = lo.map((v, c) => (v + hi[c]) / 2);
    const half = lo.map((v, c) => Math.max((hi[c] - v) / 2, 1e-6));
    const buf = Buffer.alloc(count * 8);
    for (let k = 0; k < count; k++)
      for (let c = 0; c < 3; c++) buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(((vals[k * 3 + c] - mid[c]) / half[c]) * 32767))), k * 8 + c * 2);
    const acc = add({ bufferView: addView(buf, 8, 34962), componentType: SHORT, normalized: true, count, type: "VEC3", min: [-1, -1, -1], max: [1, 1, 1] });
    return { acc, q: { mid, half } };
  };

  /** Normals: 8-bit (stride 4). They stay true normals: the game restores the positions before lighting them. */
  const normals = (i) => {
    const vals = read(i);
    const count = vals.length / 3;
    const buf = Buffer.alloc(count * 4);
    for (let k = 0; k < count; k++) {
      const l = Math.hypot(vals[k * 3], vals[k * 3 + 1], vals[k * 3 + 2]) || 1;
      for (let c = 0; c < 3; c++) buf.writeInt8(Math.round((vals[k * 3 + c] / l) * 127), k * 4 + c);
    }
    return add({ bufferView: addView(buf, 4, 34962), componentType: BYTE, normalized: true, count, type: "VEC3" });
  };

  /** Indices: 16-bit when every index fits. */
  const indices = (i) => {
    const vals = read(i);
    const small = vals.every((v) => v < 65536);
    const buf = Buffer.alloc(vals.length * (small ? 2 : 4));
    for (let k = 0; k < vals.length; k++) {
      if (small) buf.writeUInt16LE(vals[k], k * 2);
      else buf.writeUInt32LE(vals[k], k * 4);
    }
    return add({ bufferView: addView(buf, 0, 34963), componentType: small ? USHORT : UINT, count: vals.length, type: "SCALAR" });
  };

  // Each accessor converted once, however many parts use it.
  const done = new Map();
  const once = (kind, i, fn) => {
    const key = `${kind}:${i}`;
    if (!done.has(key)) done.set(key, fn(i));
    return done.get(key);
  };
  for (const mesh of gltf.meshes)
    for (const prim of mesh.primitives) {
      if (prim.targets) throw new Error("quantize: morph targets are not handled");
      for (const name of Object.keys(prim.attributes)) if (name !== "POSITION" && name !== "NORMAL") throw new Error(`quantize: attribute ${name} is not handled`);
      const p = once("pos", prim.attributes.POSITION, positions);
      prim.attributes.POSITION = p.acc;
      prim.extras = { ...(prim.extras ?? {}), q: { mid: p.q.mid, half: p.q.half } };
      if (prim.attributes.NORMAL !== undefined) prim.attributes.NORMAL = once("nrm", prim.attributes.NORMAL, normals);
      if (prim.indices !== undefined) prim.indices = once("idx", prim.indices, indices);
    }

  gltf.accessors = accessors;
  gltf.bufferViews = views;
  const padEnd = (4 - (length % 4)) % 4;
  if (padEnd) chunks.push(Buffer.alloc(padEnd));
  const newBin = Buffer.concat(chunks);
  gltf.buffers = [{ byteLength: newBin.length }];
  gltf.extensionsUsed = [...new Set([...(gltf.extensionsUsed ?? []), "KHR_mesh_quantization"])];
  gltf.extensionsRequired = [...new Set([...(gltf.extensionsRequired ?? []), "KHR_mesh_quantization"])];

  let json = Buffer.from(JSON.stringify(gltf), "utf8");
  const jpad = (4 - (json.length % 4)) % 4;
  if (jpad) json = Buffer.concat([json, Buffer.alloc(jpad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + newBin.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(json.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(newBin.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, json, bh, newBin]);
}
