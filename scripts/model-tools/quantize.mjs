/**
 * Shrinks a GLB from scripts/convert-models.mjs with KHR_mesh_quantization (three.js's GLTFLoader reads it as is):
 * positions as 16-bit integers scaled into each mesh's own box, normals as 8-bit integers. A vertex goes from 24
 * bytes to 12, and indices fit in 16 bits where a mesh has fewer than 65,536 vertices. The detail lost is under a
 * 65,000th of a mesh's size: a millimetre on a locomotive.
 *
 * Each mesh's box goes into its node's translation and scale, so a node must not be scaled or rotated already (the
 * converter's output never is; a wheelset node only carries a translation, and the game turns it about x, which a
 * scale applied before the turn does not disturb). The exporter's matrix for a moved node is read as its translation.
 */

const FLOAT = 5126;
const SHORT = 5122;
const BYTE = 5120;
const USHORT = 5123;
const UINT = 5125;

/** @param {Buffer} glb @returns {Buffer} */
export function quantizeGlb(glb) {
  const jsonLen = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLen).toString("utf8"));
  const binStart = 20 + jsonLen + 8;
  const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));

  const read = (i) => {
    const a = gltf.accessors[i];
    const bv = gltf.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const T = { [FLOAT]: Float32Array, [UINT]: Uint32Array, [USHORT]: Uint16Array, 5121: Uint8Array }[a.componentType];
    const stride = bv.byteStride ?? n * T.BYTES_PER_ELEMENT;
    const out = new T(a.count * n);
    const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    for (let k = 0; k < a.count; k++) {
      const off = base + k * stride;
      for (let c = 0; c < n; c++) out[k * n + c] = T === Float32Array ? bin.readFloatLE(off + c * 4) : T === Uint32Array ? bin.readUInt32LE(off + c * 4) : T === Uint16Array ? bin.readUInt16LE(off + c * 2) : bin[off + c];
    }
    return out;
  };

  // The new binary chunk, built view by view (each 4-byte aligned).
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
  const addAccessor = (a) => accessors.push(a) - 1;

  // Which node shows each mesh (for its translation and scale).
  const nodeOf = new Map();
  gltf.nodes.forEach((nd, i) => nd.mesh !== undefined && nodeOf.set(nd.mesh, i));

  gltf.meshes.forEach((mesh, mi) => {
    const node = gltf.nodes[nodeOf.get(mi)];
    // The exporter writes a moved node (a wheelset) as a matrix: a pure translation becomes a translation.
    if (node.matrix) {
      const m = node.matrix;
      const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      if (id.some((v, k) => Math.abs(m[k] - v) > 1e-6) || Math.abs(m[15] - 1) > 1e-6) throw new Error(`quantize: node of mesh ${mi} is rotated or scaled`);
      node.translation = [m[12], m[13], m[14]];
      delete node.matrix;
    }
    if (node.rotation || node.scale) throw new Error(`quantize: node of mesh ${mi} is rotated or scaled`);
    if (mesh.primitives.length !== 1) throw new Error(`quantize: mesh ${mi} has ${mesh.primitives.length} primitives`);
    const prim = mesh.primitives[0];
    const pos = read(prim.attributes.POSITION);
    const count = pos.length / 3;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < pos.length; k++) {
      lo[k % 3] = Math.min(lo[k % 3], pos[k]);
      hi[k % 3] = Math.max(hi[k % 3], pos[k]);
    }
    const mid = lo.map((v, c) => (v + hi[c]) / 2);
    const half = lo.map((v, c) => Math.max((hi[c] - v) / 2, 1e-6));
    // Positions: 16-bit, normalised to -1..1 across the mesh's box (stride 8: glTF wants 4-byte steps).
    const pbuf = Buffer.alloc(count * 8);
    const qlo = [32767, 32767, 32767];
    const qhi = [-32767, -32767, -32767];
    for (let k = 0; k < count; k++)
      for (let c = 0; c < 3; c++) {
        const q = Math.max(-32767, Math.min(32767, Math.round(((pos[k * 3 + c] - mid[c]) / half[c]) * 32767)));
        pbuf.writeInt16LE(q, k * 8 + c * 2);
        qlo[c] = Math.min(qlo[c], q);
        qhi[c] = Math.max(qhi[c], q);
      }
    prim.attributes.POSITION = addAccessor({ bufferView: addView(pbuf, 8, 34962), componentType: SHORT, normalized: true, count, type: "VEC3", min: qlo.map((q) => q / 32767), max: qhi.map((q) => q / 32767) });
    // The node carries the box: translation to its middle, scale to its half size.
    const t = node.translation ?? [0, 0, 0];
    node.translation = t.map((v, c) => v + mid[c]);
    node.scale = half;
    // Normals: 8-bit (stride 4). Under the node's uneven scale a normal must be scaled by the inverse, then made unit.
    if (prim.attributes.NORMAL !== undefined) {
      const nrm = read(prim.attributes.NORMAL);
      const nbuf = Buffer.alloc(count * 4);
      for (let k = 0; k < count; k++) {
        const v = [0, 1, 2].map((c) => nrm[k * 3 + c] * half[c]);
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        for (let c = 0; c < 3; c++) nbuf.writeInt8(Math.round((v[c] / l) * 127), k * 4 + c);
      }
      prim.attributes.NORMAL = addAccessor({ bufferView: addView(nbuf, 4, 34962), componentType: BYTE, normalized: true, count, type: "VEC3" });
    }
    for (const k of Object.keys(prim.attributes)) if (k !== "POSITION" && k !== "NORMAL") throw new Error(`quantize: mesh ${mi} has ${k}`);
    // Indices: 16-bit when they fit.
    if (prim.indices !== undefined) {
      const idx = read(prim.indices);
      const small = count < 65536;
      const ibuf = Buffer.alloc(idx.length * (small ? 2 : 4));
      for (let k = 0; k < idx.length; k++) {
        if (small) ibuf.writeUInt16LE(idx[k], k * 2);
        else ibuf.writeUInt32LE(idx[k], k * 4);
      }
      prim.indices = addAccessor({ bufferView: addView(ibuf, 0, 34963), componentType: small ? USHORT : UINT, count: idx.length, type: "SCALAR" });
    }
  });
  if (gltf.images?.length) throw new Error("quantize: models with textures are not handled");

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
