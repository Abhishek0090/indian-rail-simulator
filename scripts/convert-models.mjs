#!/usr/bin/env node
/**
 * Converts the FBX models in 3models/ into small GLB files the game loads (public/models/).
 *
 * three.js's FBX loader and GLB exporter need a browser, so this script bundles scripts/model-tools/page.js,
 * serves it with the project, opens it in a headless Edge or Chrome, and runs each conversion there.
 *
 *   node scripts/convert-models.mjs              every model below
 *   node scripts/convert-models.mjs wag9 lhb     some of them
 *   node scripts/convert-models.mjs --inspect 3models/x/y.fbx   list a model's meshes (names, materials, sizes)
 *   node scripts/convert-models.mjs --preview wag9 lhb   pictures of converted models (node_modules/.cache/model-tools)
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

import { quantizeGlb } from "./model-tools/quantize.mjs";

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
  {
    id: "alco",
    src: "3models/wdm3a-alco/ALCO_RS3.fbx",
    // An ALCO road switcher (1.46 million triangles): the WDM-3A body, scaled to its 17.1 m. The four wheelsets are
    // kept apart so they turn; the body is simplified hard.
    length: 17.1,
    // Short hood forward, as the game's WDM-3A runs.
    flip: true,
    wheels: ["Empty_Mesh_1", "Empty_Mesh_2", "Empty_Mesh_3", "Empty_Mesh_4"],
    // Clean at every distance: about 85,000 triangles (cut harder, the hoods tore and spiked), the small parts kept
    // whole, the bolts left out (too small to see). Stored small (quantized), it is about 2.5 MB.
    budget: 45000,
    removeMaterials: ["bolts"],
    materials: {
      Default: { name: "body", color: "#e2661f", rough: 0.45, metal: 0.25 },
      Doors: { name: "doors", color: "#e2661f", rough: 0.45, metal: 0.25 },
      doors: { name: "doors", color: "#e2661f", rough: 0.45, metal: 0.25 },
      window: GLASS,
      glass: GLASS,
      window_frame: { color: "#1c1e21", rough: 0.6 },
      Door_vents: { color: "#3a3d42", rough: 0.6, metal: 0.3 },
      cooling_vent: { color: "#3a3d42", rough: 0.6, metal: 0.3 },
      bolts: { color: "#5a5e64", metal: 0.6 },
      hose: { color: "#141414", rough: 0.9 },
      Door_handle: { color: "#b9bec4", metal: 0.8, rough: 0.3 },
    },
  },
  {
    id: "gevo",
    src: "3models/wdp4-gevo/Gevo.fbx",
    // A GE Evolution diesel (single cab), for the WDP-4D: 19.96 m, the cab at the front. Its textures are not in the
    // download: the body is painted in the game, the bogies dark.
    length: 19.96,
    flip: true,
    byMesh: { Bogies: "bogies" },
    simplifyOver: 6000,
    simplifyTarget: 6000,
    simplifyMin: 0.2,
    materials: {
      Gevo: { name: "body", color: "#1d4f9b", rough: 0.45, metal: 0.25 },
      "Gevo CAB": { name: "cab", color: "#1d4f9b", rough: 0.45, metal: 0.25 },
      Control: DARK,
      bogies: { name: "bogies", color: "#26282c", rough: 0.6, metal: 0.5 },
    },
  },
  {
    id: "platform",
    src: "3models/station-platform/railway.fbx",
    // A whole small station (221 shapes, one material), drawn about 1.93 times real size (its rails are 3.23 m
    // apart). Kept: what stands on its island platform, the umbrella canopy on three columns with its valance,
    // benches, hanging boards, lamps, clocks and the name boards; the platform block, tracks, masts and wires are
    // left out (the game has its own). Scaled to real size and coloured by part.
    scale: 0.519,
    keepInside: [[-5.3, 1.8, -20], [5.3, 9, 20]],
    byMesh: {"pPlane3":"canopy","pPlane4":"canopy","pPlane5":"canopy","pPlane6":"canopy","pPlane7":"canopy","pPlane8":"canopy","pPlane9":"canopy","pPlane10":"canopy","pPlane11":"canopy","pPlane12":"canopy","pPlane13":"valance","pPlane14":"valance","pPlane1":"column","pPlane2":"column","pCube22":"board","pCube23":"board","pCube32":"board","pCube33":"board","pCube34":"board","pCube35":"board","group9":"board","group10":"board","pPlane15":"dial","pPlane16":"dial","pPlane17":"dial","pPlane18":"dial","pPlane19":"dial","pPlane20":"dial","pCube8":"bench","pCube9":"bench","pCube10":"bench","pCube11":"bench","pCube15":"bench","pCube16":"bench","pCube18":"bench","pCube19":"bench","pCube20":"bench","pCube21":"bench","pCylinder1":"lamp","pCylinder4":"lamp","pCylinder5":"lamp","pCylinder6":"lamp","pCylinder7":"lamp","pCylinder8":"lamp","pCylinder9":"lamp","pCylinder10":"lamp","pCylinder11":"lamp","pCylinder22":"planter","pCylinder23":"planter","pCube2":"block","pCube3":"block","pCube4":"block","pCube5":"kiosk","pCube29":"hoarding"},
    materials: {
      canopy: { name: "canopy", color: "#5d6e86", rough: 0.6, metal: 0.4 },
      valance: { name: "valance", color: "#e9e2cf", rough: 0.7 },
      column: { name: "column", color: "#2f6b4f", rough: 0.6, metal: 0.3 },
      board: { name: "board", color: "#f2c200", rough: 0.6 },
      dial: { color: "#1d1f22", rough: 0.5 },
      bench: { name: "bench", color: "#4a5560", rough: 0.5, metal: 0.5 },
      lamp: { name: "lamp", color: "#e8e4d8", rough: 0.4 },
      planter: { color: "#7a6a55", rough: 0.9 },
      block: { color: "#8f887c", rough: 0.9 },
      kiosk: { color: "#a0522d", rough: 0.7 },
      hoarding: { color: "#c9b48a", rough: 0.8 },
      "*": { color: "#8f887c", rough: 0.85 },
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

const inspect = process.argv[2] === "--inspect" ? process.argv.slice(3) : null;
const preview = process.argv[2] === "--preview" ? process.argv.slice(3) : null;
const pick = inspect || preview ? [] : process.argv.slice(2);
const todo = inspect || preview ? [] : MODELS.filter((m) => !pick.length || pick.includes(m.id));
const browserPath = BROWSERS.find((p) => existsSync(p));
if (!browserPath) throw new Error("No Edge or Chrome found: set BROWSER=path/to/browser");

// Bundle the page.
const tool = join(root, "node_modules/.cache/model-tools");
mkdirSync(tool, { recursive: true });
// three.js's FBX loader throws on a blend shape with nothing linked to it (ALCO_RS3.fbx has one): such a blend shape,
// or channel, is skipped instead. (Morph targets are not used: the models are static.)
const fbxFix = {
  name: "fbx-morph-guard",
  setup(b) {
    b.onLoad({ filter: /FBXLoader\.js$/ }, (args) => {
      const src = readFileSync(args.path, "utf8");
      const fixes = [
        ["rawMorphTarget.geoID = connections.get( parseInt( child.ID ) ).children", "const conn = connections.get( parseInt( child.ID ) );\n\t\t\tif ( ! conn ) continue;\n\t\t\trawMorphTarget.geoID = conn.children"],
        ["} else if ( deformerNode.attrType === 'BlendShape' ) {", "} else if ( deformerNode.attrType === 'BlendShape' && relationships ) {"],
      ];
      let out = src;
      for (const [from, to] of fixes) {
        if (!out.includes(from)) throw new Error("FBXLoader changed: update the morph guard in convert-models.mjs");
        out = out.replace(from, to);
      }
      return { contents: out, loader: "js" };
    });
  },
};
await build({ entryPoints: [join(root, "scripts/model-tools/page.js")], bundle: true, format: "iife", outfile: join(tool, "bundle.js"), logLevel: "error", plugins: [fbxFix] });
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
  for (const mid of preview ?? []) {
    const r = await s("Runtime.evaluate", { expression: `previewModel("/public/models/${mid}.glb").catch(e => ({ err: String(e && e.stack || e) }))`, awaitPromise: true, returnByValue: true, timeout: 600000 });
    const v = r.result?.result?.value;
    if (!Array.isArray(v)) {
      failed++;
      console.log(`${mid}: FAILED ${v?.err ?? JSON.stringify(r).slice(0, 300)}`);
      continue;
    }
    v.forEach((png, i) => {
      const file = join(tool, `preview-${mid}-${i}.png`);
      writeFileSync(file, Buffer.from(png.split(",")[1], "base64"));
      console.log(file);
    });
  }
  for (const src of inspect ?? []) {
    const url = `http://127.0.0.1:${port}/${src.split("/").map(encodeURIComponent).join("/")}`;
    const r = await s("Runtime.evaluate", { expression: `inspectModel(${JSON.stringify(url)}).catch(e => ({ err: String(e && e.stack || e) }))`, awaitPromise: true, returnByValue: true, timeout: 600000 });
    const v = r.result?.result?.value;
    if (!v || v.err) {
      failed++;
      console.log(`${src}: FAILED ${v?.err ?? JSON.stringify(r).slice(0, 300)}`);
      continue;
    }
    console.log(`${src}: bounds ${JSON.stringify(v.min)} .. ${JSON.stringify(v.max)}, ${v.meshes.length} meshes`);
    for (const m of v.meshes) console.log(`  ${m.name} [${m.mats.join(", ")}] ${m.tris} tris ${JSON.stringify(m.min)}..${JSON.stringify(m.max)}`);
  }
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
    // Every untextured model is shrunk: positions and normals as small integers (scripts/model-tools/quantize.mjs),
    // about half the size; the game restores them on loading.
    const raw = Buffer.from(v.glb, "base64");
    writeFileSync(join(tool, `raw-${m.id}.glb`), raw);
    const buf = m.textures ? raw : quantizeGlb(raw);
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
