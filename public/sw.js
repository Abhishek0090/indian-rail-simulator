// Indian Rail Simulator service worker: caches the game so it installs and plays offline.
const CACHE = "indian-train-yatra-v122";
const CORE = ["/", "/loader-train-side.webp", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/previews/local.jpg"];
/** The 3D models: cached at install so the trains look right offline. */
const MODELS = ["wag9", "lhb", "dd", "building1", "building2", "building3", "building4", "person"].map((m) => `/models/${m}.glb`);
/** The photographed surfaces (public/textures): cached at install too. */
const TEXTURES = ["ballast", "ballast-normal", "ground-detail", "ground-normal", "concrete", "concrete-normal", "roof", "roof-normal"].map((t) => `/textures/${t}.webp`);

/**
 * The lists of recordings. The recordings themselves are not fetched here: the game asks for them as it starts and
 * this worker keeps each one that arrives (cache first, below), so each file is asked for once, not twice (a network
 * that blocks audio files showed its warning twice per file).
 */
async function soundUrls() {
  return ["/sounds/index.json", "/sounds/cuts.json"];
}

/** The page, the app files, the models and the recordings. */
async function precache() {
  const cache = await caches.open(CACHE);
  await cache.addAll(CORE);
  const extra = [...MODELS, ...TEXTURES, ...(await soundUrls())];
  await Promise.all(extra.map((u) => cache.add(u).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page sends the files it loaded before this worker was in control.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache" || !Array.isArray(event.data.urls)) return;
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(event.data.urls.map((u) => cache.add(u).catch(() => {})))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Pages, and the lists of recordings (sounds/*.json): network first so updates show up, cached copy when offline.
  if (request.mode === "navigate" || (url.pathname.startsWith("/sounds/") && url.pathname.endsWith(".json"))) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match("/"))),
    );
    return;
  }

  // Everything else (hashed /_next/static files, icons): cache first, refresh in the background.
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    }),
  );
});
