import { fpsPref } from "@/lib/stored";
import { FONT } from "../shared/constants";
import type { View } from "../shared/scene";

import { type Aspect, fmtClock, type LocalGame, VIEW_NAMES } from "./engine";
import { GEOMETRY } from "./geometry";
import { mapPref } from "./progress";

type Ctx = CanvasRenderingContext2D;

const PANEL = "rgba(10, 14, 22, 0.78)";
const LED = "#ff9f1c";
const DIM = "rgba(255,255,255,0.6)";

/** A HUD panel: one flat, nearly solid surface with a hairline border and a soft shadow (no gradient). */
function card(ctx: Ctx, x: number, y: number, w: number, h: number, r = 10, fill = PANEL) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.3)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = fill === PANEL ? "rgba(12, 17, 27, 0.88)" : fill;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r);
  ctx.stroke();
  // Light catching the top edge.
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.beginPath();
  ctx.moveTo(x + r, y + 1.5);
  ctx.lineTo(x + w - r, y + 1.5);
  ctx.stroke();
}

/** A small capital label heading part of a panel. */
/** A small panel heading: quiet grey by default (colour only where it means something, like a caution). */
function sectionLabel(ctx: Ctx, s: string, x: number, y: number, color = "rgba(233,238,245,0.5)", align: CanvasTextAlign = "left") {
  ctx.font = `900 9px ${FONT}`;
  ctx.letterSpacing = "1.5px";
  txt(ctx, s, x, y, 9, color, align, 900);
  ctx.letterSpacing = "0px";
}

/** A thin vertical line between the parts of the console. */
function divider(ctx: Ctx, x: number, y: number, h: number) {
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(Math.round(x), y, 1, h);
}

function txt(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left", weight = 800, maxW?: number) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(s, x, y, maxW);
}

function mono(ctx: Ctx, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = "left") {
  ctx.font = `900 ${size}px ui-monospace, Consolas, "Courier New", monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

const fmtDist = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(0, Math.round(m))} m`);

function lateText(s: number): [string, string] {
  if (s >= -45 && s <= 20) return ["ON TIME", "#4cd964"];
  if (s < 0) return [`${Math.round(-s)}s EARLY`, "#7ee0d2"];
  return [`${Math.round(s)}s LATE`, s > 60 ? "#ff5d73" : "#ffd447"];
}

/** Speedometer: 0-120 (or 0-160) km/h dial with the line speed marked, digital readout in the middle. */
function speedo(ctx: Ctx, cx: number, cy: number, r: number, g: LocalGame, clock: number) {
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 2;
  ctx.stroke();
  const a0 = Math.PI * 0.75;
  const span = Math.PI * 1.5;
  const top = g.maxKmh > 120 ? 160 : 120;
  const at = (kmh: number) => a0 + (Math.min(top, kmh) / top) * span;
  // Green band up to the limit, red beyond it.
  ctx.lineWidth = 6;
  ctx.strokeStyle = "rgba(76, 217, 100, 0.55)";
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, a0, at(g.limit));
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 70, 90, 0.55)";
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, at(g.limit), a0 + span);
  ctx.stroke();
  for (let k = 0; k <= top; k += 10) {
    const a = at(k);
    const big = k % (top > 120 ? 40 : 20) === 0;
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = big ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - (big ? 14 : 10)), cy + Math.sin(a) * (r - (big ? 14 : 10)));
    ctx.lineTo(cx + Math.cos(a) * (r - 6), cy + Math.sin(a) * (r - 6));
    ctx.stroke();
    if (big && r > 50) txt(ctx, String(k), cx + Math.cos(a) * (r - 24), cy + Math.sin(a) * (r - 24), 9, DIM, "center", 700);
  }
  const over = g.overspeed;
  const a = at(g.kmh);
  ctx.strokeStyle = over ? "#ff3b5c" : "#ffd447";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10));
  ctx.stroke();
  ctx.fillStyle = "#222";
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();
  mono(ctx, String(Math.round(g.kmh)), cx, cy + r * 0.4, r * 0.36, over && Math.sin(clock * 14) > 0 ? "#ff3b5c" : "#ffffff", "center");
  txt(ctx, "km/h", cx, cy + r * 0.68, 10, DIM, "center", 700);
}

/** Air brake gauges: brake pipe (5 released) and brake cylinder pressure, kg/cm², as bars with readings. */
function brakeBox(ctx: Ctx, x: number, y: number, h: number, g: LocalGame) {
  const w = 96;
  const { bp, bc, mr } = g.brakeGauges;
  sectionLabel(ctx, "AIR BRAKES", x + w / 2, y + 12, "rgba(233,238,245,0.5)", "center");
  const top = y + 24;
  const bh = h - 50;
  const bar = (bx: number, frac: number, color: string, label: string, value: number) => {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(bx, top, 12, bh);
    ctx.fillStyle = color;
    ctx.fillRect(bx, top + bh * (1 - frac), 12, bh * frac);
    txt(ctx, label, bx + 6, top + bh + 9, 8, DIM, "center", 800);
    mono(ctx, value.toFixed(1), bx + 6, top + bh + 20, 10, "#fff", "center");
  };
  bar(x + 12, Math.min(1, mr / 10), mr >= 6 ? "#3aa0ff" : "#ff3b5c", "MR", mr);
  bar(x + 42, bp / 5, bp > 4.9 ? "#2bd46a" : "#ffc61a", "BP", bp);
  bar(x + 72, Math.min(1, bc / 3.8), bc > 2.5 ? "#ff3b5c" : "#ff9f1c", "BC", bc);
}

/** Cab signal repeater: the next signal's aspect and how far it is. */
function signalBox(ctx: Ctx, x: number, y: number, g: LocalGame, clock: number) {
  const sig = g.nextSignal;
  const w = 74;
  sectionLabel(ctx, "SIGNAL", x + w / 2, y + 12, "rgba(233,238,245,0.5)", "center");
  const lit = (a: Aspect | null) => (a === "G" ? [1] : a === "Y" ? [3] : a === "YY" ? [0, 3] : a === "R" ? [2] : []);
  const shown = sig && sig.dist < 1400;
  const on = lit(shown ? sig.aspect : null);
  const colors = ["#ffc61a", "#2bff6a", "#ff2a2a", "#ffc61a"];
  ctx.fillStyle = "#050505";
  ctx.beginPath();
  ctx.roundRect(x + 10, y + 22, 22, 72, 8);
  ctx.fill();
  colors.forEach((c, i) => {
    const lampOn = on.includes(i) && !(i === 2 && Math.sin(clock * 10) < -0.6);
    ctx.fillStyle = lampOn ? c : "rgba(255,255,255,0.08)";
    if (lampOn) {
      ctx.shadowColor = c;
      ctx.shadowBlur = 10;
    }
    ctx.beginPath();
    ctx.arc(x + 21, y + 32 + i * 17, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  });
  if (sig && shown && sig.s.callOnLit) {
    // Calling-on lit: the small white light under the red.
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(x + 21, y + 102, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    txt(ctx, "CALL-ON", x + 52, y + 88, 8, "#ffffff", "center", 900, 38);
  }
  if (sig && shown) {
    const name = sig.aspect === "G" ? "GREEN" : sig.aspect === "YY" ? "2 YEL" : sig.aspect === "Y" ? "YELLOW" : "RED";
    txt(ctx, name, x + 54, y + 44, 9, colors[on[0] ?? 1], "center", 900, 34);
    mono(ctx, String(Math.round(sig.dist)), x + 52, y + 66, 14, "#fff", "center");
    txt(ctx, "m", x + 52, y + 80, 9, DIM, "center", 700);
    // Its role, or the route indicator when it sends you into the loop.
    const loop = sig.s.loop && sig.aspect !== "R";
    txt(ctx, loop ? "LOOP ↗ 30" : sig.s.name, x + 37, y + 104, 8, loop ? "#ffd447" : "#9fb7c6", "center", 900, 70);
  } else txt(ctx, "-", x + 52, y + 56, 14, DIM, "center");
}

/** The whole duty as a line of halts, with the train on it. */
function routeStrip(ctx: Ctx, x: number, y: number, w: number, g: LocalGame) {
  card(ctx, x, y, w, 54, 16);
  const x0 = x + 18;
  const x1 = x + w - 18;
  const end = Math.max(1, g.lineEnd);
  const px = (p: number) => x0 + (x1 - x0) * Math.max(0, Math.min(1, p / end));
  const ly = y + 30;
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x0, ly);
  ctx.lineTo(x1, ly);
  ctx.stroke();
  ctx.strokeStyle = "#2ec4b6";
  ctx.beginPath();
  ctx.moveTo(x0, ly);
  ctx.lineTo(px(g.pos), ly);
  ctx.stroke();
  const route = g.route;
  const halts = new Set(g.halts.map((h) => h.idx));
  const next = g.nextHalt?.idx ?? -1;
  route.forEach((st, i) => {
    const sx = px(g.stationPos(i));
    const stop = halts.has(i);
    ctx.fillStyle = i === next ? "#ffd447" : stop ? "#ffffff" : "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(sx, ly, stop ? 4 : 2, 0, Math.PI * 2);
    ctx.fill();
    if (i === 0 || i === route.length - 1) txt(ctx, st.en.toUpperCase(), sx, y + 12, 9, DIM, i === 0 ? "left" : "right", 800);
  });
  if (next >= 0) txt(ctx, route[next].en, Math.max(x0 + 30, Math.min(x1 - 30, px(g.stationPos(next)))), y + 46, 10, "#ffd447", "center", 800);
  const tx = px(g.pos);
  ctx.fillStyle = "#ff9f1c";
  ctx.beginPath();
  ctx.moveTo(tx + 7, ly);
  ctx.lineTo(tx - 5, ly - 6);
  ctx.lineTo(tx - 5, ly + 6);
  ctx.closePath();
  ctx.fill();
}

/** Precision stop assist: where the cab is against the 12-car marker. */
function stopAssist(ctx: Ctx, cx: number, y: number, w: number, togo: number, label: string) {
  const x = cx - w / 2;
  card(ctx, x, y, w, 46, 10);
  const range = 60;
  const mx = x + w * 0.62;
  const scale = (w * 0.55) / range;
  const zone = (m: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(mx - m * scale, y + 24, m * 2 * scale, 12);
  };
  zone(15, "rgba(255,212,71,0.35)");
  zone(6, "rgba(76,217,100,0.45)");
  zone(2, "rgba(76,217,100,0.9)");
  ctx.fillStyle = "#fff";
  ctx.fillRect(mx - 1, y + 20, 2, 20);
  const tx = Math.max(x + 8, Math.min(x + w - 8, mx - togo * scale));
  ctx.fillStyle = "#ff9f1c";
  ctx.beginPath();
  ctx.moveTo(tx, y + 22);
  ctx.lineTo(tx - 6, y + 14);
  ctx.lineTo(tx + 6, y + 14);
  ctx.closePath();
  ctx.fill();
  const msg = togo >= 0 ? `${label} IN ${togo.toFixed(togo < 20 ? 1 : 0)} m` : `PAST THE MARKER BY ${(-togo).toFixed(1)} m`;
  txt(ctx, msg, x + 10, y + 11, 10, Math.abs(togo) <= 2 ? "#4cd964" : togo < -2 ? "#ff5d73" : "#ffffff", "left", 900, w - 20);
}

function report(ctx: Ctx, v: View, g: LocalGame) {
  const r = g.report;
  if (!r) return;
  const w = Math.min(520, v.w - 24);
  const h = 250;
  const x = (v.w - w) / 2;
  const y = Math.max(70, (v.h - h) / 2 - 30);
  card(ctx, x, y, w, h, 18, "rgba(8, 12, 20, 0.88)");
  txt(ctx, r.title, x + 20, y + 28, 15, "#2ec4b6", "left", 900, w - 110);
  const gradeColor = r.grade.startsWith("A") ? "#4cd964" : r.grade === "B" ? "#ffd447" : "#ff9f43";
  ctx.strokeStyle = gradeColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x + w - 46, y + 46, 30, 0, Math.PI * 2);
  ctx.stroke();
  txt(ctx, r.grade, x + w - 46, y + 47, 26, gradeColor, "center", 900);
  r.lines.forEach((l, i) => txt(ctx, l, x + 20, y + 84 + i * 30, 13, i === 3 ? "#ffd447" : "#ffffff", "left", 700, w - 40));
  const back = g.routeDef.stations[g.up ? 0 : g.routeDef.stations.length - 1].en;
  if (g.phaseT > 1.5) txt(ctx, `Controller up or Enter: return duty to ${back}`, v.w / 2, y + h - 22, 12, "#7ee0d2", "center", 800, w - 24);
}

/** HUD over the 3D view: next halt, route, clock, speedometer, notches, signal and stop assist. */
/** Window-seat camera: the coach wall around an open window with its bars. */
function drawWindow(ctx: Ctx, v: View, g: LocalGame) {
  const x0 = v.w * 0.1;
  const x1 = v.w * 0.9;
  const y0 = v.h * 0.14;
  const y1 = v.h * 0.72;
  const wall = g.rake.family === "icf" && !g.emu ? "#7d93ad" : "#b9c0c8";
  ctx.save();
  ctx.fillStyle = wall;
  ctx.beginPath();
  ctx.rect(0, 0, v.w, v.h);
  ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 14);
  ctx.fill("evenodd");
  // Shade inside the frame and the sill.
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(x0, y0, x1 - x0, y1 - y0, 14);
  ctx.stroke();
  ctx.fillStyle = "#5c6670";
  ctx.fillRect(x0 - 12, y1, x1 - x0 + 24, 16);
  // Horizontal bars across the window.
  for (let i = 1; i <= 3; i++) {
    const y = y0 + ((y1 - y0) * i) / 4;
    const grad = ctx.createLinearGradient(0, y - 4, 0, y + 4);
    grad.addColorStop(0, "#d9dde2");
    grad.addColorStop(1, "#6b737c");
    ctx.fillStyle = grad;
    ctx.fillRect(x0, y - 3, x1 - x0, 6);
  }
  // Seat back below.
  ctx.fillStyle = g.emu ? "#3d5a80" : "#2f3e46";
  ctx.beginPath();
  ctx.roundRect(v.w * 0.56, v.h * 0.84, v.w * 0.4, v.h * 0.3, 18);
  ctx.fill();
  ctx.restore();
}

/** How much the HUD is scaled down (short landscape screens); the pause button is not, so room is kept for it. */
let hudScale = 1;
let consoleTop = -1;
/** Tells the page (CSS --hud-console) how far up from the bottom the console panels reach, in CSS pixels. */
function publishConsoleTop(px: number) {
  if (Math.abs(px - consoleTop) < 1 || typeof document === "undefined") return;
  consoleTop = px;
  document.documentElement.style.setProperty("--hud-console", `${Math.round(px)}px`);
}

export function drawLocalHud(ctx: Ctx, v: View, g: LocalGame, clock: number) {
  // Photo mode: nothing over the picture.
  if (g.photo) return;
  // Short landscape screens (a phone on its side): the laptop layout, scaled down evenly so it takes the same
  // share of the screen.
  if (v.w > v.h && v.h < 560) {
    const k = Math.max(0.55, v.h / 640);
    hudScale = k;
    ctx.save();
    ctx.scale(k, k);
    drawHud(ctx, { ...v, w: v.w / k, h: v.h / k }, g, clock);
    ctx.restore();
    return;
  }
  hudScale = 1;
  drawHud(ctx, v, g, clock);
}

/** Raindrops on the cab windscreen. */
const glassDrops: { x: number; y: number; r: number }[] = [];
let dropClock = 0;

/** Rain on the windscreen in the cab view: drops gather, faster at speed, and the wipers clear a sweep. */
function windscreenRain(ctx: Ctx, v: View, g: LocalGame, clock: number) {
  if (g.weather !== "rain" || g.view !== "cab" || g.inTunnel() || g.phase === "done") {
    glassDrops.length = 0;
    dropClock = clock;
    return;
  }
  const dt = Math.min(0.1, Math.max(0, clock - dropClock));
  dropClock = clock;
  const spawn = dt * (30 + g.kmh * 1.2);
  for (let i = 0; i < spawn || (i === 0 && Math.random() < spawn); i++) {
    if (glassDrops.length > (g.wipers ? 260 : 520)) glassDrops.shift();
    // On the windscreen only (about the middle of the view from the driver's seat).
    glassDrops.push({ x: v.w * (0.3 + Math.random() * 0.66), y: v.h * (0.26 + Math.random() * 0.4), r: 1.4 + Math.random() * 3.2 });
  }
  // The wiper blade sweeps across and back, as the 3D wipers do (only with WIPER on).
  if (g.wipers) {
    const xs = v.w * (0.3 + 0.66 * Math.abs(Math.sin(clock * 1.6)));
    for (let i = glassDrops.length - 1; i >= 0; i--) if (Math.abs(glassDrops[i].x - xs) < v.w * 0.035) glassDrops.splice(i, 1);
  }
  for (const d of glassDrops) {
    ctx.fillStyle = "rgba(190,210,225,0.32)";
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.beginPath();
    ctx.arc(d.x - d.r * 0.3, d.y - d.r * 0.35, d.r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * The route's outline for the map, north up, in metres: the real track (geometry.ts, a compass bearing every 100 m)
 * walked from the first station to the last; a straight line where the route has no geometry. at(km) gives the point
 * at a chainage. Built once per route.
 */
const mapPaths = new Map<string, { pts: [number, number][]; at: (km: number) => [number, number] }>();
function mapPath(g: LocalGame) {
  const id = g.routeDef.id;
  const hit = mapPaths.get(id);
  if (hit) return hit;
  const geo = GEOMETRY[id];
  let made: { pts: [number, number][]; at: (km: number) => [number, number] };
  if (geo) {
    const pts: [number, number][] = [[0, 0]];
    let x = 0;
    let y = 0;
    for (const b of geo.bearings) {
      const r = (b * Math.PI) / 180;
      x += Math.sin(r) * geo.step;
      y -= Math.cos(r) * geo.step;
      pts.push([x, y]);
    }
    const span = geo.toKm - geo.fromKm;
    made = {
      pts,
      at: (km) => {
        const f = Math.max(0, Math.min(pts.length - 1.001, (((km - geo.fromKm) / span) * geo.lengthM) / geo.step));
        const i = Math.floor(f);
        const t = f - i;
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
      },
    };
  } else {
    const kms = g.routeDef.stations.map((s) => s.km);
    const k0 = Math.min(...kms);
    made = { pts: [[0, 0], [(Math.max(...kms) - k0) * 1000, 0]], at: (km) => [(km - k0) * 1000, 0] };
  }
  mapPaths.set(id, made);
  return made;
}

/** The route map: the line, the stations (halts in yellow, the next one ringed and named), the train. */
function routeMap(ctx: Ctx, x: number, y: number, w: number, h: number, g: LocalGame) {
  const path = mapPath(g);
  card(ctx, x, y, w, h, 14);
  sectionLabel(ctx, "ROUTE MAP", x + 12, y + 14);
  txt(ctx, "N ↑", x + w - 12, y + 14, 10, DIM, "right", 800);
  // Fit the outline into the panel, keeping its shape.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [px, py] of path.pts) {
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  const bx = x + 14;
  const by = y + 24;
  const bw = w - 28;
  const bh = h - 34;
  const k = Math.min(bw / Math.max(1, x1 - x0), bh / Math.max(1, y1 - y0));
  const ox = bx + (bw - (x1 - x0) * k) / 2;
  const oy = by + (bh - (y1 - y0) * k) / 2;
  const P = ([px, py]: [number, number]): [number, number] => [ox + (px - x0) * k, oy + (py - y0) * k];
  // The line (160 steps between two chainages), then the part already run over it.
  const line = (from: number, to: number, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.beginPath();
    const steps = 160;
    for (let s = 0; s <= steps; s++) {
      const [px, py] = P(path.at(from + ((to - from) * s) / steps));
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  };
  const kmFirst = g.kmAt(0);
  const kmNow = g.kmAt(g.pos);
  const kmLast = g.kmAt(g.lineEnd);
  line(kmFirst, kmLast, "rgba(255,255,255,0.28)", 2.5);
  line(kmFirst, kmNow, "#2ec4b6", 3);
  // The stations: every one small and grey, the halts yellow, the next halt ringed and named.
  const haltIdx = new Set(g.halts.map((hh) => hh.idx));
  g.route.forEach((st, i) => {
    const [px, py] = P(path.at(st.km));
    const halt = haltIdx.has(i);
    ctx.fillStyle = halt ? "#ffd447" : "rgba(255,255,255,0.55)";
    ctx.beginPath();
    ctx.arc(px, py, halt ? 2.8 : 1.6, 0, Math.PI * 2);
    ctx.fill();
  });
  const nh = g.nextHalt;
  if (nh) {
    const [px, py] = P(path.at(g.route[nh.idx].km));
    ctx.strokeStyle = "#ffd447";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.stroke();
    const right = px < x + w / 2;
    txt(ctx, g.route[nh.idx].en, px + (right ? 9 : -9), py + 3, 9, "#ffd447", right ? "left" : "right", 800, w / 2);
  }
  // The train: an orange dot with a white edge.
  const [tx, ty] = P(path.at(kmNow));
  ctx.fillStyle = "#ff9f1c";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(tx, ty, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawHud(ctx: Ctx, v: View, g: LocalGame, clock: number) {
  if (g.ghost) return;
  windscreenRain(ctx, v, g, clock);
  if (g.view === "window" && g.phase !== "done") drawWindow(ctx, v, g);
  const small = v.w < 600;
  const pad = 12;

  if (g.overspeed) {
    const k = 0.25 + Math.abs(Math.sin(clock * 8)) * 0.3;
    const grad = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.35, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.75);
    grad.addColorStop(0, "rgba(255,0,40,0)");
    grad.addColorStop(1, `rgba(255,0,40,${k})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, v.w, v.h);
  }

  // Next halt.
  const h = g.nextHalt;
  const nw = small ? 168 : 214;
  const nh = small ? 82 : 92;
  // The caution order in force, or the next one within 2 km: one line (the speed board shows the limit too).
  const orders = g.cautions.filter((c) => c.to + g.trainLen > g.pos && c.from - g.pos < 2000).slice(0, 1);
  const showOrders = orders.length > 0 && g.phase !== "done";
  const ordersH = showOrders ? 22 + orders.length * 16 : 0;
  card(ctx, pad, pad, nw, nh + ordersH, 16);
  if (showOrders) {
    const oy = pad + nh;
    ctx.fillStyle = "rgba(255, 212, 71, 0.1)";
    ctx.beginPath();
    ctx.roundRect(pad + 6, oy, nw - 12, ordersH - 6, 10);
    ctx.fill();
    sectionLabel(ctx, "CAUTION", pad + 14, oy + 11, "#ffd447");
    orders.forEach((c, i) => {
      const on = g.pos >= c.from;
      txt(ctx, `${on ? "▶ " : ""}${c.lim} km/h • km ${c.kmFrom.toFixed(1)}-${c.kmTo.toFixed(1)}`, pad + 14, oy + 27 + i * 16, small ? 10 : 11, on ? "#ffd447" : "#ffffff", "left", 800, nw - 28);
    });
  }
  if (h) {
    const at = g.atHalt;
    const show = g.phase === "dwell" && at ? g.route[at.idx] : g.route[h.idx];
    sectionLabel(ctx, g.phase === "dwell" ? "NOW AT" : "NEXT HALT", pad + 12, pad + 14);
    // How far along the way to the halt.
    if (g.phase !== "dwell") {
      const prev = g.halts[g.halts.indexOf(h) - 1];
      const from = prev ? g.stopAt(prev) : 0;
      const frac = Math.max(0, Math.min(1, (g.pos - from) / Math.max(1, g.stopAt(h) - from)));
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.fillRect(pad + 12, pad + nh - 26, nw - 24, 3);
      ctx.fillStyle = "#ffd447";
      ctx.fillRect(pad + 12, pad + nh - 26, (nw - 24) * frac, 3);
    }
    txt(ctx, show.en.toUpperCase(), pad + 12, pad + 36, small ? 17 : 20, "#ffd447", "left", 900, nw - 24);
    txt(ctx, show.ta ?? show.mr, pad + 12, pad + 58, small ? 11 : 12, "#ffffff", "left", 700, nw - 24);
    if (g.phase !== "dwell") txt(ctx, fmtDist(g.stopAt(h) - g.pos), pad + nw - 12, pad + 14, 11, "#ffffff", "right", 900);
    const [lt, lc] = lateText(g.lateness);
    txt(ctx, `due ${fmtClock(g.start + h.due).slice(0, 5)}`, pad + 12, pad + nh - 12, 10, DIM, "left", 700);
    txt(ctx, lt, pad + nw - 12, pad + nh - 12, 10, lc, "right", 900);
  } else {
    txt(ctx, "END OF LINE", pad + 12, pad + 36, 18, "#ffd447");
  }

  // The route map under the next-halt card (MAP or M).
  if (mapPref.get() === 1 && g.phase !== "done") routeMap(ctx, pad, pad + nh + ordersH + 8, nw, small ? 104 : 150, g);

  // Clock, passengers, score (left of the pause button).
  const cw = small ? 112 : 150;
  // Left of the pause button (58 px on screen, whatever the HUD scale).
  const cx = v.w - pad - 58 / hudScale - cw;
  card(ctx, cx, pad, cw, nh, 16);
  ctx.fillStyle = "#050505";
  ctx.beginPath();
  ctx.roundRect(cx + 8, pad + 8, cw - 16, 28, 6);
  ctx.fill();
  mono(ctx, fmtClock(g.clock), cx + cw / 2, pad + 23, small ? 15 : 18, LED, "center");
  txt(ctx, `★ ${g.score.toLocaleString()}`, cx + cw / 2, pad + 58, small ? 13 : 15, "#ffd447", "center", 900, cw - 20);

  // The weather; for locomotive trains also the gradient under the train, the bankers, and the tonnage.
  if (g.phase !== "done") {
    const gr = g.grade;
    const items: [string, string][] = [];
    const ahead = g.eventAhead;
    if (ahead) items.push([`${ahead.what} ${ahead.dist} m`, "#ff6b6b"]);
    if (g.rival) {
      const gap = Math.round(g.rivalGap);
      items.push([Math.abs(gap) < 5 ? "GHOST LEVEL" : `GHOST ${Math.abs(gap).toLocaleString()} m ${gap > 0 ? "AHEAD" : "BEHIND"}`, gap > 0 ? "#7fe3ff" : "#4cd964"]);
    }
    if (g.weather === "fog") items.push(["FOG 75", "#d8dde2"]);
    if (!g.emu && Math.abs(gr) > 0.0015) items.push([`${gr > 0 ? "▲" : "▼"} 1 in ${Math.round(1 / Math.abs(gr))}`, gr > 0 ? "#ffb870" : "#7ee0d2"]);
    if (g.banker) items.push(["BANKERS PUSHING", "#4cd964"]);
    if (g.couple === 1) items.push([`GAP ${Math.ceil(g.coupleGap)} m`, g.coupleGap < 25 && g.kmh > 5 ? "#ff6b6b" : "#7ee0d2"]);
    else if (g.couple === 2 || g.couple === 3) items.push([g.couple === 2 ? "BRAKE TEST: APPLY" : "BRAKE TEST: RELEASE", "#ffd447"]);
    if (g.changeAt > g.next - 1 && g.halts[g.changeAt]) items.push([`ENGINE CHANGE AT ${g.route[g.halts[g.changeAt].idx].en.toUpperCase()}`, "#cfe8ff"]);
    if (!g.freight) {
      const ld = Math.round(g.load * 100);
      items.push([`PAX ${g.passengers.toLocaleString("en-IN")} • ${ld}%`, ld > 100 ? "#ffb870" : "#cfe8ff"]);
      items.push([`₹${Math.round(g.revenue).toLocaleString("en-IN")}`, "#ffd447"]);
      if (g.comfort < 90) items.push([`COMFORT ${Math.round(g.comfort)}%`, g.comfort < 40 ? "#ff6b6b" : g.comfort < 70 ? "#ffb870" : "#cfe8ff"]);
    }

    ctx.font = `900 11px ${FONT}`;
    // On a phone on its side the FPS meter sits beside the time-of-day button, in this row: stop short of it.
    let ix = hudScale < 1 && fpsPref.get() === 1 ? Math.min(cx + cw, v.w - 112 / hudScale) : cx + cw;
    const iy = small ? v.h * 0.34 : pad + nh + 8;
    for (const [label, color] of items.reverse()) {
      const w = ctx.measureText(label).width + 18;
      ix -= w;
      card(ctx, ix, iy, w, 24, 12);
      txt(ctx, label, ix + w / 2, iy + 12, 11, color, "center", 900);
      ix -= 6;
    }
  }

  // Route strip: across the top on wide screens, under the cards on phones.
  const rw = small ? v.w - pad * 2 : Math.min(620, cx - nw - pad * 4);
  const rx = small ? pad : pad + nw + (cx - pad - nw - rw) / 2;
  const ry = small ? pad + nh + ordersH + 8 : pad;
  if (rw > 160) routeStrip(ctx, rx, ry, rw, g);
  // On wide screens the cab switches (PANTO, VCB, SAND) sit under the route strip: keep banners below them.
  // Shorter screens move the cab switches up a little (CSS): leave them more room.
  const below = small ? ry + 62 : pad + (v.h < 700 ? 150 : 124);

  // A phone on its side: the banner and the boarding card are compact (the width of their words, smaller type) so
  // they cover less of the line ahead.
  const phone = hudScale < 1;
  let bannerBottom = below;
  if (g.banner) {
    const b = g.banner;
    ctx.globalAlpha = Math.min(1, b.t * 3);
    const sub = b.tone === "bad" ? b.sub : "";
    const size = phone ? 14 : small ? 14 : 16;
    const subSize = phone ? 11 : small ? 10 : 12;
    let bw = Math.min(520, v.w - 24);
    if (phone) {
      ctx.font = `900 ${size}px ${FONT}`;
      let need = ctx.measureText(b.text).width;
      if (sub) {
        ctx.font = `700 ${subSize}px ${FONT}`;
        need = Math.max(need, ctx.measureText(sub).width);
      }
      bw = Math.min(380, v.w - 24, Math.max(200, need + 40));
    }
    const bx = (v.w - bw) / 2;
    const bh = phone ? (sub ? 44 : 28) : sub ? 54 : 34;
    const color = b.tone === "good" ? "#4cd964" : b.tone === "bad" ? "#ff5d73" : "#ffd447";
    card(ctx, bx, below, bw, bh, phone ? 10 : 12);
    ctx.fillStyle = color;
    ctx.fillRect(bx, below + 7, 4, bh - 14);
    txt(ctx, b.text, v.w / 2, below + (phone ? 14 : 17), size, color, "center", 900, bw - 24);
    if (sub) txt(ctx, sub, v.w / 2, below + (phone ? 32 : 39), subSize, "#ffffff", "center", 700, bw - 24);
    ctx.globalAlpha = 1;
    bannerBottom = below + bh;
  }

  // Camera: the view name after switching, and the zoom level.
  if (g.viewT > 0) {
    const label = VIEW_NAMES[g.view];
    ctx.globalAlpha = Math.min(1, g.viewT * 2);
    ctx.font = `900 13px ${FONT}`;
    const lw = ctx.measureText(label).width + 28;
    const ly = small ? v.h * 0.6 : v.h * 0.62;
    card(ctx, (v.w - lw) / 2, ly, lw, 30, 15);
    txt(ctx, label, v.w / 2, ly + 15, 13, "#7ee0d2", "center", 900);
    ctx.globalAlpha = 1;
  }

  // Dwell: doors and the guard.
  if (g.phase === "dwell") {
    const dw = phone ? 210 : small ? 230 : 270;
    const dx = (v.w - dw) / 2;
    // At the top, under the message banner, so it never covers the train (on a phone, close under it).
    const dy = phone ? Math.max(below, bannerBottom + 6) : below + 60;
    card(ctx, dx, dy, dw, 36, 14);
    if (g.couple) {
      // Coupling up: what to do next, instead of the boarding countdown.
      const step = g.couple === 1 ? (g.reverse ? `BACK ON  ${Math.ceil(g.coupleGap)} m` : "REVERSER BACK (X)") : g.couple === 2 ? "BRAKE TEST: FULL BRAKE" : g.couple === 3 ? "BRAKE TEST: RELEASE" : g.couple === 5 ? "WAIT: OLD ENGINE TO THE SHED" : "ENGINE CHANGE: UNCOUPLING";
      txt(ctx, step, v.w / 2, dy + 18, 14, "#7ee0d2", "center", 900);
    } else if (g.guardReady) {
      txt(ctx, "READY ✓  POWER UP", v.w / 2, dy + 18, 14, "#4cd964", "center", 900);
    } else {
      const what = g.freight ? "BRAKE CHECK" : g.doors ? "BOARDING" : g.emu ? "WAIT FOR THE BELL" : "WAIT FOR THE GUARD";
      txt(ctx, `${what}  ${Math.max(0, Math.ceil(g.dwellT))} s`, v.w / 2, dy + 16, 14, "#ffd447", "center", 900);
      const frac = Math.max(0, Math.min(1, g.phaseT / Math.max(1, g.phaseT + g.dwellT)));
      ctx.fillStyle = "rgba(255,255,255,0.1)";
      ctx.fillRect(dx + 14, dy + 28, dw - 28, 3);
      ctx.fillStyle = "#ffd447";
      ctx.fillRect(dx + 14, dy + 28, (dw - 28) * frac, 3);
    }
  }

  // Bottom-left: the driving console. Speedometer with the line speed, the controller, the signal repeater and
  // the brake gauges sit in one panel (on phones: two, the signal and brakes above).
  const r = small ? 48 : 64;
  const colGap = 10;
  const speedW = r * 2 + 20;
  // The controller notch is shown by the lever beside the view (def.ts), not in this panel.
  const notchW = 0;
  const sigW = 74;
  const brakeW = 96;
  const conH = r * 2 + 44;
  const conY = v.h - pad - conH;
  const conW = small ? speedW + notchW + colGap * 2 : speedW + notchW + sigW + brakeW + colGap * 4;
  card(ctx, pad, conY, conW, conH, 16);
  const sx = pad + 10 + r;
  const sy = conY + conH / 2 + 8;
  speedo(ctx, sx, sy, r, g, clock);
  // Line speed board, top right of the dial.
  const bx = sx + r * 0.82;
  const by = conY + 22;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(bx, by, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d62828";
  ctx.lineWidth = 4;
  ctx.stroke();
  txt(ctx, String(g.limit), bx, by + 1, g.limit >= 100 ? 10 : 12, "#111", "center", 900);
  sectionLabel(ctx, "SPEED", pad + 14, conY + 14);
  const nx = pad + speedW + colGap;
  let sigX: number;
  let sigY: number;
  if (small) {
    // Phones: the signal and brakes in their own panel above the console.
    const upW = sigW + brakeW + colGap * 3;
    const upH = 118;
    const upY = conY - 8 - upH;
    card(ctx, pad, upY, upW, upH, 16);
    sigX = pad + colGap;
    sigY = upY + 3;
    signalBox(ctx, sigX, sigY, g, clock);
    divider(ctx, sigX + sigW + colGap / 2, upY + 12, upH - 24);
    brakeBox(ctx, sigX + sigW + colGap, upY + 3, upH - 6, g);
  } else {
    sigX = nx + notchW + colGap;
    sigY = conY + (conH - 112) / 2;
    divider(ctx, sigX - colGap / 2, conY + 12, conH - 24);
    signalBox(ctx, sigX, sigY, g, clock);
    divider(ctx, sigX + sigW + colGap / 2, conY + 12, conH - 24);
    brakeBox(ctx, sigX + sigW + colGap, conY + (conH - 120) / 2, 120, g);
  }
  // The switches over the console (game-shell .dash-left) sit above everything drawn here, chips included.
  publishConsoleTop((v.h - ((small ? sigY - 3 - 8 : conY) - 34 - 6)) * hudScale);
  // The next speed restriction, as a chip over the console.
  const la = g.limitAhead;
  if (la) {
    const chipY = (small ? sigY - 3 - 8 : conY) - 34;
    card(ctx, pad, chipY, 156, 28, 14);
    ctx.fillStyle = "#ffd447";
    ctx.beginPath();
    ctx.arc(pad + 16, chipY + 14, 10, 0, Math.PI * 2);
    ctx.fill();
    txt(ctx, String(la.lim), pad + 16, chipY + 15, 9, "#111", "center", 900);
    txt(ctx, `LIMIT AHEAD • ${la.dist} m`, pad + 32, chipY + 14, 11, "#ffd447", "left", 900, 118);
  }

  // Kavach: the speed allowed now and what it is braking towards.
  const kv = g.kavach;
  if (kv.on && g.phase === "run") {
    const kw = 236;
    const kx = la ? pad + 164 : pad;
    const ky = (small ? sigY - 3 - 8 : conY) - 34;
    const col = kv.state === "brake" ? "#ff5d73" : kv.state === "warn" ? "#ffd447" : "#4cd964";
    card(ctx, kx, ky, kw, 28, 14);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(kx + 14, ky + 14, 5, 0, Math.PI * 2);
    ctx.fill();
    txt(ctx, kv.state === "brake" ? "KAVACH BRAKE" : "KAVACH", kx + 24, ky + 14, 10, col, "left", 900, 86);
    const tgt = kv.target ? `${kv.target.kmh} in ${kv.target.dist} m` : "line clear";
    txt(ctx, tgt, kx + 112, ky + 14, 10, "#ffffff", "left", 800, 82);
    mono(ctx, String(kv.permitted), kx + kw - 12, ky + 15, 13, col, "right");
  }

  if (h && g.phase === "run") {
    const togo = g.stopAt(h) - g.pos;
    if (togo < 320 && togo > -60) {
      const aw = small ? v.w - 24 : 340;
      const ay = small ? sigY - 64 : v.h - pad - 46;
      const left = pad + conW + 16;
      const acx = small ? v.w / 2 : Math.max(left + aw / 2, Math.min(v.w / 2, v.w - 190 - aw / 2));
      stopAssist(ctx, acx, ay, aw, togo, g.emu ? "12-CAR MARKER" : "STOP MARKER");
    }
  }

  // The cab radio: who is speaking and the message, over the stop-marker bar at the bottom.
  if (g.radio && g.phase !== "done") {
    const r = g.radio;
    ctx.globalAlpha = Math.min(1, r.t * 2);
    const rw = small ? v.w - 24 : Math.min(460, v.w - conW - 420);
    const rx = small ? 12 : Math.max(pad + conW + 16, (v.w - rw) / 2);
    const size = small ? 12 : 13;
    ctx.font = `700 ${size}px ${FONT}`;
    // Wrapped to the panel's width, up to three lines.
    const lines: string[] = [];
    let line = "";
    for (const word of r.text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > rw - 28 && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3);
    const rh = 30 + shown.length * (size + 5);
    const ry = small ? sigY - 64 - rh - 8 : v.h - pad - 46 - rh - 10;
    card(ctx, rx, ry, rw, rh, 12);
    ctx.fillStyle = r.who === "CONTROL" ? "#7ee0d2" : r.who === "GUARD" ? "#ffd447" : "#cfe8ff";
    ctx.fillRect(rx, ry + 8, 4, rh - 16);
    txt(ctx, `RADIO • ${r.who}`, rx + 14, ry + 15, 11, r.who === "CONTROL" ? "#7ee0d2" : r.who === "GUARD" ? "#ffd447" : "#cfe8ff", "left", 900);
    shown.forEach((l, i) => txt(ctx, l, rx + 14, ry + 34 + i * (size + 5), size, "#ffffff", "left", 700, rw - 24));
    ctx.globalAlpha = 1;
  }

  if (g.phase === "done") report(ctx, v, g);
}
