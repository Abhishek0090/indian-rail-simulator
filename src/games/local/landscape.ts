import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { hash } from "../shared/random";
import { cachedTexture } from "../shared/rig3d";

import type { Theme } from "./routes";
import { whenPhoto } from "./photo-tex";

/**
 * The land beside the line: a terrain mesh with hills, valleys and river channels, the water in the rivers, and
 * the trees. Heights are worked out on the CPU from world-fixed noise, so the same function places the trees, and
 * the mesh is rebuilt every few tens of metres as the train moves (like the town scenery).
 *
 * Coordinates: x across the line (your track at x = 0), p metres along the line (world z = origin - p).
 */

/** Height of the flat ground at the tracks (the old ground plane). */
export const GROUND_Y = -0.12;
/** Water level in the rivers. */
export const WATER_Y = -0.9;
/** River bed depth. */
const BED_Y = -3.2;

// ---- noise ----------------------------------------------------------------------------------

function vnoise(x: number, y: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise in 0..1. */
function fbm(x: number, y: number, oct = 4) {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y);
    n += a;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
    a *= 0.5;
  }
  return s / n;
}

/** Ridged noise in 0..1: sharp crests, like the Sahyadri. */
function ridged(x: number, y: number, oct = 4) {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    const r = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    s += a * r * r;
    n += a;
    x = x * 2.1 + 5.3;
    y = y * 2.1 + 11.9;
    a *= 0.5;
  }
  return s / n;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- what the land looks like along the line ------------------------------------------------

/** What the terrain needs to know about the duty. Built by the scene from the game. */
export interface LandInfo {
  key: string;
  routeId: string;
  /** Right edge of the tracks (the down line, or the outer fast line on Mumbai). */
  right0: number;
  themeAt: (p: number) => Theme;
  kmAt: (p: number) => number;
  stations: number[];
  platformLen: number;
  bridges: [number, number][];
  tunnels: [number, number][];
  crossings: number[];
  /** Line position of the Dudhsagar cliff, if any. */
  falls: number | null;
  /** Tracks beside the line on the left (station loops, a freight's siding, the shed line): flat, level land there. */
  yards: [number, number][];
}

interface Row {
  /** Extra flat ground beyond the tracks on the left and the right. */
  flatL: number;
  flatR: number;
  /** Hill height on each side, and how far the slope runs up to it. */
  ampL: number;
  ampR: number;
  ramp: number;
  /** 0 rolling (fbm), 1 ridged mountains. */
  ridge: number;
  /** Ground bumps away from the line. */
  bumps: number;
  /**
   * The line's bank on each side, in metres: above zero it runs on an embankment (the land beside it that much
   * lower), below zero in a cutting (the land that much higher). Level at stations, crossings and tunnel mouths.
   */
  bankL: number;
  bankR: number;
  /** 0 suburban, 1 town, 2 plains, 3 konkan, 4 ghat (colours). */
  kind: number;
}

// Colours below are written as sRGB (as picked by eye) and converted to the renderer's linear working space.
const ROCK_RED = new THREE.Color().setRGB(0.45, 0.3, 0.24, THREE.SRGBColorSpace);
const ROCK_GREY = new THREE.Color().setRGB(0.42, 0.4, 0.37, THREE.SRGBColorSpace);
const MUD = new THREE.Color().setRGB(0.42, 0.38, 0.3, THREE.SRGBColorSpace);
/** sRGB channel value to linear. */
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));


function themeRow(th: Theme): Row {
  switch (th) {
    case "ghat":
      return { flatL: 6, flatR: 10, ampL: 150, ampR: 70, ramp: 70, ridge: 1, bumps: 2.2, bankL: 0, bankR: 0, kind: 4 };
    case "konkan":
      return { flatL: 10, flatR: 12, ampL: 46, ampR: 40, ramp: 110, ridge: 0, bumps: 1.6, bankL: 0, bankR: 0, kind: 3 };
    case "plains":
      return { flatL: 14, flatR: 14, ampL: 7, ampR: 7, ramp: 220, ridge: 0, bumps: 0.7, bankL: 0, bankR: 0, kind: 2 };
    case "town":
      return { flatL: 120, flatR: 120, ampL: 4, ampR: 4, ramp: 200, ridge: 0, bumps: 0.3, bankL: 0, bankR: 0, kind: 1 };
    default:
      return { flatL: 400, flatR: 400, ampL: 0, ampR: 0, ramp: 100, ridge: 0, bumps: 0, bankL: 0, bankR: 0, kind: 0 };
  }
}

const ROW_STEP = 4;
/** The bank's side slope starts this far out from the outer rails (the masts stand at 3.3 m). */
const BANK_X0 = 5;
/** How far out the side slope runs for a bank of this height: about 1 in 1.7, like an earth bank. */
const bankRun = (bank: number) => 1 + Math.abs(bank) * 1.7;

/** The terrain: heights, the mesh, and the river water. */
export class Land {
  readonly mesh: THREE.Mesh;
  private info: LandInfo | null = null;
  private rows: Row[] = [];
  private rowP0 = 0;
  private cols: number[] = [];
  /** The mesh's rows (line positions) and heights, for placing things exactly on its surface. */
  private ps: number[] = [];
  private heights = new Float32Array(0);

  constructor(parent: THREE.Object3D, fine: boolean) {
    this.setDetail(fine);
    const detail = cachedTexture("land-detail", 256, 256, (c) => {
      c.fillStyle = "#e2e2e2";
      c.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) {
        const v = hash(i, 71);
        c.fillStyle = v > 0.6 ? "rgba(255,255,255,0.35)" : v > 0.25 ? "rgba(60,50,40,0.18)" : "rgba(40,70,20,0.2)";
        const s = 1 + hash(i, 72) * 4;
        c.fillRect(hash(i, 73) * 256, hash(i, 74) * 256, s, s * (0.6 + hash(i, 75)));
      }
    });
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    const material = new THREE.MeshStandardMaterial({ map: detail, vertexColors: true, roughness: 1 });
    // The photographed ground (greyscale, so each area keeps its colour) and its relief, once loaded.
    whenPhoto("ground-detail", (t) => {
      material.map = t;
      material.needsUpdate = true;
    });
    whenPhoto("ground-normal", (t) => {
      material.normalMap = t;
      material.normalScale.set(1.3, 1.3);
      material.needsUpdate = true;
    });
    unTile(material);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
  }

  /** Columns across the line: close together by the tracks, wider apart far out (fewer when not fine). Used from the next rebuild. */
  setDetail(fine: boolean) {
    const xs: number[] = [];
    for (let x = 6; x < 1000; x += 2.5 + Math.abs(x - 6) * (fine ? 0.055 : 0.075)) xs.push(x);
    const cols = [...xs.map((x) => -x).reverse(), 0, 3, 7, 10, ...xs.map((x) => x + 14)];
    this.cols = cols.filter((x, i) => i === 0 || x > cols[i - 1] + 0.5);
  }

  /** The row parameters at p, straight from the duty (before smoothing). */
  private rawRow(p: number): Row {
    const info = this.info!;
    const th = info.themeAt(p);
    const r = themeRow(th);
    // Embankments and cuttings, changing every few hundred metres: across the plains the line runs on a bank;
    // in the Konkan it goes from banks over the paddy to cuttings through the laterite; in the ghats it is cut
    // into the hill on the left and built out over the valley on the right.
    const nb = smooth(0.3, 0.7, fbm(p / 420 + 11, 3.7, 3));
    const nb2 = smooth(0.3, 0.7, fbm(p / 300 + 41, 9.1, 3));
    if (th === "plains") r.bankL = r.bankR = 0.8 + 2.8 * nb;
    else if (th === "konkan") {
      r.bankL = -4.5 + 8 * nb;
      r.bankR = -3.5 + 7 * nb2;
    } else if (th === "ghat") {
      r.bankL = -1.5 - 3.5 * nb;
      r.bankR = 1 + 4.5 * nb2;
    }
    // Stations: wide flat ground for the platforms, the station building and the town blocks behind.
    const st = info.stations.reduce((m, sp) => Math.min(m, Math.abs(sp - p) - info.platformLen / 2), Infinity);
    const stationFlat = 1 - smooth(20, 160, st);
    // Level with the land for the station yard (its loops and points), for the road at a crossing and at a
    // tunnel mouth.
    const lc0 = info.crossings.reduce((m, c) => Math.min(m, Math.abs(c - p)), Infinity);
    const tun0 = info.tunnels.reduce((m, [a, b]) => Math.min(m, p < a ? a - p : p > b ? p - b : 0), Infinity);
    const level = smooth(60, 300, st) * smooth(25, 110, lc0) * smooth(40, 200, tun0);
    r.bankL *= level;
    r.bankR *= level;
    // A goods yard: level with the line, with room on the left for its two tracks and the wagons.
    const yd = info.yards.reduce((m, [a, b]) => Math.min(m, p < a ? a - p : p > b ? p - b : 0), Infinity);
    const yard = 1 - smooth(20, 160, yd);
    if (yard > 0) {
      r.bankL *= 1 - yard;
      r.flatL += 30 * yard;
    }
    if (stationFlat > 0) {
      r.flatL += 80 * stationFlat;
      r.flatR += 80 * stationFlat;
    }
    // Tunnels: the hills come right down to the line.
    const tun = info.tunnels.reduce((m, [a, b]) => Math.min(m, p < a ? a - p : p > b ? p - b : 0), Infinity);
    const inHill = 1 - smooth(30, 160, tun);
    if (inHill > 0 && (th === "ghat" || th === "konkan")) {
      r.flatL *= 1 - inHill;
      r.flatR *= 1 - inHill;
      r.ampL *= 1 + 0.4 * inHill;
      r.ampR *= 1 + 0.4 * inHill;
      r.ramp *= 1 - 0.45 * inHill;
    }
    // Level crossings: the road runs flat out to both sides.
    const lc = info.crossings.reduce((m, c) => Math.min(m, Math.abs(c - p)), Infinity);
    const road = 1 - smooth(14, 60, lc);
    if (road > 0) {
      r.ampL *= 1 - road;
      r.ampR *= 1 - road;
      r.bumps *= 1 - road;
    }
    // Dudhsagar: keep the view of the falls open on the left.
    if (info.falls !== null && p > info.falls - 400 && p < info.falls + 130) {
      r.ampL = 0;
      r.flatL = 200;
    }
    // Mumbai: Parsik hill to the west between Kalwa and Diva, behind the buildings.
    if (info.routeId === "mumbai") {
      const km = info.kmAt(p);
      if (km > 36.5 && km < 44) {
        const k = Math.min(smooth(36.5, 37.5, km), 1 - smooth(43, 44, km));
        r.ampL = 75 * k;
        r.flatL = 150;
        r.ramp = 120;
        r.bumps = 1;
      }
    }
    return r;
  }

  /** Builds the table of smoothed rows for p0..p1. */
  /**
   * What a rebuild can reuse from the last one (the land moved on 40 m, most of it is the same): the raw row settings,
   * and each mesh row's heights and colours, by line position (all on world-fixed grids). Cleared when the duty, the
   * level yards or the detail change; rows far from the train are dropped.
   */
  private cacheKey = "";
  private rawCache = new Map<number, Row>();
  private rowCache = new Map<number, { h: Float32Array; c: Float32Array }>();
  private indexCache: { nx: number; nz: number; index: THREE.BufferAttribute } | null = null;

  private buildRows(p0: number, p1: number) {
    // On the ROW_STEP grid, so the raw rows are the same ones from one rebuild to the next.
    p0 = Math.floor(p0 / ROW_STEP) * ROW_STEP;
    this.rowP0 = p0;
    const n = Math.ceil((p1 - p0) / ROW_STEP) + 1;
    const raw = Array.from({ length: n + 20 }, (_, i) => {
      const rp = p0 + (i - 10) * ROW_STEP;
      let r = this.rawCache.get(rp);
      if (!r) this.rawCache.set(rp, (r = this.rawRow(rp)));
      return r;
    });
    const keys: (keyof Row)[] = ["flatL", "flatR", "ampL", "ampR", "ramp", "ridge", "bumps", "bankL", "bankR"];
    this.rows = Array.from({ length: n }, (_, i) => {
      // Average over 80 m so theme changes blend instead of stepping.
      const out = { ...raw[i + 10] };
      for (const k of keys) {
        let s = 0;
        for (let j = -10; j <= 10; j++) s += raw[i + 10 + j][k];
        (out[k] as number) = s / 21;
      }
      return out;
    });
  }

  private rowAt(p: number): Row {
    const i = Math.round((p - this.rowP0) / ROW_STEP);
    if (i >= 0 && i < this.rows.length) return this.rows[i];
    return this.rawRow(p);
  }

  /** Ground height at (x, p). Zero (GROUND_Y) by the tracks. */
  height(x: number, p: number): number {
    if (!this.info) return GROUND_Y;
    const info = this.info;
    const r = this.rowAt(p);
    const left = x < info.right0 / 2;
    const edge = left ? -6 - r.flatL : info.right0 + 6 + r.flatR;
    const d = left ? edge - x : x - edge;
    let h = 0;
    const bank = left ? r.bankL : r.bankR;
    if (Math.abs(bank) > 0.05) {
      const s = left ? BANK_X0 - x : x - info.right0 - BANK_X0;
      if (s > 0) h -= bank * smooth(0, bankRun(bank), s);
    }
    if (d > 0) {
      const amp = left ? r.ampL : r.ampR;
      if (amp > 0.01) {
        const ramp = smooth(0, r.ramp, d);
        const rolling = 0.2 + 0.8 * fbm(x / 240 + 31, p / 240);
        const ridges = 0.15 + 0.85 * ridged(x / 320 + 7, p / 300);
        // Mountains get higher the further back they stand.
        const far = 0.55 + 0.45 * smooth(60, 500, d);
        h += amp * ramp * far * (rolling * (1 - r.ridge) + ridges * r.ridge);
      }
      h += r.bumps * smooth(0, 25, d) * (fbm(x / 35, p / 35, 3) - 0.35) * 2;
    }
    // Rivers: a valley along each, a channel in it, meandering away from the bridge.
    for (const [a, b] of info.bridges) {
      const pc = (a + b) / 2;
      if (Math.abs(p - pc) > 900) continue;
      const hw = (b - a) / 2;
      const away = Math.abs(x - info.right0 / 2);
      const wander = 70 * Math.sin(x / 150 + pc * 0.013) * smooth(25, 260, away);
      const dist = Math.abs(p - pc - wander);
      h *= smooth(hw + 6, hw + 190, dist);
      const bank = smooth(hw - 3, hw + 8, dist);
      if (bank < 1) h = BED_Y - GROUND_Y + (h - (BED_Y - GROUND_Y)) * bank;
    }
    return GROUND_Y + Math.max(h, BED_Y - GROUND_Y);
  }

  /** In a river: its channel and the mud of its banks (not the land beside an embankment, lower than the line too). */
  wet(x: number, p: number) {
    const info = this.info;
    if (!info) return false;
    for (const [a, b] of info.bridges) {
      const pc = (a + b) / 2;
      if (Math.abs(p - pc) > 900) continue;
      const away = Math.abs(x - info.right0 / 2);
      const wander = 70 * Math.sin(x / 150 + pc * 0.013) * smooth(25, 260, away);
      if (Math.abs(p - pc - wander) < (b - a) / 2 + 12) return true;
    }
    return false;
  }

  /** Steepness at (x, p): 0 flat, 1 a cliff. */
  slope(x: number, p: number) {
    const e = 3;
    const gx = (this.height(x + e, p) - this.height(x - e, p)) / (2 * e);
    const gz = (this.height(x, p + e) - this.height(x, p - e)) / (2 * e);
    return Math.min(1, Math.hypot(gx, gz));
  }

  /** Ground colour at (x, p), by the country, the height and the slope. */
  private colour(x: number, p: number, h: number, steep: number, out: THREE.Color) {
    const r = this.rowAt(p);
    const n = fbm(x / 60 + 3, p / 60 + 8, 3);
    const n2 = vnoise(x / 9, p / 9);
    let earth: [number, number, number];
    let grass: [number, number, number];
    switch (r.kind) {
      case 4: // ghat: forest floor and grass, rock on the steep faces
        earth = [0.36, 0.33, 0.22];
        grass = [0.27, 0.42, 0.18];
        break;
      case 3: // konkan: red laterite under green
        earth = [0.58, 0.3, 0.18];
        grass = [0.33, 0.5, 0.2];
        break;
      case 2: // plains: dry grass and fields
        earth = [0.6, 0.53, 0.37];
        grass = [0.45, 0.52, 0.26];
        break;
      case 1:
        earth = [0.55, 0.5, 0.4];
        grass = [0.42, 0.48, 0.28];
        break;
      default:
        earth = [0.5, 0.47, 0.4];
        grass = [0.4, 0.46, 0.3];
    }
    const g = Math.max(0, Math.min(1, n * 1.6 - 0.25 + (h - GROUND_Y) * 0.01));
    out.setRGB(earth[0] + (grass[0] - earth[0]) * g, earth[1] + (grass[1] - earth[1]) * g, earth[2] + (grass[2] - earth[2]) * g, THREE.SRGBColorSpace);
    // Rock on steep faces.
    let rock = smooth(0.45, 0.85, steep);
    const left = x < this.info!.right0 / 2;
    const bank = left ? r.bankL : r.bankR;
    const s = left ? BANK_X0 - x : x - this.info!.right0 - BANK_X0;
    if (bank > 0 && s > 0 && s < bankRun(bank) + 3) rock *= 0.2;
    if (rock > 0) out.lerp(r.kind === 3 ? ROCK_RED : ROCK_GREY, rock);
    // River banks: wet mud and sand.
    if (h < GROUND_Y - 0.25) out.lerp(MUD, smooth(GROUND_Y - 0.25, WATER_Y, h));
    out.multiplyScalar(0.88 + n2 * 0.24);
  }

  /**
   * Rebuilds the mesh for the train at pos. Its vertices sit at world z = pos - p: the scene rebuilds it together
   * with the town scenery and slides both together in between.
   */
  rebuild(info: LandInfo, pos: number, back = 500) {
    this.info = info;
    const ck = `${info.key}|${info.yards.map(([a, b]) => `${Math.round(a)}-${Math.round(b)}`).join(",")}|${this.cols.length}|${this.cols[0]}`;
    if (ck !== this.cacheKey) {
      this.cacheKey = ck;
      this.rawCache.clear();
      this.rowCache.clear();
    } else if (this.rowCache.size > 3000 || this.rawCache.size > 3000) {
      for (const k of this.rowCache.keys()) if (Math.abs(k - pos) > 2500) this.rowCache.delete(k);
      for (const k of this.rawCache.keys()) if (Math.abs(k - pos) > 2500) this.rawCache.delete(k);
    }
    this.buildRows(pos - Math.max(500, back) - 20, pos + 1250);
    // Rows along the line on a world-fixed grid: close together near the train, wider apart ahead.
    const ps: number[] = [];
    const band = (from: number, to: number, step: number) => {
      for (let p = Math.ceil(from / step) * step; p < to; p += step) if (!ps.length || p > ps[ps.length - 1] + 0.1) ps.push(p);
    };
    // Looking back from the last coach of a long train (the rear view): the land behind, in wider rows.
    if (back > 500) band(pos - back, pos - 500, 12);
    band(pos - 500, pos + 260, 6);
    band(pos + 260, pos + 640, 12);
    band(pos + 640, pos + 1240, 24);
    const cols = this.cols;
    const nx = cols.length;
    const nz = ps.length;
    const position = new Float32Array(nx * nz * 3);
    const color = new Float32Array(nx * nz * 3);
    const uv = new Float32Array(nx * nz * 2);
    const heights = new Float32Array(nx * nz);
    // Heights: from the cache where this row was built before, else worked out (and kept).
    const fresh: boolean[] = [];
    for (let j = 0; j < nz; j++) {
      const hit = this.rowCache.get(ps[j]);
      fresh.push(!hit);
      if (hit) heights.set(hit.h, j * nx);
      else for (let i = 0; i < nx; i++) heights[j * nx + i] = this.height(cols[i], ps[j]);
    }
    const c = new THREE.Color();
    for (let j = 0; j < nz; j++) {
      const hit = fresh[j] ? null : this.rowCache.get(ps[j]);
      const rowC = hit ? hit.c : new Float32Array(nx * 3);
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = cols[i];
        position[k * 3] = x;
        position[k * 3 + 1] = heights[k];
        position[k * 3 + 2] = pos - ps[j];
        uv[k * 2] = x / 7;
        uv[k * 2 + 1] = ps[j] / 7;
        if (!hit) {
          const hx = heights[j * nx + Math.min(nx - 1, i + 1)] - heights[j * nx + Math.max(0, i - 1)];
          const dx = cols[Math.min(nx - 1, i + 1)] - cols[Math.max(0, i - 1)];
          const hz = heights[Math.min(nz - 1, j + 1) * nx + i] - heights[Math.max(0, j - 1) * nx + i];
          const dz = ps[Math.min(nz - 1, j + 1)] - ps[Math.max(0, j - 1)];
          const steep = Math.min(1, Math.hypot(hx / dx, hz / dz));
          this.colour(x, ps[j], heights[k], steep, c);
          rowC[i * 3] = c.r;
          rowC[i * 3 + 1] = c.g;
          rowC[i * 3 + 2] = c.b;
        }
      }
      color.set(rowC, j * nx * 3);
      if (!hit) this.rowCache.set(ps[j], { h: heights.slice(j * nx, (j + 1) * nx), c: rowC });
    }
    // The triangles depend only on the grid's size: made once for it.
    if (!this.indexCache || this.indexCache.nx !== nx || this.indexCache.nz !== nz) {
      const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
      let q = 0;
      for (let j = 0; j < nz - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const a = j * nx + i;
          const b = a + 1;
          const d = a + nx;
          const e = d + 1;
          index[q++] = a;
          index[q++] = b;
          index[q++] = d;
          index[q++] = b;
          index[q++] = e;
          index[q++] = d;
        }
      }
      this.indexCache = { nx, nz, index: new THREE.BufferAttribute(index, 1) };
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setIndex(this.indexCache.index);
    geo.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    this.ps = ps;
    this.heights = heights;
  }

  /** Height of the mesh as drawn at (x, p): its triangles, so trees and houses stand exactly on it. */
  surface(x: number, p: number): number {
    const cols = this.cols;
    const ps = this.ps;
    const nx = cols.length;
    if (!ps.length || x <= cols[0] || x >= cols[nx - 1] || p <= ps[0] || p >= ps[ps.length - 1]) return this.height(x, p);
    const find = (arr: number[], v: number) => {
      let lo = 0;
      let hi = arr.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] <= v) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    const i = find(cols, x);
    const j = find(ps, p);
    const u = (x - cols[i]) / (cols[i + 1] - cols[i]);
    const v = (p - ps[j]) / (ps[j + 1] - ps[j]);
    const hs = this.heights;
    const ha = hs[j * nx + i];
    const hb = hs[j * nx + i + 1];
    const hd = hs[(j + 1) * nx + i];
    const he = hs[(j + 1) * nx + i + 1];
    return u + v <= 1 ? ha + (hb - ha) * u + (hd - ha) * v : he + (hd - he) * (1 - u) + (hb - he) * (1 - v);
  }
}

// ---- the ground without a repeating pattern ----------------------------------------------

/**
 * The ground photo (and its relief) repeats every 7 m: from high up its tiles lined up into a grid, and rings
 * round the camera. Each is read twice, at its own size and 2.7 times larger turned 37 degrees, and the two are
 * blended in patches by slow noise, so no repeat lines up; past about 60 m the fine detail fades to its average,
 * leaving the land's own colours (which vary on their own) to carry the distance.
 */
const UNTILE_PARS = `
float untileHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float untileNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(untileHash(i), untileHash(i + vec2(1.0, 0.0)), f.x), mix(untileHash(i + vec2(0.0, 1.0)), untileHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
const mat2 UNTILE_R = mat2(0.8, 0.6, -0.6, 0.8);
`;
function unTile(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>${UNTILE_PARS}`)
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
  float untileK = smoothstep(0.3, 0.7, untileNoise(vMapUv * 0.11) * 0.7 + untileNoise(vMapUv * 0.031 + 7.3) * 0.3);
  float untileFar = smoothstep(60.0, 420.0, length(vViewPosition));
  vec4 untileA = texture2D(map, vMapUv);
  vec4 untileB = texture2D(map, UNTILE_R * vMapUv * 0.37 + vec2(0.31, 0.17));
  vec4 untileC = mix(untileA, untileB, untileK);
  // The photo's average (it was levelled to about 215 of 255): what the detail fades to with distance.
  untileC.rgb = mix(untileC.rgb, vec3(0.68), untileFar);
  diffuseColor *= untileC;
#endif`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        // The relief the same way (the chunk is still an include here, so its text is changed and put in whole).
        THREE.ShaderChunk.normal_fragment_maps.replace(
          "mapN.xy *= normalScale;",
          `vec3 mapNB = texture2D( normalMap, UNTILE_R * vNormalMapUv * 0.37 + vec2(0.31, 0.17) ).xyz * 2.0 - 1.0;
  // The larger copy is turned: turn its slopes back to match.
  mapNB.xy = mapNB.xy * UNTILE_R;
  float untileNK = smoothstep(0.3, 0.7, untileNoise(vNormalMapUv * 0.11) * 0.7 + untileNoise(vNormalMapUv * 0.031 + 7.3) * 0.3);
  mapN = mix(mapN, mapNB, untileNK);
  mapN.xy *= normalScale * (1.0 - smoothstep(60.0, 420.0, length(vViewPosition)));`,
        ),
      );
  };
  m.customProgramCacheKey = () => "land-untile";
}

// ---- water ----------------------------------------------------------------------------------

/** River water: dark, glossy, with ripples that drift downstream. */
export function waterMaterial() {
  const ripples = cachedTexture("water-ripples", 256, 256, (c) => {
    // A normal map of soft ripples: slopes of tiled noise encoded as RGB.
    const img = c.createImageData(256, 256);
    const hgt = (x: number, y: number) => fbm((x / 256) * 8, (y / 256) * 8, 3);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const dx = hgt((x + 1) % 256, y) - hgt((x + 255) % 256, y);
        const dy = hgt(x, (y + 1) % 256) - hgt(x, (y + 255) % 256);
        const nx = -dx * 6;
        const ny = -dy * 6;
        const l = Math.hypot(nx, ny, 1);
        const o = (y * 256 + x) * 4;
        img.data[o] = (nx / l) * 127 + 128;
        img.data[o + 1] = (ny / l) * 127 + 128;
        img.data[o + 2] = (1 / l) * 127 + 128;
        img.data[o + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
  }, false);
  ripples.colorSpace = THREE.NoColorSpace;
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.repeat.set(60, 60);
  return new THREE.MeshStandardMaterial({ color: "#2c5a60", roughness: 0.06, metalness: 0.15, normalMap: ripples, normalScale: new THREE.Vector2(0.45, 0.45) });
}

// ---- trees ----------------------------------------------------------------------------------

/** Shared by the tree materials: seconds, for the wind. */
export const windTime = { value: 0 };

/** Trees sway in the wind: the higher up the part, the more it moves; each tree in its own rhythm. */
function sway(m: THREE.MeshStandardMaterial, kind: "tree" | "crown" | "grass") {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nuniform float windTime;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
#ifdef USE_INSTANCING
  float wPhase = windTime * 1.6 + instanceMatrix[3].x * 0.23 + instanceMatrix[3].z * 0.17;
#else
  float wPhase = windTime * 1.6;
#endif
  ${
    kind === "tree"
      ? "float wAmt = max(position.y + 0.6, 0.0) * 0.045;"
      : kind === "grass"
        ? "float wAmt = position.y * position.y * 0.16; wPhase *= 1.9;"
        : "float wAmt = length(position.xz) * 0.06 + max(-position.y, 0.0) * 0.05;"
  }
  transformed.x += sin(wPhase) * wAmt;
  transformed.z += sin(wPhase * 0.7 + 1.3) * wAmt * 0.6;`,
    );
  };
  m.customProgramCacheKey = () => `sway-${kind}`;
  return m;
}

function paint(geo: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => [number, number, number]) {
  const pos = geo.getAttribute("position");
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const [r, g, b] = fn(pos.getX(i), pos.getY(i), pos.getZ(i));
    col[i * 3] = lin(Math.min(1, r));
    col[i * 3 + 1] = lin(Math.min(1, g));
    col[i * 3 + 2] = lin(Math.min(1, b));
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A lumpy ball of leaves. */
function lobe(r: number, x: number, y: number, z: number, detail: number, seed: number, leaf: [number, number, number]) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const k = 1 + (vnoise(vx * 3 + seed, vz * 3 + vy * 2) - 0.5) * 0.35;
    pos.setXYZ(i, vx * k + x, vy * k * 0.9 + y, vz * k + z);
  }
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const merged = mergeVerticesSimple(g);
  merged.computeVertexNormals();
  // Darker underneath and inside: cheap ambient occlusion.
  return paint(merged, (_, vy) => {
    const ao = 0.55 + 0.45 * smooth(y - r, y + r * 0.8, vy);
    const v = 0.9 + hash(seed, 3) * 0.2;
    return [leaf[0] * ao * v, leaf[1] * ao * v, leaf[2] * ao * v];
  });
}

/** Icosahedron geometry comes unindexed; weld it so normals are smooth. */
function mergeVerticesSimple(g: THREE.BufferGeometry) {
  const pos = g.getAttribute("position");
  const map = new Map<string, number>();
  const verts: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let at = map.get(key);
    if (at === undefined) {
      at = verts.length / 3;
      map.set(key, at);
      verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    index.push(at);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(index);
  return out;
}

function trunk(r0: number, r1: number, y0: number, y1: number, sides: number) {
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, sides, 1, true).translate(0, (y0 + y1) / 2, 0);
  g.deleteAttribute("uv");
  return paint(g, (_, y) => {
    const k = 0.75 + 0.25 * smooth(y0, y1, y);
    return [0.36 * k, 0.27 * k, 0.19 * k];
  });
}

/**
 * A broadleaf tree (mango, neem, banyan): a crown of several leaf lobes on a trunk, in unit size. Placed like the
 * old ball trees: centre of the crown at the given height, scaled by the crown radius.
 */
export function broadleafGeometry(lobes: number, detail: number) {
  const leaf: [number, number, number] = [0.26, 0.42, 0.17];
  const parts = [trunk(0.11, 0.07, -1.7, -0.1, 7)];
  const spots: [number, number, number, number][] = [
    [0.78, 0, 0.05, 0],
    [0.55, 0.52, -0.05, 0.18],
    [0.5, -0.45, 0.12, 0.3],
    [0.52, 0.05, 0.3, -0.48],
    [0.46, -0.15, -0.12, 0.52],
    [0.42, 0.3, 0.38, 0.35],
  ];
  spots.slice(0, lobes).forEach(([r, x, y, z], i) => {
    const tint = 0.85 + hash(i, 41) * 0.3;
    parts.push(lobe(r, x, y, z, detail, i * 7.3, [leaf[0] * tint, leaf[1] * tint, leaf[2] * (0.9 + hash(i, 42) * 0.2)]));
  });
  // A couple of branches showing under the crown.
  for (const a of [0.6, 2.7]) {
    const br = new THREE.CylinderGeometry(0.035, 0.05, 0.75, 5, 1, true).translate(0, 0.37, 0);
    br.rotateZ(0.8);
    br.rotateY(a);
    br.translate(0, -0.55, 0);
    br.deleteAttribute("uv");
    parts.push(paint(br, () => [0.33, 0.25, 0.18]));
  }
  return mergeGeometries(parts.map(unindexed))!;
}

/** A geometry without an index (as it is, if it has none: three.js warns on toNonIndexed() then). */
function unindexed(g: THREE.BufferGeometry) {
  return g.index ? g.toNonIndexed() : g;
}

/** A far-away tree: one lobe on a stub, very few triangles. */
export function farTreeGeometry() {
  return mergeGeometries([unindexed(trunk(0.12, 0.08, -1.6, -0.4, 4)), unindexed(lobe(0.95, 0, 0.05, 0, 0, 3.1, [0.25, 0.4, 0.17]))])!;
}

/** A coconut palm trunk, 1 high in unit size: slightly curved, leaning PALM_LEAN metres at the top, with rings. */
export const PALM_LEAN = 1.1;
export function palmTrunkGeometry() {
  const g = new THREE.CylinderGeometry(0.13, 0.21, 1, 7, 10, true).translate(0, 0.5, 0);
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i);
    pos.setX(i, pos.getX(i) + PALM_LEAN * t * t);
  }
  g.deleteAttribute("uv");
  g.computeVertexNormals();
  return paint(g, (_, y) => {
    const ring = Math.floor(y * 40) % 2 ? 0.92 : 1.04;
    return [0.47 * ring, 0.4 * ring, 0.32 * ring];
  });
}

/**
 * A coconut palm crown in unit size (frond length 1): fronds that rise and droop, folded along the midrib,
 * with a few dead ones hanging and a bunch of coconuts.
 */
export function palmCrownGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const FRONDS = 11;
  const SEG = 7;
  for (let f = 0; f < FRONDS; f++) {
    const dead = f >= FRONDS - 2;
    const a = (f / FRONDS) * Math.PI * 2 + hash(f, 51) * 0.4;
    const rise = dead ? -0.5 : 0.25 + hash(f, 52) * 0.35;
    const droop = dead ? 0.6 : 0.95 + hash(f, 53) * 0.4;
    const len = dead ? 0.7 : 0.85 + hash(f, 54) * 0.25;
    const verts: number[] = [];
    const cols: number[] = [];
    const index: number[] = [];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG;
      const r = t * len;
      const y = rise * t - droop * t * t;
      const w = 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (dead ? 0.6 : 1);
      // Midrib, then the two leaflet edges, folded down.
      const cx = ca * r;
      const cz = sa * r;
      for (const side of [0, -1, 1]) {
        verts.push(cx - sa * w * side, y - Math.abs(side) * w * 0.35, cz + ca * w * side);
        const tip = t;
        const c: [number, number, number] = dead ? [0.48, 0.38, 0.22] : [0.22 + tip * 0.12, 0.4 + tip * 0.08, 0.12];
        const k = side === 0 ? 1.05 : 0.85;
        cols.push(lin(c[0] * k), lin(c[1] * k), lin(c[2] * k));
      }
      if (s > 0) {
        const o = (s - 1) * 3;
        const n = s * 3;
        index.push(o, o + 1, n, o + 1, n + 1, n, o + 2, o, n + 2, o, n, n + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    parts.push(unindexed(g));
  }
  for (let i = 0; i < 5; i++) {
    const n = new THREE.IcosahedronGeometry(0.06, 0).translate(Math.cos(i * 1.3) * 0.08, -0.08 - (i % 2) * 0.05, Math.sin(i * 1.3) * 0.08);
    n.deleteAttribute("uv");
    parts.push(unindexed(paint(n, () => [0.42, 0.33, 0.15])));
  }
  return mergeGeometries(parts.map((g) => (g.getAttribute("normal") ? g : (g.computeVertexNormals(), g))))!;
}

/**
 * A tuft of grass, 1 high in unit size: eight blades round a clump, each in two pieces that bend outward, dark at
 * the root and lighter to the tip (the colour of the grass is the tint per tuft). The normals point up, so a tuft
 * is lit like the ground it grows from instead of flickering blade by blade.
 */
export function grassTuftGeometry() {
  const BLADES = 8;
  const pos: number[] = [];
  const col: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + hash(b, 81) * 0.8;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const r0 = 0.04 + hash(b, 82) * 0.12;
    const h = 0.55 + hash(b, 83) * 0.45;
    const lean = 0.18 + hash(b, 84) * 0.3;
    const w = 0.035 + hash(b, 85) * 0.02;
    // Base (two corners), the bend at 55% (narrower, leaning out a little), the tip (leaning out more).
    const at = (t: number, out: number, side: number, width: number): [number, number, number] => [ca * (r0 + out) - sa * width * side, h * t, sa * (r0 + out) + ca * width * side];
    const b0 = at(0, 0, -1, w);
    const b1 = at(0, 0, 1, w);
    const m0 = at(0.55, lean * 0.35, -1, w * 0.7);
    const m1 = at(0.55, lean * 0.35, 1, w * 0.7);
    const tip = at(1, lean, 0, 0);
    const shade = (t: number) => {
      const k = 0.38 + 0.62 * t;
      return [lin(k), lin(k), lin(k)];
    };
    for (const [v, t] of [
      [b0, 0], [b1, 0], [m1, 0.55],
      [b0, 0], [m1, 0.55], [m0, 0.55],
      [m0, 0.55], [m1, 0.55], [tip, 1],
    ] as [[number, number, number], number][]) {
      pos.push(...v);
      col.push(...shade(t));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  const normal = new Float32Array(pos.length);
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  return g;
}

/** Grass: both sides of each blade, the tint per tuft, bending in the wind (the tips most). */
export function grassMaterial() {
  return sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), "grass");
}

/** The tree materials: leaf colours in the geometry, a tint per tree, swaying in the wind. */
export function treeMaterial() {
  return sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), "tree");
}
export function crownMaterial() {
  return sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), "crown");
}
export function plainMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
}

/** Tints for trees: near white so the leaf colours show, a little lighter, darker or yellower per tree. */
export const TREE_TINTS = ["#ffffff", "#f0f6e4", "#e2ecd2", "#fff8e0", "#d6e2c4", "#f6fff0"];
