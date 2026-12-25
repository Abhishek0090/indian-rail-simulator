import * as THREE from "three";

/**
 * Photo textures (public/textures/*.webp, from ambientCG, CC0): ballast, ground detail, platform concrete, canopy
 * roof, each with its normal map. They load in the background; whoever needs one asks with whenPhoto() and gets it
 * once it is in (at once if it already is). Until then, or if a file cannot be had, the drawn textures stay.
 */
export type PhotoName = "ballast" | "ground-detail" | "ground-normal" | "ballast-normal" | "concrete" | "concrete-normal" | "roof" | "roof-normal";

const loaded = new Map<PhotoName, THREE.Texture>();
const waiting = new Map<PhotoName, ((t: THREE.Texture) => void)[]>();
const failed = new Set<PhotoName>();
const loader = new THREE.TextureLoader();

/** Gets a photo texture (repeating, colour or data as its name says), then calls back with it. */
export function whenPhoto(name: PhotoName, cb: (t: THREE.Texture) => void) {
  const t = loaded.get(name);
  if (t) return cb(t);
  if (failed.has(name)) return;
  const list = waiting.get(name);
  if (list) return void list.push(cb);
  waiting.set(name, [cb]);
  loader.load(
    `textures/${name}.webp`,
    (tex) => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      // Normal maps are data, the rest are colours.
      tex.colorSpace = name.endsWith("normal") ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      // 16x filtering (three.js caps it at what the device has): the ground, ballast and platforms stay sharp far
      // ahead instead of blurring where they slope away from the eye.
      tex.anisotropy = 16;
      loaded.set(name, tex);
      for (const f of waiting.get(name) ?? []) f(tex);
      waiting.delete(name);
    },
    undefined,
    () => {
      failed.add(name);
      waiting.delete(name);
    },
  );
}

/** A copy of a loaded photo texture with its own repeat (and offset), sharing the image. */
export function photoCopy(t: THREE.Texture, rx: number, ry: number) {
  const c = t.clone();
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

/** Scales a geometry's texture coordinates so one repeat of a texture covers `metres` (both ways). */
export function uvMetres(geo: THREE.BufferGeometry, sx: number, sy: number) {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  uv.needsUpdate = true;
  return geo;
}
