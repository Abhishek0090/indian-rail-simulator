#!/usr/bin/env node
/**
 * Converts the FBX models in 3models/ into small GLB files the game loads (public/models/).
 *
 * three.js's FBX loader and GLB exporter need a browser, so this script bundles scripts/model-tools/page.js,
 * serves it with the project, opens it in a headless Edge or Chrome, and runs each conversion there.
 *
 *   node scripts/convert-models.mjs              every model below
 *   node scripts/convert-models.mjs wag9 lhb     some of them
 *
 * BROWSER=path/to/chrome overrides the browser. Colours are set per material name, because the FBX files carry
 * Arnold and V-Ray materials whose colours do not survive the trip to the web.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "public/models");

const GLASS = { color: "#1b2733", rough: 0.15, metal: 0.4 };
const DARK = { color: "#2b2e33", rough: 0.7, metal: 0.4 };

/** id: the GLB name. length: real length in metres (or scale for buildings). */
const MODELS = [
  {
    id: "wag9",
    src: "3models/green-wap9-enginee/Wag+9.fbx",
    // WAG-9 / WAP-7 body (both 20.56 m over buffers). Body colour is re-painted in the game for each livery.
    length: 20.56,
    // The lettering on the far side was modelled as a mirror copy.
    unmirror: ["White_2"],
    // The body, its stripe and the lettering keep every triangle; the gear under and on top is simplified.
    noSimplify: ["White_2", "aiStandardSurface2", "Yellow"],
    simplifyOver: 1500,
    simplifyTarget: 600,
    simplifyMin: 0.02,
    materials: {
      aiStandardSurface2: { name: "body", color: "#1d4f9b", rough: 0.45, metal: 0.25 },
      White: { name: "roof", color: "#8b9097", rough: 0.55, metal: 0.4 },
      White_2: { name: "lettering", color: "#f4f1e6" },
      Yellow: { name: "stripe", color: "#f2c200", rough: 0.5 },
      grey: { name: "running-gear", color: "#3e4248", rough: 0.6, metal: 0.6 },
      Black: { color: "#141619", rough: 0.6 },
      Black1: { color: "#1c1f23", rough: 0.6 },
      lambert1: { color: "#3a3d42", rough: 0.6, metal: 0.3 },
      Red_Glass: { name: "tail-lamp", color: "#d62828", emissive: 0.6 },
      aiStandardSurface8: GLASS,
    },
  },
  {
    id: "lhb",
    src: "3models/lhb-green/lhb_green.fbx",
    // An LHB coach (23.54 m). Its roof turret, end guns and "ARMY" lettering are left out.
    length: 23.54,
    remove: ["pCylinder15", "typeMesh5", "typeMesh6", "typeMesh1", "typeMesh2"],
    simplifyOver: 5000,
    simplifyTarget: 1200,
    simplifyMin: 0.01,
    materials: {
      aiStandardSurface2: { name: "body", color: "#a3202b", rough: 0.4, metal: 0.3 },
      aiStandardSurface12: { name: "roof", color: "#b7bcc2", rough: 0.45, metal: 0.5 },
      glass: GLASS,
      aiStandardSurface3: GLASS,
      aiStandardSurface4: GLASS,
      aiStandardSurface1: { name: "doors", color: "#9aa1a8", rough: 0.45, metal: 0.4 },
      aiStandardSurface7: { name: "trim", color: "#e9e5dc" },
      aiStandardSurface5: DARK,
      aiStandardSurface14: DARK,
      aiStandardSurface13: DARK,
      aiStandardSurface10: DARK,
      aiStandardSurface6: DARK,
      aiStandardSurface8: { color: "#c9ced4", rough: 0.4, metal: 0.6 },
      aiStandardSurface11: { color: "#d9b53a" },
      lambert1: DARK,
      lambert2: { color: "#8a8f96", metal: 0.4 },
      "*": DARK,
    },
  },
  {
    id: "dd",
    src: "3models/double-deker-coach/Double+Deker+Coach.fbx",
    // AC double-decker chair car (about 24 m body, 26 m over the couplers as modelled).
    length: 26.0,
    simplifyOver: 5000,
    simplifyTarget: 1200,
    simplifyMin: 0.01,
    materials: {
      Yellow_Color: { name: "body", color: "#f2b705", rough: 0.4, metal: 0.2 },
      Red_Color: { name: "band", color: "#c1121f", rough: 0.45 },
      Sea_Green: GLASS,
      VRayMtl1: { name: "roof", color: "#9aa0a6", rough: 0.5, metal: 0.4 },
      White_color: { color: "#ecebe6" },
      Medium_Gray: { color: "#8a8f96", metal: 0.4 },
      Dark_Grey: DARK,
      Light_blue: DARK,
      Rubber: { color: "#121212", rough: 0.9 },
      Logo: { color: "#ffffff" },
      lambert1: DARK,
    },
  },
  ...[1, 2, 3, 4].map((n) => ({ id: `building${n}`, src: `3models/buildings/Building_${n}.fbx`, scale: 0.01 })),
  {
    id: "person",
    src: "3models/peoples/Rajesh+model.fbx",
    // Stood with arms down (from the T-pose); eyes, teeth and lashes dropped (too small to see).
    textures: true,
    maxTexture: 512,
    remove: ["AvatarEyelashes", "AvatarLeftCornea", "AvatarRightCornea", "AvatarLeftEyeball", "AvatarRightEyeball", "AvatarTeethLower", "AvatarTeethUpper"],
    pose: { LeftArm: [0, 0, 72], RightArm: [0, 0, -72] },
    scale: 1,
  },
];

const BROWSERS = [process.env.BROWSER, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);

const pick = process.argv.slice(2);
const todo = MODELS.filter((m) => !pick.length || pick.includes(m.id));
const browserPath = BROWSERS.find((p) => existsSync(p));
if (!browserPath) throw new Error("No Edge or Chrome found: set BROWSER=path/to/browser");

// Bundle the page.
const tool = join(root, "node_modules/.cache/model-tools");
mkdirSync(tool, { recursive: true });
await build({ entryPoints: [join(root, "scripts/model-tools/page.js")], bundle: true, format: "iife", outfile: join(tool, "bundle.js"), logLevel: "error" });
writeFileSync(join(tool, "index.html"), '<!doctype html><meta charset="utf-8"><script src="bundle.js"></script>');

// Serve the tool page and the project's model folder.
const types = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = p.startsWith("/tool/") ? join(tool, p.slice(6)) : join(root, p);
  try {
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(0);
await new Promise((r) => server.once("listening", r));
const port = server.address().port;

// Headless browser with the DevTools protocol.
const profile = join(tmpdir(), `model-tools-${process.pid}`);
const DEBUG = 9300 + (process.pid % 500);
const browser = spawn(browserPath, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--use-angle=swiftshader", "about:blank"], { stdio: "ignore" });
let ver = null;
for (let i = 0; i < 60 && !ver; i++) {
  await new Promise((r) => setTimeout(r, 250));
  ver = await fetch(`http://127.0.0.1:${DEBUG}/json/version`).then((r) => r.json()).catch(() => null);
}
if (!ver) throw new Error("The browser did not start");
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiters = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && waiters.has(d.id)) {
    waiters.get(d.id)(d);
    waiters.delete(d.id);
  }
};
const send = (method, params = {}, sessionId) =>
  new Promise((r) => {
    const i = ++id;
    waiters.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
const { result: { targetId } } = await send("Target.createTarget", { url: "about:blank" });
const { result: { sessionId } } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
await s("Runtime.enable");
await s("Page.navigate", { url: `http://127.0.0.1:${port}/tool/index.html` });
await new Promise((r) => setTimeout(r, 1500));

mkdirSync(OUT, { recursive: true });
let failed = 0;
try {
  for (const m of todo) {
    const t0 = Date.now();
    const cfg = { ...m, url: `http://127.0.0.1:${port}/${m.src.split("/").map(encodeURIComponent).join("/")}` };
    const r = await s("Runtime.evaluate", { expression: `convertModel(${JSON.stringify(cfg)}).catch(e => ({ err: String(e && e.stack || e) }))`, awaitPromise: true, returnByValue: true, timeout: 600000 });
    const v = r.result?.result?.value;
    if (!v || v.err) {
      failed++;
      console.log(`${m.id}: FAILED ${v?.err ?? JSON.stringify(r).slice(0, 300)}`);
      continue;
    }
    const buf = Buffer.from(v.glb, "base64");
    writeFileSync(join(OUT, `${m.id}.glb`), buf);
    for (const line of v.log) console.log(`  ${line}`);
    console.log(`${m.id}: ${v.trisIn.toLocaleString()} -> ${v.trisOut.toLocaleString()} triangles, ${(buf.length / 1024).toFixed(0)} KB, ${v.dims.length} x ${v.dims.width} x ${v.dims.height} m, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
} finally {
  ws.close();
  browser.kill();
  server.close();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // The browser may still hold the profile for a moment.
  }
}
if (failed) process.exitCode = 1;
