#!/usr/bin/env node
/**
 * Shrinks the game's models in public/models/ in place (scripts/model-tools/quantize.mjs: positions and normals as
 * small integers, about half the size; the game restores them on loading). Files already shrunk, and textured
 * ones (person.glb), are left as they are.
 *
 *   node scripts/quantize-models.mjs              every model
 *   node scripts/quantize-models.mjs wag9 lhb     some of them
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { isQuantized, quantizeGlb } from "./model-tools/quantize.mjs";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "models");
const pick = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith(".glb") && (!pick.length || pick.includes(f.slice(0, -4))));
for (const f of files) {
  const path = join(dir, f);
  const buf = readFileSync(path);
  if (isQuantized(buf)) {
    console.log(`${f}: already shrunk`);
    continue;
  }
  try {
    const out = quantizeGlb(buf);
    writeFileSync(path, out);
    console.log(`${f}: ${(buf.length / 1024).toFixed(0)} KB -> ${(out.length / 1024).toFixed(0)} KB`);
  } catch (e) {
    console.log(`${f}: left as it is (${e.message})`);
  }
}
