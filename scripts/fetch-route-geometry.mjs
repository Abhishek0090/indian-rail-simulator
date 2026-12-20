#!/usr/bin/env node
/**
 * Real track geometry for Indian Rail Simulator routes from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0).
 *
 * For each route: downloads the railway lines in a box around it from the Overpass API, finds the shortest path
 * along the track from the first station to the last, samples its compass bearing every 100 m, and writes the
 * lot to src/games/local/geometry.ts. The game bends its world along these bearings (curves).
 *
 *   node scripts/fetch-route-geometry.mjs            all routes listed below
 *   node scripts/fetch-route-geometry.mjs nashik     one route
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "src/games/local/geometry.ts");

/** Route: its first and last stations (lat, lon) and their chainage (km) in src/games/local/routes.ts. */
const ROUTES = {
  mumbai: { from: [19.2355, 73.1306], to: [18.9398, 72.8355], fromKm: 53.9, toKm: 0 },
  // Via Kalyan and Karjat, as the Deccan Queen runs (the shortest path would take the Panvel line).
  ghat: { from: [18.9398, 72.8355], to: [18.5286, 73.8743], fromKm: 0, toKm: 191.9, via: [[19.2355, 73.1306], [18.9107, 73.3236]] },
  agra: { from: [28.5885, 77.2537], to: [27.1574, 77.9898], fromKm: 0, toKm: 188.1 },
  // The line swings west to Ratnagiri: a via point keeps it inside the download box.
  konkan: { from: [17.5306, 73.5153], to: [15.2706, 73.9690], fromKm: 128, toKm: 444, via: [[16.9944, 73.3002]] },
  dudhsagar: { from: [15.2706, 73.9690], to: [15.4580, 74.5100], fromKm: 0, toKm: 82 },
  nashik: { from: [19.2355, 73.1306], to: [19.9478, 73.8346], fromKm: 53.9, toKm: 186.5 },
  // LTT to Sultanpur the way the Tulsi Express runs: over the Thal Ghat, via Itarsi, Bhopal, Jhansi, Banda and
  // Prayagraj. Too long for one download box: each leg between halts has its own, and the leg lengths give the
  // chainage of every station (printed, for routes.ts). Station positions from OpenStreetMap.
  prayagraj: {
    from: [19.0695, 72.892],
    to: [26.2652, 82.067],
    fromKm: 0,
    toKm: 0,
    legs: true,
    via: [
      [19.1865, 72.9758], [19.2358, 73.1308], [19.6482, 73.4736], [19.6944, 73.5639], [19.9481, 73.8421], [20.2502, 74.4394],
      [21.0473, 75.7881], [21.3348, 76.1998], [21.8248, 76.3533], [22.339, 77.1016], [22.6086, 77.7671], [23.2209, 77.4394],
      [23.2665, 77.4131], [24.1712, 78.1852], [24.6879, 78.3957], [25.444, 78.5534], [25.3064, 79.8503], [25.4775, 80.3349],
      [25.2174, 80.9236], [25.0632, 81.0941], [25.3937, 81.8602], [25.4454, 81.826], [25.469, 81.8675], [25.5257, 81.8671],
      [25.9116, 82.0008],
    ],
  },
};

const STEP = 100;
/** Track ends closer than this (metres) to another track are joined: mapping gaps at junctions, tunnels, bridges. */
const SNAP = Number(process.env.SNAP ?? 25);
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const dist = ([a, b], [c, d]) => {
  const x = rad(d - b) * Math.cos(rad((a + c) / 2));
  const y = rad(c - a);
  return Math.hypot(x, y) * R;
};
const bearing = ([a, b], [c, d]) => {
  const y = Math.sin(rad(d - b)) * Math.cos(rad(c));
  const x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
};

async function overpass(south, west, north, east) {
  // Cached between runs, so a retry does not ask Overpass again.
  const cache = join(root, "node_modules/.cache", `osm-rail2-${[south, west, north, east].map((v) => v.toFixed(2)).join("_")}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const data = await download(south, west, north, east);
  mkdirSync(dirname(cache), { recursive: true });
  writeFileSync(cache, JSON.stringify(data));
  return data;
}

async function download(south, west, north, east) {
  // Running lines and the crossovers that join them at junctions; sidings, yards and spurs are left out.
  const bbox = `${south},${west},${north},${east}`;
  const q = `[out:json][timeout:180];(way["railway"="rail"][!"service"](${bbox});way["railway"="rail"]["service"="crossover"](${bbox}););(._;>;);out body;`;
  // GET first (some proxies drop POST bodies), POST as the fallback; Overpass is busy at times, so retry.
  for (let attempt = 0; attempt < 4; attempt++) {
    const res =
      attempt % 2 === 0
        ? await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`, { headers: { "User-Agent": "RailYatraGeometry/1.0" } })
        : await fetch("https://overpass-api.de/api/interpreter", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "RailYatraGeometry/1.0" },
            body: `data=${encodeURIComponent(q)}`,
          });
    if (res.ok) return res.json();
    console.log(`  Overpass: HTTP ${res.status}, retrying...`);
    await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)));
  }
  throw new Error("Overpass did not answer");
}

/** Shortest path along the track graph between the nodes nearest two points. */
function trackPath(data, from, to) {
  const nodes = new Map();
  for (const e of data.elements) if (e.type === "node") nodes.set(e.id, [e.lat, e.lon]);
  const adj = new Map();
  const link = (a, b) => {
    const w = dist(nodes.get(a), nodes.get(b));
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push([b, w]);
    adj.get(b).push([a, w]);
  };
  for (const e of data.elements) if (e.type === "way") for (let i = 1; i < e.nodes.length; i++) if (nodes.has(e.nodes[i - 1]) && nodes.has(e.nodes[i])) link(e.nodes[i - 1], e.nodes[i]);
  // Mapping gaps: a track end that stops within 25 m of another track is joined to it (junctions drawn as two
  // lines that almost touch).
  const G = Math.max(0.0005, SNAP / 90000);
  const cell = (p) => `${Math.floor(p[0] / G)}|${Math.floor(p[1] / G)}`;
  const grid = new Map();
  for (const id of adj.keys()) {
    const k = cell(nodes.get(id));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(id);
  }
  for (const [id, list] of [...adj.entries()]) {
    if (list.length !== 1) continue;
    const p = nodes.get(id);
    const [ci, cj] = cell(p).split("|").map(Number);
    let best = null;
    let bd = SNAP;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        for (const o of grid.get(`${ci + di}|${cj + dj}`) ?? []) {
          if (o === id || list[0][0] === o) continue;
          const d = dist(p, nodes.get(o));
          if (d < bd) [best, bd] = [o, d];
        }
      }
    }
    if (best !== null) link(id, best);
  }
  // Connected pieces of track: the stations' own nearest node can sit on a short platform line on its own.
  const comp = new Map();
  let nc = 0;
  for (const id of adj.keys()) {
    if (comp.has(id)) continue;
    const stack = [id];
    comp.set(id, nc);
    while (stack.length) {
      for (const [v] of adj.get(stack.pop())) {
        if (comp.has(v)) continue;
        comp.set(v, nc);
        stack.push(v);
      }
    }
    nc++;
  }
  const near = (p, c) => {
    let best = null;
    let bd = Infinity;
    for (const id of adj.keys()) {
      if (c !== undefined && comp.get(id) !== c) continue;
      const d = dist(nodes.get(id), p);
      if (d < bd) [best, bd] = [id, d];
    }
    return [best, bd];
  };
  // The piece that comes within 8 km of both stations (station coordinates are approximate) and is the biggest such.
  const size = new Map();
  for (const c of comp.values()) size.set(c, (size.get(c) ?? 0) + 1);
  const pieces = [...size.keys()].filter((c) => near(from, c)[1] < 8000 && near(to, c)[1] < 8000).sort((a, b) => size.get(b) - size.get(a));
  if (!pieces.length) throw new Error(`No single piece of track reaches both stations (${nc} pieces downloaded)`);
  const nearest = (p) => near(p, pieces[0])[0];
  const s = nearest(from);
  const t = nearest(to);
  // Dijkstra with a simple binary heap.
  const d = new Map([[s, 0]]);
  const prev = new Map();
  const heap = [[0, s]];
  const push = (x) => {
    heap.push(x);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [du, u] = pop();
    if (u === t) break;
    if (du > (d.get(u) ?? Infinity)) continue;
    for (const [v, w] of adj.get(u) ?? []) {
      const nd = du + w;
      if (nd < (d.get(v) ?? Infinity)) {
        d.set(v, nd);
        prev.set(v, u);
        push([nd, v]);
      }
    }
  }
  if (!d.has(t)) throw new Error("No track path between the end stations");
  const path = [];
  for (let u = t; u !== undefined; u = prev.get(u)) path.push(nodes.get(u));
  return path.reverse();
}

/** Bearing every STEP metres along a polyline. */
function sample(path) {
  const out = [];
  let i = 0;
  let along = 0;
  let total = 0;
  for (let k = 1; k < path.length; k++) total += dist(path[k - 1], path[k]);
  for (let s = 0; s <= total; s += STEP) {
    while (i < path.length - 2 && along + dist(path[i], path[i + 1]) < s) {
      along += dist(path[i], path[i + 1]);
      i++;
    }
    // Bearing over about 200 m around the sample, so single kinks in the data do not count.
    const a = path[Math.max(0, i - 2)];
    const b = path[Math.min(path.length - 1, i + 3)];
    out.push(Math.round(bearing(a, b) * 10) / 10);
  }
  return { total, bearings: out };
}

const pick = process.argv.slice(2);
const existing = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
const old = {};
for (const m of existing.matchAll(/^ {2}(\w+): (\{.*\}),$/gm)) old[m[1]] = m[2];

for (const [id, r] of Object.entries(ROUTES)) {
  if (pick.length && !pick.includes(id)) continue;
  const pad = 0.08;
  const pts = [r.from, ...(r.via ?? []), r.to];
  const box = [Math.min(...pts.map((p) => p[0])) - pad, Math.min(...pts.map((p) => p[1])) - pad, Math.max(...pts.map((p) => p[0])) + pad, Math.max(...pts.map((p) => p[1])) + pad];
  console.log(`${id}: downloading track in ${r.legs ? "one box per leg" : box.map((v) => v.toFixed(2)).join(", ")}`);
  let path;
  try {
    const data = r.legs ? null : await overpass(...box);
    // Leg by leg through any via stations.
    path = [];
    let along = 0;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const lp = 0.12;
      const legData = data ?? (await overpass(Math.min(a[0], b[0]) - lp, Math.min(a[1], b[1]) - lp, Math.max(a[0], b[0]) + lp, Math.max(a[1], b[1]) + lp));
      let leg = trackPath(legData, a, b);
      let len = 0;
      for (let i = 1; i < leg.length; i++) len += dist(leg[i - 1], leg[i]);
      // A gap in the map data sends the path the long way round: more than 1.8 times the straight distance is a
      // detour, not the line. Use a direct line between the stations for that leg (right length, no curves).
      const straight = dist(a, b);
      if (r.legs && len > 1.8 * straight) {
        console.log(`  leg ${k}: ${(len / 1000).toFixed(1)} km is a detour round a gap in the map (${(straight / 1000).toFixed(1)} km apart): using a direct line`);
        const n = Math.max(2, Math.ceil(straight / 100));
        leg = Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
        len = straight;
      }
      along += len;
      console.log(`  leg ${k}: ${(len / 1000).toFixed(1)} km${r.legs ? `, station ${k} at km ${(along / 1000).toFixed(1)}` : ""}`);
      path.push(...leg.slice(k > 1 ? 1 : 0));
    }
  } catch (e) {
    // One route failing (Overpass busy, a gap in the data) keeps the others and its old geometry, if any.
    console.log(`${id}: skipped, ${e instanceof Error ? e.message : e}`);
    continue;
  }
  const { total, bearings } = sample(path);
  console.log(`${id}: ${path.length} points, ${(total / 1000).toFixed(1)} km of track (chainage says ${(r.toKm - r.fromKm).toFixed(1)} km), ${bearings.length} bearings`);
  const toKm = r.legs ? Math.round(total / 100) / 10 : r.toKm;
  old[id] = JSON.stringify({ fromKm: r.fromKm, toKm, step: STEP, lengthM: Math.round(total), bearings });
}

writeFileSync(
  OUT,
  `/**
 * Real track geometry from OpenStreetMap: © OpenStreetMap contributors, available under the Open Database
 * Licence (ODbL 1.0), https://www.openstreetmap.org/copyright. Written by scripts/fetch-route-geometry.mjs: do
 * not edit by hand. bearings: compass bearing (degrees) of the track every \`step\` metres from the first station
 * of the route (chainage fromKm) to the last (toKm).
 */
import type { RouteId } from "./routes";

export interface TrackGeometry {
  fromKm: number;
  toKm: number;
  step: number;
  lengthM: number;
  bearings: number[];
}

export const GEOMETRY: Partial<Record<RouteId, TrackGeometry>> = {
${Object.entries(old)
  .map(([k, v]) => `  ${k}: ${v},`)
  .join("\n")}
};
`,
);
console.log(`Wrote ${OUT}`);
